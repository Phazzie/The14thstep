// FILE: src/domain/safety-classifier.ts
// LAYER: 1 - Domain
// PURPOSE: Classify user text as normal, heavy or crisis by configured phrase rules.
// ALLOWED IMPORTS: ../contracts/safety.ts, ../contracts/config.ts (SafetyConfig, SafetyPhraseRule, SafetyAllOfRule), ./safety-normalizer.ts (textForms, phraseForm; added 2026-12-10, AUDIT Gate 4 C2; phraseForms in place of phraseForm, added 2026-12-10, AUDIT Gate 4 C7)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (already validated user text or intake mindText); safety: SafetyConfig (crisisRules, crisisAllOfRules, heavyRules, normalization)
// OUTPUTS: SafetyAssessment { level, matchedRuleIds }
// STATUS: TRANSLATED

// SIGNATURE: classifySafety(text: string, safety: SafetyConfig): SafetyAssessment

import type { SafetyAssessment } from '../contracts/safety';
import type { SafetyAllOfRule, SafetyConfig, SafetyNormalizationConfig, SafetyPhraseRule } from '../contracts/config';
import { phraseForms, textForms } from './safety-normalizer';

export function classifySafety(text: string, safety: SafetyConfig): SafetyAssessment {
	// (Added 2026-12-12, AUDIT R12-1) A right-to-left override shows letters stored backwards as forwards, so such text is also read
	// reversed and the louder answer wins.
	// (Changed 2026-12-12, AUDIT R13-1, R14-2) Such text is also read in display order, laid out as a browser shows it (displayOrder),
	// and reversed whole; the loudest of the three readings wins.
	// (Changed 2026-12-12, AUDIT R15-2) Any direction character starts this (Unicode Bidi_Control: marks, embeddings, overrides,
	// isolates), since a right-to-left embedding or isolate with marks between words shows the words in reverse order with no override.
	const norm = safety.normalization;
	if (!BIDI_CONTROL.test(text)) return classifyOnce(text, safety);
	let loudest = classifyOnce(text, safety);
	for (const reading of [displayOrder(text, norm), [...text].reverse().join(String())]) {
		if (loudest.level === 'crisis') return loudest;
		const next = classifyOnce(reading, safety);
		if (next.level === 'crisis' || (next.level === 'heavy' && loudest.level === 'normal')) loudest = next;
	}
	return loudest;
}

const BIDI_CONTROL = /\p{Bidi_Control}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * (AUDIT R13-1, R14-2) The text in the order it shows. Each character gets an embedding level: a reversing character opens the next odd
 * level, an embedding or isolate the next even one (Latin letters show forwards there); a closing character closes only the scope it
 * belongs to (pop formatting never closes past an open isolate; pop isolate is ignored when none is open); a break closes everything.
 * Then, from the highest level down to 1, every run at or above that level is reversed, as the Unicode bidi algorithm reorders a line.
 * Direction characters themselves are dropped (they show nothing).
 * (Changed 2026-12-12, AUDIT R15-2) A right-to-left embedding or isolate (norm.rightToLeftCharacters) opens the next odd level, others the
 * next even one; outside an override a letter or digit at an odd level sits one level higher, so Latin words show forwards while the
 * characters between them (spaces, marks) take the scope's direction and the words come out in reverse order.
 */
function displayOrder(text: string, norm: SafetyNormalizationConfig): string {
	const chars: string[] = [];
	const levels: number[] = [];
	const scopes: { level: number; isolate: boolean; override: boolean }[] = [];
	for (const ch of text) {
		const top = scopes.at(-1)?.level ?? 0;
		const parity = top & 1;
		if (norm.reversalEndCharacters.includes(ch)) {
			scopes.length = 0;
			chars.push(ch);
			levels.push(0);
		} else if (norm.reversingCharacters.includes(ch)) scopes.push({ level: top + 1 + parity, isolate: false, override: true });
		else if (norm.embeddingOpenCharacters.includes(ch) || norm.isolateOpenCharacters.includes(ch)) {
			const rightToLeft = norm.rightToLeftCharacters.includes(ch);
			scopes.push({ level: top + 1 + (rightToLeft ? parity : 1 - parity), isolate: norm.isolateOpenCharacters.includes(ch), override: false });
		}
		else if (norm.embeddingCloseCharacters.includes(ch)) {
			if (scopes.length > 0 && scopes.at(-1)?.isolate === false) scopes.pop();
		} else if (norm.isolateCloseCharacters.includes(ch)) {
			const open = scopes.map((scope) => scope.isolate).lastIndexOf(true);
			if (open >= 0) scopes.length = open;
		} else {
			const forwards = parity === 1 && scopes.at(-1)?.override !== true && LETTER_OR_DIGIT.test(ch);
			chars.push(ch);
			levels.push(forwards ? top + 1 : top);
		}
	}
	const highest = levels.reduce((max, level) => Math.max(max, level), 0);
	for (let level = highest; level >= 1; level -= 1) {
		let start = 0;
		while (start < chars.length) {
			if ((levels[start] ?? 0) < level) {
				start += 1;
				continue;
			}
			let end = start;
			while (end < chars.length && (levels[end] ?? 0) >= level) end += 1;
			const run = chars.slice(start, end).reverse();
			const runLevels = levels.slice(start, end).reverse();
			chars.splice(start, run.length, ...run);
			levels.splice(start, runLevels.length, ...runLevels);
			start = end;
		}
	}
	return chars.join(String());
}

