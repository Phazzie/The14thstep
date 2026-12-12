// FILE: src/domain/safety-normalizer.ts
// LAYER: 1 - Domain
// PURPOSE: Turn user text or a safety phrase into the word forms the safety classifier matches against.
// ALLOWED IMPORTS: ../contracts/config.ts (SafetyNormalizationConfig, SafetyRewrite, types only)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (user text or one phrase); norm: SafetyNormalizationConfig (every map, word and number arrives here, none is written in this file)
// OUTPUTS: textForms -> readonly string[] (the plain form, then the alternate form); phraseForms -> readonly string[] (a phrase's plain and alternate forms, each matched against the text form of the same index); phraseForm -> string (the plain form of one phrase)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2), split out of safety-classifier.ts. Reset to this skeleton 2026-12-12 (AUDIT R18-10) under
//       AGENTS.md section 6, after rounds 12 to 17 patched it six times. Fault attribution: specification fault. The STEP comments grew by
//       appended notes and never stated the number, glued-unit, case-sensitive and keep-word rules in one place, so each round patched the
//       code against the newest note and broke an older one (decimals counted as pills in R17, "the OD's office" read as overdose). The
//       STEPs below are the whole rule set, written once; the code is regenerated from them in one pass.
//       A form is a list of words joined by one space, with no padding. The classifier pads each side with one space for whole-word
//       matching. Every regular expression here is a literal with no digit 2 to 9 in it (check:boundaries); every number comes from norm.
//       Nothing is remembered per user text beyond one call, so memory never grows with what people type.

// SIGNATURE: textForms(text: string, norm: SafetyNormalizationConfig): readonly string[]
// SIGNATURE: phraseForms(phrase: string, norm: SafetyNormalizationConfig): readonly string[]
// SIGNATURE: phraseForm(phrase: string, norm: SafetyNormalizationConfig): string

import type { SafetyNormalizationConfig, SafetyRewrite } from '../contracts/config';

// STEP 1: Base fold (text and phrases alike). Unicode-normalize with norm.unicodeForm (v1 NFKD folds fullwidth and compatibility letters
//         and splits accents off), delete every combining mark (\p{M}), then map each character through one character map, built once per
//         config object and remembered: look the character up as it is, then as its lowercase; with no entry, emit its lowercase.
//         The map holds: every norm.lookalikeLetters key -> its Latin letter (a capital key keeps its own entry, so Greek "Η" reads "h"
//         while "η" reads "n"); each key's lowercase -> the same letter when that lowercase is not itself a key (so a listed capital also
//         covers its unlisted small letter); every norm.blankLetters character -> one space; every norm.deletedCharacters character -> ''
//         (apostrophes, so "don't" reads "dont"). Entries are added in that order, so a later list wins for the same character.
//         So "suícide", "KİLL", "ｋｉｌｌ" and "kіll" (Cyrillic і) read "suicide", "kill", "kill", "kill".
const EMPTY = String();
const SPACE = ' ';
const MARKS = /\p{M}/gu;

/** A run of one repeated character inside a token (STEP 9). */
interface Run {
	ch: string;
	len: number;
}

/** A keep word of STEP 9 and its letter runs. */
interface KeepWord {
	word: string;
	runs: readonly Run[];
}

/** Everything STEP 13 compiles once per config object. */
interface Compiled {
	norm: SafetyNormalizationConfig;
	chars: Map<string, string>;
	look: Map<string, string>;
	alt: Map<string, string>;
	symbols: [string, string][];
	units: string[][];
	keep: Map<string, KeepWord>;
	suffixRuns: { key: string; chars: string[] }[];
	rewrites: Map<string, { from: string[]; to: string[] }[]>;
	suffixes: [string, number][];
	foldKeep: Set<string>;
	fuzzy: Set<string>;
	fuzzyList: string[];
	fuzzyKeep: Set<string>;
	phrases: Map<string, readonly string[]>;
}

/** Unicode-normalizes with norm.unicodeForm and deletes every combining mark. */
function stripMarks(text: string, norm: SafetyNormalizationConfig): string {
	return text.normalize(norm.unicodeForm).replace(MARKS, EMPTY);
}

