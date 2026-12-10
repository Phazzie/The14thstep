// FILE: src/infrastructure/real/system-clock.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Read the server's wall clock as the app's only real source of time.
// IMPLEMENTS: ClockSeam (src/contracts/seams/clock.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), global Date.now
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package
// INPUTS: none
// OUTPUTS: a ClockSeam object
// STATUS: AUDITED
// PARITY: tests/parity/small-seams.parity.test.ts.

// SIGNATURE: now(): Result<EpochMs, ClockErrorCode>
// STEP 1: Read Date.now(). This file is the only place in the app allowed to call it.
// STEP 2: If the value is not a finite integer > 0, return CLOCK_UNAVAILABLE.
// STEP 3: Monotonic guard: if the value is below the last value returned by this instance (wall clock stepped back), return the last value.
// STEP 4: Remember and return ok(value).
