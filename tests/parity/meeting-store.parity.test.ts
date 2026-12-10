// FILE: tests/parity/meeting-store.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the Postgres meeting store behaves exactly like the in-memory store.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: TEST_DATABASE_URL (real side, via the test runner's env), a fresh schema per run; FakeStoreControls (failNext, corruptMeeting, snapshot) on the fake side
// OUTPUTS: pass/fail per case
// STATUS: AUDITED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.

// STEP 1: Given a new record at version 0, When createMeeting runs, Then loadMeeting returns it deeply equal; a second create with the same id is DUPLICATE_ENTRY. This holds for a record created in crisis (status in_crisis, crisis.active true) at version 0 too (D4).
// STEP 2: Given no row, Then loadMeeting is NOT_FOUND; given a meetingId that is not a lowercase UUID v4, Then NOT_FOUND on both sides, never STORAGE_UNAVAILABLE (D35).
// STEP 3: Given a commit with expectedVersion equal to the stored version and nextState.version = expectedVersion + 1, Then the stored version is that value and entries get dense sequences in array order.
// STEP 4: Given nextState.version other than expectedVersion + 1, Then CORRUPT_RECORD and nothing is written.
// STEP 5: Given a stale expectedVersion, Then VERSION_CONFLICT and nothing is written (entries, state and outcome unchanged).
// STEP 6: Given claimBeat on a fresh key, Then claimed with a token and expiresAt = now + leaseMs.
// STEP 7: Given a live claim, Then a second claimBeat is in_progress with retryAfterMs equal to time left.
// STEP 8: Given an expired claim, Then claimBeat grants a new token and the old token's commit is CLAIM_LOST.
// STEP 9: Given a completed claim, Then claimBeat and loadOutcome return the stored outcome.
// STEP 10: Given releaseClaim with a stale token, Then success with no change.
// STEP 11: Given recordOutcomeWithoutClaim, Then loadOutcome returns it and a repeat commit for that key is DUPLICATE_ENTRY.
// STEP 12: Given skipOutcomes with two skip ids (D7), Then both outcomes are stored as condition_skipped in the same transaction, and a later commit naming an already-stored skip id is a no-op, not DUPLICATE_ENTRY.
// STEP 13: Round trip (D16): Given one stored outcome of each of the eight BeatOutcome kinds, one entry of each EntryKind (crisis_script holding '\n'-joined lines, closing_summary), each Speaker kind (character with slug, user, room), crisisFlagged both true and false, and interaction set (character_share, expansion) and null (every other kind), Then load returns each deeply equal on both sides.
// STEP 14: Fail-closed decoding (D36): Given a real row missing or malforming any one MeetingState field (closeReason, intakeSafetyLevel, expansionAttemptedEntryIds, every crisis field, gateOutcomes, pendingHeavyAck, lastActivityAt, each plan element), or an entry row missing crisisFlagged, Then CORRUPT_RECORD; the fake reaches the same result through controls.corruptMeeting(meetingId).
// STEP 15: Given loadEntry for an entry in another meeting, Then NOT_FOUND.
// STEP 16: Given controls.failNext('commitBeat', code) on the fake, Then the next commit returns that code and writes nothing; controls.snapshot(meetingId) shows the unchanged record.