/** The STEP 1 character map: look-alike keys, their unlisted lowercases, blank letters, deleted characters, in that order. */
function charMap(norm: SafetyNormalizationConfig): Map<string, string> {
	const chars = new Map<string, string>();
	const entries = Object.entries(norm.lookalikeLetters);
	for (const [key, letter] of entries) chars.set(key, letter);
	for (const [key, letter] of entries) if (!Object.hasOwn(norm.lookalikeLetters, key.toLowerCase())) chars.set(key.toLowerCase(), letter);
	for (const ch of norm.blankLetters) chars.set(ch, SPACE);
	for (const ch of norm.deletedCharacters) chars.set(ch, EMPTY);
	return chars;
}

/** STEP 1 on any string. */
function foldBase(text: string, c: Compiled): string {
	let out = EMPTY;
	for (const ch of stripMarks(text, c.norm)) out += c.chars.get(ch) ?? c.chars.get(ch.toLowerCase()) ?? ch.toLowerCase();
	return out;
}

// STEP 2: Case-kept fold (text only, the input to STEP 3). Unicode-normalize and delete combining marks as STEP 1 does, but do not lowercase
//         and do not delete anything: each character found in norm.lookalikeLetters (looked up as it is, then as its lowercase, then as its
//         uppercase) becomes that Latin letter, uppercased when the character itself is not lowercase (ch !== ch.toLowerCase()); every
//         other character stays as it is. So "ОD'd" (Cyrillic О) and "ＯＤed" read "OD'd" and "ODed", keeping their capitals.
function caseKept(text: string, c: Compiled): string {
	let out = EMPTY;
	for (const ch of stripMarks(text, c.norm)) {
		const latin = c.look.get(ch) ?? c.look.get(ch.toLowerCase()) ?? c.look.get(ch.toUpperCase());
		out += latin === undefined ? ch : ch === ch.toLowerCase() ? latin : latin.toUpperCase();
	}
	return out;
}

// STEP 3: Case-sensitive rewrites (text only). On a case-kept fold, each norm.caseSensitiveRewrites entry, in config order, replaces every
//         match of its pattern with ' ' + to + ' '. Read matches with String.matchAll and rebuild the string; never pass the config's
//         pattern to String.replace or call exec on it, because the config is deep-frozen and those write the pattern's lastIndex. This is
//         where "OD'd", "O.D.'d", "ODed" and "ODs" read "od" while "odd", "Oded", "O.D." and "the OD's office" stay as typed (the patterns
//         themselves carry those choices; this file only applies them).
function caseRewrites(text: string, norm: SafetyNormalizationConfig): string {
	let s = text;
	for (const { pattern, to } of norm.caseSensitiveRewrites) {
		let out = EMPTY;
		let last = 0;
		for (const m of s.matchAll(pattern)) {
			out += s.slice(last, m.index) + SPACE + to + SPACE;
			last = (m.index ?? 0) + m[0].length;
		}
		s = out + s.slice(last);
	}
	return s;
}

// STEP 4: Invisible characters. INVISIBLE is every character in [\p{Cf}\p{Default_Ignorable_Code_Point}] (zero-width space, soft hyphen,
//         word joiner, direction marks, tags, and unassigned default-ignorables, which browsers draw as nothing).
//         Plain form: they stay in the text until STEP 5 turns them into word breaks ("want​to​die" reads "want to die"), except
//         that a run of them between two digits is deleted after STEP 1 ("9​11" reads "911").
//         Alternate form: every invisible character is deleted from the case-kept fold before STEP 3, so "ki​ll" reads "kill".
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const INVISIBLE_BETWEEN_DIGITS = /(?<=\p{N})[\p{Cf}\p{Default_Ignorable_Code_Point}]+(?=\p{N})/gu;

// STEP 5: Plain tokens. Every run of characters that are not letters or digits ([^\p{L}\p{N}]) becomes one space; split on whitespace and
//         drop empty pieces. Digits stay as typed, so "took 100 of my" keeps "100". This step also splits phrases.
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

function plainTokens(s: string): string[] {
	return s.replace(NOT_WORD, SPACE).split(SPACE).filter((token) => token !== EMPTY);
}

