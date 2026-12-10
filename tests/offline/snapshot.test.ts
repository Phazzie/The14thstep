// FILE: tests/offline/snapshot.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the browser snapshot exposes only what the person may see.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/snapshot-projector.ts, src/presentation/harness/scenario-catalog.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: stored records; MeetingScenarioName (the full list)
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given any meeting, Then RoomSnapshot holds displayName and listeningOnly but no cleanTime, mood or mindText.
// STEP 2: Given any meeting, Then no archetypeLabel, wound, lie or other prompt-only profile field appears in the snapshot.
// STEP 3: Given a skipped character, Then no entry or text for that beat appears.
// STEP 4: Given a gate beat, Then composer mode matches the gate (introduce, share, topic) and is waiting otherwise.
// STEP 5: Given a crisis_choice beat, Then composer is crisis_choice, crisisChoice holds CrisisScriptConfig's choicePromptText, resumeLabel and stayLabel, and gatePromptText is ''.
// STEP 6: Given a character share not yet attempted and not in crisis, Then canExpand is true; once its id is in expansionAttemptedEntryIds (added or rejected), false.
// STEP 7: Given a finished meeting, Then summaryText is the closing_summary entry's text and composer is reflection; given a Stay close, Then summaryText is null and composer is reflection.
// STEP 8: Given any snapshot, Then the plan, seed, lease tokens and ownerId are absent.
// STEP 9: Harness names: Given HARNESS_SCENARIOS, Then every name is a MeetingScenarioName.
