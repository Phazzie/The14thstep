// FILE: src/wiring/content/flow-tuning.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold every tuning value the app runs with.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: the numeric parts of MeetingFlowConfig (plus newcomerCleanTimes), PauseConfig, QualityGateConfig, LimitsConfig, LeaseConfig, AiCallConfig, SeedHashConfig, ClientTuningConfig, StyleConfig.maxShareChars, PostgresAdapterConfig.defaultRetryAfterMs, and the defaults environment.ts applies to absent optional variables
// STATUS: AUDITED
// NOTE: Slug assignments live in seat-assignments.data.ts. Ranges and cross-checks are enforced by tuning-validator.ts at boot.

// STEP 1: MeetingFlowConfig values (v1):
//   - roundSeatCount 6 (five non-chair core seats + one visitor); visitorSeatCount 1 (must equal roundSeatCount - 5; BLUEPRINT 7.3)
//   - newcomerCleanTimes ['first_meeting', 'under_week', 'not_clean_now']
//   - chanceScale 100; greetCharacterChancePer100 50; crosstalkChancePer100 40; actionLineChancePer100 30
//   - meaningfulShareMinChars 24; hardQuestionMinMeaningfulShares 2
// STEP 2: PauseConfig (OPEN decision 5; provisional):
//   - afterBeatMs for all nine BeatKinds (character_share, room_line, character_action, user_gate, topic_choice, crisis_support, crisis_choice, close_meeting, finished); gates and finished are 0
//   - afterRoomLineMs overrides, e.g. moment_of_silence 3000
// STEP 3: QualityGateConfig:
//   - minAuthenticity 6; minVoiceConsistency 6 (LOCKED)
//   - maxCandidatesPerBeat 2; rejectWhenModelFlagsTherapySpeak true; scoreMin 0; scoreMax 10
// STEP 4: LimitsConfig:
//   - maxNameChars 40; maxMindChars 1000; maxShareInputChars 2000
//   - contextEntryCount, maxNotesPerViewer, maxNotesInPrompt, maxNoteChars, verbatimRunWords (>= 2), maxNotesPerMeeting: provisional values set at Gate 3 within config.ts ranges
// STEP 5: LeaseConfig:
//   - leaseMs 100000 (BLUEPRINT 7.3 item 9); aiCallsPerCandidate 2 (generate + score); leaseMarginMs 10000; so 2 x 2 x 20000 + 10000 = 90000 < leaseMs
//   - inProgressRetryAfterMs (provisional); maxCommitRetries 1
// STEP 6: AiCallConfig.perPurpose: maxOutputTokens and temperature for character_share, quality_score, close_summary, memory_extraction, expansion.
// STEP 7: SeedHashConfig: offsetBasis 2166136261; prime 16777619 (FNV-1a 32-bit).
// STEP 8: StyleConfig.maxShareChars (provisional at Gate 3).
// STEP 9: ClientTuningConfig: maxPauseMs, maxRetryAfterMs, maxIntentBodyBytes (> 4 x maxShareInputChars), maxAutoRetries (provisional); reducedMotionMaxPauseMs 300; defaultRetryAfterMs 2000.
// STEP 10: Adapter values: PostgresAdapterConfig.defaultRetryAfterMs 1000 (never 0). Optional-env defaults read by environment.ts: xaiTimeoutMs 20000, xaiDefaultRetryAfterMs 5000, dbStatementTimeoutMs 5000, identityCookieName 'fourteenth_viewer', identityMaxAgeSeconds 31536000 (one year).
// STEP 11: Every number here carries a unit comment at Gate 3; nothing in domain or application repeats any of them.
