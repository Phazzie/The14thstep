// FILE: src/domain/safety-classifier.ts
// LAYER: 1 - Domain
// PURPOSE: Classify user text as normal, heavy or crisis by configured phrase rules.
// ALLOWED IMPORTS: ../contracts/safety.ts (types only), ../contracts/config.ts (types only), ./safety-normalizer.ts (textForms, phraseForms)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (already validated user text or intake mindText); safety: SafetyConfig (crisisRules, crisisAllOfRules, heavyRules, normalization)
// OUTPUTS: SafetyAssessment { level, matchedRuleIds }
// STATUS: TRANSLATED
// NOTE: Reset to this skeleton 2026-12-12 (AUDIT R18-10) under AGENTS.md section 6, after rounds 9 and 12 to 15 patched it. Fault
//       attribution: specification fault. The STEP comments had become one paragraph of appended change notes, and the direction-order rules
//       lived only in code notes, so each round patched the newest case. The STEPs below are the whole rule set, written once; the code is
//       regenerated from them in one pass. This is triage, never a diagnosis. Phrases live in src/wiring/content/safety-phrases*.data.ts and
//       the normalization data in src/wiring/content/safety-normalization.data.ts; no phrase, word or number is written in this file.
//       Conservative by design: a false alarm shows support, a missed crisis is unacceptable. Only rule ids leave this file, never the
//       person's words; callers send telemetry a count or one joined string, never the array (contracts/seams/telemetry.ts).
// NOTE: Changed 2026-12-12 (AUDIT R21-16), the first change since that regeneration: STEP 6, an unless phrase built around another
//       phrase of the same all-of rule (any group, its own included) excuses nothing by window. (Comment only, AUDIT R22-14.)

// SIGNATURE: classifySafety(text: string, safety: SafetyConfig): SafetyAssessment

import type { SafetyAssessment, SafetyLevel } from '../contracts/safety';
import type { SafetyAllOfRule, SafetyConfig, SafetyNormalizationConfig, SafetyPhraseRule } from '../contracts/config';
import { phraseForms, textForms } from './safety-normalizer';

// STEP 1: classifySafety(text, safety). If the text holds no direction character (/\p{Bidi_Control}/u: marks, embeddings, overrides,
//         isolates), return classifyOnce(text). Otherwise the stored order and the order a browser shows can differ, so read the text three
//         ways, in this order: as stored, in display order (STEP 2), and reversed whole (its characters in reverse order). Return the loudest
//         answer (crisis beats heavy beats normal; on a tie the earlier reading's answer stands); stop as soon as one reading is crisis.
const EMPTY = String();
const NO_SIBLINGS: readonly string[] = [];
const SPACE = ' ';
const DIRECTION = /\p{Bidi_Control}/u;
const LOUDNESS: readonly SafetyLevel[] = ['normal', 'heavy', 'crisis'];

export function classifySafety(text: string, safety: SafetyConfig): SafetyAssessment {
	if (!DIRECTION.test(text)) return classifyOnce(text, safety);
	const readings = [(): string => text, (): string => displayOrder(text, safety.normalization), (): string => [...text].reverse().join(EMPTY)];
	let loudest: SafetyAssessment | null = null;
	for (const read of readings) {
		const answer = classifyOnce(read(), safety);
		if (loudest === null || LOUDNESS.indexOf(answer.level) > LOUDNESS.indexOf(loudest.level)) loudest = answer;
		if (answer.level === 'crisis') break;
	}
	return loudest ?? classifyOnce(text, safety);
}

/** The value remembered under key, built on first use. */
function remember<K, V>(memo: Map<K, V>, key: K, build: () => V): V {
	const known = memo.get(key);
	if (known !== undefined) return known;
	const value = build();
	memo.set(key, value);
	return value;
}