// STEP 6: Alternate tokens (text only), on the base-folded alternate string from STEPs 2, 4, 3 and 1.
//         6a. Symbols: each norm.symbolWords key (folded by STEP 1 when compiled; a key that folds to '' is dropped), in config order, is
//             replaced everywhere by ' ' + its word(s) + ' ' (a skull emoji reads "die").
//         6b. Split on whitespace into chunks and rewrite each chunk, in this order:
//             i.   Glued units: a number (as defined in ii) directly followed by a norm.countUnits word (folded by STEP 1 when compiled)
//                  that is not itself followed by a letter gets one space between number and unit: "30pills" -> "30 pills",
//                  "20x" -> "20 x", "2,000pills" -> "2,000 pills". Try longer units first. "300mg" is untouched (mg is not a count unit).
//                  (Changed 2026-12-12, AUDIT R19-9) Only a number with no letter right before it: in leetspeak ("f1x3d", "m1x") the digits
//                  belong to a word, so "x" is never split off there.
//             ii.  Numbers. A number is a run of digits (\p{N}) optionally continued by groups of one comma plus exactly
//                  norm.thousandsGroupDigits digits with no further digit after them ("1,000", "2,000,000"; in "1,0000" the number is "1"). An amount is either a number that has, right after it, '.',
//                  ',', ':' or '/' followed by a digit, together with every further separator-and-digits group of that kind ("1.5",
//                  "0.5", "10:30", "12/25/2019", "1/2", "1,5"); or a number with a currency symbol (\p{Sc}) right before it ("$20",
//                  "$2,000"); or a number with '%' right after it ("25%"). Each amount, with its currency symbol or percent sign, becomes
//                  ' ' + norm.amountWord + ' ', so it is never counted and its digits never join into a count.
//             iii. Counts: every remaining number that has no letter or digit right before or after it becomes ' ' + norm.countWord + ' '
//                  when it holds at least norm.countMinDigits digits (commas not counted), so "30", "30+", "~30", "30-40", "1,000" and
//                  "20-ish" each give a count; a shorter one stays as typed ("2" stays "2").
//             iv.  Leetspeak digits: every remaining digit run with a letter right before or after it has each digit mapped through
//                  norm.alternateCharacters ("k1ll" -> "kill", "d13" -> "die"); a digit with no entry stays.
//             v.   Leetspeak symbols: a character that is not a digit and has an entry in norm.alternateCharacters is mapped only when it
//                  stands strictly between the chunk's first and last letter-or-digit ("k!ll" -> "kill", while "help!" stays "help!").
//         6c. Join the chunks with spaces and split them as STEP 5 does.
//         6d. Lone digits: a one-digit token whose neighbours on both sides are one-letter tokens is mapped through norm.alternateCharacters
//             ("d 1 e" -> "d i e", "k 1 l l" -> "k i l l"), so STEP 7 can join the letters.
const DIGIT = /^\p{N}$/u;
const LETTER = /^\p{L}$/u;
const WORD_CHAR = /^[\p{L}\p{N}]$/u;
const SEPARATOR = /^[.,:/]$/u;
const COMMA = /^,$/u;
const CURRENCY = /^\p{Sc}$/u;
const PERCENT = /^%$/u;
const WHITESPACE = /\s+/u;

/** Whether ch is one character that re accepts (false past either end of a string). */
function is(re: RegExp, ch: string | undefined): boolean {
	return ch !== undefined && re.test(ch);
}

/** 1 for a one-letter token, -1 for a one-digit token, 0 for anything else. */
function kindOf(token: string | undefined): number {
	if (token === undefined || [...token].length !== 1) return 0;
	return is(LETTER, token) ? 1 : is(DIGIT, token) ? -1 : 0;
}

/** STEPs 6a to 6d on the base-folded alternate string. */
function alternateTokens(folded: string, c: Compiled): string[] {
	let s = folded;
	for (const [key, words] of c.symbols) s = s.split(key).join(SPACE + words + SPACE);
	const chunks = s.split(WHITESPACE).map((chunk) => leetspeak(numbersToWords(splitUnits(chunk, c), c), c));
	const tokens = plainTokens(chunks.join(SPACE));
	return tokens.map((t, i) => (kindOf(t) === -1 && kindOf(tokens[i - 1]) === 1 && kindOf(tokens[i + 1]) === 1 ? (c.alt.get(t) ?? t) : t));
}

