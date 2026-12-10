// FILE: src/wiring/content/seat-assignments.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold which core character takes each fixed part of the meeting.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: the slug parts of MeetingFlowConfig: coreSlugs, chairSlug, readerSlug, goodbyeSlug, hardQuestionSlugs, parallelStoryRules
// STATUS: AUDITED

// STEP 1: coreSlugs: marcus, heather, meechie, gemini, gypsy, chrystal (seat order; must equal characters.data.ts order).
// STEP 2: chairSlug marcus (seat 0; opens, asks the topic, closes); readerSlug chrystal; goodbyeSlug heather.
// STEP 3: hardQuestionSlugs: [meechie, marcus] (non-empty; one is picked by seed).
// STEP 4: parallelStoryRules: { ruleId, lowercase keywords, core slug } entries carried from the old app's parallel-story keyword mapping (OPEN: owner confirms keywords). [] = never.
// STEP 5: content-validator.ts checks every slug here is a core slug and coreSlugs matches the catalog order.
