// FILE: tests/offline/plan.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the plan builder writes the locked beat sequence for fixed seeds.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/plan-builder.ts, roster-builder.ts, seeded-choice.ts; src/wiring/tuning-validator.ts for the seat-count check)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: fixed seeds, built config, config overrides for invalid seat counts and an empty hardQuestionSlugs
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given seed A and listeningOnly false, When the plan is built, Then the opening steps are empty_chair, marcus opening, moment_of_silence, reading_setup, chrystal reading in that order.
// STEP 2: Given any seed, When the plan is built, Then introductions list every seat in seat order with greet_character present exactly where the seeded roll says.
// STEP 3: Given any seed, Then the introduction gate has gate introduction and promptKey introduce, followed by greet_user and a user_is_newcomer conditional newcomer_nod.
// STEP 4: Given any seed, Then topic phase is marcus topic_ask, topic_choice, marcus topic_ack.
// STEP 5: Given any seed, Then rounds 1 to 3 match BLUEPRINT 0.4 step for step, each round reading speakers from order[0..roundSeatCount-1] (D22), with crosstalk and action steps only where seeded rolls allow.
// STEP 6: Given any seed, Then round 2 starts with a parallel_story_or rule falling back to order[2] and ends with a hard_question_due conditional whose speaker is one of hardQuestionSlugs.
// STEP 7: Asker (D24): Given any seed, Then the question asker is one of the non-chair seats in speaking order minus the speaker of the next planned step. Given hardQuestionSlugs [] (override), Then buildPlan returns PLAN_INVALID.
// STEP 8: Given any seed, Then closing is a user_last_turn_meaningful conditional reflect_back, marcus closing, heather goodbye, keep_coming_back, a last_non_chair_speaker farewell, close_meeting.
// STEP 9: Given the same seed twice, Then the two plans are deeply equal (determinism).
// STEP 10: Given 1,000 seeds, Then greet, crosstalk and action frequencies land within tolerance of 50/40/30 per chanceScale 100.
// STEP 11: Given listeningOnly true, Then the plan has the same steps (share gates resolve to autoPass at runtime, not removed).
// STEP 12: Given the v1 roster (coreSlugs.length + visitorSeatCount seats), Then the speaking order has roundSeatCount (v1 6) unique non-chair slugs and never includes marcus.
// STEP 13: Given any plan, Then every character_action actionIndex is within its character's actionLines length and every slug is in the roster.
// STEP 14: Seat config (D22): Given visitorSeatCount 0 or 2 with roundSeatCount 6, Then tuning-validator returns CONTENT_INVALID naming the seat rule; given the v1 values (6 and 1), Then it passes.
