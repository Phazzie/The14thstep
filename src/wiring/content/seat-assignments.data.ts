// FILE: src/wiring/content/seat-assignments.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold which core character takes each fixed part of the meeting.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: the slug parts of MeetingFlowConfig: coreSlugs, chairSlug, readerSlug, goodbyeSlug, hardQuestionSlugs, parallelStoryRules
// STATUS: TRANSLATED

import type { MeetingFlowConfig } from '../../contracts/config';

type SeatAssignments = Pick<MeetingFlowConfig, 'coreSlugs' | 'chairSlug' | 'readerSlug' | 'goodbyeSlug' | 'hardQuestionSlugs' | 'parallelStoryRules'>;

// STEP 1: coreSlugs: marcus, heather, meechie, gemini, gypsy, chrystal (seat order; must equal characters.data.ts order).
const coreSlugs: SeatAssignments['coreSlugs'] = ['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'];
// STEP 2: chairSlug marcus (seat 0; opens, asks the topic, closes); readerSlug chrystal; goodbyeSlug heather.
const chairSlug: SeatAssignments['chairSlug'] = 'marcus';
const readerSlug: SeatAssignments['readerSlug'] = 'chrystal';
const goodbyeSlug: SeatAssignments['goodbyeSlug'] = 'heather';
// STEP 3: hardQuestionSlugs: [meechie, marcus] (non-empty; one is picked by seed).
const hardQuestionSlugs: SeatAssignments['hardQuestionSlugs'] = ['meechie', 'marcus'];
// STEP 4: parallelStoryRules: { ruleId, lowercase keywords, core slug } entries carried from the old app's parallel-story keyword mapping (OPEN: owner confirms keywords). [] = never.
// Carried from the owner's plan (plans/the-14th-step-execplan.md, "Parallel Story Detection"), in its order. One change:
// the keyword 'kid' became 'my kid' and 'kids', because the resolver matches substrings and bare 'kid' fires on
// 'kidding'. 'slip' and 'city' also match inside longer words ('slippery', 'capacity'); kept as the owner wrote them.
const parallelStoryRules: SeatAssignments['parallelStoryRules'] = [
	{ ruleId: 'parallel.marcus.daughter', keywords: ['daughter', 'my kid', 'kids', 'custody'], slug: 'marcus' },
	{ ruleId: 'parallel.heather.prison', keywords: ['prison', 'jail', 'locked up'], slug: 'heather' },
	{ ruleId: 'parallel.gemini.relapse', keywords: ['relapse', 'slip'], slug: 'gemini' },
	{ ruleId: 'parallel.gypsy.running', keywords: ['running', 'city', 'moved'], slug: 'gypsy' }
];
export const seatAssignments: SeatAssignments = {
	coreSlugs,
	chairSlug,
	readerSlug,
	goodbyeSlug,
	hardQuestionSlugs,
	parallelStoryRules
};
// STEP 5: content-validator.ts checks every slug here is a core slug and coreSlugs matches the catalog order.