function classifyOnce(text: string, safety: SafetyConfig): SafetyAssessment {

// STEP 1: Normalize for matching only: lowercase, fold curly quotes and apostrophes to straight ones, then delete every apostrophe (so "don't" and "dont" match alike), turn every other character that is not a letter or digit into a space (so "kill-myself" and "die..." match), collapse every run of whitespace to one space, trim. Phrases get the same normalizing. The stored text is never changed. (Changed 2026-12-10, AUDIT Gate 3 D1: punctuation used to dodge crisis detection.) Last, collapse every run of the same character to one character, so "killll myselfff", "kil myself" and "diiie" match "kill myself" and "die"; phrases get this identical normalizing, so a phrase written "kill myself" is compared as "kil myself" on both sides. (Changed 2026-12-10, AUDIT Gate 4 C1) The normalizing now lives in safety-normalizer.ts and is driven by safety.normalization: Unicode folding with combining marks stripped, data-driven deleted characters, whole-word rewrites (2 -> to, u -> you, ion -> i dont, do not -> dont, gonna -> going to), runs of single letters joined ("d i e"), letter runs collapsed (digits kept, so 100 stays 100), and a second, alternate form of the text with emoji read as words, leetspeak decoded and long numbers read as one count word. A phrase or group is present when it is present in either form; phrases are normalized once into the plain form. (Changed 2026-12-10, AUDIT Gate 4 C2) Each text form is now compared with the phrase form of the same index (the alternate phrase form folds suffixes as the alternate text form does), and the words of each form are split once here, with the configured skippable words beside them. (Changed 2026-12-10, AUDIT Gate 4 C7) Each form also indexes the positions of every word once, and remembers each phrase's occurrences and each rule's unexcused hits for this one call, so no phrase is searched twice per form and the work grows with the text about linearly, never with hits times hits. (Changed 2026-12-11, AUDIT X2)
	const skippable = safety.normalization.skippableWords;
	const forms: readonly Form[] = textForms(text, safety.normalization).map((form, index) => {
		const words = form.length === 0 ? [] : form.split(' ');
		const skip = new Set(skippable.map((word) => phraseForms(word, safety.normalization)[index] ?? word));
		return { index, words, skip, at: positionsOf(words), nextKept: nextKeptOf(words, skip), memo: new Map(), live: new Map() };
	});
// STEP 2: Match every crisisRules phrase by substring. Collect matching ruleIds in config order. The substring must be whole words: ' ' + normalized text + ' ' contains ' ' + normalized phrase + ' ', so a word edge (start, end or space) sits on both sides and a phrase never fires inside a longer word ("want to die" no longer hits "want to diet", "end my life" no longer hits "spend my life", "jail" no longer hits "jailbreak", "got high" no longer hits "got higher"). A phrase that needs a stem must list each word form (suicide, suicidal, ...). (Changed 2026-12-10, AUDIT Gate 4 C1) A rule whose unless phrases include one present in either form does not fire (the exception cancels that rule only, never another). Then match crisisAllOfRules: one fires when, in one form, every group has at least one phrase present, unless one of its own unless phrases is present; its id follows the phrase-rule ids. (Changed 2026-12-10, AUDIT Gate 4 C2) An unless phrase no longer cancels a rule wherever it appears: it excuses only the matched occurrence it covers (when it is built around the matched phrase, e.g. 'dont want to die like' around 'want to die') or sits within normalization.unlessWindowWords words of (any other unless phrase, e.g. 'when i was drinking' near 'hurt my son'). A rule fires when any occurrence is left unexcused; an all-of rule fires when every group still has an unexcused hit. So 'i want to die tonight, i dont want to die like my dad' stays crisis. (Changed 2026-12-10, AUDIT Gate 4 C3) A phrase also matches when skippable words (normalization.skippableWords: a, the, is, are) stand between its words in the text, never with one of its own words missing; and an all-of rule with withinWords fires only when one unexcused hit from every group fits inside one stretch of that many words. (Changed 2026-12-10, AUDIT Gate 4 C7)
	const crisisIds = [...matchPhraseRules(forms, safety.crisisRules, safety.normalization), ...matchAllOfRules(forms, safety.crisisAllOfRules, safety.normalization)];
// STEP 3: If any crisis rule matched -> { level: 'crisis', matchedRuleIds } (crisis outranks heavy; heavy matches are not collected). Conservative by design: a false positive shows support, a false negative is unacceptable.
	if (crisisIds.length > 0) return { level: 'crisis', matchedRuleIds: crisisIds };
// STEP 4: Else match heavyRules the same way; any match -> { level: 'heavy', matchedRuleIds }.
	const heavyIds = matchPhraseRules(forms, safety.heavyRules, safety.normalization);
	if (heavyIds.length > 0) return { level: 'heavy', matchedRuleIds: heavyIds };
// STEP 5: Else -> { level: 'normal', matchedRuleIds: [] }.
	return { level: 'normal', matchedRuleIds: [] };
}

