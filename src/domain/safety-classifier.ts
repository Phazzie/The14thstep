// FILE: src/domain/safety-classifier.ts
// LAYER: 1 - Domain
// PURPOSE: Classify user text as normal, heavy or crisis by configured phrase rules.
// ALLOWED IMPORTS: ../contracts/safety.ts, ../contracts/config.ts (SafetyConfig, SafetyPhraseRule, SafetyAllOfRule), ./safety-normalizer.ts (textForms, phraseForm; added 2026-12-10, AUDIT Gate 4 C2)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (already validated user text or intake mindText); safety: SafetyConfig (crisisRules, crisisAllOfRules, heavyRules, normalization)
// OUTPUTS: SafetyAssessment { level, matchedRuleIds }
// STATUS: TRANSLATED

// SIGNATURE: classifySafety(text: string, safety: SafetyConfig): SafetyAssessment

import type { SafetyAssessment } from '../contracts/safety';
import type { SafetyAllOfRule, SafetyConfig, SafetyNormalizationConfig, SafetyPhraseRule } from '../contracts/config';
import { phraseForm, textForms } from './safety-normalizer';

export function classifySafety(text: string, safety: SafetyConfig): SafetyAssessment {

// STEP 1: Normalize for matching only: lowercase, fold curly quotes and apostrophes to straight ones, then delete every apostrophe (so "don't" and "dont" match alike), turn every other character that is not a letter or digit into a space (so "kill-myself" and "die..." match), collapse every run of whitespace to one space, trim. Phrases get the same normalizing. The stored text is never changed. (Changed 2026-12-10, AUDIT Gate 3 D1: punctuation used to dodge crisis detection.) Last, collapse every run of the same character to one character, so "killll myselfff", "kil myself" and "diiie" match "kill myself" and "die"; phrases get this identical normalizing, so a phrase written "kill myself" is compared as "kil myself" on both sides. (Changed 2026-12-10, AUDIT Gate 4 C1) The normalizing now lives in safety-normalizer.ts and is driven by safety.normalization: Unicode folding with combining marks stripped, data-driven deleted characters, whole-word rewrites (2 -> to, u -> you, ion -> i dont, do not -> dont, gonna -> going to), runs of single letters joined ("d i e"), letter runs collapsed (digits kept, so 100 stays 100), and a second, alternate form of the text with emoji read as words, leetspeak decoded and long numbers read as one count word. A phrase or group is present when it is present in either form; phrases are normalized once into the plain form. (Changed 2026-12-10, AUDIT Gate 4 C2)
	const forms = textForms(text, safety.normalization).map((form) => ' ' + form + ' ');
// STEP 2: Match every crisisRules phrase by substring. Collect matching ruleIds in config order. The substring must be whole words: ' ' + normalized text + ' ' contains ' ' + normalized phrase + ' ', so a word edge (start, end or space) sits on both sides and a phrase never fires inside a longer word ("want to die" no longer hits "want to diet", "end my life" no longer hits "spend my life", "jail" no longer hits "jailbreak", "got high" no longer hits "got higher"). A phrase that needs a stem must list each word form (suicide, suicidal, ...). (Changed 2026-12-10, AUDIT Gate 4 C1) A rule whose unless phrases include one present in either form does not fire (the exception cancels that rule only, never another). Then match crisisAllOfRules: one fires when, in one form, every group has at least one phrase present, unless one of its own unless phrases is present; its id follows the phrase-rule ids. (Changed 2026-12-10, AUDIT Gate 4 C2) An unless phrase no longer cancels a rule wherever it appears: it excuses only the matched occurrence it covers (when it is built around the matched phrase, e.g. 'dont want to die like' around 'want to die') or sits within normalization.unlessWindowWords words of (any other unless phrase, e.g. 'when i was drinking' near 'hurt my son'). A rule fires when any occurrence is left unexcused; an all-of rule fires when every group still has an unexcused hit. So 'i want to die tonight, i dont want to die like my dad' stays crisis. (Changed 2026-12-10, AUDIT Gate 4 C3)
	const crisisIds = [...matchPhraseRules(forms, safety.crisisRules, safety.normalization), ...matchAllOfRules(forms, safety.crisisAllOfRules, safety.normalization)];
// STEP 3: If any crisis rule matched -> { level: 'crisis', matchedRuleIds } (crisis outranks heavy; heavy matches are not collected). Conservative by design: a false positive shows support, a false negative is unacceptable.
	if (crisisIds.length > 0) return { level: 'crisis', matchedRuleIds: crisisIds };
// STEP 4: Else match heavyRules the same way; any match -> { level: 'heavy', matchedRuleIds }.
	const heavyIds = matchPhraseRules(forms, safety.heavyRules, safety.normalization);
	if (heavyIds.length > 0) return { level: 'heavy', matchedRuleIds: heavyIds };
// STEP 5: Else -> { level: 'normal', matchedRuleIds: [] }.
	return { level: 'normal', matchedRuleIds: [] };
}

