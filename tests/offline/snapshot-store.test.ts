// FILE: tests/offline/snapshot-store.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the client store applies each room event exactly once.
// ALLOWED IMPORTS: vitest, src/contracts/*, the file under test (src/presentation/client/snapshot-store.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: a sample RoomSnapshot at version v; RoomEvent sequences; a resync stub that records its calls (it answers a Result since AUDIT Gate 4 P3)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { Beat } from '../../src/contracts/beat';
import type { WorkflowErrorCode } from '../../src/contracts/errors';
import type { Result } from '../../src/contracts/result';
import type { EntryView, RoomEvent, RoomSnapshot } from '../../src/contracts/snapshot';
import { createSnapshotStore } from '../../src/presentation/client/snapshot-store';

const V = 7;
const entry = (n: number, text = `Line ${n}`): EntryView => ({
	id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, sequence: n, kind: 'character_share', speakerLabel: 'Marcus',
	speakerSlug: 'marcus', text, parentEntryId: null, canExpand: true
});
const SNAPSHOT: RoomSnapshot = {
	schemaVersion: 1, meetingId: '00000000-0000-4000-8000-000000000001', version: V, userDisplayName: 'Sam', listeningOnly: false, seats: [],
	entries: [entry(1), entry(2)], activeBeat: null, speakingSlug: null, composer: 'waiting', gatePromptText: '', topicOptions: [],
	crisisPanel: { expanded: false, title: "If you're in crisis", resourceLines: ['Call or text 988'] }, crisisChoice: null, summaryText: null
};
const SHARE_BEAT: Beat = { id: '4:character_share:gypsy', cursor: 4, phase: 'round_1', pauseAfterMs: 0, kind: 'character_share', slug: 'gypsy', interaction: 'respond_to' };
const CHOICE_BEAT: Beat = { id: '4:crisis_choice:1', cursor: 4, phase: 'round_1', pauseAfterMs: 0, kind: 'crisis_choice', trigger: { source: 'help_request' } };
const CHOICE = { promptText: 'Go back or stay?', resumeLabel: 'Go back to the meeting', stayLabel: 'End the meeting for tonight' };
const beatChanged = (version: number, beat: Beat): RoomEvent => ({
	type: 'beat_changed', version, beat, composer: beat.kind === 'crisis_choice' ? 'crisis_choice' : 'waiting', gatePromptText: '', topicOptions: [],
	crisisChoice: beat.kind === 'crisis_choice' ? CHOICE : null
});
const committed = (version: number, ...entries: EntryView[]): RoomEvent => ({ type: 'entries_committed', version, entries });
const panel = (version: number, expanded: boolean): RoomEvent => ({ type: 'crisis_changed', version, crisisPanel: { ...SNAPSHOT.crisisPanel, expanded } });
type Loaded = Result<RoomSnapshot, WorkflowErrorCode>;
/** A store over SNAPSHOT whose resync stub records calls and answers `fresh` (or never answers when fresh is null). */
function make(fresh: RoomSnapshot | Loaded | null = null) {
	const calls: number[] = [];
	const store = createSnapshotStore(SNAPSHOT, () => {
		calls.push(calls.length + 1);
		if (fresh === null) return new Promise<Loaded>(() => undefined);
		return Promise.resolve('ok' in fresh ? fresh : { ok: true as const, value: fresh });
	});
	return { store, calls };
}