/** One text form: its index (0 plain, 1 alternate), its words, the skippable words in that form, each word's positions, and this call's memos. */
interface Form {
	index: number;
	words: readonly string[];
	skip: ReadonlySet<string>;
	at: ReadonlyMap<string, readonly number[]>;
	nextKept: readonly number[];
	memo: Map<string, Occurrences>;
	live: Map<readonly string[], Map<string, readonly Hit[]>>;
}

/** One matched occurrence: word positions [start, end) in one form's word list. */
interface Hit { start: number; end: number }

/** A phrase's occurrences in one form, ascending by start, their starts, and the largest end among the first k + 1 of them at index k. */
interface Occurrences { hits: readonly Hit[]; starts: readonly number[]; maxEnd: readonly number[] }

/** The shared answer for a phrase that does not occur in a form (AUDIT R9-1). */
const NO_OCCURRENCES: Occurrences = Object.freeze({ hits: Object.freeze([]), starts: Object.freeze([]), maxEnd: Object.freeze([]) });

/** An unless phrase as it applies to one matched phrase: whether it is built around that phrase, and its occurrences. */
interface Exception { covers: boolean; occ: Occurrences }

/** Each word of a form mapped to the ascending positions where it stands. */
function positionsOf(words: readonly string[]): ReadonlyMap<string, readonly number[]> {
	const at = new Map<string, number[]>();
	words.forEach((word, i) => {
		const list = at.get(word);
		if (list === undefined) at.set(word, [i]);
		else list.push(i);
	});
	return at;
}

/** For each position i (and words.length), the first position at or after i whose word is not skippable; words.length when none. */
function nextKeptOf(words: readonly string[], skip: ReadonlySet<string>): readonly number[] {
	const next: number[] = [words.length];
	for (let i = words.length - 1; i >= 0; i -= 1) next.push(skip.has(words[i] ?? String()) ? (next[next.length - 1] ?? words.length) : i);
	return next.reverse();
}

/** The phrase's form for this text form; '' when it normalizes to nothing. */
function formOf(phrase: string, form: Form, norm: SafetyNormalizationConfig): string {
	return phraseForms(phrase, norm)[form.index] ?? String();
}

/** Every occurrence of a phrase in one form: its words in order, whole words, with only skippable words between them. An empty phrase never matches (content-validator rejects it). Remembered per form for this call. */
function occurrences(form: Form, phrase: string, norm: SafetyNormalizationConfig): Occurrences {
	const known = form.memo.get(phrase);
	if (known !== undefined) return known;
	const target = formOf(phrase, form, norm);
	// (Changed 2026-12-12, AUDIT R9-1) A phrase whose first word is not in this form has no occurrence: answered from the word index
	// before any list is built, so the ~3,000 configured phrases cost a lookup each and a short share no longer takes ~4 ms.
	const space = target.indexOf(' ');
	if (target.length === 0 || !form.at.has(space < 0 ? target : target.slice(0, space))) return NO_OCCURRENCES;
	const words = target.split(' ');
	const hits: Hit[] = [];
	const starts: number[] = [];
	const maxEnd: number[] = [];
	for (const i of form.at.get(words[0] ?? String()) ?? []) {
		const end = matchFrom(form, words, i);
		if (end < 0) continue;
		hits.push({ start: i, end });
		starts.push(i);
		maxEnd.push(Math.max(end, maxEnd[maxEnd.length - 1] ?? end));
	}
	const found: Occurrences = { hits, starts, maxEnd };
	form.memo.set(phrase, found);
	return found;
}