/** Where the number starting at i ends (6b ii): its digits, then each comma plus exactly group digits with no digit after them. */
function numberEnd(chs: readonly string[], i: number, group: number): number {
	let j = i;
	while (is(DIGIT, chs[j])) j += 1;
	for (;;) {
		let k = j + 1;
		while (k <= j + group && is(DIGIT, chs[k])) k += 1;
		if (!is(COMMA, chs[j]) || k !== j + 1 + group || is(DIGIT, chs[k])) return j;
		j = k;
	}
}

/** 6b i: one space between a number and a count unit glued to it. */
function splitUnits(chunk: string, c: Compiled): string {
	const chs = [...chunk];
	const out: string[] = [];
	for (let i = 0; i < chs.length; ) {
		if (!is(DIGIT, chs[i])) {
			out.push(chs[i] ?? EMPTY);
			i += 1;
			continue;
		}
		const end = numberEnd(chs, i, c.norm.thousandsGroupDigits);
		out.push(...chs.slice(i, end));
		if (!is(LETTER, chs[i - 1]) && c.units.some((unit) => unit.every((ch, k) => chs[end + k] === ch) && !is(LETTER, chs[end + unit.length]))) out.push(SPACE);
		i = end;
	}
	return out.join(EMPTY);
}

/** 6b ii and iii: amounts become the amount word, then lone numbers of enough digits become the count word. */
function numbersToWords(chunk: string, c: Compiled): string {
	const norm = c.norm;
	const chs = [...chunk];
	const out: string[] = [];
	for (let i = 0; i < chs.length; ) {
		if (!is(DIGIT, chs[i])) {
			out.push(chs[i] ?? EMPTY);
			i += 1;
			continue;
		}
		const end = numberEnd(chs, i, norm.thousandsGroupDigits);
		let stop = end;
		while (is(SEPARATOR, chs[stop]) && is(DIGIT, chs[stop + 1])) for (stop += 1; is(DIGIT, chs[stop]); ) stop += 1;
		const money = is(CURRENCY, chs[i - 1]);
		const percent = is(PERCENT, chs[stop]);
		if (money || percent || stop > end) {
			if (money) out.pop();
			out.push(SPACE + norm.amountWord + SPACE);
			i = percent ? stop + 1 : stop;
			continue;
		}
		const digits = chs.slice(i, end).filter((ch) => is(DIGIT, ch)).length;
		const alone = !is(WORD_CHAR, out[out.length - 1]) && !is(WORD_CHAR, chs[end]);
		out.push(...(alone && digits >= norm.countMinDigits ? [SPACE + norm.countWord + SPACE] : chs.slice(i, end)));
		i = end;
	}
	return out.join(EMPTY);
}

/** 6b iv and v: leetspeak digits beside a letter, then leetspeak symbols strictly inside the chunk's letters and digits. */
function leetspeak(chunk: string, c: Compiled): string {
	const chs = [...chunk];
	const mapped = (ch: string | undefined): string => c.alt.get(ch ?? EMPTY) ?? ch ?? EMPTY;
	for (let i = 0; i < chs.length; ) {
		if (!is(DIGIT, chs[i])) {
			i += 1;
			continue;
		}
		let end = i;
		while (is(DIGIT, chs[end])) end += 1;
		if (is(LETTER, chs[i - 1]) || is(LETTER, chs[end])) for (let k = i; k < end; k += 1) chs[k] = mapped(chs[k]);
		i = end;
	}
	const marks = chs.map((ch) => is(WORD_CHAR, ch));
	const last = marks.lastIndexOf(true);
	for (let k = marks.indexOf(true) + 1; k < last; k += 1) if (!is(DIGIT, chs[k])) chs[k] = mapped(chs[k]);
	return chs.join(EMPTY);
}

// STEP 7: Join runs (both forms, phrases too). Walk the tokens: a run of one-letter tokens of at least norm.letterRunJoinMin joins into one
//         word ("d i e" -> "die", "k.m.s" -> "kms"); a run of one-digit tokens of at least norm.digitRunJoinMin joins into one number
//         ("9 1 1" and "9-1-1" -> "911", "3 0" -> "30"). A letter token and a digit token never share a run; any longer token ends the run.
//         A run shorter than its minimum stays as separate tokens.
function joinRuns(tokens: readonly string[], norm: SafetyNormalizationConfig): string[] {
	const out: string[] = [];
	let run: string[] = [];
	let kind = 0;
	const flush = (): void => {
		const min = kind === 1 ? norm.letterRunJoinMin : norm.digitRunJoinMin;
		out.push(...(run.length > 0 && run.length >= min ? [run.join(EMPTY)] : run));
		run = [];
	};
	for (const token of tokens) {
		const k = kindOf(token);
		if (k !== kind) flush();
		kind = k;
		if (k === 0) out.push(token);
		else run.push(token);
	}
	flush();
	return out;
}