// STEP 2: displayOrder(text, norm): the text as a browser lays it out, using the norm direction lists. Walk the characters with a stack of
//         scopes, each { level, isolate, override }; the current level is the top scope's level, or 0 with none; parity is level & 1.
//         - A norm.reversalEndCharacters character (line or paragraph break) empties the stack and is kept at level 0.
//         - A norm.reversingCharacters character (right-to-left override) pushes { level: top + 1 + parity, isolate: false, override: true }
//           (the next odd level).
//         - A norm.embeddingOpenCharacters or norm.isolateOpenCharacters character pushes a scope with isolate true for an isolate opener and
//           override false; its level is the next odd level (top + 1 + parity) when the character is in norm.rightToLeftCharacters, else the
//           next even level (top + 1 + (1 - parity)).
//         - A norm.embeddingCloseCharacters character pops the top scope only when one exists and it is not an isolate.
//         - A norm.isolateCloseCharacters character closes the newest open isolate and every scope above it; with no isolate open it does
//           nothing.
//         - Any other character is kept. Its level is the current level, except that a letter or digit at an odd level whose top scope is not
//           an override sits one level higher (Latin words show forwards inside a right-to-left embedding or isolate, while the spaces between
//           them take the scope's direction, so the words come out in reverse order).
//         Direction characters themselves are dropped. Then, for each level from the highest down to 1, reverse every maximal run of kept
//         characters whose level is at least that level (as the Unicode bidi algorithm reorders a line). Join and return.
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** One open direction scope. */
interface Scope {
	level: number;
	isolate: boolean;
	override: boolean;
}

function displayOrder(text: string, norm: SafetyNormalizationConfig): string {
	const chars: string[] = [];
	const levels: number[] = [];
	const stack: Scope[] = [];
	for (const ch of text) {
		const top = stack[stack.length - 1];
		const level = top?.level ?? 0;
		const parity = level & 1;
		if (norm.reversalEndCharacters.includes(ch)) {
			stack.length = 0;
			chars.push(ch);
			levels.push(0);
		} else if (norm.reversingCharacters.includes(ch)) stack.push({ level: level + 1 + parity, isolate: false, override: true });
		else if (norm.embeddingOpenCharacters.includes(ch) || norm.isolateOpenCharacters.includes(ch)) {
			const next = level + 1 + (norm.rightToLeftCharacters.includes(ch) ? parity : 1 - parity);
			stack.push({ level: next, isolate: norm.isolateOpenCharacters.includes(ch), override: false });
		} else if (norm.embeddingCloseCharacters.includes(ch)) {
			if (top !== undefined && !top.isolate) stack.pop();
		} else if (norm.isolateCloseCharacters.includes(ch)) {
			let open = stack.length - 1;
			while (open >= 0 && stack[open]?.isolate !== true) open -= 1;
			if (open >= 0) stack.length = open;
		} else if (!DIRECTION.test(ch)) {
			chars.push(ch);
			levels.push(parity === 1 && top !== undefined && !top.override && LETTER_OR_DIGIT.test(ch) ? level + 1 : level);
		}
	}
	// Every pass for a level between two levels that occur reverses the same runs, so an even count of them changes nothing.
	const present = [...new Set(levels)].filter((level) => level >= 1).sort((x, y) => y - x);
	for (const [p, level] of present.entries()) {
		if (((level - (present[p + 1] ?? 0)) & 1) === 0) continue;
		for (let i = 0; i < chars.length; ) {
			let j = i;
			while (j < chars.length && (levels[j] ?? 0) >= level) j += 1;
			if (j > i) {
				chars.splice(i, j - i, ...chars.slice(i, j).reverse());
				levels.splice(i, j - i, ...levels.slice(i, j).reverse());
			}
			i = Math.max(j, i + 1);
		}
	}
	return chars.join(EMPTY);
}

// STEP 3: classifyOnce(text, safety). Get the two text forms from textForms(text, safety.normalization). For each form index (0 plain,
//         1 alternate) build a Form: its words (split on single spaces; [] for ''), the skippable words for that index (each
//         normalization.skippableWords entry through phraseForms, taking the same index), a map from each word to its ascending positions,
//         and, for each position i and for words.length, the first position at or after i whose word is not skippable (words.length when
//         none). Each Form also carries two memos used only during this call: a phrase's occurrences, and a rule's unexcused hits per phrase.
//         Then: collect crisis ids (STEP 4 phrase rules in config order, then STEP 7 all-of rules in config order); if any, return
//         { level: 'crisis', matchedRuleIds: those ids } and do not look at heavy rules. Else match heavyRules as STEP 4 does; if any, return
//         { level: 'heavy', matchedRuleIds }. Else return { level: 'normal', matchedRuleIds: [] }. Empty text gives empty forms, which match
//         no phrase, so it is normal.
/** Hits [start, end) of word positions, ascending by start, with the running largest end. */
interface Hits {
	readonly starts: readonly number[];
	readonly ends: readonly number[];
	readonly maxEnd: readonly number[];
}

