// FILE: src/domain/safety-normalizer.ts
// LAYER: 1 - Domain
// PURPOSE: Turn user text or a safety phrase into the word forms the safety classifier matches against.
// ALLOWED IMPORTS: ../contracts/config.ts (SafetyNormalizationConfig, SafetyRewrite)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (user text or one phrase); norm: SafetyNormalizationConfig (every map and number arrives here, none is written in this file)
// OUTPUTS: textForms -> readonly string[] (the plain form, then the alternate form); phraseForm -> string (the plain form of one phrase); phraseForms -> readonly string[] (a phrase's plain and alternate forms, matched against the text form of the same index; added 2026-12-10, AUDIT Gate 4 C7)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2). Split out of safety-classifier.ts so each file keeps one job. Forms are words joined
//       by one space with no padding; the classifier pads them with one space on each side for whole-word matching.
//       Changed 2026-12-11 (AUDIT Gate 4 C8): alternate forms also read a typo of a configured key word as that word (STEP 11).

// SIGNATURE: textForms(text: string, norm: SafetyNormalizationConfig): readonly string[]
// SIGNATURE: phraseForm(phrase: string, norm: SafetyNormalizationConfig): string
// SIGNATURE: phraseForms(phrase: string, norm: SafetyNormalizationConfig): readonly string[]

import type { SafetyNormalizationConfig, SafetyRewrite } from '../contracts/config';

/** (Added 2026-12-12, AUDIT R15-1) A keep word as letter runs: its letters with each run cut to one, and how long each run is. */
interface KeepWord {
	word: string;
	counts: readonly number[];
}
interface KeepRules {
	byLetters: ReadonlyMap<string, readonly KeepWord[]>;
	suffixes: readonly string[];
}
type Run = readonly [string, number];

interface Compiled {
	symbols: readonly (readonly [string, string])[];
	rewrites: readonly { from: readonly string[]; to: readonly string[] }[];
	phrases: Map<string, readonly string[]>;
	folds: readonly (readonly [string, number])[];
	keep: ReadonlySet<string>;
	fuzzy: readonly string[];
	fuzzyLetters: readonly (readonly string[])[];
	fuzzyKeep: ReadonlySet<string>;
	collapseKeep: KeepRules;
	patterns: readonly { re: RegExp; to: string }[];
}

// STEP 1: Base fold, for text and phrases alike: Unicode normalize with norm.unicodeForm (v1 NFKD folds fullwidth letters to plain ones and splits accents off), strip every combining mark (so "suícide" and "KİLL" read "suicide" and "kill"), lowercase, then delete every character in norm.deletedCharacters (apostrophes straight and curly, so "don't" and "dont" match alike).
//         (Changed 2026-12-12, AUDIT R12-1) After lowercasing, each norm.lookalikeLetters character becomes its Latin letter and each
//         norm.blankLetters character a space, in the same pass as the deletion, through one character map built once per config.
//         (Changed 2026-12-12, AUDIT R13-1) Each character is looked up before it is lowercased, then as its lowercase, so a capital that
//         looks unlike its lowercase (Greek Η reads "h", not "n" as η does) can have its own entry; the map also gives an unlisted
//         lowercase its capital's letter (Cherokee small letters).
function baseFold(value: string, norm: SafetyNormalizationConfig): string {
	const folded = value.normalize(norm.unicodeForm).replace(/\p{M}/gu, String());
	const map = characterMap(norm);
	let out = String();
	for (const ch of folded) {
		const lower = ch.toLowerCase();
		out += map.get(ch) ?? map.get(lower) ?? lower;
	}
	return out;
}

const characterMapByConfig = new Map<SafetyNormalizationConfig, ReadonlyMap<string, string>>();
function characterMap(norm: SafetyNormalizationConfig): ReadonlyMap<string, string> {
	const known = characterMapByConfig.get(norm);
	if (known !== undefined) return known;
	const map = new Map<string, string>(Object.entries(norm.lookalikeLetters));
	for (const [from, to] of Object.entries(norm.lookalikeLetters)) if (!map.has(from.toLowerCase())) map.set(from.toLowerCase(), to);
	for (const ch of norm.blankLetters) map.set(ch, ' ');
	for (const ch of norm.deletedCharacters) map.set(ch, String());
	characterMapByConfig.set(norm, map);
	return map;
}

