// FILE: tests/offline/idempotency.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove repeated or racing requests never duplicate or lose a beat.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName happy_path, slow_generation, beat_retryable, expansion_added; controls.meetings.failNext, controls.ai.failNext, controls.clock.advanceBy
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { Beat } from '../../src/contracts/beat';
import type { UserIntent } from '../../src/contracts/intents';
import type { WorkflowDeps } from '../../src/contracts/workflows';
import { TEST_SHARE_TEXT, TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { expansionClaimId, formatBeatId } from '../../src/domain/beat-id';
import { handleIntent } from '../../src/application/handle-intent';
import { config, driveDeps, fakeDeps, GENERATED, isShareGate, quiet, sendDeps, startDeps, storedDeps, type FakeDeps } from './meeting-driver';

const DEAD_TOKEN = '44444444-4444-4444-8444-444444444444';
type CharBeat = Extract<Beat, { kind: 'character_share' }>;
const code = (result: { ok: boolean; error?: { code: string } }): string | null => (result.ok ? null : (result.error?.code ?? null));
const transcript = async (deps: FakeDeps, id: string) => {
	const loaded = await deps.meetings.loadTranscript(id);
	if (!loaded.ok) throw new Error(loaded.error.code);
	return loaded.value;
};
const ofBeat = async (deps: FakeDeps, id: string, beatId: string) => (await transcript(deps, id)).filter((e) => e.beatId === beatId);
const advance = (beat: { id: string }): UserIntent => ({ type: 'advance', expectedBeatId: beat.id });
/** A fresh meeting driven to the first active beat that satisfies pick. */
async function at(pick: (beat: Beat | null) => boolean, deps: FakeDeps = fakeDeps({})): Promise<{ deps: FakeDeps; id: string; beat: Beat }> {
	const id = await startDeps(deps);
	const beat = (await driveDeps(deps, id, (r) => pick(r.state.activeBeat))).state.activeBeat as Beat;
	return { deps, id, beat };
}
const isCharacter = (beat: Beat | null): boolean => beat?.kind === 'character_share';
/** Wraps a seam so one method waits at a gate; every other method passes straight through. */
function hold<T extends object>(target: T, method: string): { seam: T; reached: Promise<void>; release: () => void } {
	let release = (): void => undefined;
	let arrive = (): void => undefined;
	const gate = new Promise<void>((resolve) => { release = resolve; });
	const reached = new Promise<void>((resolve) => { arrive = resolve; });
	const seam = new Proxy(target, {
		get(t, p) {
			const value: unknown = Reflect.get(t, p, t);
			if (typeof value !== 'function') return value;
			if (p !== method) return value.bind(t);
			return async (...args: unknown[]) => { arrive(); await gate; return value.apply(t, args); };
		}
	});
	return { seam, reached, release };
}
/** Wraps the meeting store so the next `times` commits fail VERSION_CONFLICT without touching state. */
function conflicting(deps: FakeDeps, times: number): WorkflowDeps {
	let left = times;
	const meetings = new Proxy(deps.meetings, {
		get(t, p) {
			const value: unknown = Reflect.get(t, p, t);
			if (typeof value !== 'function') return value;
			if (p !== 'commitBeat') return value.bind(t);
			return async (...args: unknown[]) => (left-- > 0 ? { ok: false, error: { code: 'VERSION_CONFLICT', message: 'forced', retryAfterMs: null } } : value.apply(t, args));
		}
	});
	return { ...deps, meetings };
}

describe('idempotency', () => {
// STEP 1: Double click: Given an active character beat, When advance with the same expectedBeatId is sent twice in a row, Then one share is stored and the second response has replayed true.
	it('STEP 1: a double click stores one share and replays the second', async () => {
		const { deps, id, beat } = await at(isCharacter);
		const first = await sendDeps(deps, id, advance(beat));
		expect(first.ok && first.value.replayed).toBe(false);
		expect(await sendDeps(deps, id, advance(beat))).toEqual({ ok: true, value: { version: storedDeps(deps, id).state.version, replayed: true } });
		expect((await ofBeat(deps, id, beat.id)).map((e) => e.kind)).toEqual(['character_share']);
	});
// STEP 2: Second tab: Given two concurrent advances for the same beat, When both run, Then one claims, the other gets BEAT_IN_PROGRESS with retryAfterMs, and exactly one entry exists.
	it('STEP 2: a second tab gets BEAT_IN_PROGRESS while the first holds the claim', async () => {
		const { deps, id, beat } = await at(isCharacter);
		const slow = hold(deps.ai, 'generateText');
		const firstTab = handleIntent({ ...deps, ai: slow.seam }, TEST_VIEWER_ID, id, advance(beat), quiet, null);
		await slow.reached;
		const secondTab = await sendDeps(deps, id, advance(beat));
		expect(code(secondTab)).toBe('BEAT_IN_PROGRESS');
		expect(secondTab.ok ? 0 : secondTab.error.retryAfterMs).toBeGreaterThan(0);
		slow.release();
		expect((await firstTab).ok).toBe(true);
		expect(await ofBeat(deps, id, beat.id)).toHaveLength(1);
	});
// STEP 3: Lost response: Given a beat completed but the client never saw it, When the client resends advance with the old beat id, Then the stored outcome returns with replayed true and controls.ai.callCount did not change.
	it('STEP 3: a lost response replays the stored outcome without calling the model', async () => {
		const { deps, id, beat } = await at(isCharacter);
		await sendDeps(deps, id, advance(beat));
		await sendDeps(deps, id, advance(storedDeps(deps, id).state.activeBeat as Beat));
		const calls = [deps.ai.callCount('character_share'), deps.ai.callCount('quality_score')];
		expect(await sendDeps(deps, id, advance(beat))).toEqual({ ok: true, value: { version: storedDeps(deps, id).state.version, replayed: true } });
		expect([deps.ai.callCount('character_share'), deps.ai.callCount('quality_score')]).toEqual(calls);
	});
// STEP 4: Stale beat: Given the active beat moved on, When advance carries an older expectedBeatId that has no stored outcome, Then STALE_BEAT comes back.
	it('STEP 4: an older beat id with no stored outcome is STALE_BEAT', async () => {
		const { deps, id } = await at((beat) => (beat?.cursor ?? 0) >= 4);
		const before = storedDeps(deps, id);
		expect(code(await sendDeps(deps, id, { type: 'advance', expectedBeatId: formatBeatId(1, 'character_share', 'gemini') }))).toBe('STALE_BEAT');
		expect(storedDeps(deps, id)).toEqual(before);
	});
// STEP 5: Expired lease takeover: Given a claim whose holder died, When controls.clock.advanceBy passes leaseMs and another advance arrives, Then it claims, completes once, and the old token's late commit fails CLAIM_LOST and writes nothing.
	it('STEP 5: an expired lease is taken over; the dead holder cannot commit', async () => {
		const { deps, id, beat } = await at(isCharacter);
		const key = { meetingId: id, beatId: beat.id };
		const now = deps.clock.now();
		const claimed = await deps.meetings.claimBeat({ ...key, now: now.ok ? now.value : 0, leaseMs: config.core.lease.leaseMs, newToken: DEAD_TOKEN });
		expect(claimed.ok && claimed.value.status).toBe('claimed');
		expect(code(await sendDeps(deps, id, advance(beat)))).toBe('BEAT_IN_PROGRESS');
		deps.clock.advanceBy(config.core.lease.leaseMs + 1);
		expect((await sendDeps(deps, id, advance(beat))).ok).toBe(true);
		const after = storedDeps(deps, id);
		const count = (await transcript(deps, id)).length;
		const late = await deps.meetings.commitBeat({
			meetingId: id, expectedVersion: after.state.version, nextState: { ...after.state, version: after.state.version + 1 }, newEntries: [],
			completeClaim: { key, token: DEAD_TOKEN, outcome: { kind: 'character_skipped', slug: (beat as CharBeat).slug, reason: 'QUALITY_REJECTED' } },
			recordOutcomeWithoutClaim: null, skipOutcomes: []
		});
		expect(code(late)).toBe('CLAIM_LOST');
		expect([storedDeps(deps, id), (await transcript(deps, id)).length]).toEqual([after, count]);
		expect(await ofBeat(deps, id, beat.id)).toHaveLength(1);
	});
// STEP 6: Overlapping advance (D8): Given advance A for beat X committed while advance B for X was mid-flight, When B hits VERSION_CONFLICT and reloads, Then B returns replayed true (X's outcome is stored) and never runs the next beat; Given the active beat changed to a beat other than X with no stored outcome for X, Then B returns STALE_BEAT.
	it('STEP 6: an overlapping advance replays when its beat completed, and is stale when the room moved on', async () => {
		const room = await at((beat) => beat?.kind === 'room_line');
		const held = hold(room.deps.meetings, 'commitBeat');
		const late = handleIntent({ ...room.deps, meetings: held.seam }, TEST_VIEWER_ID, room.id, advance(room.beat), quiet, null);
		await held.reached;
		expect((await sendDeps(room.deps, room.id, advance(room.beat))).ok).toBe(true);
		held.release();
		expect(await late).toEqual({ ok: true, value: { version: storedDeps(room.deps, room.id).state.version, replayed: true } });
		expect(room.deps.telemetry.events().filter((e) => e.name === 'version_conflict')).toHaveLength(1);
		expect(await ofBeat(room.deps, room.id, room.beat.id)).toHaveLength(1);
		const char = await at(isCharacter);
		const heldChar = hold(char.deps.meetings, 'commitBeat');
		const inFlight = handleIntent({ ...char.deps, meetings: heldChar.seam }, TEST_VIEWER_ID, char.id, advance(char.beat), quiet, null);
		await heldChar.reached;
		expect((await sendDeps(char.deps, char.id, { type: 'ask_for_help' })).ok).toBe(true);
		heldChar.release();
		expect(code(await inFlight)).toBe('STALE_BEAT');
		expect(await ofBeat(char.deps, char.id, char.beat.id)).toEqual([]);
	});
// STEP 7: Retry keeps the claim (D9): Given controls.meetings.failNext('commitBeat', 'VERSION_CONFLICT') on a character beat, When the workflow reloads and retries, Then it re-commits with the same claim token and generated text, callCount('character_share') rose by one candidate's worth only, and the commit succeeds within maxCommitRetries. Given the conflict repeats past maxCommitRetries, Then STATE_CHANGED comes back and the claim is released (the next advance claims at once).
	it('STEP 7: a commit conflict retries with the same candidate; past the limit the claim is released', async () => {
		const { deps, id, beat } = await at(isCharacter);
		const calls = deps.ai.callCount('character_share');
		deps.meetings.failNext('commitBeat', 'VERSION_CONFLICT');
		expect(await sendDeps(deps, id, advance(beat))).toMatchObject({ ok: true, value: { replayed: false } });
		expect(deps.ai.callCount('character_share')).toBe(calls + 1);
		expect((await ofBeat(deps, id, beat.id)).map((e) => e.text)).toEqual([GENERATED]);
		const next = await at(isCharacter);
		const result = await handleIntent(conflicting(next.deps, config.core.lease.maxCommitRetries + 1), TEST_VIEWER_ID, next.id, advance(next.beat), quiet, null);
		expect(code(result)).toBe('STATE_CHANGED');
		expect(await ofBeat(next.deps, next.id, next.beat.id)).toEqual([]);
		expect((await sendDeps(next.deps, next.id, advance(next.beat))).ok).toBe(true);
	});
// STEP 8: Transient AI failure: Given controls.ai.failNext('character_share', 'AI_TIMEOUT', retryAfterMs), When the beat runs, Then the claim is released, BEAT_RETRYABLE returns with that retryAfterMs, and the next advance claims at once.
	it('STEP 8: a transient AI failure is retryable and releases the claim', async () => {
		const { deps, id, beat } = await at(isCharacter);
		deps.ai.failNext('character_share', 'AI_TIMEOUT', 7000);
		const result = await sendDeps(deps, id, advance(beat));
		expect(result.ok ? null : [result.error.code, result.error.retryAfterMs]).toEqual(['BEAT_RETRYABLE', 7000]);
		expect(await ofBeat(deps, id, beat.id)).toEqual([]);
		expect((await sendDeps(deps, id, advance(beat))).ok).toBe(true);
		expect(await ofBeat(deps, id, beat.id)).toHaveLength(1);
	});
// STEP 9: Bad request: Given failNext('character_share', 'AI_BAD_REQUEST', null), When the beat runs, Then SERVICE_UNAVAILABLE returns, the claim is released and nothing is stored (never a skip).
	it('STEP 9: a bad request is a service failure, never a skip', async () => {
		const { deps, id, beat } = await at(isCharacter);
		const version = storedDeps(deps, id).state.version;
		deps.ai.failNext('character_share', 'AI_BAD_REQUEST', null);
		expect(code(await sendDeps(deps, id, advance(beat)))).toBe('SERVICE_UNAVAILABLE');
		expect(await deps.meetings.loadOutcome({ meetingId: id, beatId: beat.id })).toEqual({ ok: true, value: null });
		expect([storedDeps(deps, id).state.version, (await ofBeat(deps, id, beat.id)).length]).toEqual([version, 0]);
		expect((await sendDeps(deps, id, advance(beat))).ok).toBe(true);
	});
// STEP 10: Fast beats: Given a room line advanced twice, Then the second gets the stored outcome (recordOutcomeWithoutClaim) and one entry exists.
	it('STEP 10: a fast beat advanced twice replays its stored outcome', async () => {
		const { deps, id, beat } = await at((b) => b?.kind === 'room_line');
		await sendDeps(deps, id, advance(beat));
		const second = await sendDeps(deps, id, advance(beat));
		expect(second.ok && second.value.replayed).toBe(true);
		const entries = await ofBeat(deps, id, beat.id);
		expect(entries).toHaveLength(1);
		expect(await deps.meetings.loadOutcome({ meetingId: id, beatId: beat.id })).toEqual({ ok: true, value: { kind: 'entries_added', entryIds: [entries[0]?.id] } });
	});
// STEP 11: Expansion: Given expand_share on one entry twice, Then one expansion entry exists under the claim id from beat-id.expansionClaimId(parentEntryId), and the second request returns replayed or EXPANSION_NOT_ALLOWED.
	it('STEP 11: one expansion per entry under its claim id', async () => {
		const { deps, id } = await at((beat) => (beat?.cursor ?? 0) >= 2);
		const parent = (await transcript(deps, id)).find((e) => e.kind === 'character_share');
		const intent: UserIntent = { type: 'expand_share', entryId: parent?.id as string };
		expect((await sendDeps(deps, id, intent)).ok).toBe(true);
		const second = await sendDeps(deps, id, intent);
		expect(second.ok ? `replayed:${second.value.replayed}` : second.error.code).toMatch(/^(replayed:true|EXPANSION_NOT_ALLOWED)$/);
		const expansions = (await transcript(deps, id)).filter((e) => e.kind === 'expansion');
		expect(expansions.map((e) => [e.beatId, e.parentEntryId])).toEqual([[expansionClaimId(parent?.id as string), parent?.id]]);
	});
// STEP 12: Introduce twice: Given the introduction already committed, When introduce is sent again with the same expectedBeatId, Then replayed true and no second introduction is stored.
	it('STEP 12: a repeated introduction replays', async () => {
		const { deps, id, beat } = await at((b) => b?.kind === 'user_gate');
		const intent: UserIntent = { type: 'introduce', expectedBeatId: beat.id };
		await sendDeps(deps, id, intent);
		expect(await sendDeps(deps, id, intent)).toEqual({ ok: true, value: { version: storedDeps(deps, id).state.version, replayed: true } });
		expect((await transcript(deps, id)).filter((e) => e.kind === 'user_share')).toHaveLength(1);
	});
// STEP 13: Share twice: Given a share already committed, When the same share intent (same expectedBeatId) is sent again, Then replayed true and one user_share entry exists (expectedBeatId is the share's idempotency key).
	it('STEP 13: a repeated share replays', async () => {
		const { deps, id, beat } = await at((b) => isShareGate(b));
		const intent: UserIntent = { type: 'share', expectedBeatId: beat.id, text: TEST_SHARE_TEXT };
		const before = (await transcript(deps, id)).filter((e) => e.kind === 'user_share').length;
		await sendDeps(deps, id, intent);
		expect(await sendDeps(deps, id, intent)).toEqual({ ok: true, value: { version: storedDeps(deps, id).state.version, replayed: true } });
		expect((await transcript(deps, id)).filter((e) => e.kind === 'user_share')).toHaveLength(before + 1);
		expect(await ofBeat(deps, id, beat.id)).toHaveLength(1);
	});
});