/** One text form and the lookups and per-call memos built on it. */
interface Form {
	index: number;
	words: readonly string[];
	skip: ReadonlySet<string>;
	at: Map<string, number[]>;
	kept: readonly number[];
	occurrences: Map<string, Hits>;
	unexcused: Map<readonly string[], Map<readonly string[], Map<string, Hits>>>;
}

const skippableByConfig = new Map<SafetyNormalizationConfig, Map<number, ReadonlySet<string>>>();

function classifyOnce(text: string, safety: SafetyConfig): SafetyAssessment {
	const norm = safety.normalization;
	const forms = textForms(text, norm).map((form, index) => buildForm(form, index, norm));
	const crisis = new Set<string>();
	matchPhraseRules(safety.crisisRules, forms, norm, crisis);
	for (const rule of safety.crisisAllOfRules) if (forms.some((form) => allOfFires(rule, form, norm))) crisis.add(rule.ruleId);
	if (crisis.size > 0) return { level: 'crisis', matchedRuleIds: [...crisis] };
	const heavy = new Set<string>();
	matchPhraseRules(safety.heavyRules, forms, norm, heavy);
	if (heavy.size > 0) return { level: 'heavy', matchedRuleIds: [...heavy] };
	return { level: 'normal', matchedRuleIds: [] };
}

function buildForm(text: string, index: number, norm: SafetyNormalizationConfig): Form {
	const words = text === EMPTY ? [] : text.split(SPACE);
	const byIndex = remember(skippableByConfig, norm, () => new Map<number, ReadonlySet<string>>());
	const skip = remember(byIndex, index, () => new Set(norm.skippableWords.map((word) => phraseForms(word, norm)[index] ?? EMPTY)));
	const at = new Map<string, number[]>();
	words.forEach((word, i) => remember(at, word, () => []).push(i));
	const kept: number[] = [words.length];
	for (let i = words.length - 1; i >= 0; i -= 1) kept.push(skip.has(words[i] ?? EMPTY) ? (kept[kept.length - 1] ?? words.length) : i);
	return { index, words, skip, at, kept: kept.reverse(), occurrences: new Map(), unexcused: new Map() };
}

// STEP 4: Phrase rules. A rule matches when, in at least one form, its phrase has an occurrence (STEP 5) that none of its own unless phrases
//         excuses (STEP 6). Its id is collected once, in rule order. Speed: for each rule list, work out once (remembered per list object)
//         each rule's phrase's first word per form index; a rule whose first word is absent from a form's word map is passed over in that form
//         with one lookup, so the ~3,000 configured phrases cost a lookup each and a short share classifies in well under a millisecond.
const firstWordsByList = new Map<readonly SafetyPhraseRule[], Map<SafetyNormalizationConfig, Map<number, readonly string[]>>>();

function firstWords(rules: readonly SafetyPhraseRule[], norm: SafetyNormalizationConfig, index: number): readonly string[] {
	const byIndex = remember(remember(firstWordsByList, rules, () => new Map()), norm, () => new Map<number, readonly string[]>());
	return remember(byIndex, index, () => rules.map((rule) => (phraseForms(rule.phrase, norm)[index] ?? EMPTY).split(SPACE)[0] ?? EMPTY));
}

function matchPhraseRules(rules: readonly SafetyPhraseRule[], forms: readonly Form[], norm: SafetyNormalizationConfig, ids: Set<string>): void {
	const firsts = forms.map((form) => firstWords(rules, norm, form.index));
	rules.forEach((rule, r) => {
		const fires = (form: Form, f: number): boolean => form.at.has(firsts[f]?.[r] ?? EMPTY) && unexcused(rule.phrase, rule.unless, form, norm).starts.length > 0;
		if (!ids.has(rule.ruleId) && forms.some(fires)) ids.add(rule.ruleId);
	});
}

