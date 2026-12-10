// FILE: tests/offline/intake.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the setup form validator's verdicts.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/intake-validator.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: raw RawIntakeForm values; built config (LimitsConfig, IntakeOptionsConfig)
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given a complete form, Then a UserIntake comes back trimmed.
// STEP 2: Given a blank displayName, Then issue displayName REQUIRED.
// STEP 3: Given a displayName over maxNameChars, Then issue displayName TOO_LONG.
// STEP 4: Given a displayName containing '{' or '}' (for example "{name}"), Then issue displayName INVALID_CHARACTERS, so no token syntax can reach a template or prompt (D47).
// STEP 5: Given a clean time not in the options, Then NOT_AN_OPTION; same for mood.
// STEP 6: Given mindText over maxMindChars, Then TOO_LONG; blank mindText is allowed.
// STEP 7: Given listeningOnly as any value other than the checkbox 'on', Then it is read as false, never truthy by accident.
// STEP 8: Given several bad fields, Then every issue is listed at once.
// STEP 9: Given any form, When startMeeting returns, Then no intake value appears in the redirect URL and an issues result creates no meeting.
