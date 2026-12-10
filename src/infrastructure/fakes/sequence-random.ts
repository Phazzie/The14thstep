// FILE: src/infrastructure/fakes/sequence-random.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Hand out random values from a known list so every test run is identical.
// IMPLEMENTS: RandomSeam (src/contracts/seams/random.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, Math.random, crypto, every package
// INPUTS: constructor options { ids?: string[]; seeds?: MeetingSeed[]; unavailable?: boolean }. When a list is omitted the fake counts upward
//         (ids '00000000-0000-4000-8000-000000000001', ...0002; seeds '0'.repeat(63)+'1', ...), which are still valid formats.
//         unavailable true makes every call return ENTROPY_UNAVAILABLE (set once at construction; test-controls defines no random control).
// OUTPUTS: a RandomSeam object
// STATUS: AUDITED
// PARITY: tests/parity/small-seams.parity.test.ts checks fake and real ids are lowercase UUID v4 and seeds are 64 lowercase hex.

// SIGNATURE: newId(): Result<string, RandomErrorCode>
// STEP 1: If unavailable, return ENTROPY_UNAVAILABLE.
// STEP 2: Take the next listed id, or the next counted id when the list is used up or omitted.
// STEP 3: Validate the value is a lowercase UUID v4 before returning; a bad listed value is a test-setup error reported as ENTROPY_UNAVAILABLE
//         with message 'fixture id is not a UUID v4'.

// SIGNATURE: newSeed(): Result<MeetingSeed, RandomErrorCode>
// STEP 1: If unavailable, return ENTROPY_UNAVAILABLE.
// STEP 2: Take the next listed seed, or the next counted seed. Validate 64 lowercase hex the same way.