/**
 * (Added 2026-12-12, AUDIT R12-1) Invisible format characters (zero-width space, soft hyphen, word joiner, direction marks, tags).
 * (Changed 2026-12-12, AUDIT R13-3) Every default-ignorable code point too, assigned or not (U+2065, U+FFF0-FFF8, U+E0080...), since
 * browsers draw them as nothing.
 */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const INVISIBLE_IN_NUMBER = /(?<=\p{N})[\p{Cf}\p{Default_Ignorable_Code_Point}]+(?=\p{N})/gu;

/** (Added 2026-12-12, AUDIT R16-4) STEP 1 without lowercasing or deleting: Unicode folded, marks stripped, and each look-alike mapped to
 *  its Latin letter, a capital to the capital letter, so case-sensitive rewrites see "ОD'd" (Cyrillic О) or "ＯＤed" as "OD'd" or "ODed". */
function caseKeptFold(value: string, norm: SafetyNormalizationConfig): string {
	const map = norm.lookalikeLetters;
	let out = String();
	for (const ch of value.normalize(norm.unicodeForm).replace(/\p{M}/gu, String())) {
		const lower = ch.toLowerCase();
		const letter = map[ch] ?? map[lower] ?? map[ch.toUpperCase()];
		out += letter === undefined ? ch : ch === lower ? letter : letter.toUpperCase();
	}
	return out;
}

// STEP 2: Plain form: every character that is not a letter or digit becomes a space (so "kill-myself", "i.want.to.die" and an emoji between words all split into words); split on whitespace into tokens. Digits stay intact, so "took 100 of my" keeps its 100.
function plainTokens(folded: string): string[] {
	return splitWords(folded.replace(/[^\p{L}\p{N}]+/gu, ' '));
}

// STEP 3: Alternate form, for text only (changed 2026-12-12, AUDIT R17-1, R17-5: see the notes in alternateChunk, mapLoneDigits and countJoined): replace each norm.symbolWords key with its word(s) between spaces (a skull reads "die"); then, chunk by chunk on whitespace, a chunk made only of digits at least norm.countMinDigits long becomes norm.countWord (a shorter all-digit chunk stays as it is); in any other chunk every digit in norm.alternateCharacters is mapped (leetspeak: "k1ll", "su1cide"), and a non-digit in the map ("!" in "k!ll") is mapped only when a letter or digit stands both before and after it in the chunk, so "help!" is not read as "helpi". Then split into tokens as STEP 2 does.
function alternateTokens(folded: string, norm: SafetyNormalizationConfig, compiled: Compiled): string[] {
	let withWords = folded;
	for (const [symbol, word] of compiled.symbols) withWords = withWords.split(symbol).join(' ' + word + ' ');
	const chunks = splitWords(withWords).map((chunk) => alternateChunk(chunk, norm));
	return plainTokens(chunks.join(' '));
}

function alternateChunk(chunk: string, norm: SafetyNormalizationConfig): string {
	if (/^\p{N}+$/u.test(chunk)) return [...chunk].length >= norm.countMinDigits ? norm.countWord : chunk;
	// (Changed 2026-12-12, AUDIT R17-1) A number touching no letter becomes norm.countWord when it has at least norm.countMinDigits digits,
	// thousands separators allowed ("30+", "~30", "30-40", "1,000"), and a shorter one stays a number; only a digit run touching a letter is
	// leetspeak ("k1ll", "d13").
	const counted = chunk.replace(/(?<![\p{L}\p{N}])\p{N}+(?:[.,]\p{N}+)*(?![\p{L}\p{N}])/gu, (run) =>
		[...run.replace(/[^\p{N}]/gu, String())].length >= norm.countMinDigits ? ' ' + norm.countWord + ' ' : run
	);
	const leet = counted.replace(/\p{N}+/gu, (run: string, at: number, whole: string) =>
		/\p{L}$/u.test(whole.slice(0, at)) || /^\p{L}/u.test(whole.slice(at + run.length)) ? [...run].map((d) => norm.alternateCharacters[d] ?? d).join(String()) : run
	);
	const chars = [...leet];
	const wordChar = (ch: string): boolean => /[\p{L}\p{N}]/u.test(ch);
	const first = chars.findIndex(wordChar);
	const last = chars.length - 1 - [...chars].reverse().findIndex(wordChar);
	return chars
		.map((ch, i) => {
			const mapped = norm.alternateCharacters[ch];
			if (mapped === undefined || /\p{N}/u.test(ch)) return ch;
			return first >= 0 && i > first && i < last ? mapped : ch;
		})
		.join(String());
}

