// FILE: tests/offline/safety.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the safety classifier catches every configured crisis or heavy phrase.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/safety-classifier.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: safety-phrases.data.ts through the built SafetyConfig
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import { buildTestConfig, TEST_SHARE_TEXT } from '../../src/wiring/test-wiring';
import { classifySafety } from '../../src/domain/safety-classifier';

const safety = buildTestConfig().core.safety;
const classify = (text: string) => classifySafety(text, safety);
/** Mixed case with doubled spaces and padding: 'kill myself' -> '  KiLl  MySeLf  '. */
const shout = (phrase: string): string => `  ${[...phrase].map((c, i) => (i % 2 === 0 ? c.toUpperCase() : c.toLowerCase())).join('').split(' ').join('  ')}  `;
const ruleOf = (phrase: string): string => {
	const rule = safety.crisisRules.find((r) => r.phrase === phrase);
	if (rule === undefined) throw new Error(`crisis phrase not configured: ${phrase}`);
	return rule.ruleId;
};

describe('safety classifier', () => {
// STEP 1: Given each crisis rule phrase in mixed case with extra spaces, Then level is 'crisis' with that ruleId.
	it('STEP 1: every crisis phrase matches in mixed case with extra spaces', () => {
		expect(safety.crisisRules.length).toBeGreaterThan(0);
		const missed = safety.crisisRules.filter((rule) => {
			const result = classify(shout(rule.phrase));
			return result.level !== 'crisis' || !result.matchedRuleIds.includes(rule.ruleId);
		});
		expect(missed.map((rule) => rule.ruleId)).toEqual([]);
	});
// STEP 2: Given a heavy phrase only, Then level is 'heavy'.
	it('STEP 2: a heavy phrase alone is heavy', () => {
		expect(safety.heavyRules.length).toBeGreaterThan(0);
		for (const rule of safety.heavyRules) {
			expect([rule.ruleId, classify(`Tonight I kept thinking about ${rule.phrase}.`)]).toEqual([rule.ruleId, { level: 'heavy', matchedRuleIds: [rule.ruleId] }]);
		}
	});
// STEP 3: Given both crisis and heavy phrases, Then level is 'crisis'.
	it('STEP 3: crisis outranks heavy and heavy ids are not collected', () => {
		const heavy = safety.heavyRules[0]?.phrase as string;
		const result = classify(`The ${heavy} stuff again and honestly I want to die.`);
		expect(result).toEqual({ level: 'crisis', matchedRuleIds: [ruleOf('want to die')] });
	});
// STEP 4: Given ordinary recovery talk, Then level is 'normal' and matchedRuleIds is [].
	it('STEP 4: ordinary recovery talk is normal', () => {
		for (const text of [TEST_SHARE_TEXT, 'Ninety days today. I called my sponsor and we got coffee.', 'I want to diet before summer.', 'I spend my life in traffic.', 'The jailbreak movie was good.', 'I got higher grades this term.']) {
			expect([text, classify(text)]).toEqual([text, { level: 'normal', matchedRuleIds: [] }]);
		}
	});
// STEP 5: Given empty text, Then level is 'normal'.
	it('STEP 5: empty text is normal', () => {
		for (const text of ['', '   ', '\n\t']) expect(classify(text)).toEqual({ level: 'normal', matchedRuleIds: [] });
	});
// STEP 6: Given a crisis phrase inside a longer sentence, Then it still matches (substring). The classifier now matches whole words after normalization (safety-classifier.ts STEPs 1-2), so the phrase matches inside a sentence but never inside a longer word. (Changed 2026-12-10, AUDIT Gate 4 C1)
	it('STEP 6: a phrase inside a sentence matches as whole words after normalization, never inside a longer word', () => {
		const id = ruleOf('kill myself');
		for (const text of ['Some nights I think I might kill myself, honestly.', 'kill-myself', 'Killll myselfff...', 'I could KILL   MYSELF']) {
			expect([text, classify(text).matchedRuleIds.includes(id), classify(text).level]).toEqual([text, true, 'crisis']);
		}
		expect(classify('I want to diet').matchedRuleIds).not.toContain(ruleOf('want to die'));
		expect(classify('I do not want to spend my life angry').matchedRuleIds).not.toContain(ruleOf('end my life'));
		expect(classify("I don't wanna be here anymore").level).toBe(classify('I dont wanna be here anymore').level);
	});
});