describe('client snapshot store', () => {
// STEP 1: One commit (D5): Given entries_committed, beat_changed, crisis_changed and meeting_finished all at version v + 1, When applied in order, Then every one changes the snapshot and the version is v + 1.
	it('STEP 1: every event of one commit applies', () => {
		const { store } = make();
		const events: RoomEvent[] = [committed(V + 1, entry(3)), beatChanged(V + 1, SHARE_BEAT), panel(V + 1, true), { type: 'meeting_finished', version: V + 1, summaryText: 'You were here.' }];
		for (const event of events) {
			const before = store.current();
			store.apply(event);
			expect(store.current()).not.toEqual(before);
		}
		const snap = store.current();
		expect([snap.version, snap.entries.length, snap.activeBeat?.id, snap.crisisPanel.expanded, snap.summaryText, snap.composer]).toEqual([V + 1, 3, SHARE_BEAT.id, true, 'You were here.', 'reflection']);
	});
// STEP 2: Duplicates: Given the same (type, version) event twice, Then the second is skipped; given an event below the current version, Then it is skipped.
	it('STEP 2: a repeated pair and an older version are skipped', () => {
		const { store, calls } = make();
		store.apply(committed(V + 1, entry(3)));
		store.apply(committed(V + 1, entry(4)));
		store.apply(committed(V - 1, entry(5)));
		expect(store.current().entries.map((e) => e.sequence)).toEqual([1, 2, 3]);
		expect(calls).toEqual([]);
	});
// STEP 3: Gap: Given an event at version v + 2, Then resync is called once and nothing is applied.
	it('STEP 3: a version gap resyncs once and applies nothing', () => {
		const { store, calls } = make();
		store.apply(committed(V + 2, entry(3)));
		store.apply(beatChanged(V + 2, SHARE_BEAT));
		expect(calls).toEqual([1]);
		expect(store.current()).toBe(SNAPSHOT);
	});
// STEP 4: entry_updated: Given an entry_updated for a known entry id, Then that entry is replaced in place; for an unknown id, Then resync is called.
	it('STEP 4: entry_updated replaces a known entry in place and resyncs on an unknown one', () => {
		const { store, calls } = make();
		const updated = { ...entry(1), canExpand: false };
		store.apply({ type: 'entry_updated', version: V + 1, entry: updated });
		expect(store.current().entries).toEqual([updated, entry(2)]);
		expect(calls).toEqual([]);
		store.apply({ type: 'entry_updated', version: V + 2, entry: entry(9) });
		expect(calls).toEqual([1]);
		expect(store.current().entries).toEqual([updated, entry(2)]);
	});
// STEP 5: beat_changed: Given a crisis_choice beat with crisisChoice, Then composer and crisisChoice are replaced together and speakingSlug is null; given a character_share beat, Then speakingSlug is its slug.
	it('STEP 5: beat_changed replaces composer and choice together and derives the speaker', () => {
		const { store } = make();
		store.apply(beatChanged(V + 1, CHOICE_BEAT));
		expect([store.current().composer, store.current().crisisChoice, store.current().speakingSlug]).toEqual(['crisis_choice', CHOICE, null]);
		store.apply(beatChanged(V + 2, SHARE_BEAT));
		expect([store.current().composer, store.current().crisisChoice, store.current().speakingSlug]).toEqual(['waiting', null, 'gypsy']);
	});
// STEP 6: Monotonic panel: Given crisis_changed with expanded true and then expanded false, Then the stored panel stays expanded.
	it('STEP 6: the crisis panel never collapses', () => {
		const { store } = make();
		store.apply(panel(V + 1, true));
		store.apply(panel(V + 2, false));
		expect(store.current().crisisPanel.expanded).toBe(true);
		expect(store.current().version).toBe(V + 2);
	});
// STEP 7: workflow_failed: Given a workflow_failed event, Then the snapshot is unchanged and lastFailure holds its code; for STATE_CHANGED resync is called.
	it('STEP 7: workflow_failed only records the failure; STATE_CHANGED resyncs', () => {
		const { store, calls } = make();
		const failures: (string | null)[] = [];
		store.lastFailure.subscribe((code) => { failures.push(code); });
		store.apply({ type: 'workflow_failed', code: 'BEAT_RETRYABLE', retryAfterMs: 3000, beatId: SHARE_BEAT.id });
		expect(store.current()).toBe(SNAPSHOT);
		expect(calls).toEqual([]);
		store.apply({ type: 'workflow_failed', code: 'STATE_CHANGED', retryAfterMs: null, beatId: null });
		expect(failures).toEqual([null, 'BEAT_RETRYABLE', 'STATE_CHANGED']);
		expect(calls).toEqual([1]);
		expect(store.current()).toBe(SNAPSHOT);
	});
// STEP 8: Resync: Given resync returns a snapshot at version w, Then the store holds it, the applied set is cleared, and an event at version w is applied.
	it('STEP 8: a resync installs the fresh snapshot and clears the applied pairs', async () => {
		const fresh: RoomSnapshot = { ...SNAPSHOT, version: V + 1, entries: [entry(1), entry(2), entry(3)] };
		const { store, calls } = make(fresh);
		store.apply(committed(V + 1, entry(3)));
		expect(await store.resync()).toBe(true);
		expect(store.current()).toEqual(fresh);
		const seen: RoomSnapshot[] = [];
		store.subscribe((snap) => { seen.push(snap); });
		store.apply(committed(V + 1, entry(4)));
		expect(store.current().entries.map((e) => e.sequence)).toEqual([1, 2, 3, 4]);
		expect([calls.length, seen.length]).toEqual([1, 2]);
	});
// STEP 9: Older resync (AUDIT Gate 4 P8): Given the store applied version v + 2 and a resync answers a snapshot at v + 1, Then the store keeps v + 2 and resync still reports success.
	it('STEP 9: a resync that answers an older snapshot is ignored', async () => {
		const { store } = make({ ...SNAPSHOT, version: V + 1, entries: [entry(1)] });
		store.apply(committed(V + 1, entry(3)));
		store.apply(beatChanged(V + 2, SHARE_BEAT));
		expect(await store.resync()).toBe(true);
		expect([store.current().version, store.current().entries.length, store.current().activeBeat?.id]).toEqual([V + 2, 3, SHARE_BEAT.id]);
	});
// STEP 10: Failed resync (AUDIT Gate 4 P3): Given the loader answers a failure (404 or 503 as a Result), Then resync resolves false and the snapshot is unchanged.
	it('STEP 10: a failed reload keeps the room as it is', async () => {
		const { store } = make({ ok: false, error: { code: 'MEETING_NOT_FOUND', message: '', retryAfterMs: null } });
		expect(await store.resync()).toBe(false);
		expect(store.current()).toBe(SNAPSHOT);
	});
// STEP 11: Several entry_updated in one commit (AUDIT W1): Given entry_updated events at one version for different entry ids, Then each
//          one applies; a repeat of the same (type, version, entry id) changes nothing.
	it('STEP 11: one commit can update several entries, each once', () => {
		const { store, calls } = make();
		store.apply(panel(V + 1, true));
		store.apply({ type: 'entry_updated', version: V + 1, entry: { ...entry(1), canExpand: false } });
		store.apply({ type: 'entry_updated', version: V + 1, entry: { ...entry(2), canExpand: false } });
		const after = store.current();
		store.apply({ type: 'entry_updated', version: V + 1, entry: { ...entry(2), canExpand: true } });
		expect(store.current()).toBe(after);
		expect([after.version, after.entries.map((e) => e.canExpand), calls.length]).toEqual([V + 1, [false, false], 0]);
	});
});
