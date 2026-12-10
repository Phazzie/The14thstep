// FILE: src/infrastructure/fakes/fixed-clock.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Give tests a clock that only moves when the test moves it.
// IMPLEMENTS: ClockSeam (src/contracts/seams/clock.ts); FakeClockControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { startAt: EpochMs; unavailable?: boolean } — startAt integer > 0 (test-wiring passes a fixed epoch from its
//         scenario); unavailable true makes every now() return CLOCK_UNAVAILABLE (set once at construction, for the clock-failure tests)
// OUTPUTS: a ClockSeam object; controls exactly as FakeClockControls: advanceBy(ms)
// STATUS: TRANSLATED
// PARITY: tests/parity/small-seams.parity.test.ts checks both clocks return positive integers that never go backwards.

import type { EpochMs } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { ClockErrorCode } from '../../contracts/errors';
import type { ClockSeam } from '../../contracts/seams/clock';
import type { FakeClockControls } from '../../contracts/test-controls';

export interface FixedClockOptions {
	startAt: EpochMs;
	unavailable?: boolean;
}

export class FixedClock implements ClockSeam, FakeClockControls {
	private current: EpochMs;
	private readonly unavailable: boolean;

	constructor(options: FixedClockOptions) {
		this.current = options.startAt;
		this.unavailable = options.unavailable === true;
	}

// SIGNATURE: now(): Result<EpochMs, ClockErrorCode>
	now(): Result<EpochMs, ClockErrorCode> {
// STEP 1: If unavailable, return CLOCK_UNAVAILABLE (retryAfterMs null).
		if (this.unavailable) {
			return { ok: false, error: { code: 'CLOCK_UNAVAILABLE', message: 'fake clock built unavailable', retryAfterMs: null } };
		}
		// Extra guard: EpochMs is always a positive integer, so a bad startAt fails loudly instead of leaking into records.
		if (!Number.isSafeInteger(this.current) || this.current <= 0) {
			return { ok: false, error: { code: 'CLOCK_UNAVAILABLE', message: 'fixture startAt is not a positive integer', retryAfterMs: null } };
		}
// STEP 2: Return ok(current) without changing it. Repeated calls return the same value until advanceBy.
		return { ok: true, value: this.current };
	}

// SIGNATURE: advanceBy(ms: number): void   (FakeClockControls)
	advanceBy(ms: number): void {
// STEP 1: If ms is negative or not an integer, change nothing (time must never go backwards).
		if (!Number.isSafeInteger(ms) || ms < 0) {
			return;
		}
// STEP 2: Otherwise current += ms.
		this.current += ms;
	}
}