// STEP 8: Joined counts (alternate form only, after STEP 7): a token made only of digits with at least norm.countMinDigits digits becomes
//         norm.countWord ("1 0 0" -> "100" -> the count word; "3 0" -> the count word). The plain form keeps every number as digits.
const ALL_DIGITS = /^\p{N}+$/u;

function countJoined(token: string, norm: SafetyNormalizationConfig): string {
	return ALL_DIGITS.test(token) && [...token].length >= norm.countMinDigits ? norm.countWord : token;
}

// STEP 9: Collapse letter runs (both forms, phrases too). In each token every run of one repeated letter becomes one letter ("killll" ->
//         "kil", "diiie" -> "die"); digits are never collapsed ("100" and "11" stay). Keep words: norm.collapseKeepWords (each folded by
//         STEPs 1 and 5 when compiled) are words whose doubled letter belongs to the word. Compare a token by its letter runs: when its
//         letters with runs cut to one equal a keep word's, in the same order, and each of its runs is at least as long as the keep word's
//         run in that place, the token reads as the keep word ("noose", "nooooose", "nooseee" and "nnoose" read "noose"; "nose" does not).
//         When the token is a keep word followed by a norm.foldSuffixes key (the key with its own runs collapsed, compared on the token's
//         last runs), it reads as the keep word plus that suffix ("nooses" -> "nooses"). Every other token collapses fully. Phrases get the
//         same step, so the phrase "kill myself" is compared as "kil myself" on both sides and "noose" never matches "nose".
const DOUBLED_LETTER = /(\p{L})\1/u;

/** A token's runs: a repeated letter forms one run; every other character is a run of its own. */
function runsOf(token: string): Run[] {
	const runs: Run[] = [];
	for (const ch of token) {
		const last = runs[runs.length - 1];
		if (last !== undefined && last.ch === ch && is(LETTER, ch)) last.len += 1;
		else runs.push({ ch, len: 1 });
	}
	return runs;
}

function runKey(runs: readonly Run[]): string {
	return runs.map((run) => run.ch).join(EMPTY);
}

/** The keep word these runs read as, or null. */
function keepMatch(runs: readonly Run[], c: Compiled): string | null {
	const keep = c.keep.get(runKey(runs));
	return keep !== undefined && keep.runs.every((run, i) => (runs[i]?.len ?? 0) >= run.len) ? keep.word : null;
}

function collapse(token: string, c: Compiled): string {
	if (!DOUBLED_LETTER.test(token)) return token;
	const runs = runsOf(token);
	const kept = keepMatch(runs, c);
	if (kept !== null) return kept;
	for (const suffix of c.suffixRuns) {
		const cut = runs.length - suffix.chars.length;
		if (cut > 0 && suffix.chars.every((ch, k) => runs[cut + k]?.ch === ch)) {
			const base = keepMatch(runs.slice(0, cut), c);
			if (base !== null) return base + suffix.key;
		}
	}
	return runKey(runs);
}

// STEP 10: Rewrites (both forms, phrases too), one left-to-right pass: at each token position the first norm.rewrites entry whose from-words
//          (folded by STEPs 1, 5 and 9 when compiled) equal the next tokens wins; its to-words (folded the same way) are emitted and the scan
//          moves past the matched tokens. Rewritten words are never rescanned. An entry whose from folds to nothing never matches.
//          So "gonnaaa" and "gonna" read "going to", "ion" reads "i dont", "2" reads "to", "w o" reads "without", "every1" reads "everyone".
function rewrite(tokens: readonly string[], c: Compiled): string[] {
	const out: string[] = [];
	for (let i = 0; i < tokens.length; ) {
		const at = i;
		const hit = c.rewrites.get(tokens[at] ?? EMPTY)?.find((entry) => entry.from.every((word, k) => tokens[at + k] === word));
		out.push(...(hit?.to ?? [tokens[at] ?? EMPTY]));
		i += hit?.from.length ?? 1;
	}
	return out;
}

