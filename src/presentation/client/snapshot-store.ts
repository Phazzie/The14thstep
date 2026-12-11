// FILE: src/presentation/client/snapshot-store.ts
// LAYER: 4 - Presentation
// PURPOSE: Keep the browser's copy of the room snapshot current.
// ALLOWED IMPORTS: src/contracts/* (types only); svelte/store
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: initial RoomSnapshot; RoomEvent values from intent-client; loadFresh () => Promise<Result<RoomSnapshot, WorkflowErrorCode>> (client/snapshot-fetch.ts: a GET of the meeting's snapshot endpoint; changed 2026-12-10, AUDIT Gate 4 P3, from SvelteKit invalidate, so a failed reload never swaps the room for the error page)
// OUTPUTS: a readable store of RoomSnapshot; apply(event); resync(); lastFailure (readable: the code of the latest workflow_failed event, or null)
// STATUS: TRANSLATED
// RULE: One commit emits several events that share one version (contracts/snapshot.ts). The store applies every event with version >= its current version and skips only an exact (type, version) pair it already applied (for entry_updated: (type, version, entry id); changed 2026-12-11, AUDIT W1).

// Resolved ambiguity: events that arrive while a resync is in flight are held and replayed against the fresh snapshot
// (STEP 11 "resumes applying events at or above that version"), so a commit published during the reload is not lost.
// resync() resolves true when the reload succeeded (the fresh snapshot replaced the old one, or the old one was already newer),
// false when the reload failed (the old one stays).

import { writable, type Readable } from 'svelte/store';
import type { Beat } from '../../contracts/beat';
import type { CharacterSlug } from '../../contracts/character';
import type { WorkflowErrorCode } from '../../contracts/errors';
import type { Result } from '../../contracts/result';
import type { EntryView, RoomEvent, RoomSnapshot } from '../../contracts/snapshot';

type VersionedEvent = Exclude<RoomEvent, { type: 'workflow_failed' } | { type: 'intent_settled' }>;

export interface SnapshotStore extends Readable<RoomSnapshot> {
	lastFailure: Readable<WorkflowErrorCode | null>;
	current(): RoomSnapshot;
	apply(event: RoomEvent): void;
	resync(): Promise<boolean>;
}

/** The applied-set key: (type, version), plus the entry id for entry_updated, since one commit may re-project several entries (AUDIT W1). */
const pairKey = (event: VersionedEvent): string =>
	event.type === 'entry_updated' ? `${event.type}@${event.version}#${event.entry.id}` : `${event.type}@${event.version}`;

export function createSnapshotStore(initial: RoomSnapshot, loadFresh: () => Promise<Result<RoomSnapshot, WorkflowErrorCode>>): SnapshotStore {

// STEP 1: Start from the server snapshot. current version = snapshot.version; the applied set of (type, version) pairs starts empty.
	const snapshot = writable<RoomSnapshot>(initial);
	const lastFailure = writable<WorkflowErrorCode | null>(null);
	let state: RoomSnapshot = initial;
	let version = initial.version;
	const applied = new Map<string, number>();
	let resyncing: Promise<boolean> | null = null;
	let held: VersionedEvent[] = [];

	const commit = (next: RoomSnapshot): void => {
		state = next;
		snapshot.set(next);
	};
// STEP 2: For an event with a version: drop it when version < current version, or when its (type, version) pair is already in the applied set (a duplicate or a replay).
//         (Changed 2026-12-11, AUDIT W1) An entry_updated event's pair also carries its entry id, because one commit (crisis start or end, meeting finish) can re-project several entries.
	function apply(event: RoomEvent): void {
		if (event.type === 'intent_settled') return; // STEP 10: never the store's business.
		if (event.type === 'workflow_failed') {
			failed(event.code);
			return;
		}
		if (resyncing !== null) {
			held.push(event);
			return;
		}
		if (event.version < version || applied.has(pairKey(event))) return;
// STEP 3: If the event's version is greater than current version + 1, a commit was missed: call resync() and apply nothing until the fresh snapshot arrives.
		if (event.version > version + 1) {
			void resync();
			held.push(event);
			return;
		}
// STEP 4: Otherwise apply it (STEPs 5 to 9), add its (type, version) pair to the applied set, and set current version to the event's version. Forget pairs whose version is below the new current version.
		const next = reduce(state, event);
		if (next === null) {
			void resync(); // STEP 6: an unknown entry id.
			return;
		}
		applied.set(pairKey(event), event.version);
		version = event.version;
		for (const [key, v] of applied) if (v < version) applied.delete(key);
		commit(next);
	}

	/** The snapshot after one versioned event, or null when the event names an entry the store does not hold. */
	function reduce(snap: RoomSnapshot, event: VersionedEvent): RoomSnapshot | null {
		switch (event.type) {
// STEP 5: entries_committed: append entries in sequence order, ignoring any id already present.
			case 'entries_committed':
				return { ...snap, version: event.version, entries: mergeEntries(snap.entries, event.entries) };
// STEP 6: entry_updated: replace the entry with the same id in place (e.g. canExpand turned false after an expansion attempt). An unknown id triggers resync().
			case 'entry_updated': {
				const at = snap.entries.findIndex((e) => e.id === event.entry.id);
				if (at < 0) return null;
				const entries = snap.entries.map((e, i) => (i === at ? event.entry : e));
				return { ...snap, version: event.version, entries };
			}
// STEP 7: beat_changed: replace activeBeat, composer, gatePromptText, topicOptions and crisisChoice; derive speakingSlug from the beat only (the slug of a character_share or character_action beat, else null).
			case 'beat_changed':
				return {
					...snap,
					version: event.version,
					activeBeat: event.beat,
					speakingSlug: speakerOf(event.beat),
					composer: event.composer,
					gatePromptText: event.gatePromptText,
					topicOptions: event.topicOptions,
					crisisChoice: event.crisisChoice
				};
// STEP 8: crisis_changed: replace crisisPanel; never set expanded back to false once true.
			case 'crisis_changed':
				return {
					...snap,
					version: event.version,
					crisisPanel: { ...event.crisisPanel, expanded: snap.crisisPanel.expanded || event.crisisPanel.expanded }
				};
// STEP 9: meeting_finished: set summaryText and composer 'reflection'. activeBeat changes only through beat_changed.
			case 'meeting_finished':
				return { ...snap, version: event.version, summaryText: event.summaryText, composer: 'reflection' };
		}
	}
// STEP 10: intent_settled is handled by intent-client and never reaches the store. workflow_failed (no version) changes nothing in the snapshot; set lastFailure to its code. STATE_CHANGED triggers resync().
	function failed(code: WorkflowErrorCode): void {
		lastFailure.set(code);
		if (code === 'STATE_CHANGED') void resync();
	}
// STEP 11: resync() replaces the whole snapshot with the server's, sets current version to its version, clears the applied set, then resumes applying events at or above that version.
//          A fresh snapshot OLDER than the current version (a reload that raced a newer commit) is ignored: the store keeps what it has and drops its held events. A failed load (a Result failure or a rejection) keeps the current snapshot. (Changed 2026-12-10, AUDIT Gate 4 P8)
	function resync(): Promise<boolean> {
		resyncing ??= loadFresh().then(
			(fresh) => {
				resyncing = null;
				if (!fresh.ok) {
					held = [];
					return false;
				}
				if (fresh.value.version < version) {
					held = []; // Never replayed against a snapshot the server itself has not caught up to, so a gap cannot resync forever.
					return true;
				}
				commit(fresh.value);
				version = fresh.value.version;
				applied.clear();
				replayHeld();
				return true;
			},
			() => {
				resyncing = null;
				held = [];
				return false;
			}
		);
		return resyncing;
	}

	function replayHeld(): void {
		const pending = held.filter((e) => e.version >= version);
		held = [];
		for (const e of pending) apply(e);
	}

	return {
		subscribe: snapshot.subscribe,
		lastFailure: { subscribe: lastFailure.subscribe },
		current: () => state,
		apply,
		resync
	};
}

/** STEP 5: append new entries, skip known ids, keep sequence order. */
function mergeEntries(current: readonly EntryView[], incoming: readonly EntryView[]): readonly EntryView[] {
	const known = new Set(current.map((e) => e.id));
	const added = incoming.filter((e) => !known.has(e.id));
	if (added.length === 0) return current;
	return [...current, ...added].sort((a, b) => a.sequence - b.sequence);
}

/** STEP 7: the speaking seat comes from the beat only. */
function speakerOf(beat: Beat | null): CharacterSlug | null {
	if (beat === null) return null;
	return beat.kind === 'character_share' || beat.kind === 'character_action' ? beat.slug : null;
}
