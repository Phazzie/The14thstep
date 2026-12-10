// FILE: src/domain/safety-normalizer.ts
// LAYER: 1 - Domain
// PURPOSE: Turn user text or a safety phrase into the word forms the safety classifier matches against.
// ALLOWED IMPORTS: ../contracts/config.ts (SafetyNormalizationConfig, SafetyRewrite)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (user text or one phrase); norm: SafetyNormalizationConfig (every map and number arrives here, none is written in this file)
// OUTPUTS: textForms -> readonly string[] (the plain form, then the alternate form); phraseForm -> string (the plain form of one phrase)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2). Split out of safety-classifier.ts so each file keeps one job. Forms are words joined
//       by one space with no padding; the classifier pads them with one space on each side for whole-word matching.

// SIGNATURE: textForms(text: string, norm: SafetyNormalizationConfig): readonly string[]
// SIGNATURE: phraseForm(phrase: string, norm: SafetyNormalizationConfig): string

import type { SafetyNormalizationConfig, SafetyRewrite } from '../contracts/config';

interface Compiled {
	symbols: readonly (readonly [string, string])[];
	rewrites: readonly { from: readonly string[]; to: readonly string[] }[];
	phrases: Map<string, string>;
}

// STEP 1: Base fold, for text and phrases alike: Unicode normalize with norm.unicodeForm (v1 NFKD folds fullwidth letters to plain ones and splits accents off), strip every combining mark (so "suícide" and "KİLL" read "suicide" and "kill"), lowercase, then delete every character in norm.deletedCharacters (apostrophes straight and curly, so "don't" and "dont" match alike).
function baseFold(value: string, norm: SafetyNormalizationConfig): string {
	const folded = value.normalize(norm.unicodeForm).replace(/\p{M}/gu, String()).toLowerCase();
	return [...folded].filter((ch) => !norm.deletedCharacters.includes(ch)).join(String());
}

// STEP 2: Plain form: every character that is not a letter or digit becomes a space (so "kill-myself", "i.want.to.die" and an emoji between words all split into words); split on whitespace into tokens. Digits stay intact, so "took 100 of my" keeps its 100.
function plainTokens(folded: string): string[] {
	return splitWords(folded.replace(/[^\p{L}\p{N}]+/gu, ' '));
}

// STEP 3: Alternate form, for text only: replace each norm.symbolWords key with its word(s) between spaces (a skull reads "die"); then, chunk by chunk on whitespace, a chunk made only of digits at least norm.countMinDigits long becomes norm.countWord (a shorter all-digit chunk stays as it is); in any other chunk every digit in norm.alternateCharacters is mapped (leetspeak: "k1ll", "su1cide"), and a non-digit in the map ("!" in "k!ll") is mapped only when a letter or digit stands both before and after it in the chunk, so "help!" is not read as "helpi". Then split into tokens as STEP 2 does.
function alternateTokens(folded: string, norm: SafetyNormalizationConfig, compiled: Compiled): string[] {
	let withWords = folded;
	for (const [symbol, word] of compiled.symbols) withWords = withWords.split(symbol).join(' ' + word + ' ');
	const chunks = splitWords(withWords).map((chunk) => alternateChunk(chunk, norm));
	return plainTokens(chunks.join(' '));
}

function alternateChunk(chunk: string, norm: SafetyNormalizationConfig): string {
	if (/^\p{N}+$/u.test(chunk)) return [...chunk].length >= norm.countMinDigits ? norm.countWord : chunk;
	const chars = [...chunk];
	const wordChar = (ch: string): boolean => /[\p{L}\p{N}]/u.test(ch);
	const first = chars.findIndex(wordChar);
	const last = chars.length - 1 - [...chars].reverse().findIndex(wordChar);
	return chars
		.map((ch, i) => {
			const mapped = norm.alternateCharacters[ch];
			if (mapped === undefined) return ch;
			return /\p{N}/u.test(ch) || (first >= 0 && i > first && i < last) ? mapped : ch;
		})
		.join(String());
}

// STEP 4: Join every run of at least norm.letterRunJoinMin one-letter tokens into one word ("d i e" -> "die", "k m s" and "k.m.s" -> "kms", "s u i c i d e" -> "suicide"). A digit token breaks a run.
function joinLetterRuns(tokens: readonly string[], norm: SafetyNormalizationConfig): string[] {
	const out: string[] = [];
	let run: string[] = [];
	const flush = (): void => {
		if (run.length >= norm.letterRunJoinMin) out.push(run.join(String()));
		else out.push(...run);
		run = [];
	};
	for (const token of tokens) {
		if (/^\p{L}$/u.test(token)) run.push(token);
		else {
			flush();
			out.push(token);
		}
	}
	flush();
	return out;
}

// STEP 5: Collapse every run of one repeated letter to one letter in each token ("killll" -> "kil", "diiie" -> "die"); digits are never collapsed, so 100 stays 100 and 11 stays 11. Phrases get this identical step, so a phrase written "kill myself" is compared as "kil myself" on both sides. (Changed 2026-12-10, AUDIT Gate 4 C2: letters only)
function collapseLetters(tokens: readonly string[]): string[] {
	return tokens.map((token) => token.replace(/(\p{L})\1+/gu, (run) => run.charAt(0)));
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
	const words = (value: string): string[] => collapseLetters(plainTokens(baseFold(value, norm)));
	const symbols = Object.entries(norm.symbolWords).map(([symbol, word]) => [baseFold(symbol, norm), word] as const).filter(([symbol]) => symbol.length > 0);
	const rewrites = norm.rewrites.map((rw: SafetyRewrite) => ({ from: words(rw.from), to: words(rw.to) }));
	const compiled: Compiled = { symbols, rewrites, phrases: new Map<string, string>() };
	compiledByConfig.set(norm, compiled);
	return compiled;
}

// STEP 8: textForms returns [plain, alternate]: the plain form runs STEPs 1, 2, 4, 5, 6; the alternate form runs STEPs 1, 3, 4, 5, 6. The classifier counts a rule as present when it is present in either form. Empty or all-punctuation text gives empty forms.
export function textForms(text: string, norm: SafetyNormalizationConfig): readonly string[] {
	const compiled = compile(norm);
	const folded = baseFold(text, norm);
	const finish = (tokens: readonly string[]): string => applyRewrites(collapseLetters(joinLetterRuns(tokens, norm)), compiled).join(' ');
	return [finish(plainTokens(folded)), finish(alternateTokens(folded, norm, compiled))];
}

// STEP 9: phraseForm returns a phrase's plain form (STEPs 1, 2, 4, 5, 6), memoized per config. Phrases are compared against both text forms.
export function phraseForm(phrase: string, norm: SafetyNormalizationConfig): string {
	const compiled = compile(norm);
	const known = compiled.phrases.get(phrase);
	if (known !== undefined) return known;
	const form = applyRewrites(collapseLetters(joinLetterRuns(plainTokens(baseFold(phrase, norm)), norm)), compiled).join(' ');
	compiled.phrases.set(phrase, form);
	return form;
}

function splitWords(value: string): string[] {
	return value.split(/\s+/u).filter((word) => word.length > 0);
}
