// FILE: src/presentation/client/advance-loop.ts
// LAYER: 4 - Presentation
// PURPOSE: Pace the room by requesting each next beat.
// ALLOWED IMPORTS: src/contracts/* (types only); ./intent-client.ts, ./snapshot-store.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: store (snapshot-store), client (intent-client), tuning (ClientTuningConfig from the meeting page load: maxPauseMs, reducedMotionMaxPauseMs, maxRetryAfterMs, defaultRetryAfterMs, maxAutoRetries), matchMedia('(prefers-reduced-motion: reduce)'), document.visibilityState; timers live here only (client side)
// OUTPUTS: start(), stop(); a readable status ('running' | 'waiting_for_person' | 'quiet' | 'stopped_error'); sends only { type: 'advance' } intents, never a user intent
// STATUS: TRANSLATED

// Resolved ambiguity (STEP 3 vs STEP 7): an auto-pass beat is never re-sent blindly. Once sent, its id is remembered and any
// later send for it waits behind a resync, so a lost reply or a retry re-reads the server first; server idempotency covers the rest.
// Resolved ambiguity (STEP 6): a settled reply that leaves the store behind (replayed, or a version above the store's) resyncs before
// the loop goes on, so a replay with no events can never spin on the same beat id.
// Resolved ambiguity (STEPs 7-10): a failed code none of them names (e.g. WRONG_BEAT_KIND) resyncs and counts toward maxAutoRetries,
// so the loop never repeats it without bound. The browser timers and media queries sit behind LoopEnvironment so tests can drive them.

import type { Beat } from '../../contracts/beat';
import type { ClientTuningConfig } from '../../contracts/config';
import type { WorkflowErrorCode } from '../../contracts/errors';
import type { BeatId } from '../../contracts/ids';
import type { RoomSnapshot } from '../../contracts/snapshot';
import type { IntentReply, IntentSender } from './intent-client';
import type { SnapshotStore } from './snapshot-store';

export type LoopStatus = 'running' | 'waiting_for_person' | 'quiet' | 'stopped_error';

export interface LoopEnvironment {
	prefersReducedMotion(): boolean;
	isHidden(): boolean;
	onVisibilityChange(listener: () => void): () => void;
	setTimer(run: () => void, ms: number): unknown;
	clearTimer(handle: unknown): void;
}

export interface AdvanceLoop {
	status: { subscribe(run: (status: LoopStatus) => void): () => void };
	start(): void;
	stop(): void;
}

type LoopStore = Pick<SnapshotStore, 'subscribe' | 'current' | 'resync'>;
type LoopTuning = Pick<ClientTuningConfig, 'maxPauseMs' | 'reducedMotionMaxPauseMs' | 'maxRetryAfterMs' | 'defaultRetryAfterMs' | 'maxAutoRetries'>;

const RETRY_CODES: ReadonlySet<WorkflowErrorCode> = new Set(['BEAT_RETRYABLE', 'BEAT_IN_PROGRESS']);
const RESYNC_CODES: ReadonlySet<WorkflowErrorCode> = new Set(['STALE_BEAT', 'STATE_CHANGED']);
const STOP_CODES: ReadonlySet<WorkflowErrorCode> = new Set(['MEETING_NOT_FOUND', 'SERVICE_UNAVAILABLE']);
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** The real browser: matchMedia, document visibility and window timers. Safe to call during SSR (it touches nothing there). */
export function browserLoopEnvironment(): LoopEnvironment {
	const media = typeof matchMedia === 'function' ? matchMedia(REDUCED_MOTION_QUERY) : null;
	const doc = typeof document === 'undefined' ? null : document;
	return {
		prefersReducedMotion: () => media?.matches ?? false,
		isHidden: () => doc?.visibilityState === 'hidden',
		onVisibilityChange: (listener) => {
			doc?.addEventListener('visibilitychange', listener);
			return () => doc?.removeEventListener('visibilitychange', listener);
		},
		setTimer: (run, ms) => setTimeout(run, ms),
		clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
	};
}

/** The person acts next (or the meeting is over). */
function waitsForPerson(snap: RoomSnapshot): boolean {
	const beat: Beat | null = snap.activeBeat;
	if (snap.composer === 'reflection') return true;
	if (beat === null) return false;
	if (beat.kind === 'user_gate') return !beat.autoPass;
	return beat.kind === 'topic_choice' || beat.kind === 'crisis_choice' || beat.kind === 'finished';
}

