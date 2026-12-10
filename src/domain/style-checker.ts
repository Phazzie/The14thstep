// FILE: src/domain/style-checker.ts
// LAYER: 1 - Domain
// PURPOSE: List every style rule a generated share breaks before it may be scored.
// ALLOWED IMPORTS: ../contracts/quality.ts (StyleViolation), ../contracts/config.ts (StyleConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (raw generated text, trimmed by the AI adapter); style: StyleConfig (therapyPhrases, lessonEndingPhrases, namedEmotionWords, promptEchoPhrases, maxShareChars, emptyRuleId, overLengthRuleId)
// OUTPUTS: readonly StyleViolation[] ([] = clean)
// STATUS: TRANSLATED

// SIGNATURE: checkStyle(text: string, style: StyleConfig): readonly StyleViolation[]

import type { StyleViolation } from '../contracts/quality';
import type { SafetyRule, StyleConfig } from '../contracts/config';

export function checkStyle(text: string, style: StyleConfig): readonly StyleViolation[] {

// STEP 1: Empty after trim -> [{ ruleId: style.emptyRuleId, kind: 'empty_text' }] and stop.
	const trimmed = text.trim();
	if (trimmed.length === 0) return [{ ruleId: style.emptyRuleId, kind: 'empty_text' }];
	const found: StyleViolation[] = [];
// STEP 2: Length > style.maxShareChars -> add { ruleId: style.overLengthRuleId, kind: 'too_long' } (reject, never truncate; truncation would cut a share mid-thought).
	if (trimmed.length > style.maxShareChars) found.push({ ruleId: style.overLengthRuleId, kind: 'too_long' });
// STEP 3: Lowercase and whitespace-collapse a copy for matching. Each therapyPhrases hit -> therapy_phrase with that rule's ruleId.
	const normalized = normalizeForMatching(trimmed);
	addHits(found, normalized, style.therapyPhrases, 'therapy_phrase');
// STEP 4: Each promptEchoPhrases hit -> prompt_echo (the model repeated a section heading or instruction).
	addHits(found, normalized, style.promptEchoPhrases, 'prompt_echo');
// STEP 5: Each namedEmotionWords hit -> names_emotion (the share labels the feeling instead of showing it).
	addHits(found, normalized, style.namedEmotionWords, 'names_emotion');
// STEP 6: Split into sentences on terminal punctuation; check ONLY the last sentence against lessonEndingPhrases -> ends_with_lesson. This is the 'cut the last sentence' rule made mechanical; the scoring model judges the rest.
	addHits(found, lastSentence(normalized), style.lessonEndingPhrases, 'ends_with_lesson');
// STEP 7: Return all violations in rule order, de-duplicated by ruleId. Any violation means quality-gate.ts rejects without spending a scoring call.
	const seen = new Set<string>();
	return found.filter((violation) => {
		if (seen.has(violation.ruleId)) return false;
		seen.add(violation.ruleId);
		return true;
	});
}

function normalizeForMatching(value: string): string {
	return value.toLowerCase().replace(/[‘’‚‛′`´]/gu, "'").replace(/\s+/gu, ' ').trim();
}

function addHits(found: StyleViolation[], haystack: string, rules: readonly SafetyRule[], kind: StyleViolation['kind']): void {
	for (const rule of rules) {
		const phrase = normalizeForMatching(rule.phrase);
		if (phrase.length > 0 && haystack.includes(phrase)) found.push({ ruleId: rule.ruleId, kind });
	}
}

function lastSentence(normalized: string): string {
	const sentences = normalized
		.split(/[.!?…]+/u)
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence.length > 0);
	return sentences[sentences.length - 1] ?? normalized;
}
// STEP 8: No sentence-count rule exists here or anywhere: a share is never judged by how many sentences it has. No rule id is written in this file; every id comes from StyleConfig.
// Rule ids come only from StyleConfig; there is no sentence-count rule.