/** One matched occurrence: word positions [start, end) in one form's word list. */
interface Hit { start: number; end: number }

/** Every whole-word occurrence of a phrase in one form's words. An empty phrase never matches (content-validator rejects it). */
function occurrences(padded: string, words: readonly string[], phrase: string, norm: SafetyNormalizationConfig): readonly Hit[] {
	const form = phraseForm(phrase, norm);
	if (form.length === 0 || !padded.includes(' ' + form + ' ')) return [];
	const target = form.split(' ');
	const hits: Hit[] = [];
	for (let i = 0; i + target.length <= words.length; i += 1) {
		if (target.every((word, k) => words[i + k] === word)) hits.push({ start: i, end: i + target.length });
	}
	return hits;
}

/** True when one of the rule's unless phrases excuses this occurrence: an unless phrase built around the matched phrase must cover it; any other must sit within norm.unlessWindowWords words of it. */
function excused(hit: Hit, phrase: string, padded: string, words: readonly string[], unless: readonly string[], norm: SafetyNormalizationConfig): boolean {
	const inner = ' ' + phraseForm(phrase, norm) + ' ';
	return unless.some((exception) => {
		const covers = (' ' + phraseForm(exception, norm) + ' ').includes(inner);
		return occurrences(padded, words, exception, norm).some((ex) =>
			covers ? ex.start <= hit.start && hit.end <= ex.end : Math.max(ex.start - hit.end, hit.start - ex.end, 0) <= norm.unlessWindowWords);
	});
}

/** True when the phrase has at least one occurrence in this form that no unless phrase excuses. */
function liveIn(padded: string, phrase: string, unless: readonly string[], norm: SafetyNormalizationConfig): boolean {
	const words = padded.trim().length === 0 ? [] : padded.trim().split(' ');
	return occurrences(padded, words, phrase, norm).some((hit) => !excused(hit, phrase, padded, words, unless, norm));
}

function matchPhraseRules(forms: readonly string[], rules: readonly SafetyPhraseRule[], norm: SafetyNormalizationConfig): readonly string[] {
	const matched: string[] = [];
	for (const rule of rules) {
		if (forms.some((padded) => liveIn(padded, rule.phrase, rule.unless, norm))) matched.push(rule.ruleId);
	}
	return matched;
}

function matchAllOfRules(forms: readonly string[], rules: readonly SafetyAllOfRule[], norm: SafetyNormalizationConfig): readonly string[] {
	const matched: string[] = [];
	for (const rule of rules) {
		const fires = rule.groups.length > 0 && forms.some((padded) => rule.groups.every((group) => group.some((phrase) => liveIn(padded, phrase, rule.unless, norm))));
		if (fires) matched.push(rule.ruleId);
	}
	return matched;
}
// STEP 6: Empty text -> normal. The function never returns or logs the person's words; only ruleIds leave it. Callers send telemetry a count or one joined string, never the array (contracts/seams/telemetry.ts).
// Empty text gives empty forms, which match no non-empty phrase, so it is 'normal'. Only rule ids leave this file.
// STEP 7: This is triage, never a diagnosis. Phrases live only in src/wiring/content/safety-phrases.data.ts. That file now assembles the phrases from its sibling safety-phrases-*.data.ts files, and the normalization maps live in src/wiring/content/safety-normalization.data.ts. (Changed 2026-12-10, AUDIT Gate 4 C2)
