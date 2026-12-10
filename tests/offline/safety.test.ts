// FILE: tests/offline/safety.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the safety classifier catches every configured crisis or heavy phrase.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/safety-classifier.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: safety-phrases.data.ts through the built SafetyConfig
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given each crisis rule phrase in mixed case with extra spaces, Then level is 'crisis' with that ruleId.
// STEP 2: Given a heavy phrase only, Then level is 'heavy'.
// STEP 3: Given both crisis and heavy phrases, Then level is 'crisis'.
// STEP 4: Given ordinary recovery talk, Then level is 'normal' and matchedRuleIds is [].
// STEP 5: Given empty text, Then level is 'normal'.
// STEP 6: Given a crisis phrase inside a longer sentence, Then it still matches (substring).
