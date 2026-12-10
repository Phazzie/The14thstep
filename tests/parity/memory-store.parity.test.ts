// FILE: tests/parity/memory-store.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the Postgres memory store behaves exactly like the in-memory store.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: TEST_DATABASE_URL (real side, via the test runner's env)
// OUTPUTS: pass/fail per case
// STATUS: AUDITED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.

// STEP 1: Given saved notes, Then listNotes(ownerId, limit) returns them for that owner only, newest first, at most limit; limit 0 returns [].
// STEP 2: Given saveMeetingNotes twice for one meeting, Then the second is a no-op success returning the stored count (the fake side checks controls.snapshot(viewerId)).
// STEP 3: Given markNotesUsed, Then timesUsed rises and lastUsedAt equals the given time; unknown ids are ignored.
// STEP 4: Given deleteAllNotes, Then the count is returned and the owner has none; other owners keep theirs.
// STEP 5: Given the per-viewer cap, Then both sides drop the same notes.
