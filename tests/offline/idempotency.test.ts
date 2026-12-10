// FILE: tests/offline/idempotency.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove repeated or racing requests never duplicate or lose a beat.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName happy_path, slow_generation, beat_retryable, expansion_added; controls.meetings.failNext, controls.ai.failNext, controls.clock.advanceBy
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Double click: Given an active character beat, When advance with the same expectedBeatId is sent twice in a row, Then one share is stored and the second response has replayed true.
// STEP 2: Second tab: Given two concurrent advances for the same beat, When both run, Then one claims, the other gets BEAT_IN_PROGRESS with retryAfterMs, and exactly one entry exists.
// STEP 3: Lost response: Given a beat completed but the client never saw it, When the client resends advance with the old beat id, Then the stored outcome returns with replayed true and controls.ai.callCount did not change.
// STEP 4: Stale beat: Given the active beat moved on, When advance carries an older expectedBeatId that has no stored outcome, Then STALE_BEAT comes back.
// STEP 5: Expired lease takeover: Given a claim whose holder died, When controls.clock.advanceBy passes leaseMs and another advance arrives, Then it claims, completes once, and the old token's late commit fails CLAIM_LOST and writes nothing.
// STEP 6: Overlapping advance (D8): Given advance A for beat X committed while advance B for X was mid-flight, When B hits VERSION_CONFLICT and reloads, Then B returns replayed true (X's outcome is stored) and never runs the next beat; Given the active beat changed to a beat other than X with no stored outcome for X, Then B returns STALE_BEAT.
// STEP 7: Retry keeps the claim (D9): Given controls.meetings.failNext('commitBeat', 'VERSION_CONFLICT') on a character beat, When the workflow reloads and retries, Then it re-commits with the same claim token and generated text, callCount('character_share') rose by one candidate's worth only, and the commit succeeds within maxCommitRetries. Given the conflict repeats past maxCommitRetries, Then STATE_CHANGED comes back and the claim is released (the next advance claims at once).
// STEP 8: Transient AI failure: Given controls.ai.failNext('character_share', 'AI_TIMEOUT', retryAfterMs), When the beat runs, Then the claim is released, BEAT_RETRYABLE returns with that retryAfterMs, and the next advance claims at once.
// STEP 9: Bad request: Given failNext('character_share', 'AI_BAD_REQUEST', null), When the beat runs, Then SERVICE_UNAVAILABLE returns, the claim is released and nothing is stored (never a skip).
// STEP 10: Fast beats: Given a room line advanced twice, Then the second gets the stored outcome (recordOutcomeWithoutClaim) and one entry exists.
// STEP 11: Expansion: Given expand_share on one entry twice, Then one expansion entry exists under the claim id from beat-id.expansionClaimId(parentEntryId), and the second request returns replayed or EXPANSION_NOT_ALLOWED.
// STEP 12: Introduce twice: Given the introduction already committed, When introduce is sent again with the same expectedBeatId, Then replayed true and no second introduction is stored.
// STEP 13: Share twice: Given a share already committed, When the same share intent (same expectedBeatId) is sent again, Then replayed true and one user_share entry exists (expectedBeatId is the share's idempotency key).
