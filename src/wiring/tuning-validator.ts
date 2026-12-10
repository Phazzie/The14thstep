// FILE: src/wiring/tuning-validator.ts
// LAYER: 5 - Composition root
// PURPOSE: Check every numeric config value in the built config against its contract range.
// ALLOWED IMPORTS: src/contracts/boot.ts (BuiltConfig), src/contracts/config.ts, src/contracts/beat.ts (BeatKind), src/contracts/intake.ts (CleanTimeChoice), src/contracts/prompt.ts (PromptPurpose), src/contracts/errors.ts, src/contracts/result.ts
// FORBIDDEN IMPORTS: process.env, $env/*; src/infrastructure/*; src/application/*; src/presentation/*
// INPUTS: BuiltConfig from config-builder.ts (core.flow numbers, core.pauses, core.quality, core.limits, core.lease, core.aiCalls, core.seedHash, core.style.maxShareChars, xai, postgres, cookie, clientTuning)
// OUTPUTS: Result<void, BootErrorCode>; on failure code CONTENT_INVALID and a message listing every rule id that failed
// STATUS: AUDITED

// STEP 1: Seats (D22): roundSeatCount is an integer >= 1; visitorSeatCount is an integer >= 0 AND equals roundSeatCount - (flow.coreSlugs.length - 1) (v1 6 - 5 = 1); catalog.visitorPool length >= visitorSeatCount.
// STEP 2: Flow: chanceScale integer >= 1; every ...ChancePer100 an integer 0..chanceScale; meaningfulShareMinChars and hardQuestionMinMeaningfulShares integers >= 1; newcomerCleanTimes holds only known CleanTimeChoice values, no duplicates.
// STEP 3: Quality bar: minAuthenticity === 6 and minVoiceConsistency === 6 exactly (owner lock; any other value fails boot until the owner changes BLUEPRINT); scoreMin and scoreMax integers with scoreMin < scoreMax and both locks inside [scoreMin, scoreMax]; maxCandidatesPerBeat integer >= 1.
// STEP 4: Lease budget (D17): leaseMs >= 1000, and leaseMs > quality.maxCandidatesPerBeat * lease.aiCallsPerCandidate * xai.timeoutMs + lease.leaseMarginMs (v1 2 * 2 * 20000 + 10000 = 90000 < 100000). aiCallsPerCandidate integer >= 1; leaseMarginMs, inProgressRetryAfterMs >= 0; maxCommitRetries integer >= 0.
// STEP 5: Pauses: afterBeatMs has a value >= 0 for every BeatKind; every afterRoomLineMs override is >= 0 and keyed by a RoomLineKey.
// STEP 6: Limits: every LimitsConfig value within the range written in config.ts (verbatimRunWords >= 2, maxShareInputChars >= 1, and the rest); style.maxShareChars integer >= 1.
// STEP 7: AI calls: aiCalls.perPurpose has every PromptPurpose, each maxOutputTokens integer >= 1 and temperature 0..2.
// STEP 8: Seed hash: offsetBasis and prime are unsigned 32-bit integers.
// STEP 9: Adapters: xai.timeoutMs >= 1000 and defaultRetryAfterMs >= 0; postgres.statementTimeoutMs >= 100 and defaultRetryAfterMs >= 1 (never 0); cookie.maxAgeSeconds >= 60 and cookieName non-empty.
// STEP 10: Client tuning: maxPauseMs, maxRetryAfterMs, reducedMotionMaxPauseMs >= 0 with reducedMotionMaxPauseMs <= maxPauseMs; defaultRetryAfterMs >= 1 and <= maxRetryAfterMs; maxIntentBodyBytes > limits.maxShareInputChars * 4 (UTF-8 worst case), so a valid share is never refused with 413; maxAutoRetries integer >= 0.
// STEP 11: Collect every failing rule id, then return CONTENT_INVALID with the list, or ok when none failed.