/** The end of a match of the target words starting at word `start`, or -1. Between two target words, skippable text words are passed over.
 *  The next target word is the first word at or after `at` that equals it, provided only skippable words stand before it: the first kept
 *  (not skippable) word, or, for a skippable target word, its first position before that kept word. Each step is a lookup or a binary
 *  search, so a long run of skippable words costs nothing per start. (Changed 2026-12-11, AUDIT Y2: the old loop walked the whole run from
 *  every start, so "the" repeated 4,000 times took about a second.) */
function matchFrom(form: Form, target: readonly string[], start: number): number {
	if (form.words[start] !== target[0]) return -1;
	let at = start + 1;
	for (const word of target.slice(1)) {
		const kept = form.nextKept[at] ?? form.words.length;
		const found = form.skip.has(word) ? firstAtLeast(form.at.get(word) ?? [], at) : kept;
		if (found > kept || form.words[found] !== word) return -1;
		at = found + 1;
	}
	return at;
}

/** The first element >= limit in an ascending list, or Infinity. */
function firstAtLeast(values: readonly number[], limit: number): number {
	const k = lastAtMost(values, limit - 1) + 1;
	return values[k] ?? Number.POSITIVE_INFINITY;
}

/** The index of the last element <= limit in an ascending list, or -1. */
function lastAtMost(values: readonly number[], limit: number): number {
	let low = 0;
	let high = values.length;
	while (low < high) {
		const mid = (low + high) >> 1;
		if ((values[mid] ?? limit) <= limit) low = mid + 1;
		else high = mid;
	}
	return low - 1;
}

/** True when some occurrence starts at or before `startAtMost` and ends at or after `endAtLeast`. */
function reaches(occ: Occurrences, startAtMost: number, endAtLeast: number): boolean {
	const k = lastAtMost(occ.starts, startAtMost);
	return k >= 0 && (occ.maxEnd[k] ?? -1) >= endAtLeast;
}

/** True when one of the rule's unless phrases excuses this occurrence: an unless phrase built around the matched phrase must cover it; any other must sit within norm.unlessWindowWords words of it. */
function excused(hit: Hit, exceptions: readonly Exception[], norm: SafetyNormalizationConfig): boolean {
	const near = norm.unlessWindowWords;
	return exceptions.some(({ covers, occ }) => (covers ? reaches(occ, hit.start, hit.end) : reaches(occ, hit.end + near, hit.start - near)));
}

/** The rule's unless phrases as they apply to one matched phrase in this form. */
function exceptionsFor(form: Form, phrase: string, unless: readonly string[], norm: SafetyNormalizationConfig): readonly Exception[] {
	const inner = ' ' + formOf(phrase, form, norm) + ' ';
	return unless.map((exception) => ({ covers: (' ' + formOf(exception, form, norm) + ' ').includes(inner), occ: occurrences(form, exception, norm) }));
}

/** The occurrences of the phrase in this form that no unless phrase excuses. Remembered per form and unless list for this call. */
function liveHits(form: Form, phrase: string, unless: readonly string[], norm: SafetyNormalizationConfig): readonly Hit[] {
	if (occurrences(form, phrase, norm).hits.length === 0) return NO_OCCURRENCES.hits;
	const byPhrase = form.live.get(unless) ?? new Map<string, readonly Hit[]>();
	form.live.set(unless, byPhrase);
	const known = byPhrase.get(phrase);
	if (known !== undefined) return known;
	const hits = occurrences(form, phrase, norm).hits;
	const exceptions = hits.length === 0 ? [] : exceptionsFor(form, phrase, unless, norm);
	const live = hits.filter((hit) => !excused(hit, exceptions, norm));
	byPhrase.set(phrase, live);
	return live;
}

/** (Added 2026-12-12, AUDIT R9-1) Each rule list's first phrase word per form index, worked out once per list: a rule whose first word is
 *  absent from a form is passed over with one set lookup, so a share is not slowed by the size of the rule list. */
const firstWordsByRules = new Map<readonly SafetyPhraseRule[], readonly (readonly string[])[]>();