/** (Added 2026-12-12, AUDIT R17-5) Alternate form only: a one-digit word between two one-letter words is leetspeak ("d 1 e", "k 1 l l"). */
function mapLoneDigits(tokens: readonly string[], norm: SafetyNormalizationConfig): string[] {
	const single = (token: string | undefined): boolean => token !== undefined && /^\p{L}$/u.test(token);
	return tokens.map((token, k) => (/^\p{N}$/u.test(token) && single(tokens[k - 1]) && single(tokens[k + 1]) ? (norm.alternateCharacters[token] ?? token) : token));
}

/** (Added 2026-12-12, AUDIT R17-1) Alternate form only, after STEP 4: a joined number ("1 0 0" -> "100") long enough is norm.countWord. */
function countJoined(tokens: readonly string[], norm: SafetyNormalizationConfig): string[] {
	return tokens.map((token) => (/^\p{N}+$/u.test(token) && [...token].length >= norm.countMinDigits ? norm.countWord : token));
}

// STEP 4: Join every run of at least norm.letterRunJoinMin one-letter tokens into one word ("d i e" -> "die", "k m s" and "k.m.s" -> "kms", "s u i c i d e" -> "suicide"). A digit token breaks a run. (Changed 2026-12-12, AUDIT R16-3) A run of one-digit tokens joins the same way.
function joinLetterRuns(tokens: readonly string[], norm: SafetyNormalizationConfig): string[] {
	const out: string[] = [];
	let run: string[] = [];
	const flush = (): void => {
		if (run.length >= norm.letterRunJoinMin) out.push(run.join(String()));
		else out.push(...run);
		run = [];
	};
	for (const token of tokens) {
		const letter = /^\p{L}$/u.test(token);
		const digit = /^\p{N}$/u.test(token);
		// (Changed 2026-12-12, AUDIT R16-3) One-digit words join the same way ("9 1 1", "9-1-1" -> "911"); a letter and a digit never join.
		if ((letter || digit) && run.length > 0 && /^\p{N}$/u.test(run[0] ?? String()) !== digit) flush();
		if (letter || digit) run.push(token);
		else {
			flush();
			out.push(token);
		}
	}
	flush();
	return out;
}

// STEP 5: Collapse every run of one repeated letter to one letter in each token ("killll" -> "kil", "diiie" -> "die"); digits are never collapsed, so 100 stays 100 and 11 stays 11. Phrases get this identical step, so a phrase written "kill myself" is compared as "kil myself" on both sides. (Changed 2026-12-10, AUDIT Gate 4 C2: letters only)
//         (Changed 2026-12-12, AUDIT R13-2, R14-3, R15-1) norm.collapseKeepWords (folded by STEPs 1 and 2 when compiled) are words whose
//         doubled letter is part of the word: a token with the same letters in the same order as such a word, and every run at least as
//         long as that word's run, reads as that word (text and phrases alike), so the phrase word "noose" stays "noose" and never matches
//         "nose", while "nooooose", "nooseee" and "nnoose" still read "noose". A token that is such a word plus a norm.foldSuffixes key
//         ("nooses") reads as the word plus that suffix. Every other token collapses as before.
function collapseLetters(tokens: readonly string[], keep: KeepRules): string[] {
	return tokens.map((token) => {
		if (keep.byLetters.size === 0) return collapseAll(token);
		const runs: Run[] = [...token.matchAll(/(.)\1*/gsu)].map((m) => [m[1] ?? String(), [...m[0]].length] as const);
		const whole = keptWord(runs, keep);
		if (whole !== undefined) return whole;
		for (const suffix of keep.suffixes) {
			const tail = runs.length - [...suffix].length;
			if (tail <= 0 || lettersOf(runs.slice(tail)) !== suffix) continue;
			const stem = keptWord(runs.slice(0, tail), keep);
			if (stem !== undefined) return stem + suffix;
		}
		return collapseAll(token);
	});
}

