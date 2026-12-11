// FILE: tests/offline/advance-loop.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the advance loop paces, retries, resyncs or stops exactly as its STEP comments say.
// ALLOWED IMPORTS: vitest, src/contracts/*, the files under test (src/presentation/client/advance-loop.ts, src/presentation/client/snapshot-store.ts), the IntentReply and IntentSender types (src/presentation/client/intent-client.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: a real snapshot store over a sample snapshot; a scripted sender; a manual timer environment
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P2, P6, P9).

import { describe, expect, it } from 'vitest';
import type { Beat } from '../../src/contracts/beat';
import type { UserIntent } from '../../src/contracts/intents';
import type { RoomEvent, RoomSnapshot } from '../../src/contracts/snapshot';
import { createAdvanceLoop, type LoopEnvironment, type LoopStatus } from '../../src/presentation/client/advance-loop';
import type { IntentReply, IntentSender } from '../../src/presentation/client/intent-client';
import { createSnapshotStore } from '../../src/presentation/client/snapshot-store';

const TUNING = { maxPauseMs: 1200, reducedMotionMaxPauseMs: 300, maxRetryAfterMs: 5000, defaultRetryAfterMs: 2000, maxAutoRetries: 2 };
const SHARE: Beat = { id: '4:character_share:gypsy', cursor: 4, phase: 'round_1', pauseAfterMs: 4000, kind: 'character_share', slug: 'gypsy', interaction: 'respond_to' };
const GATE: Beat = { id: '9:user_gate:share', cursor: 9, phase: 'round_1', pauseAfterMs: 0, kind: 'user_gate', gate: 'share', promptKey: 'what_comes_up', passAllowed: true, autoPass: false };
const SUPPORT: Beat = { id: '9:crisis_support:1', cursor: 9, phase: 'round_1', pauseAfterMs: 0, kind: 'crisis_support', trigger: { source: 'help_request' } };
const BASE: RoomSnapshot = {
	schemaVersion: 1, meetingId: '00000000-0000-4000-8000-000000000001', version: 3, userDisplayName: 'Sam', listeningOnly: false, seats: [], entries: [],
	activeBeat: SHARE, speakingSlug: 'gypsy', composer: 'waiting', gatePromptText: '', topicOptions: [],
	crisisPanel: { expanded: false, title: 'Help', resourceLines: ['Call or text 988'] }, crisisChoice: null, summaryText: null
};
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async (): Promise<void> => {
	for (let i = 0; i < 6; i += 1) await flush();
};

/** Manual timers: nothing fires until the test calls fire(). */
function manualEnv(reduced = false) {
	const timers = new Map<number, { run: () => void; ms: number }>();
	let next = 0;
	const env: LoopEnvironment = {
		prefersReducedMotion: () => reduced,
		isHidden: () => false,
		onVisibilityChange: () => () => undefined,
		setTimer: (run, ms) => {
			next += 1;
			timers.set(next, { run, ms });
			return next;
		},
		clearTimer: (handle) => {
			timers.delete(handle as number);
		}
	};
	const pending = (): number[] => [...timers.values()].map((t) => t.ms);
	const fire = (): void => {
		const all = [...timers.entries()];
		timers.clear();
		for (const [, t] of all) t.run();
	};
	return { env, pending, fire };
}

/** A store, a sender that answers the queued replies in order (applying each reply's events first), and a status log. */
function harness(start: RoomSnapshot, fresh: () => RoomSnapshot = () => start, reduced = false) {
	const resyncs: number[] = [];
	const store = createSnapshotStore(start, async () => {
		resyncs.push(resyncs.length + 1);
		return { ok: true as const, value: fresh() };
	});
	const sent: UserIntent[] = [];
	const queue: { reply: IntentReply; events: RoomEvent[] }[] = [];
	const sender: IntentSender = {
		async send(intent) {
			sent.push(intent);
			const next = queue.shift() ?? { reply: { status: 'transport_error' } as IntentReply, events: [] };
			for (const event of next.events) store.apply(event);
			return next.reply;
		}
	};
	const timers = manualEnv(reduced);
	const loop = createAdvanceLoop(store, sender, TUNING, timers.env);
	const statuses: LoopStatus[] = [];
	loop.status.subscribe((s) => statuses.push(s));
	const answer = (reply: IntentReply, ...events: RoomEvent[]): void => {
		queue.push({ reply, events });
	};
	return { store, sent, loop, statuses, timers, resyncs, answer };
}

const beatChanged = (version: number, beat: Beat | null, composer: RoomSnapshot['composer'] = 'waiting'): RoomEvent => ({
	type: 'beat_changed', version, beat, composer, gatePromptText: '', topicOptions: [], crisisChoice: null
});