/** Compiles one rewrite entry; an entry whose from folds to nothing is dropped. */
function addRewrite(entry: SafetyRewrite, folded: (word: string) => string[], c: Compiled): void {
	const from = folded(entry.from);
	const first = from[0];
	if (first === undefined) return;
	const list = c.rewrites.get(first) ?? [];
	list.push({ from, to: folded(entry.to) });
	c.rewrites.set(first, list);
}

// STEP 11: Suffix folding (alternate forms only, text and phrases alike). A token ending in a norm.foldSuffixes key loses that suffix when
//          the token has at least the key's value of characters; keys are tried in config order (a key that is '' or whose value is not
//          longer than the key is ignored) and at most one applies. A token in norm.foldKeepWords (folded by STEPs 1, 5 and 9 when compiled)
//          is never folded. With v1 { s: 5 }: "notes" -> "note", "goodbyes" -> "goodbye", "kids" and "this" stay.
function foldSuffix(token: string, c: Compiled): string {
	if (c.foldKeep.has(token)) return token;
	const hit = c.suffixes.find(([key, min]) => token.endsWith(key) && token.length >= min);
	return hit === undefined ? token : token.slice(0, token.length - hit[0].length);
}

// STEP 12: Typo matching (alternate forms only, text and phrases alike, after STEP 11). Key words are norm.fuzzyWords, each folded by STEPs
//          1, 5, 9 and 11 when compiled, kept only when at least norm.fuzzyMinLetters characters long. A token that is itself a key word or is
//          in norm.fuzzyKeepWords (folded the same way) stays. Any other token reads as the one key word it is one typo from (one character
//          missing, one added, one changed, or two neighbouring characters swapped); one typo from two or more key words, it stays.
//          A key word whose length differs from the token's by more than one is never compared. Within one call a repeated token is
//          looked up once; that memo is dropped when the call returns. So "myslf" -> "myself", "suicdal" -> "suicidal"; "pleading" stays.
function typoFix(token: string, c: Compiled, memo: Map<string, string>): string {
	const known = memo.get(token);
	if (known !== undefined) return known;
	let out = token;
	if (!c.fuzzy.has(token) && !c.fuzzyKeep.has(token)) {
		const near = c.fuzzyList.filter((key) => Math.abs(key.length - token.length) <= 1 && oneTypo(token, key));
		if (near.length === 1) out = near[0] ?? token;
	}
	memo.set(token, out);
	return out;
}

/** Whether a and b differ by exactly one missing, added or changed character, or one swap of two neighbours. */
function oneTypo(a: string, b: string): boolean {
	if (a === b) return false;
	const [short, long] = a.length <= b.length ? [a, b] : [b, a];
	let i = 0;
	while (i < short.length && short[i] === long[i]) i += 1;
	if (short.length !== long.length) return long.length - short.length === 1 && short.slice(i) === long.slice(i + 1);
	if (short.slice(i + 1) === long.slice(i + 1)) return true;
	return short[i] === long[i + 1] && short[i + 1] === long[i] && short.slice(i + 1 + 1) === long.slice(i + 1 + 1);
}

// STEP 13: Compile once per norm object (an identity-keyed Map, so a frozen config is never written): the character map of STEP 1, the
//          folded symbol keys, count units, keep words, rewrites, suffix keys, fold-keep words and typo key words, and a per-config map of
//          each phrase's forms. The memo only saves work: the same input always gives the same output.
const compiledByConfig = new Map<SafetyNormalizationConfig, Compiled>();

