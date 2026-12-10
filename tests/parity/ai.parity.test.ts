// FILE: tests/parity/ai.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the xAI adapter maps each provider response to the same result as the fixture AI.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: XAI_API_KEY, XAI_BASE_URL, XAI_MODEL (real side, via the test runner's env, never src/wiring); fixtures/xai-*.fixture.md cases named by FixtureScenarioName
// OUTPUTS: pass/fail per case
// STATUS: AUDITED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent. Recorded-body cases feed the real parser directly so they run without network; the fake side selects the same case with useScenario(purpose, name).

// STEP 1: Given generate.happy, Then both return GeneratedText with the same trimmed text.
// STEP 2: Given generate.refusal, Then AI_REFUSED; given empty content, Then AI_EMPTY (never '...').
// STEP 3: Given generate.rate_limited (HTTP 429 with Retry-After), Then AI_RATE_LIMITED with that retryAfterMs; without the header, Then XaiAdapterConfig.defaultRetryAfterMs.
// STEP 4: Given a timeout, Then AI_TIMEOUT; given 401, Then AI_AUTH_FAILED; given 400, 404 or 422, Then AI_BAD_REQUEST; given 5xx, Then AI_UNAVAILABLE. The fake reaches each through failNext(purpose, code, retryAfterMs).
// STEP 5: Given score.happy, Then QualityScore; given score.out_of_range (outside scoreMin..scoreMax) or score.malformed, Then AI_MALFORMED.
// STEP 6: Given extract.happy (body {"notes":[...]}), Then DraftNote[]; given extract.empty ({"notes":[]}), Then success with []; given a bare array or malformed notes, Then AI_MALFORMED. extract.quotes_user parses fine (the filter, not the parser, drops it).
// STEP 7: Given callCount(purpose) on the fake, Then it counts every call per purpose, failed ones included.
// STEP 8: Given one live call per purpose on the real side, Then the response passes the same parser (smoke, opt-in).