function firstWords(rules: readonly SafetyPhraseRule[], norm: SafetyNormalizationConfig): readonly (readonly string[])[] {
	const known = firstWordsByRules.get(rules);
	if (known !== undefined) return known;
	const forms = rules.map((rule) => phraseForms(rule.phrase, norm).map((form) => form.split(' ')[0] ?? String()));
	firstWordsByRules.set(rules, forms);
	return forms;
}

function matchPhraseRules(forms: readonly Form[], rules: readonly SafetyPhraseRule[], norm: SafetyNormalizationConfig): readonly string[] {
	const matched: string[] = [];
	const first = firstWords(rules, norm);
	for (let i = 0; i < rules.length; i += 1) {
		const rule = rules[i];
		if (rule === undefined) continue;
		for (const form of forms) {
			if (!form.at.has(first[i]?.[form.index] ?? String()) || liveHits(form, rule.phrase, rule.unless, norm).length === 0) continue;
			matched.push(rule.ruleId);
			break;
		}
	}
	return matched;
}

/** One group's unexcused hits ascending by start, with the smallest end among hits k and after at index k. */
interface GroupHits { starts: readonly number[]; minEndFrom: readonly number[]; hits: readonly Hit[] }

function groupHits(hits: readonly Hit[]): GroupHits {
	const sorted = [...hits].sort((a, b) => a.start - b.start);
	const minEndFrom: number[] = sorted.map((hit) => hit.end);
	for (let k = minEndFrom.length - 1; k > 0; k -= 1) minEndFrom[k - 1] = Math.min(minEndFrom[k - 1] ?? 0, minEndFrom[k] ?? 0);
	return { starts: sorted.map((hit) => hit.start), minEndFrom, hits: sorted };
}

/** True when every group has an unexcused hit in this form and, with withinWords, one hit per group fits inside one stretch of that many words: for some anchor hit, every group has a hit starting at or after the anchor and ending within the stretch. */
function allOfFires(form: Form, rule: SafetyAllOfRule, norm: SafetyNormalizationConfig): boolean {
	// (Changed 2026-12-12, AUDIT R9-1) Same answer, less work: the groups are first checked smallest first, each stopping at its first
	// unexcused hit, and the rule stops at the first group with none; only a rule whose every group has a hit collects all the hits.
	if (rule.groups.length === 0 || !everyGroupPresent(form, rule, norm)) return false;
	const live = rule.groups.map((group) => group.flatMap((phrase) => liveHits(form, phrase, rule.unless, norm)));
	const within = rule.withinWords;
	if (within === undefined) return true;
	const groups = live.map(groupHits);
	return groups.some((anchors) => anchors.hits.some((anchor) => groups.every((group) => {
		const k = lastAtMost(group.starts, anchor.start - 1) + 1;
		return k < group.starts.length && (group.minEndFrom[k] ?? anchor.start + within + 1) - anchor.start <= within;
	})));
}

/** (Added 2026-12-12, AUDIT R9-1) Each all-of rule's groups, smallest first, worked out once per rule. */
const smallestFirst = new Map<SafetyAllOfRule, readonly (readonly string[])[]>();

/** True when every group of the rule has at least one unexcused hit in this form; stops at the first group with none. */
function everyGroupPresent(form: Form, rule: SafetyAllOfRule, norm: SafetyNormalizationConfig): boolean {
	let groups = smallestFirst.get(rule);
	if (groups === undefined) {
		groups = [...rule.groups].sort((a, b) => a.length - b.length);
		smallestFirst.set(rule, groups);
	}
	for (const group of groups) {
		let found = false;
		for (const phrase of group) {
			if (liveHits(form, phrase, rule.unless, norm).length === 0) continue;
			found = true;
			break;
		}
		if (!found) return false;
	}
	return true;
}

function matchAllOfRules(forms: readonly Form[], rules: readonly SafetyAllOfRule[], norm: SafetyNormalizationConfig): readonly string[] {
	const matched: string[] = [];
	for (const rule of rules) {
		if (forms.some((form) => allOfFires(form, rule, norm))) matched.push(rule.ruleId);
	}
	return matched;
}
// STEP 6: Empty text -> normal. The function never returns or logs the person's words; only ruleIds leave it. Callers send telemetry a count or one joined string, never the array (contracts/seams/telemetry.ts).
// Empty text gives empty forms, which match no non-empty phrase, so it is 'normal'. Only rule ids leave this file.
// STEP 7: This is triage, never a diagnosis. Phrases live only in src/wiring/content/safety-phrases.data.ts. That file now assembles the phrases from its sibling safety-phrases-*.data.ts files, and the normalization maps live in src/wiring/content/safety-normalization.data.ts. (Changed 2026-12-10, AUDIT Gate 4 C2)
