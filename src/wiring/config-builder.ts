// FILE: src/wiring/config-builder.ts
// LAYER: 5 - Composition root
// PURPOSE: Assemble every config slice for boot.
// ALLOWED IMPORTS: src/contracts/boot.ts (AppEnvironment, BuiltConfig), src/contracts/config.ts, src/wiring/content/*.data.ts
// FORBIDDEN IMPORTS: process.env, $env/*; src/infrastructure/*; src/application/*; src/presentation/*
// INPUTS: AppEnvironment (from environment.ts, or test-wiring's fixed test record), every src/wiring/content/*.data.ts export
// OUTPUTS: BuiltConfig (src/contracts/boot.ts): { core, xai, postgres, cookie, clientTuning }, where core holds catalog, flow, pauses, quality, safety, style, crisis, roomCopy, promptCopy, limits, lease, aiCalls, intakeOptions, seedHash
// STATUS: AUDITED

// STEP 1: core.catalog (CharacterCatalog): core = characters.data.ts in seat order (chair first); visitorPool = visitors.data.ts.
// STEP 2: core.flow (MeetingFlowConfig): coreSlugs, chairSlug, readerSlug, goodbyeSlug, hardQuestionSlugs and parallelStoryRules from seat-assignments.data.ts; visitorSeatCount, roundSeatCount, newcomerCleanTimes, chanceScale, the three ...ChancePer100 values, meaningfulShareMinChars and hardQuestionMinMeaningfulShares from flow-tuning.data.ts.
// STEP 3: core.pauses (PauseConfig): afterBeatMs for every BeatKind and the afterRoomLineMs overrides from flow-tuning.data.ts.
// STEP 4: core.quality (QualityGateConfig): minAuthenticity, minVoiceConsistency, maxCandidatesPerBeat, rejectWhenModelFlagsTherapySpeak, scoreMin, scoreMax from flow-tuning.data.ts.
// STEP 5: core.safety (SafetyConfig) from safety-phrases.data.ts; core.style (StyleConfig) from style-rules.data.ts (therapy, lesson, emotion, echo lists, emptyRuleId, overLengthRuleId) plus maxShareChars from flow-tuning.data.ts.
// STEP 6: core.crisis (CrisisScriptConfig) from crisis-script.data.ts, every field including choicePromptText, resumeLabel, stayLabel, stayClosingLines and nameToken.
// STEP 7: core.roomCopy (RoomCopyConfig) from room-copy.data.ts plus topicOptions from topics.data.ts; core.promptCopy (PromptCopyConfig) from prompt-copy.data.ts.
// STEP 8: core.limits, core.lease (leaseMs, inProgressRetryAfterMs, maxCommitRetries, aiCallsPerCandidate, leaseMarginMs), core.aiCalls and core.seedHash from flow-tuning.data.ts; core.intakeOptions from intake-options.data.ts.
// STEP 9: Adapter slices from AppEnvironment:
//   - xai (XaiAdapterConfig): baseUrl = xaiBaseUrl, model = xaiModel, apiKey = xaiApiKey, timeoutMs = xaiTimeoutMs, defaultRetryAfterMs = xaiDefaultRetryAfterMs
//   - postgres (PostgresAdapterConfig): connectionString = databaseUrl, statementTimeoutMs = dbStatementTimeoutMs, defaultRetryAfterMs from flow-tuning.data.ts (v1 1000, never 0)
//   - cookie (CookieIdentityConfig): cookieName = identityCookieName, signingSecret = identitySigningSecret, maxAgeSeconds = identityMaxAgeSeconds, secureCookies = (mode !== 'development')
// STEP 10: clientTuning (ClientTuningConfig) from flow-tuning.data.ts: maxPauseMs, maxRetryAfterMs, maxIntentBodyBytes, maxAutoRetries, reducedMotionMaxPauseMs, defaultRetryAfterMs.
// STEP 11: Deep-freeze every slice so no workflow can mutate shared config at runtime.
// STEP 12: Return the BuiltConfig. Validation is NOT done here: content-validator.ts and tuning-validator.ts run next, called by the boot of app-wiring and test-wiring.
