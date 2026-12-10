// FILE: tests/parity/small-seams.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove each small seam fake matches the shape of its real adapter.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: an identity test secret (real side, defined in the test)
// OUTPUTS: pass/fail per case
// STATUS: AUDITED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.

// STEP 1: Clock: Given both clocks, Then now returns an integer EpochMs > 0; the fixed clock moves only through advanceBy. Given the fake built with unavailable true, Then CLOCK_UNAVAILABLE.
// STEP 2: Random: Given both, Then newId is a lowercase UUID v4 and newSeed is 64 lowercase hex; real values never repeat across 10,000 draws. Given the fake built with unavailable true, Then ENTROPY_UNAVAILABLE.
// STEP 3: Identity: Given issueCredential then resolveViewer with that credential, Then the same viewerId on both sides.
// STEP 4: Identity: Given a tampered credential, Then CREDENTIAL_INVALID; given null, Then NO_CREDENTIAL.
// STEP 5: Identity: Given an expired signed credential on the real side, Then CREDENTIAL_INVALID; the fake reaches the same result for a credential not in its known map.
// STEP 6: Identity renewal: Given a credential with more than half its lifetime left, Then renewCredential returns null; past half on the real side, Then a new credential for the SAME viewerId; given a tampered credential, Then CREDENTIAL_INVALID and no new viewer. Given the fake built with unavailable true, Then IDENTITY_UNAVAILABLE.