describe('advance loop', () => {
// STEP 1: Person's turn: Given the active beat is a user_gate with autoPass false, When the loop starts, Then it sends nothing and its status is waiting_for_person.
	it('STEP 1: waits for the person at a gate', async () => {
		const h = harness({ ...BASE, activeBeat: GATE, composer: 'share' });
		h.loop.start();
		await settle();
		expect([h.sent.length, h.statuses.at(-1)]).toEqual([0, 'waiting_for_person']);
	});
// STEP 2: Pause: Given a character beat with pauseAfterMs above the cap, Then the loop waits maxPauseMs (reducedMotionMaxPauseMs when reduced motion is on), then sends advance for that beat id.
	it('STEP 2: caps the cosmetic pause and then advances that beat', async () => {
		const h = harness(BASE);
		h.loop.start();
		expect(h.timers.pending()).toEqual([TUNING.maxPauseMs]);
		h.answer({ status: 'settled', version: 4, replayed: false }, beatChanged(4, GATE, 'share'));
		h.timers.fire();
		await settle();
		expect(h.sent).toEqual([{ type: 'advance', expectedBeatId: SHARE.id }]);
		expect(h.statuses.at(-1)).toBe('waiting_for_person');
		const reduced = harness(BASE, () => BASE, true);
		reduced.loop.start();
		expect(reduced.timers.pending()).toEqual([TUNING.reducedMotionMaxPauseMs]);
	});
// STEP 3: Retry: Given BEAT_RETRYABLE replies, Then the loop waits min(retryAfterMs, maxRetryAfterMs) and retries the same beat id; past maxAutoRetries it goes quiet.
	it('STEP 3: retries a retryable beat, then goes quiet past the cap', async () => {
		const h = harness({ ...BASE, activeBeat: { ...SHARE, pauseAfterMs: 0 } });
		for (let i = 0; i <= TUNING.maxAutoRetries; i += 1) h.answer({ status: 'failed', code: 'BEAT_RETRYABLE', retryAfterMs: 9000 });
		h.loop.start();
		h.timers.fire(); // the zero pause
		await settle();
		expect(h.timers.pending()).toEqual([TUNING.maxRetryAfterMs]);
		h.timers.fire();
		await settle();
		h.timers.fire();
		await settle();
		expect(h.sent.map((i) => (i.type === 'advance' ? i.expectedBeatId : null))).toEqual([SHARE.id, SHARE.id, SHARE.id]);
		expect(h.statuses.at(-1)).toBe('quiet');
	});
// STEP 4: Resync codes: Given STALE_BEAT, Then the loop resyncs and continues from the fresh beat; given MEETING_FINISHED (P9), Then it resyncs and waits at the reflection instead of stopping with an error.
	it('STEP 4: STALE_BEAT and MEETING_FINISHED resync instead of stopping', async () => {
		const stale = harness({ ...BASE, activeBeat: { ...SHARE, pauseAfterMs: 0 } }, () => ({ ...BASE, version: 5, activeBeat: GATE, composer: 'share' }));
		stale.answer({ status: 'failed', code: 'STALE_BEAT', retryAfterMs: null });
		stale.loop.start();
		stale.timers.fire();
		await settle();
		expect([stale.resyncs.length, stale.store.current().activeBeat?.id, stale.statuses.at(-1)]).toEqual([1, GATE.id, 'waiting_for_person']);
		const ended: RoomSnapshot = { ...BASE, version: 9, activeBeat: { id: 'finished', cursor: 40, phase: 'finished', pauseAfterMs: 0, kind: 'finished' }, composer: 'reflection', summaryText: 'You were here.' };
		const done = harness({ ...BASE, activeBeat: { ...SHARE, pauseAfterMs: 0 } }, () => ended);
		done.answer({ status: 'failed', code: 'MEETING_FINISHED', retryAfterMs: null });
		done.loop.start();
		done.timers.fire();
		await settle();
		expect([done.resyncs.length, done.store.current().composer, done.statuses.includes('stopped_error'), done.statuses.at(-1)]).toEqual([1, 'reflection', false, 'waiting_for_person']);
	});
// STEP 5: Stop and restart (P2): Given a rejected reply, Then the loop stops with stopped_error; When help then commits a crisis_support beat and the page calls start() again, Then the loop runs that beat.
	it('STEP 5: a stopped loop restarted after help runs the crisis support beat', async () => {
		const h = harness({ ...BASE, activeBeat: { ...SHARE, pauseAfterMs: 0 } });
		h.answer({ status: 'rejected', httpStatus: 403 });
		h.loop.start();
		h.timers.fire();
		await settle();
		expect(h.statuses.at(-1)).toBe('stopped_error');
		h.store.apply(beatChanged(4, SUPPORT));
		await settle();
		expect(h.sent).toHaveLength(1); // A stopped loop does nothing on its own.
		h.answer({ status: 'settled', version: 5, replayed: false }, beatChanged(5, GATE, 'share'));
		h.loop.start();
		h.timers.fire();
		await settle();
		expect(h.sent.at(-1)).toEqual({ type: 'advance', expectedBeatId: SUPPORT.id });
		expect(h.statuses.at(-1)).toBe('waiting_for_person');
	});
// STEP 6: Replay: Given a settled reply that was replayed (no events), Then the loop resyncs before it goes on, so it never spins on the same beat id.
	it('STEP 6: a replayed settle resyncs first', async () => {
		const h = harness({ ...BASE, activeBeat: { ...SHARE, pauseAfterMs: 0 } }, () => ({ ...BASE, version: 6, activeBeat: GATE, composer: 'share' }));
		h.answer({ status: 'settled', version: 6, replayed: true });
		h.loop.start();
		h.timers.fire();
		await settle();
		expect([h.resyncs.length, h.sent.length, h.statuses.at(-1)]).toEqual([1, 1, 'waiting_for_person']);
	});
});