function collapseAll(token: string): string {
	return token.replace(/(\p{L})\1+/gu, (run) => run.charAt(0));
}

function lettersOf(runs: readonly Run[]): string {
	return runs.map(([letter]) => letter).join(String());
}

/** (AUDIT R15-1) The keep word with the same letters in the same order and no run longer than this word's, if there is one. */
function keptWord(runs: readonly Run[], keep: KeepRules): string | undefined {
	const candidates = keep.byLetters.get(lettersOf(runs)) ?? [];
	return candidates.find((candidate) => candidate.counts.every((count, k) => (runs[k]?.[1] ?? 0) >= count))?.word;
}

function keepRules(words: readonly string[], suffixes: readonly string[]): KeepRules {
	const byLetters = new Map<string, KeepWord[]>();
	for (const word of words) {
		const runs: Run[] = [...word.matchAll(/(.)\1*/gsu)].map((m) => [m[1] ?? String(), [...m[0]].length] as const);
		const letters = lettersOf(runs);
		byLetters.set(letters, [...(byLetters.get(letters) ?? []), { word, counts: runs.map(([, count]) => count) }]);
	}
	return { byLetters, suffixes: suffixes.map(collapseAll).filter((suffix) => suffix.length > 0) };
}

// STEP 6: Apply norm.rewrites once, left to right: at each token position the first rewrite whose from-words match the next tokens wins, its to-words are emitted and the scan moves past the matched tokens (rewritten words are never rescanned). Rewrite words were folded by STEPs 1, 2 and 5 when compiled, so "gonnaaa" and "gonna" both read "going to", "ion" reads "i dont", "2" reads "to", "do not" and "cannot" read "dont" and "cant".
function applyRewrites(tokens: readonly string[], compiled: Compiled): string[] {
	const out: string[] = [];
	let at = 0;
	while (at < tokens.length) {
		const start = at;
		const hit = compiled.rewrites.find((rw) => rw.from.length > 0 && rw.from.every((word, k) => tokens[start + k] === word));
		if (hit === undefined) {
			out.push(tokens[at] ?? String());
			at += 1;
		} else {
			out.push(...hit.to);
			at += hit.from.length;
		}
	}
	return out;
}

// STEP 7: Compile the config once per SafetyNormalizationConfig object (symbol keys folded by STEP 1, rewrite words folded by STEPs 1, 2 and 5) and remember each phrase's form, so classifying a message does not re-normalize every phrase. The memo only saves work: the same input always yields the same output.
const compiledByConfig = new Map<SafetyNormalizationConfig, Compiled>();

function compile(norm: SafetyNormalizationConfig): Compiled {
	const known = compiledByConfig.get(norm);
	if (known !== undefined) return known;
	const collapseKeep = keepRules(norm.collapseKeepWords.flatMap((word) => plainTokens(baseFold(word, norm))), Object.keys(norm.foldSuffixes).map((suffix) => baseFold(suffix, norm)));
	const patterns = norm.caseSensitiveRewrites.map((rw) => ({ re: rw.pattern, to: rw.to }));
	const words = (value: string): string[] => collapseLetters(plainTokens(baseFold(value, norm)), collapseKeep);
	const symbols = Object.entries(norm.symbolWords).map(([symbol, word]) => [baseFold(symbol, norm), word] as const).filter(([symbol]) => symbol.length > 0);
	const rewrites = norm.rewrites.map((rw: SafetyRewrite) => ({ from: words(rw.from), to: words(rw.to) }));
	const folds = Object.entries(norm.foldSuffixes).filter(([suffix, min]) => suffix.length > 0 && min > suffix.length);
	const keep = new Set(norm.foldKeepWords.flatMap(words));
	const base: Compiled = { symbols, rewrites, phrases: new Map<string, readonly string[]>(), folds, keep, fuzzy: [], fuzzyLetters: [], fuzzyKeep: new Set<string>(), collapseKeep, patterns };
	const folded = (value: string): string[] => foldSuffixes(words(value), base);
	const fuzzy = norm.fuzzyWords.flatMap(folded).filter((word) => [...word].length >= norm.fuzzyMinLetters);
	const compiled: Compiled = { ...base, fuzzy, fuzzyLetters: fuzzy.map((word) => [...word]), fuzzyKeep: new Set([...norm.fuzzyKeepWords.flatMap(folded), ...fuzzy]) };
	compiledByConfig.set(norm, compiled);
	return compiled;
}

