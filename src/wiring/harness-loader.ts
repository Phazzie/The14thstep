// FILE: src/wiring/harness-loader.ts
// LAYER: 5 - Composition root
// PURPOSE: Drive fresh fakes to one named meeting scenario for the dev harness.
// ALLOWED IMPORTS: src/contracts/* (HarnessLoader, MeetingScenarioName, FixtureScenarioName, RoomSnapshot, UserIntent), src/wiring/test-wiring.ts
// FORBIDDEN IMPORTS: src/presentation/*; src/infrastructure/real/*; src/wiring/app-wiring.ts
// INPUTS: scenario (untrusted string) per load call
// OUTPUTS: createHarnessLoader(): HarnessLoader, whose load(scenario) returns Promise<RoomSnapshot | null>
// STATUS: AUDITED

// STEP 1: Hold the complete list of MeetingScenarioName values in one array checked against the union at compile time (every member present, no extra). load() returns null for any scenario not in it.
// STEP 2: For each scenario name, hold one plan row: the FixtureScenarioName per PromptPurpose to use (e.g. character_skipped -> score.out_of_range; reflection_with_fallback -> generate.refusal for close_summary), listeningOnly, which intake mind text to use (none, the first SafetyConfig.heavyRules phrase, or the first crisisRules phrase, read from the built config so no crisis text is written here), and the stop point (the first active beat of a given kind, or a given intent sent last).
// STEP 3: Build fresh services with test-wiring for each load call, so no state is shared between harness views.
// STEP 4: Apply the row's fixture choices through controls.ai.useScenario(purpose, name), and any one-off failure (beat_retryable -> failNext generate AI_TIMEOUT) through controls.ai.failNext.
// STEP 5: startMeeting with a fixed sample intake (displayName 'Sam', the row's clean time, mood and mind text, listeningOnly from the row) for the fake viewer.
// STEP 6: Send intents through actions.handleIntent with a fresh makeBroadcast() stream each time: advance with the active beat id until the stop point, answering gates the way the row says (introduce, share a fixed neutral line, pass, choose the first topic option, ask_for_help, resume_meeting or stay_with_support). Stop after a fixed maximum number of intents so a broken plan can never loop forever.
// STEP 7: Return loadRoom(viewerId, meetingId).value, or null when any call fails (the harness page then shows nothing for that scenario).
