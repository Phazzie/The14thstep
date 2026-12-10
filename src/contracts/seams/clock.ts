// FILE: src/contracts/seams/clock.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the only source of current time, so every workflow is reproducible in tests.
// ALLOWED IMPORTS: ../ids.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: ClockSeam
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/fixed-clock.ts, src/infrastructure/real/system-clock.ts

import type { EpochMs } from '../ids';
import type { Result } from '../result';
import type { ClockErrorCode } from '../errors';

export interface ClockSeam {
	/** Current time. Monotonic non-decreasing within one process. */
	now(): Result<EpochMs, ClockErrorCode>;
}
