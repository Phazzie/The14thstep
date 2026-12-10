// FILE: tests/offline/meeting-flow.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove a whole meeting runs from setup to finished on the fakes.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName happy_path, listening_only_auto_pass, heavy_ack, character_skipped, expansion_added, reflection_with_summary, reflection_with_fallback; controls.broadcast.closeAfter; config overrides (maxNotesPerViewer 0)
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given a valid setup form, When startMeeting runs, Then a meeting id comes back and the stored record has version 0, intakeSafetyLevel 'normal' and the intake server-side.
// STEP 2: Given a new meeting, When advance is called repeatedly with the active beat id, Then beats arrive in plan order and every commit raises version by exactly 1 (D1).
// STEP 3: Condition skips (D7): Given a non-newcomer intake, When the cursor reaches the user_is_newcomer conditional, Then a condition_skipped outcome is stored under beat-id.skipBeatId(cursor, 'user_is_newcomer'), state.cursor equals the resolved beat's cursor in the same commit, and the next advance serves the following step (no beat id is served twice).
// STEP 4: Given the introduction gate, When the person introduces, Then a user_share entry with the composed introduction is stored, its gate outcome has meaningful false (D21), and greet_user follows.
// STEP 5: Given the introduction gate, When the person passes, Then PASS_NOT_ALLOWED comes back and nothing is stored.
// STEP 6: Given the topic beat, When an exact topic option is chosen, Then state.topic equals it and marcus topic_ack follows; a non-option is TOPIC_INVALID.
// STEP 7: Given a share gate, When the person shares meaningful text, Then the gate outcome is spoken and meaningful.
// STEP 8: Given listening-only, When a share gate is the active beat, Then it has autoPass true and the next advance records auto_passed with no composer.
// STEP 9: Given two meaningful spoken shares (the introduction never counts), When round 2 reaches hard_question_due, Then the seeded hard-question speaker asks once.
// STEP 10: Given the last gate was meaningful, When closing starts, Then marcus reflect_back runs; when it was a pass, Then it is skipped.
// STEP 11: Given a heavy share, When the next advance runs, Then marcus heavy_ack is served before the planned step and pendingHeavyAck clears.
// STEP 12: Given a candidate scoring 5 authenticity, When the character beat runs, Then the character is skipped with QUALITY_REJECTED and nothing of the text is stored.
// STEP 13: Farewell (D23): Given closing, When the farewell step resolves, Then its speaker is the last non-chair speaker before closing began, never the goodbye seat (heather) unless heather was that speaker before closing.
// STEP 14: Given close_meeting, When it runs, Then one closing_summary entry exists with speaker room, notes are saved, status is finished, closeReason 'plan_completed', and the finished beat is active (D6); any later intent other than a replay returns MEETING_FINISHED.
// STEP 15: Given the close summary fixture fails, When close_meeting runs, Then the closeSummaryFallback is stored as the closing_summary entry and the meeting still finishes.
// STEP 16: Given maxNotesPerViewer 0, When close_meeting runs, Then controls.ai.callCount('memory_extraction') is 0 and the meeting finishes with notesSaved 0.
// STEP 17: Expansion (D29): Given expand_share on a character share, When it is added and when it is rejected, Then in both cases the parent id is in expansionAttemptedEntryIds, an entry_updated event re-projects the parent with canExpand false, and a later snapshot keeps canExpand false.
// STEP 18: Given a meeting owned by viewer A, When viewer B loads it or sends any intent, Then MEETING_NOT_FOUND comes back exactly as for a missing id.
// STEP 19: Given every commit, Then recorded broadcast events appear only after the matching state is readable from the store (persist before broadcast), and every event of one commit carries that commit's version.
// STEP 20: SSE closed mid-beat: Given controls.broadcast.closeAfter(1), When a commit emits several events, Then the commit stands, telemetry broadcast_dropped is recorded, and the next loadRoom shows every committed entry.
