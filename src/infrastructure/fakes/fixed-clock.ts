// FILE: src/infrastructure/fakes/fixed-clock.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Give tests a clock that only moves when the test moves it.
// IMPLEMENTS: ClockSeam (src/contracts/seams/clock.ts); FakeClockControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { startAt: EpochMs; unavailable?: boolean } — startAt integer > 0 (test-wiring passes a fixed epoch from its
//         scenario); unavailable true makes every now() return CLOCK_UNAVAILABLE (set once at construction, for the clock-failure tests)
// OUTPUTS: a ClockSeam object; controls exactly as FakeClockControls: advanceBy(ms)
// STATUS: AUDITED
// PARITY: tests/parity/small-seams.parity.test.ts checks both clocks return positive integers that never go backwards.

// SIGNATURE: now(): Result<EpochMs, ClockErrorCode>
// STEP 1: If unavailable, return CLOCK_UNAVAILABLE (retryAfterMs null).
// STEP 2: Return ok(current) without changing it. Repeated calls return the same value until advanceBy.

// SIGNATURE: advanceBy(ms: number): void   (FakeClockControls)
// STEP 1: If ms is negative or not an integer, change nothing (time must never go backwards).
// STEP 2: Otherwise current += ms.