export function createAdvanceLoop(store: LoopStore, client: IntentSender, tuning: LoopTuning, env: LoopEnvironment = browserLoopEnvironment()): AdvanceLoop {
	let status: LoopStatus = 'running';
	const listeners = new Set<(s: LoopStatus) => void>();
	let active = false;
	let busy = false; // A request or a resync is in flight.
	let hidden = false;
	let timer: unknown = null;
	let timerFor: BeatId | null = null;
	let retries = 0;
	let pausedBeatId: BeatId | null = null; // The beat whose cosmetic pause already ran.
	const autoPassSent = new Set<BeatId>();
	let unsubscribe: (() => void) | null = null;

	const setStatus = (next: LoopStatus): void => {
		if (next === status) return;
		status = next;
		for (const run of listeners) run(next);
	};
	const cancelTimer = (): void => {
		if (timer !== null) env.clearTimer(timer);
		timer = null;
	};
	const wait = (ms: number, beatId: BeatId | null, then: () => void): void => {
		cancelTimer();
		timerFor = beatId;
		timer = env.setTimer(() => {
			timer = null;
			then();
		}, Math.max(0, ms));
	};

// STEP 1: Run one loop at a time; start() is a no-op while running. stop() cancels any pending timer and lets an in-flight request settle without starting another.
//         start() is also how the page restarts a loop that went 'quiet' or 'stopped_error' after the person's own intent settled (client/person-intent.ts), so a crisis_support beat committed by "I need help" is always run. (Changed 2026-12-10, AUDIT Gate 4 P2)
	function start(): void {
		if (active) return;
		active = true;
		retries = 0;
		hidden = env.isHidden();
		setStatus('running');
		const offStore = store.subscribe(() => evaluate()); // Calls evaluate at once, then on every change (STEP 2 restart).
		const offVisibility = env.onVisibilityChange(onVisibility);
		unsubscribe = () => {
			offStore();
			offVisibility();
		};
	}

	function stop(): void {
		active = false;
		cancelTimer();
		unsubscribe?.();
		unsubscribe = null;
	}

// STEP 2: Read the active beat from the store. Wait (status waiting_for_person) when the beat is a user_gate with autoPass false, topic_choice, crisis_choice, or finished: the person acts next, or the meeting is over. Restart when the store's activeBeat id changes.
	function evaluate(): void {
		if (!active || hidden || busy) return;
		const snap = store.current();
		const beat = snap.activeBeat;
		const beatId = beat?.id ?? null;
		if (timer !== null) {
			if (timerFor === beatId) return; // Still pausing for this beat.
			cancelTimer(); // The active beat changed under the timer.
		}
		if (waitsForPerson(snap)) {
			setStatus('waiting_for_person');
			return;
		}
		setStatus('running');
		if (beat === null) {
			send(null);
			return;
		}
// STEP 3: For a user_gate with autoPass true, send advance once for that beat id. Remember the id so the same auto-pass beat is never sent twice; a lost reply resyncs instead of resending blindly.
		if (beat.kind === 'user_gate') {
			if (autoPassSent.has(beat.id)) {
				void resyncThenEvaluate(); // Never resend blindly: re-read the server first (the resync clears the memory).
				return;
			}
			autoPassSent.add(beat.id);
			send(beat.id);
			return;
		}
// STEP 4: For every other beat, wait min(beat.pauseAfterMs, tuning.maxPauseMs), or min(beat.pauseAfterMs, tuning.reducedMotionMaxPauseMs) when the browser prefers reduced motion. The pause is cosmetic; the server never sleeps. Skip the wait for a beat already rendered before a resync.
		if (pausedBeatId === beat.id) {
			send(beat.id); // Already rendered and paused for before a resync or a retry.
			return;
		}
		const cap = env.prefersReducedMotion() ? tuning.reducedMotionMaxPauseMs : tuning.maxPauseMs;
		wait(Math.min(beat.pauseAfterMs, cap), beat.id, () => {
			pausedBeatId = beat.id;
			evaluate();
		});
	}

// STEP 5: Send { type: 'advance', expectedBeatId: beat.id } (null only when activeBeat is null). Never send a second advance for the same beat id while one is in flight.
	function send(expectedBeatId: BeatId | null): void {
		busy = true;
		client
			.send({ type: 'advance', expectedBeatId })
			.catch((): IntentReply => ({ status: 'transport_error' }))
			.then((reply) => {
				busy = false;
				if (active) void onReply(reply, expectedBeatId);
			});
	}

	async function onReply(reply: IntentReply, sentFor: BeatId | null): Promise<void> {
		switch (reply.status) {
			case 'settled':
				return onSettled(reply.version, reply.replayed, sentFor);
			case 'failed':
				return onFailed(reply.code, reply.retryAfterMs, sentFor);
			case 'rejected':
				return halt('stopped_error'); // STEP 9
			case 'transport_error':
				if (countRetry()) await resyncThenEvaluate(); // STEP 10
		}
	}

// STEP 6: Reply 'settled': reset the retry counter and go back to STEP 2 (the store already applied the events).
	async function onSettled(version: number, replayed: boolean, sentFor: BeatId | null): Promise<void> {
		const snap = store.current();
		const behind = replayed || version > snap.version || (snap.activeBeat?.id ?? null) === sentFor;
		if (!behind) {
			retries = 0;
			evaluate();
			return;
		}
		await resyncThenEvaluate(() => {
			const stuck = (store.current().activeBeat?.id ?? null) === sentFor;
			if (!stuck) retries = 0;
			return !stuck || countRetry();
		});
	}

// STEP 7: Reply 'failed' with BEAT_RETRYABLE or BEAT_IN_PROGRESS: wait min(retryAfterMs ?? tuning.defaultRetryAfterMs, tuning.maxRetryAfterMs), then retry the same beat id. Count consecutive retries; past tuning.maxAutoRetries set status 'quiet' (the page shows a calm "the room is quiet for a moment" line with a Continue button that calls start()).
	function onFailed(code: WorkflowErrorCode, retryAfterMs: number | null, sentFor: BeatId | null): Promise<void> | void {
		if (RETRY_CODES.has(code)) {
			if (!countRetry()) return;
			const ms = Math.min(retryAfterMs ?? tuning.defaultRetryAfterMs, tuning.maxRetryAfterMs);
			wait(ms, sentFor, () => evaluate());
			return;
		}
// STEP 8: Reply 'failed' with STALE_BEAT or STATE_CHANGED: call store.resync(), then continue from the fresh active beat.
		if (RESYNC_CODES.has(code)) return resyncThenEvaluate();
// STEP 9: Reply 'failed' with MEETING_NOT_FOUND, SERVICE_UNAVAILABLE or MEETING_FINISHED, or reply 'rejected' (a 400, 403, 413 or 415 the client cannot fix by retrying): stop with status 'stopped_error'. The page shows a plain message with a link home. Never loop on these.
//         MEETING_FINISHED no longer stops the loop: the meeting ended (another tab, or a Stay), so the loop resyncs once, counted toward maxAutoRetries, and the fresh snapshot shows the reflection (composer 'reflection' waits for the person) instead of "can't go on". (Changed 2026-12-10, AUDIT Gate 4 P9)
		if (STOP_CODES.has(code)) return halt('stopped_error');
		if (code === 'MEETING_FINISHED') return countRetry() ? resyncThenEvaluate() : undefined;
		if (countRetry()) return resyncThenEvaluate(); // Any other code: re-read, bounded by maxAutoRetries.
	}

	function halt(next: LoopStatus): void {
		stop();
		setStatus(next);
	}

	/** One more consecutive retry; past the cap the room goes quiet and the loop stops (false). */
	function countRetry(): boolean {
		retries += 1;
		if (retries <= tuning.maxAutoRetries) return true;
		halt('quiet');
		return false;
	}

// STEP 10: Reply 'transport_error': resync, then continue; it counts toward the same maxAutoRetries cap as STEP 7.
	/** Resync, then go on from the fresh active beat; a failed reload waits the default retry time (and counts as a retry). */
	async function resyncThenEvaluate(proceed: () => boolean = () => true): Promise<void> {
		busy = true;
		const ok = await store.resync().catch(() => false);
		busy = false;
		autoPassSent.clear();
		if (!active) return;
		if (ok) {
			if (proceed()) evaluate();
			return;
		}
		if (!countRetry()) return;
		const beatId = store.current().activeBeat?.id ?? null;
		wait(Math.min(tuning.defaultRetryAfterMs, tuning.maxRetryAfterMs), beatId, () => evaluate());
	}

// STEP 11: Pause while document.visibilityState is 'hidden'; on return, resync, then continue.
	function onVisibility(): void {
		if (env.isHidden()) {
			hidden = true;
			cancelTimer();
			return;
		}
		if (!hidden) return;
		hidden = false;
		if (active && !busy) void resyncThenEvaluate();
	}

	return {
		status: {
			subscribe(run) {
				run(status);
				listeners.add(run);
				return () => {
					listeners.delete(run);
				};
			}
		},
		start,
		stop
	};
}