// STEP 5: Occurrences of a phrase in one form, remembered per form for this call. Take the phrase's form of the same index (phraseForms). A
//         phrase whose form is '' never occurs. A phrase whose first word is not in the form's word map has no occurrence (answer from the
//         map before building anything; share one frozen empty answer). Otherwise, for each position of its first word, try to match the rest:
//         the phrase's words must follow in order as whole words, and between two of them the text may hold any run of skippable words, never
//         another word and never with a phrase word missing. To find each next phrase word, take the first kept (not skippable) position at
//         or after the current one; when the phrase word is itself skippable, use its first position at or after the current one if that is
//         not past the kept position (binary search in its position list); else the kept position, which must hold the word. Each step is a
//         lookup or a binary search, so a run of thousands of "the" costs nothing per start. Record each match as a hit [start, end) of word
//         positions, ascending by start, with the starts list and, at index k, the largest end among hits 0..k.
//         So "gun is in my lap" matches "gun in my lap", "want to die" never matches "want to diet", "end my life" never matches "spend my
//         life".
const NONE: Hits = Object.freeze({ starts: Object.freeze([]), ends: Object.freeze([]), maxEnd: Object.freeze([]) });

function occurrences(phrase: string, form: Form, norm: SafetyNormalizationConfig): Hits {
	const known = form.occurrences.get(phrase);
	if (known !== undefined) return known;
	const parts = (phraseForms(phrase, norm)[form.index] ?? EMPTY).split(SPACE);
	const firsts = form.at.get(parts[0] ?? EMPTY);
	if (firsts === undefined) return NONE;
	const starts: number[] = [];
	const ends: number[] = [];
	const maxEnd: number[] = [];
	for (const start of firsts) {
		let cur = start + 1;
		for (let k = 1; k < parts.length && cur > 0; k += 1) cur = nextWord(parts[k] ?? EMPTY, cur, form) + 1;
		if (cur <= 0) continue;
		starts.push(start);
		ends.push(cur);
		maxEnd.push(Math.max(cur, maxEnd[maxEnd.length - 1] ?? 0));
	}
	const hits = { starts, ends, maxEnd };
	form.occurrences.set(phrase, hits);
	return hits;
}

/** The position of the next phrase word at or after cur, past skippable words only; -1 when it is not there. */
function nextWord(word: string, cur: number, form: Form): number {
	const kept = form.kept[cur] ?? form.words.length;
	if (form.skip.has(word)) {
		const list = form.at.get(word) ?? [];
		const pos = list[firstAtOrAfter(list, cur)];
		if (pos !== undefined && pos <= kept) return pos;
	}
	return form.words[kept] === word ? kept : -1;
}

