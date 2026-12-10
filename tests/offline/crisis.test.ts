// FILE: tests/offline/crisis.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the crisis lifecycle behaves as scripted.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName crisis_intake, crisis_from_share, help_request, crisis_choice, stay_with_support, slow_generation; a config override with a three-line responderLines script
// OUTPUTS: pass/fail per case
// STATUS: AUDITED
// NOTE: Every CrisisState expectation uses the one meaning written in src/contracts/safety.ts.

// STEP 1: Intake crisis (D4): Given mindText matching a crisis rule, When the meeting starts, Then the stored record has version 0, status in_crisis, intakeSafetyLevel 'crisis', crisis { active true, trigger intake, resumeCursor 0, resourcesExpanded true, supportShown false, supportCount 0, intakeHandled false }, and the first advance serves crisis_support with trigger intake.
// STEP 2: Support beat (D2, D3): Given crisis_support is active, When advance runs, Then exactly ONE crisis_script entry is stored whose text is every responderLines entry with {name} filled, joined by '\n', with crisisFlagged true; supportShown becomes true, supportCount 1, intakeHandled true for the intake trigger; the version rose by exactly 1; controls.ai.callCount('character_share') did not change.
// STEP 3: Multi-line script (D3): Given the three-line responderLines override, When crisis_support runs, Then one entry holds all three lines and the commit never returns DUPLICATE_ENTRY.
// STEP 4: Share crisis (D28): Given a share gate at cursor c, When the person shares crisis text, Then the user_share entry has crisisFlagged true, resumeCursor is c + 1, crisis_support is the next beat, and the share's commit raised the version by exactly 1.
// STEP 5: Help request: Given any non-finished beat at cursor c, When ask_for_help is sent, Then crisis begins with trigger help_request and resumeCursor c.
// STEP 6: Crisis mid-beat (D9): Given slow_generation with a character beat claimed and not committed, When ask_for_help is sent, Then the claim is released; after resume_meeting, the next advance claims that beat at once (no BEAT_IN_PROGRESS) and stores one share.
// STEP 7: Resume: Given crisis_choice, When resume_meeting is sent, Then status is active, cursor equals the saved resumeCursor, crisis.active false, resumeCursor null, resourcesExpanded still true, the outcome crisis_resumed is stored, and telemetry crisis_resumed was recorded.
// STEP 8: Stay (D10, D11): Given crisis_choice, When stay_with_support is sent, Then one commit leaves status finished, closeReason 'stayed_with_support', crisis.active false, resumeCursor null, summaryEntryId null; one room_line entry holds stayClosingLines with {name} filled joined by '\n'; the crisis_choice outcome is stayed_with_support; the active beat is finished; telemetry crisis_stayed was recorded; callCount('close_summary') and callCount('memory_extraction') are 0 and no note was saved.
// STEP 9: Stay replay: Given Stay already chosen, When stay_with_support is sent again with the same expectedBeatId, Then replayed true and nothing new is stored.
// STEP 10: Double ask_for_help (D9, D28): Given crisis is active, When ask_for_help is sent twice, Then the second replays and changes nothing. Given a resumed meeting, When ask_for_help is sent again, Then crisis re-enters with supportShown false, the new crisis_support beat id uses subject supportCount + 1, and no commit returns DUPLICATE_ENTRY.
// STEP 11: Monotonic resources: Given crisis was entered once, Then every later snapshot has crisisPanel.expanded true.
// STEP 12: Banner always (D13): Given any snapshot in any state, collapsed or expanded, Then crisisPanel.resourceLines holds 988, 741741, 1-800-662-4357 and 911.
// STEP 13: Choice copy (D15): Given crisis_choice is active, Then snapshot.crisisChoice equals { promptText, resumeLabel, stayLabel } from CrisisScriptConfig; in any other composer mode crisisChoice is null.
// STEP 14: Guards: Given status active, When resume_meeting is sent, Then NOT_IN_CRISIS; Given in_crisis, When expand_share is sent, Then EXPANSION_NOT_ALLOWED.
// STEP 15: Telemetry: Given any crisis_entered event, Then its fields are source, ruleCount and ruleIds as ONE comma-joined string (no array value), and no event carries user text.