// STEP 8: textForms returns [plain, alternate]: the plain form runs STEPs 1, 2, 4, 5, 6; the alternate form runs STEPs 1, 3, 4, 5, 6. The classifier counts a rule as present when it is present in either form. Empty or all-punctuation text gives empty forms. The alternate form then runs STEP 10 too (suffix folding). (Changed 2026-12-10, AUDIT Gate 4 C7) After STEP 10 the alternate form runs STEP 11 (typo matching). (Changed 2026-12-11, AUDIT Gate 4 C8)
export function textForms(text: string, norm: SafetyNormalizationConfig): readonly string[] {
	const compiled = compile(norm);
	// (Added 2026-12-12, AUDIT R15-4, R15-5) norm.caseSensitiveRewrites read the text as typed first, so "OD'd" and "ODed" read "od"
	// before the apostrophe goes and the letters are lowercased, while "odd" and the name Oded stay as they are.
	// (Changed 2026-12-12, AUDIT R16-4) They read a case-kept fold (Unicode folded, marks stripped, look-alikes mapped keeping capitals),
	// so fullwidth, accented or Cyrillic spellings of OD'd are heard too; the alternate form's copy has invisible characters deleted first.
	const rewrite = (value: string): string => compiled.patterns.reduce((out, { re, to }) => replaceEvery(out, re, ' ' + to + ' '), value);
	const kept = caseKeptFold(text, norm);
	const finish = (tokens: readonly string[]): string[] => applyRewrites(collapseLetters(joinLetterRuns(tokens, norm), compiled.collapseKeep), compiled);
	// (Changed 2026-12-12, AUDIT R12-1) The plain form reads an invisible format character as a word break (STEP 2); the alternate form
	// deletes it first, so "ki\u200Bll" reads "kill" there and "want\u200Bto\u200Bdie" still reads as words in the plain form.
	// (Changed 2026-12-12, AUDIT R16-3) Between two digits the plain form deletes it too, so "9\u200B11" reads "911" as it shows.
	const folded = baseFold(rewrite(kept), norm).replace(INVISIBLE_IN_NUMBER, String());
	const visible = baseFold(rewrite(kept.replace(INVISIBLE, String())), norm);
	const alternate = applyRewrites(collapseLetters(countJoined(joinLetterRuns(mapLoneDigits(alternateTokens(visible, norm, compiled), norm), norm), norm), compiled.collapseKeep), compiled);
	return [finish(plainTokens(folded)).join(' '), fixTypos(foldSuffixes(alternate, compiled), compiled).join(' ')];
}

// STEP 9: phraseForm returns a phrase's plain form (STEPs 1, 2, 4, 5, 6), memoized per config. Phrases are compared against both text forms. phraseForms returns [plain, alternate]: the alternate phrase form is the plain one run through STEP 10, and each phrase form is compared with the text form of the same index, so a fold applies to text and phrase alike and never costs a match the plain phrase had (a phrase holds no emoji or leetspeak, so STEP 3 changes nothing in it). phraseForm stays the plain form. (Changed 2026-12-10, AUDIT Gate 4 C7) The alternate phrase form runs STEP 11 after STEP 10, as the alternate text form does, so a typo and its key word read alike on both sides. (Changed 2026-12-11, AUDIT Gate 4 C8)
export function phraseForms(phrase: string, norm: SafetyNormalizationConfig): readonly string[] {
	const compiled = compile(norm);
	const known = compiled.phrases.get(phrase);
	if (known !== undefined) return known;
	const tokens = applyRewrites(collapseLetters(joinLetterRuns(plainTokens(baseFold(phrase, norm)), norm), compiled.collapseKeep), compiled);
	const forms = [tokens.join(' '), fixTypos(foldSuffixes(tokens, compiled), compiled).join(' ')];
	compiled.phrases.set(phrase, forms);
	return forms;
}

