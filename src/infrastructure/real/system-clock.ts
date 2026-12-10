// FILE: src/infrastructure/real/system-clock.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Read the server's wall clock as the app's only real source of time.
// IMPLEMENTS: ClockSeam (src/contracts/seams/clock.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), global Date.now
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package
// INPUTS: none
// OUTPUTS: a ClockSeam object
// STATUS: TRANSLATED
// PARITY: tests/parity/small-seams.parity.test.ts.

import type { EpochMs } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { ClockErrorCode } from '../../contracts/errors';
import type { ClockSeam } from '../../contracts/seams/clock';

export class SystemClock implements ClockSeam {
	// 0 = nothing returned yet; every value this instance returns is > 0.
	private last: EpochMs = 0;

// SIGNATURE: now(): Result<EpochMs, ClockErrorCode>
	now(): Result<EpochMs, ClockErrorCode> {
// STEP 1: Read Date.now(). This file is the only place in the app allowed to call it.
		const value = Date.now();
// STEP 2: If the value is not a finite integer > 0, return CLOCK_UNAVAILABLE.
		if (!Number.isSafeInteger(value) || value <= 0) {
			return { ok: false, error: { code: 'CLOCK_UNAVAILABLE', message: 'system clock returned a non-positive or non-integer value', retryAfterMs: null } };
		}
// STEP 3: Monotonic guard: if the value is below the last value returned by this instance (wall clock stepped back), return the last value.
		if (value < this.last) {
			return { ok: true, value: this.last };
		}
// STEP 4: Remember and return ok(value).
		this.last = value;
		return { ok: true, value };
	}
}
