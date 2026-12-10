// FILE: tests/offline/quality-gate.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the ship-or-skip decision holds the 6/6 bar.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/quality-gate.ts, style-checker.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: scores and texts; built QualityGateConfig and StyleConfig
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given authenticity 6 and voice 6 with no violations, Then ship.
// STEP 2: Given authenticity 5 and voice 9, Then skip QUALITY_REJECTED.
// STEP 3: Given authenticity 9 and voice 5, Then skip QUALITY_REJECTED.
// STEP 4: Given therapySpeakDetected true, Then skip.
// STEP 5: Given a therapy phrase in the text, Then skip with that ruleId even at scoreMax/scoreMax.
// STEP 6: Given a lesson phrase in the last sentence, Then skip; the same phrase mid-share is allowed.
// STEP 7: Given a named-emotion label, Then skip.
// STEP 8: Given a prompt heading echoed in the text, Then skip.
// STEP 9: Given empty text after trim, Then skip with ruleId StyleConfig.emptyRuleId; given text longer than maxShareChars, Then skip with ruleId StyleConfig.overLengthRuleId (never truncated).
// STEP 10: Given the first candidate fails and the second passes, Then the second ships; given both fail, Then the character is skipped with no text stored or shown.
