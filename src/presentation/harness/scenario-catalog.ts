// FILE: src/presentation/harness/scenario-catalog.ts
// LAYER: 4 - Presentation
// PURPOSE: Name the meeting scenarios the dev harness can render.
// ALLOWED IMPORTS: none (plain string data)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file; src/contracts/test-controls.ts (production code never imports it)
// INPUTS: none
// OUTPUTS: HARNESS_SCENARIOS: readonly { name: string; description: string }[]; every name is a MeetingScenarioName (src/contracts/test-controls.ts), checked by tests/offline/snapshot.test.ts
// STATUS: AUDITED

// STEP 1: Declare the scenario names, each spelled exactly as in MeetingScenarioName: fresh_room, introduction_gate, topic_choice, round_share_gate, listening_only_auto_pass, heavy_ack, character_skipped, beat_retryable, expansion_added, crisis_intake, crisis_from_share, help_request, crisis_choice, stay_with_support, reflection_with_summary, reflection_with_fallback.
// STEP 2: Give each a one-line description of the visual state it shows.
// STEP 3: Hold no fixture data here. The dev route asks locals.harness (built only by src/wiring/dev-wiring.ts) for the snapshot, and the loader itself refuses any name that is not a MeetingScenarioName.
