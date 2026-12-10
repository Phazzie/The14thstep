// FILE: src/infrastructure/fakes/fixture-ai.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Answer model requests from recorded fixture cases so the whole meeting runs offline.
// IMPLEMENTS: AiSeam (src/contracts/seams/ai.ts); FixtureAiControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package (no fetch, no fs)
// INPUTS: constructor options { cases: Readonly<Record<FixtureScenarioName, readonly Result<GeneratedText | QualityScore | readonly DraftNote[], AiErrorCode>[]>> }.
//         test-wiring loads every case from fixtures/*.fixture.md (each case heading names its FixtureScenarioName); each case holds 1..n results.
//         The case shape is local to this file and never exported to core layers.
// OUTPUTS: an AiSeam object; controls exactly as FixtureAiControls: useScenario(purpose, scenario), failNext(purpose, code, retryAfterMs), callCount(purpose)
// STATUS: AUDITED
// PARITY: tests/parity/ai.parity.test.ts feeds the captured raw bodies through xai-response-parser.ts and asserts this fake returns
//         the same contract result for the same FixtureScenarioName, so the fake never answers something the real adapter could not.
// RULES (same as xai-ai.ts): never return '...' or placeholder text as success; never invent fallback text; purpose mismatch is AI_MALFORMED.
// SCENARIO FAMILIES: 'generate.*' serves purposes character_share, close_summary and expansion; 'score.*' serves quality_score;
//                    'extract.*' serves memory_extraction. Default per purpose = that family's '.happy' case.
// STATE (private): activeScenario Map<PromptPurpose, FixtureScenarioName>; pendingFailure Map<PromptPurpose, Failure<AiErrorCode>>;
//                  calls Map<PromptPurpose, number>; served Map<FixtureScenarioName, number> (results handed out per case).

// SIGNATURE: useScenario(purpose: PromptPurpose, scenario: FixtureScenarioName): void   (FixtureAiControls)
// STEP 1: Set activeScenario[purpose] = scenario for every later call with that purpose, even when the family does not fit the purpose;
//         a misfit is reported at call time (STEP 4 of each method), so the test fails visibly instead of silently.

// SIGNATURE: failNext(purpose: PromptPurpose, code: AiErrorCode, retryAfterMs: number | null): void   (FixtureAiControls)
// STEP 1: Set pendingFailure[purpose] = { code, message: 'injected', retryAfterMs }. It is used by the next call for that purpose only.
//         Any AiErrorCode is allowed, including AI_BAD_REQUEST and AI_AUTH_FAILED.

// SIGNATURE: callCount(purpose: PromptPurpose): number   (FixtureAiControls)
// STEP 1: Return calls[purpose] or 0. Every call received for that purpose counts, failed and misused calls included.

// SIGNATURE: generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>>
// STEP 1: calls[request.purpose] += 1.
// STEP 2: If request.purpose is not 'character_share' | 'close_summary' | 'expansion', return AI_MALFORMED (the real adapter refuses the same misuse).
// STEP 3: If pendingFailure has this purpose, remove it and return it.
// STEP 4: Read the scenario (activeScenario or the default). If it is not a 'generate.*' case, return AI_MALFORMED with message
//         'fixture scenario does not fit purpose'. If cases lacks it, return AI_UNAVAILABLE with retryAfterMs null and message
//         'fixture case missing' (null = never retried, so a test gap fails fast instead of looping).
// STEP 5: Take result number served[scenario] mod length, then served[scenario] += 1.
// STEP 6: Validate a success the same way xai-response-parser does: trim; '' or dots-only = AI_EMPTY. Return ok { text } or the case's error unchanged.

// SIGNATURE: scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>>
// STEP 1: calls[request.purpose] += 1.
// STEP 2: purpose must be 'quality_score', or return AI_MALFORMED.
// STEP 3: Consume a pending failure for the purpose, as in generateText.
// STEP 4: Read the scenario; it must be a 'score.*' case, else AI_MALFORMED; a missing case = AI_UNAVAILABLE, as in generateText.
// STEP 5: Take the next result of the case, as in generateText.
// STEP 6: Validate a success like the parser: authenticity and voiceConsistency integers 0..10, therapySpeakDetected boolean; otherwise AI_MALFORMED.

// SIGNATURE: extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>>
// STEP 1: calls[request.purpose] += 1.
// STEP 2: purpose must be 'memory_extraction', or return AI_MALFORMED.
// STEP 3: Consume a pending failure for the purpose.
// STEP 4: Read the scenario; it must be an 'extract.*' case, else AI_MALFORMED; a missing case = AI_UNAVAILABLE.
// STEP 5: Take the next result of the case.
// STEP 6: Validate each draft like the parser (kind theme|callback, aboutSlug string|null, text non-empty after trim). Drop nothing silently:
//         one invalid draft makes the whole result AI_MALFORMED. [] is a valid success.
// STEP 7: Return deep copies.
