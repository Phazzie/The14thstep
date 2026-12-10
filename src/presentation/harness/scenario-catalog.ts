// FILE: src/presentation/harness/scenario-catalog.ts
// LAYER: 4 - Presentation
// PURPOSE: Name the meeting scenarios the dev harness can render.
// ALLOWED IMPORTS: none (plain string data)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file; src/contracts/test-controls.ts (production code never imports it)
// INPUTS: none
// OUTPUTS: HARNESS_SCENARIOS: readonly { name: string; description: string }[]; every name is a MeetingScenarioName (src/contracts/test-controls.ts), checked by tests/offline/snapshot.test.ts
// STATUS: TRANSLATED

// STEP 1: Declare the scenario names, each spelled exactly as in MeetingScenarioName: fresh_room, introduction_gate, topic_choice, round_share_gate, listening_only_auto_pass, heavy_ack, character_skipped, beat_retryable, expansion_added, crisis_intake, crisis_from_share, help_request, crisis_choice, stay_with_support, reflection_with_summary, reflection_with_fallback.
// STEP 2: Give each a one-line description of the visual state it shows.
export const HARNESS_SCENARIOS: readonly { name: string; description: string }[] = [
	{ name: 'fresh_room', description: 'A new meeting before anyone has spoken: the circle and an empty transcript.' },
	{ name: 'introduction_gate', description: 'The room waits for the person to introduce themself; the Introduce button shows, no pass.' },
	{ name: 'topic_choice', description: 'The chair has asked for a topic; the topic picker shows every option.' },
	{ name: 'round_share_gate', description: 'A round share gate: the share box and the Pass button.' },
	{ name: 'listening_only_auto_pass', description: 'A listening-only person at a share gate: no composer opens; the gate auto-passes.' },
	{ name: 'heavy_ack', description: 'The chair acknowledges a heavy share before the room goes on.' },
	{ name: 'character_skipped', description: 'A character was skipped after a rejected generation; nothing of the rejected text shows.' },
	{ name: 'beat_retryable', description: 'A generation failed for a moment; the beat stays active and the room retries.' },
	{ name: 'expansion_added', description: 'A "tell me more" expansion sits under its parent share; the button is gone.' },
	{ name: 'crisis_intake', description: 'Crisis detected at setup: scripted support lines and the expanded crisis banner.' },
	{ name: 'crisis_from_share', description: 'Crisis detected in a share: the meeting stops for scripted support.' },
	{ name: 'help_request', description: 'The person pressed "I need help": scripted support and the expanded banner.' },
	{ name: 'crisis_choice', description: 'After support: the scripted resume-or-end choice with its two buttons.' },
	{ name: 'stay_with_support', description: 'The person ended the meeting after support: scripted closing lines, no summary.' },
	{ name: 'reflection_with_summary', description: 'The meeting finished with a generated closing summary in the reflection panel.' },
	{ name: 'reflection_with_fallback', description: 'The meeting finished with the scripted fallback summary.' }
];
// STEP 3: Hold no fixture data here. The dev route asks locals.harness (built only by src/wiring/dev-wiring.ts) for the snapshot, and the loader itself refuses any name that is not a MeetingScenarioName.