/** The first index of an ascending list whose value is at least x (list.length when none). */
function firstAtOrAfter(list: readonly number[], x: number): number {
	let lo = 0;
	let hi = list.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((list[mid] ?? x) < x) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

// STEP 6: Unless phrases. For a matched phrase in a form, each unless phrase of the same rule is either built around it (its form, padded
//         with one space each side, contains the phrase's form padded the same way) or not. An occurrence is excused when some unless phrase
//         built around the phrase has an occurrence that starts at or before the hit's start and ends at or after the hit's end, or when some
//         other unless phrase has an occurrence that starts at or before hit.end + normalization.unlessWindowWords and ends at or after
//         hit.start - normalization.unlessWindowWords (answer each with a binary search on the starts list and the running largest end). A
//         (Changed 2026-12-12, AUDIT R21-16; wording AUDIT R22-14) In an all-of rule, an unless phrase built around another phrase of the same
//         rule, in any group including this phrase's own (it contains that phrase's form, padded the same way, and not this phrase's form)
//         excuses nothing by window: it speaks only of that other phrase ("took the day off"
//         is around "took", so it must not excuse "all my" in "took all my klonopin and took the day off"). A phrase's unexcused hits are
//         remembered per form, per unless list object, per sibling list object and per phrase for this call. An unless phrase excuses only
//         occurrences it covers or sits near, never the rule as a whole: "i want to die tonight, i dont want to die like my dad" stays crisis.
function unexcused(phrase: string, unless: readonly string[], form: Form, norm: SafetyNormalizationConfig, siblings: readonly string[] = NO_SIBLINGS): Hits {
	const hits = occurrences(phrase, form, norm);
	if (hits.starts.length === 0 || unless.length === 0) return hits;
	const byPhrase = remember(remember(form.unexcused, unless, () => new Map()), siblings, () => new Map<string, Hits>());
	return remember(byPhrase, phrase, () => {
		const padded = (text: string): string => SPACE + (phraseForms(text, norm)[form.index] ?? EMPTY) + SPACE;
		const own = padded(phrase);
		const others = siblings.filter((other) => other !== phrase).map(padded);
		const guards = unless.map((u) => {
			const unlessForm = padded(u);
			return { around: unlessForm.includes(own), otherOnly: !unlessForm.includes(own) && others.some((other) => unlessForm.includes(other)), hits: occurrences(u, form, norm) };
		}).filter((g) => !g.otherOnly);
		const reach = norm.unlessWindowWords;
		const left = { starts: [] as number[], ends: [] as number[], maxEnd: [] as number[] };
		hits.starts.forEach((start, k) => {
			const end = hits.ends[k] ?? start;
			if (guards.some((g) => (g.around ? reaches(g.hits, start, end) : reaches(g.hits, end + reach, start - reach)))) return;
			left.starts.push(start);
			left.ends.push(end);
			left.maxEnd.push(Math.max(end, left.maxEnd[left.maxEnd.length - 1] ?? 0));
		});
		return left;
	});
}

/** Whether some hit starts at or before startBound and ends at or after endBound. */
function reaches(hits: Hits, startBound: number, endBound: number): boolean {
	const k = firstAtOrAfter(hits.starts, startBound + 1) - 1;
	return k >= 0 && (hits.maxEnd[k] ?? -1) >= endBound;
}

// STEP 7: All-of rules. A rule fires when, in at least one form, every group has an unexcused hit (each group's phrases checked as STEPs 5 and
//         6 do, with the rule's unless list) and one unexcused hit from every group lies inside one stretch of at most rule.withinWords words:
//         for some group's hit taken as the anchor, every group has a hit starting at or after the anchor's start whose end minus the
//         anchor's start is at most withinWords. Speed: first check the groups smallest first (order worked out once per rule object), each
//         stopping at its first unexcused hit and the rule stopping at the first group with none; only a rule whose every group has a hit
//         collects all hits. For the window, sort each group's hits by start and keep, at index k, the smallest end among hits k and after, so
//         each anchor costs one binary search per group. Ids follow the phrase-rule ids, in rule order, each once.
/** One group's unexcused hits sorted by start, with the smallest end among hits k and after. */
interface Spread {
	starts: readonly number[];
	minEnd: readonly number[];
}

const groupOrders = new Map<SafetyAllOfRule, readonly (readonly string[])[]>();
const ruleSiblings = new Map<SafetyAllOfRule, readonly string[]>();

function allOfFires(rule: SafetyAllOfRule, form: Form, norm: SafetyNormalizationConfig): boolean {
	const order = remember(groupOrders, rule, () => [...rule.groups].sort((x, y) => x.length - y.length));
	const siblings = remember(ruleSiblings, rule, () => rule.groups.flat());
	const hit = (phrase: string): boolean => unexcused(phrase, rule.unless, form, norm, siblings).starts.length > 0;
	if (!order.every((group) => group.some(hit))) return false;
	const spreads = rule.groups.map((group) => spread(group.map((phrase) => unexcused(phrase, rule.unless, form, norm, siblings))));
	const inside = (s: Spread, start: number): boolean => {
		const k = firstAtOrAfter(s.starts, start);
		return k < s.starts.length && !((s.minEnd[k] ?? start) - start > rule.withinWords);
	};
	return spreads.some((anchors) => anchors.starts.some((start) => spreads.every((s) => inside(s, start))));
}

function spread(lists: readonly Hits[]): Spread {
	const pairs = lists.flatMap((h) => h.starts.map((start, k) => [start, h.ends[k] ?? start] as const)).sort((x, y) => x[0] - y[0]);
	const minEnd: number[] = [];
	for (let k = pairs.length - 1; k >= 0; k -= 1) minEnd.push(Math.min(pairs[k]?.[1] ?? 0, minEnd[minEnd.length - 1] ?? Infinity));
	return { starts: pairs.map((pair) => pair[0]), minEnd: minEnd.reverse() };
}