function compile(norm: SafetyNormalizationConfig): Compiled {
	const known = compiledByConfig.get(norm);
	if (known !== undefined) return known;
	const c: Compiled = {
		norm, chars: charMap(norm), look: new Map(Object.entries(norm.lookalikeLetters)), alt: new Map(Object.entries(norm.alternateCharacters)),
		symbols: [], units: [], keep: new Map(), suffixRuns: [], rewrites: new Map(), suffixes: [], foldKeep: new Set(), fuzzy: new Set(),
		fuzzyList: [], fuzzyKeep: new Set(), phrases: new Map()
	};
	for (const [key, words] of Object.entries(norm.symbolWords)) if (foldBase(key, c) !== EMPTY) c.symbols.push([foldBase(key, c), words]);
	c.units = norm.countUnits.map((unit) => [...foldBase(unit, c)]).filter((unit) => unit.length > 0).sort((x, y) => y.length - x.length);
	for (const word of norm.collapseKeepWords) for (const token of plainTokens(foldBase(word, c))) c.keep.set(runKey(runsOf(token)), { word: token, runs: runsOf(token) });
	for (const key of Object.keys(norm.foldSuffixes)) if (key !== EMPTY) c.suffixRuns.push({ key, chars: runsOf(key).map((run) => run.ch) });
	const folded = (word: string): string[] => plainTokens(foldBase(word, c)).map((token) => collapse(token, c));
	for (const entry of norm.rewrites) addRewrite(entry, folded, c);
	for (const [key, min] of Object.entries(norm.foldSuffixes)) if (key !== EMPTY && min > key.length) c.suffixes.push([key, min]);
	for (const word of norm.foldKeepWords) for (const token of folded(word)) c.foldKeep.add(token);
	const keyed = (word: string): string[] => folded(word).map((token) => foldSuffix(token, c));
	for (const word of norm.fuzzyWords) for (const token of keyed(word)) if (token.length >= norm.fuzzyMinLetters) c.fuzzy.add(token);
	for (const word of norm.fuzzyKeepWords) for (const token of keyed(word)) c.fuzzyKeep.add(token);
	c.fuzzyList = [...c.fuzzy];
	compiledByConfig.set(norm, c);
	return c;
}

// STEP 14: textForms(text, norm) returns [plain, alternate], each joined by single spaces. Empty or all-punctuation text gives ['', ''].
//          Plain: STEP 2 -> STEP 3 -> STEP 1 -> STEP 4 (digits) -> STEP 5 -> STEP 7 -> STEP 9 -> STEP 10.
//          Alternate: STEP 2 -> STEP 4 (delete) -> STEP 3 -> STEP 1 -> STEP 6 -> STEP 7 -> STEP 8 -> STEP 9 -> STEP 10 -> STEP 11 -> STEP 12.
//          The classifier counts a phrase present when it is present in either form.
export function textForms(text: string, norm: SafetyNormalizationConfig): readonly string[] {
	const c = compile(norm);
	const kept = caseKept(text, c);
	const plainBase = foldBase(caseRewrites(kept, norm), c).replace(INVISIBLE_BETWEEN_DIGITS, EMPTY);
	const plain = rewrite(joinRuns(plainTokens(plainBase), norm).map((token) => collapse(token, c)), c);
	const alternateBase = foldBase(caseRewrites(kept.replace(INVISIBLE, EMPTY), norm), c);
	const joined = joinRuns(alternateTokens(alternateBase, c), norm).map((token) => countJoined(token, norm));
	const memo = new Map<string, string>();
	const alternate = rewrite(joined.map((token) => collapse(token, c)), c).map((token) => typoFix(foldSuffix(token, c), c, memo));
	return [plain.join(SPACE), alternate.join(SPACE)];
}

// STEP 15: phraseForms(phrase, norm) returns [plain, alternate], remembered per config. Plain: STEP 1 -> STEP 5 -> STEP 7 -> STEP 9 ->
//          STEP 10 (no STEPs 2 to 4: phrases are written lowercase in plain letters). Alternate: the plain tokens -> STEP 11 -> STEP 12. A
//          phrase holds no emoji, leetspeak or numbers to count, so STEP 6 and STEP 8 would change nothing in it. phraseForm(phrase, norm)
//          returns phraseForms(phrase, norm)[0].
export function phraseForms(phrase: string, norm: SafetyNormalizationConfig): readonly string[] {
	const c = compile(norm);
	const known = c.phrases.get(phrase);
	if (known !== undefined) return known;
	const plain = rewrite(joinRuns(plainTokens(foldBase(phrase, c)), norm).map((token) => collapse(token, c)), c);
	const memo = new Map<string, string>();
	const forms = Object.freeze([plain.join(SPACE), plain.map((token) => typoFix(foldSuffix(token, c), c, memo)).join(SPACE)]);
	c.phrases.set(phrase, forms);
	return forms;
}

export function phraseForm(phrase: string, norm: SafetyNormalizationConfig): string {
	return phraseForms(phrase, norm)[0] ?? EMPTY;
}
