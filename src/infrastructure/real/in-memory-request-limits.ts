// FILE: src/infrastructure/real/in-memory-request-limits.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Refuse a viewer's or an address's requests once its recent count, kept in this process's memory, reaches the limit.
// IMPLEMENTS: RequestLimits (src/contracts/seams/request-limits.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package
// INPUTS: RequestLimitsConfig (the four rules and maxTrackedKeys), a ClockSeam (wiring passes the system clock; tests a fixed clock)
// OUTPUTS: a RequestLimits object
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R6-1). Counters live in one process. Several app processes behind a load balancer would each count on
//       their own, so the real limits would be that many times higher; a shared store is BLUEPRINT 7.3 #12.

import type { ViewerId } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { LimiterErrorCode } from '../../contracts/errors';
import type { RequestLimitRule, RequestLimitsConfig } from '../../contracts/config';
import type { ClockSeam } from '../../contracts/seams/clock';
import type { LimitDecision, RequestLimits } from '../../contracts/seams/request-limits';

/** One fixed window: when it started and how many requests it has let through. */
interface Counter {
	windowStart: number;
	count: number;
	windowMs: number;
}

const ALLOWED: LimitDecision = { allowed: true };
const START = 'start';
const INTENT = 'intent';
const VIEWER = 'v';
const ADDRESS = 'a';
const SEPARATOR = '|';

export class InMemoryRequestLimits implements RequestLimits {
	private readonly counters = new Map<string, Counter>();

// STEP 1: Keep the config and the clock. Counters start empty; nothing is read from disk or the network.
	constructor(
		private readonly config: RequestLimitsConfig,
		private readonly clock: ClockSeam
	) {}

// SIGNATURE: allowMeetingStart(viewerId, address): Result<LimitDecision, LimiterErrorCode>
// STEP 2: A meeting start checks two keys, start|v|{viewerId} against meetingStartsPerViewer and start|a|{address} against meetingStartsPerAddress.
	allowMeetingStart(viewerId: ViewerId, address: string): Result<LimitDecision, LimiterErrorCode> {
		return this.take([
			[key(START, VIEWER, viewerId), this.config.meetingStartsPerViewer],
			[key(START, ADDRESS, address), this.config.meetingStartsPerAddress]
		]);
	}

// SIGNATURE: allowIntent(viewerId, address): Result<LimitDecision, LimiterErrorCode>
// STEP 3: An intent checks intent|v|{viewerId} against intentsPerViewer and intent|a|{address} against intentsPerAddress.
	allowIntent(viewerId: ViewerId, address: string): Result<LimitDecision, LimiterErrorCode> {
		return this.take([
			[key(INTENT, VIEWER, viewerId), this.config.intentsPerViewer],
			[key(INTENT, ADDRESS, address), this.config.intentsPerAddress]
		]);
	}

	/** STEPs 4-7 for a set of keys that must all have room. */
	private take(checks: readonly (readonly [string, RequestLimitRule])[]): Result<LimitDecision, LimiterErrorCode> {
// STEP 4: Read now from the clock. CLOCK_UNAVAILABLE -> LIMITER_UNAVAILABLE (the caller then lets the request through).
		const now = this.clock.now();
		if (!now.ok) return { ok: false, error: { code: 'LIMITER_UNAVAILABLE', message: 'clock unavailable', retryAfterMs: null } };
// STEP 5: For each key, start a fresh window when there is no counter or its window has ended (now >= windowStart + windowMs).
// STEP 6: Refuse when any key's count already equals its max: retryAfterMs = the longest time until a refusing window ends. A refused
//         request adds to no counter, so retrying after the wait always works. Otherwise add one to every key and allow.
		let waitMs = 0;
		const current = checks.map(([name, rule]) => {
			const found = this.counters.get(name);
			const live = found !== undefined && now.value < found.windowStart + found.windowMs ? found : { windowStart: now.value, count: 0, windowMs: rule.windowMs };
			if (live.count >= rule.max) waitMs = Math.max(waitMs, live.windowStart + live.windowMs - now.value);
			return [name, live] as const;
		});
		if (waitMs > 0) return { ok: true, value: { allowed: false, retryAfterMs: waitMs } };
		for (const [name, live] of current) {
			this.counters.delete(name); // Re-insert so Map order stays "least recently used first" for STEP 7.
			this.counters.set(name, { ...live, count: live.count + 1 });
		}
// STEP 7: Memory cap: while more than maxTrackedKeys counters are held, drop every counter whose window has ended; if still over, drop
//         the least recently used. A dropped counter only forgets old requests, so the cap can loosen a limit but never refuses anyone.
		if (this.counters.size > this.config.maxTrackedKeys) this.trim(now.value);
		return { ok: true, value: ALLOWED };
	}

	private trim(now: number): void {
		for (const [name, counter] of this.counters) {
			if (now >= counter.windowStart + counter.windowMs) this.counters.delete(name);
		}
		for (const name of this.counters.keys()) {
			if (this.counters.size <= this.config.maxTrackedKeys) break;
			this.counters.delete(name);
		}
	}
}

function key(kind: string, who: string, id: string): string {
	return kind + SEPARATOR + who + SEPARATOR + id;
}
