// FILE: src/infrastructure/real/crypto-random.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Produce random values from the platform's cryptographic source.
// IMPLEMENTS: RandomSeam (src/contracts/seams/random.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./uuid-shape.ts, `node:crypto` (randomUUID, randomBytes)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, Math.random
// INPUTS: none
// OUTPUTS: a RandomSeam object
// STATUS: AUDITED
// PARITY: tests/parity/small-seams.parity.test.ts checks formats match sequence-random.ts.

// SIGNATURE: newId(): Result<string, RandomErrorCode>
// STEP 1: Call randomUUID() in a guarded block; a thrown error → ENTROPY_UNAVAILABLE.
// STEP 2: Lowercase it and confirm it with isLowercaseUuidV4; mismatch → ENTROPY_UNAVAILABLE. Return ok.

// SIGNATURE: newSeed(): Result<MeetingSeed, RandomErrorCode>
// STEP 1: randomBytes(32) in a guarded block; error → ENTROPY_UNAVAILABLE.
// STEP 2: Encode as lowercase hex (64 characters). Return ok.
