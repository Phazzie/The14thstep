// FILE: src/domain/safety-classifier.ts
// LAYER: 1 - Domain
// PURPOSE: Classify user text as normal, heavy or crisis by configured phrase rules.
// ALLOWED IMPORTS: ../contracts/safety.ts, ../contracts/config.ts (SafetyConfig, SafetyRule)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (already validated user text or intake mindText); safety: SafetyConfig (crisisRules, heavyRules)
// OUTPUTS: SafetyAssessment { level, matchedRuleIds }
// STATUS: TRANSLATED

// SIGNATURE: classifySafety(text: string, safety: SafetyConfig): SafetyAssessment

import type { SafetyAssessment } from '../contracts/safety';
import type { SafetyConfig, SafetyRule } from '../contracts/config';

export function classifySafety(text: string, safety: SafetyConfig): SafetyAssessment {

// STEP 1: Normalize for matching only: lowercase, fold curly quotes and apostrophes to straight ones, then delete every apostrophe (so "don't" and "dont" match alike), turn every other character that is not a letter or digit into a space (so "kill-myself" and "die..." match), collapse every run of whitespace to one space, trim. Phrases get the same normalizing. The stored text is never changed. (Changed 2026-12-10, AUDIT Gate 3 D1: punctuation used to dodge crisis detection.)
	const normalized = normalizeForMatching(text);
// STEP 2: Match every crisisRules phrase by substring. Collect matching ruleIds in config order.
	const crisisIds = matchRules(normalized, safety.crisisRules);
// STEP 3: If any crisis rule matched -> { level: 'crisis', matchedRuleIds } (crisis outranks heavy; heavy matches are not collected). Conservative by design: a false positive shows support, a false negative is unacceptable.
	if (crisisIds.length > 0) return { level: 'crisis', matchedRuleIds: crisisIds };
// STEP 4: Else match heavyRules the same way; any match -> { level: 'heavy', matchedRuleIds }.
	const heavyIds = matchRules(normalized, safety.heavyRules);
	if (heavyIds.length > 0) return { level: 'heavy', matchedRuleIds: heavyIds };
// STEP 5: Else -> { level: 'normal', matchedRuleIds: [] }.
	return { level: 'normal', matchedRuleIds: [] };
}

function normalizeForMatching(value: string): string {
	return value
		.toLowerCase()
		.replace(/[‘’‚‛′`´']/gu, String())
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/\s+/gu, ' ')
		.trim();
}

function matchRules(normalized: string, rules: readonly SafetyRule[]): readonly string[] {
	const matched: string[] = [];
	for (const rule of rules) {
		const phrase = normalizeForMatching(rule.phrase);
		// An empty phrase would match every text; content-validator rejects it, and it is never treated as a hit.
		if (phrase.length > 0 && normalized.includes(phrase)) matched.push(rule.ruleId);
	}
	return matched;
}
// STEP 6: Empty text -> normal. The function never returns or logs the person's words; only ruleIds leave it. Callers send telemetry a count or one joined string, never the array (contracts/seams/telemetry.ts).
// Empty text matches no non-empty phrase, so it is 'normal'. Only rule ids leave this file.
// STEP 7: This is triage, never a diagnosis. Phrases live only in src/wiring/content/safety-phrases.data.ts.
