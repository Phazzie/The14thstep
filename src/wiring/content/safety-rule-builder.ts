// FILE: src/wiring/content/safety-rule-builder.ts
// LAYER: 5 - Composition root
// PURPOSE: Build safety rules with stable ids from plain phrase lists.
// ALLOWED IMPORTS: src/contracts/config.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: a level, phrase lists, optional unless phrases (from the safety-phrases*.data.ts files)
// OUTPUTS: SafetyPhraseRule[] and SafetyAllOfRule values
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2) when the phrase data split into several files, so every file names its rules the same way.

import type { SafetyAllOfRule, SafetyPhraseRule } from '../../contracts/config';

// STEP 1: phraseRules: one rule per phrase. The ruleId is the level, a dot, and the phrase with its spaces turned into underscores ('want to die' -> 'crisis.want_to_die'), so ids stay the ones telemetry already logs and stay unique while phrases do. Every rule in one call shares the same unless list ([] when none is given).
export const phraseRules = (level: 'crisis' | 'heavy', phrases: readonly string[], unless: readonly string[] = []): readonly SafetyPhraseRule[] =>
	phrases.map((phrase) => ({ ruleId: level + '.' + phrase.split(' ').join('_'), phrase, unless }));

// STEP 2: allOfRule: one crisis rule that fires only when every group has a hit; its id is 'crisis.all_of.' plus a short name. The last
//         argument sets withinWords, so one hit per group must sit inside one stretch of that many words. (Changed 2026-12-12, AUDIT R18-3)
//         Left out, it is ALL_OF_WINDOW_WORDS (12), never "anywhere": rules with no window stitched everyday words together across sentences.
const ALL_OF_WINDOW_WORDS = 12;
export const allOfRule = (name: string, groups: readonly (readonly string[])[], unless: readonly string[] = [], withinWords: number = ALL_OF_WINDOW_WORDS): SafetyAllOfRule => ({
	ruleId: 'crisis.all_of.' + name,
	groups,
	unless,
	withinWords
});