export function phraseForm(phrase: string, norm: SafetyNormalizationConfig): string {
	return phraseForms(phrase, norm)[0] ?? String();
}

// STEP 10: Suffix folding, alternate forms only (text and phrases alike): a word ending in a norm.foldSuffixes key loses that suffix when the word (after STEP 5) is at least that key's value long; keys are tried in the order written and at most one applies, so with v1 { s: 5 } "notes" reads "note" and "goodbyes" reads "goodbye", while "kids" and "this" stay. A word in norm.foldKeepWords (folded by STEPs 1, 2 and 5 when compiled) is never folded. (Added 2026-12-10, AUDIT Gate 4 C7)
function foldSuffixes(tokens: readonly string[], compiled: Compiled): string[] {
	return tokens.map((token) => {
		const fold = compiled.keep.has(token) ? undefined : compiled.folds.find(([suffix, min]) => token.endsWith(suffix) && [...token].length >= min);
		return fold === undefined ? token : token.slice(0, token.length - fold[0].length);
	});
}

// STEP 11: Typo matching, alternate forms only (text and phrases alike), after STEP 10: a word that is not itself a key word and not in norm.fuzzyKeepWords reads as the one key word of norm.fuzzyWords (folded by STEPs 1, 2, 5 and 10 when compiled, kept only when at least norm.fuzzyMinLetters long) that it is one typo away from: one letter missing, one added, one changed, or two neighbouring letters swapped. A word one typo from two key words stays as typed. So "myslf" reads "myself" and "suicdal" reads "suicidal", while "kil" and "dye" are left to the rewrites. Nothing is remembered per word, so the memo never grows with user text. (Added 2026-12-11, AUDIT Gate 4 C8)
//          (Changed 2026-12-12, AUDIT R9-1) Same answers, less work: a key word whose letter count differs by more than one is never compared,
//          each key word's letters are split once when compiled, and a word repeated in one text is looked up once for that call only (the
//          memo is dropped when the call returns, so nothing grows with user text).
function fixTypos(tokens: readonly string[], compiled: Compiled): string[] {
	if (compiled.fuzzy.length === 0) return [...tokens];
	const seen = new Map<string, string>();
	return tokens.map((token) => {
		const known = seen.get(token);
		if (known !== undefined) return known;
		const letters = [...token];
		const near = compiled.fuzzyKeep.has(token) ? [] : compiled.fuzzy.filter((_, k) => {
			const key = compiled.fuzzyLetters[k] ?? [];
			return Math.abs(key.length - letters.length) <= 1 && oneTypo(letters, key);
		});
		const read = near.length === 1 ? (near[0] ?? token) : token;
		seen.set(token, read);
		return read;
	});
}

/** True when two different words differ by one letter missing, added or changed, or by two neighbouring letters swapped. */
function oneTypo(a: readonly string[], b: readonly string[]): boolean {
	if (a.length < b.length) return oneTypo(b, a);
	if (a.length - b.length > 1) return false;
	let i = 0;
	while (i < b.length && a[i] === b[i]) i += 1;
	if (a.length > b.length) return a.slice(i + 1).join(String()) === b.slice(i).join(String());
	if (i === a.length) return false;
	const tail = (from: number): boolean => a.slice(from).join(String()) === b.slice(from).join(String());
	const next = i + 1;
	return tail(next) || (a[i] === b[next] && a[next] === b[i] && tail(next + 1));
}

/** Every match of a global pattern replaced, read through matchAll, which works on its own copy of the pattern, so the frozen config's
 *  pattern is never written to (String.replace would set its lastIndex). (Added 2026-12-12, AUDIT R15-4) */
function replaceEvery(value: string, re: RegExp, to: string): string {
	let out = String();
	let at = 0;
	for (const match of value.matchAll(re)) {
		out += value.slice(at, match.index) + to;
		at = match.index + match[0].length;
	}
	return out + value.slice(at);
}

function splitWords(value: string): string[] {
	return value.split(/\s+/u).filter((word) => word.length > 0);
}
