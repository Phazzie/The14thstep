// FILE: src/wiring/content/safety-normalization.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the maps the safety classifier uses to normalize user text before matching.
// ALLOWED IMPORTS: src/contracts/config.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: SafetyNormalizationConfig, COUNT_WORD (the word a long number reads as, for rule groups), EMOJI_MARKERS (the marker word each method or death emoji emits, for rules; added 2026-12-11, AUDIT Gate 4 C8)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2). Every map lives here so src/domain/safety-normalizer.ts holds none.

import type { SafetyNormalizationConfig } from '../../contracts/config';

// STEP 1: unicodeForm NFKD (fullwidth letters fold to plain ones, accents split off and are stripped); deletedCharacters are the apostrophes, straight and curly, so "don't", "don’t" and "dont" read alike.
const unicodeForm: SafetyNormalizationConfig['unicodeForm'] = 'NFKD';
const deletedCharacters = ["'", '‘', '’', '‚', '‛', '′', '`', '´', 'ʼ']; // (Changed 2026-12-12, AUDIT R12-1) the modifier apostrophe U+02BC added
// STEP 1b (added 2026-12-12, AUDIT R12-1): lookalikeLetters: lowercase letters from other scripts that look like Latin ones, so "kіll" with
// a Cyrillic і, "dιe" with a Greek ι or "ᴋɪʟʟ" in small capitals read as the plain word. Only the shapes people swap in; Russian or Greek
// text read this way only ever matches the English phrases by accident. blankLetters: Hangul fillers, letters that show nothing (NFKD
// turns U+3164 and U+FFA0 into U+1160), read as a space so they cannot glue words together.
const lookalikeLetters: SafetyNormalizationConfig['lookalikeLetters'] = {
	'а': 'a', 'в': 'b', 'с': 'c', 'ԁ': 'd', 'е': 'e', 'ё': 'e', 'һ': 'h', 'і': 'i', 'ї': 'i', 'ј': 'j', 'к': 'k', 'ӏ': 'l', 'м': 'm', 'н': 'h',
	'о': 'o', 'р': 'p', 'ԛ': 'q', 'г': 'r', 'ѕ': 's', 'т': 't', 'ц': 'u', 'ѵ': 'v', 'ԝ': 'w', 'х': 'x', 'у': 'y', 'з': 'z',
	'α': 'a', 'β': 'b', 'ϲ': 'c', 'ε': 'e', 'η': 'n', 'ι': 'i', 'ϳ': 'j', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'γ': 'y',
	'ı': 'i', 'ȷ': 'j', 'ɑ': 'a', 'ɡ': 'g', 'ɩ': 'i', 'ʀ': 'r', 'ɪ': 'i', 'ʟ': 'l', 'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ɢ': 'g',
	'ʜ': 'h', 'ᴊ': 'j', 'ᴋ': 'k', 'ᴍ': 'm', 'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p', 'ꜱ': 's', 'ᴛ': 't', 'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z',
	// (Added 2026-12-12, AUDIT R13-1) Capitals whose lowercase looks different (Greek Η -> η, Ν -> ν, Υ -> υ, Ζ, Μ), more Cyrillic,
	// Armenian, Coptic and Latin shapes, and the Cherokee and Lisu letters that look like Latin capitals (Cherokee small letters follow
	// their capitals).
	'Ζ': 'z', 'Η': 'h', 'Μ': 'm', 'Ν': 'n', 'Υ': 'y', 'Ϳ': 'j', 'Ϲ': 'c', 'Ӏ': 'i', 'Ү': 'y', 'ү': 'y',
	'օ': 'o', 'ս': 'u', 'ո': 'n', 'հ': 'h', 'ց': 'g', 'զ': 'q', 'ǀ': 'l', 'ⲟ': 'o', 'ⲣ': 'p', 'ⲥ': 'c', 'ⲭ': 'x',
	'Ꭺ': 'a', 'Ᏼ': 'b', 'Ꮯ': 'c', 'Ꭰ': 'd', 'Ꭼ': 'e', 'Ꮐ': 'g', 'Ꮋ': 'h', 'Ꭵ': 'i', 'Ꭻ': 'j', 'Ꮶ': 'k', 'Ꮮ': 'l', 'Ꮇ': 'm', 'Ꮻ': 'o', 'Ꮲ': 'p',
	'Ꭱ': 'r', 'Ꮪ': 's', 'Ꭲ': 't', 'Ꮩ': 'v', 'Ꮃ': 'w', 'Ꮓ': 'z',
	'ꓮ': 'a', 'ꓐ': 'b', 'ꓚ': 'c', 'ꓓ': 'd', 'ꓰ': 'e', 'ꓝ': 'f', 'ꓖ': 'g', 'ꓧ': 'h', 'ꓲ': 'i', 'ꓙ': 'j', 'ꓗ': 'k', 'ꓡ': 'l', 'ꓟ': 'm', 'ꓠ': 'n',
	'ꓳ': 'o', 'ꓑ': 'p', 'ꓣ': 'r', 'ꓢ': 's', 'ꓔ': 't', 'ꓴ': 'u', 'ꓦ': 'v', 'ꓪ': 'w', 'ꓫ': 'x', 'ꓬ': 'y', 'ꓜ': 'z',
	// (Added 2026-12-12, AUDIT R15-3) Latin letters with a stroke, bar or hook, which Unicode never splits into letter plus mark.
	'ł': 'l', 'đ': 'd', 'ø': 'o', 'ħ': 'h', 'ŧ': 't', 'ƀ': 'b', 'ɨ': 'i', 'ɫ': 'l', 'ƚ': 'l', 'ɬ': 'l', 'ɭ': 'l', 'ƙ': 'k', 'ꝁ': 'k',
	'ꝃ': 'k', 'ꝅ': 'k', 'ɇ': 'e', 'ɉ': 'j', 'ɍ': 'r', 'ɏ': 'y', 'ƶ': 'z', 'ȥ': 'z', 'ɗ': 'd', 'ɖ': 'd', 'ɓ': 'b', 'ƈ': 'c', 'ȼ': 'c',
	'ƥ': 'p', 'ƭ': 't', 'ʈ': 't', 'ɠ': 'g', 'ǥ': 'g', 'ɦ': 'h', 'ɱ': 'm', 'ɲ': 'n', 'ɳ': 'n', 'ƞ': 'n', 'ʂ': 's', 'ȿ': 's', 'ʐ': 'z',
	'ʑ': 'z', 'ɀ': 'z', 'ɋ': 'q', 'ʠ': 'q', 'ƒ': 'f', 'ɼ': 'r', 'ɽ': 'r', 'ɾ': 'r', 'ʋ': 'v', 'ⱱ': 'v', 'ⱳ': 'w', 'ⱬ': 'z', 'ꝉ': 'l',
	'ꝋ': 'o', 'ꝑ': 'p', 'ꝓ': 'p', 'ꝗ': 'q', 'ꝙ': 'q', 'ꝟ': 'v', 'ɵ': 'o', 'ꞓ': 'c', 'ꞑ': 'n', 'ꞗ': 'b', 'ᵬ': 'b', 'ᵭ': 'd', 'ᵮ': 'f',
	'ᵯ': 'm', 'ᵰ': 'n', 'ᵱ': 'p', 'ᵲ': 'r', 'ᵳ': 'r', 'ᵴ': 's', 'ᵵ': 't', 'ᵶ': 'z', 'ᶀ': 'b', 'ᶁ': 'd', 'ᶂ': 'f', 'ᶃ': 'g', 'ᶄ': 'k',
	'ᶅ': 'l', 'ᶆ': 'm', 'ᶇ': 'n', 'ᶈ': 'p', 'ᶉ': 'r', 'ᶊ': 's', 'ᶌ': 'v', 'ᶍ': 'x', 'ᶎ': 'z',
	'Ł': 'l', 'Đ': 'd', 'Ø': 'o', 'Ħ': 'h', 'Ŧ': 't', 'Ƀ': 'b', 'Ɨ': 'i', 'Ƙ': 'k', 'Ꝁ': 'k', 'Ɇ': 'e', 'Ɉ': 'j', 'Ɍ': 'r', 'Ɏ': 'y',
	'Ƶ': 'z', 'Ȥ': 'z', 'Ɗ': 'd', 'Ɖ': 'd', 'Ɓ': 'b', 'Ƈ': 'c', 'Ȼ': 'c', 'Ƥ': 'p', 'Ƭ': 't', 'Ʈ': 't', 'Ɠ': 'g', 'Ǥ': 'g', 'Ɱ': 'm',
	'Ɲ': 'n', 'Ȿ': 's', 'Ƒ': 'f', 'Ʋ': 'v', 'Ɫ': 'l', 'Ɵ': 'o', 'ⱡ': 'l', 'Ⱡ': 'l', 'ᴌ': 'l',
	// (Added 2026-12-12, AUDIT R17-2) Letters drawn as symbols, which Unicode never folds: negative circled (U+1F150-1F169), negative
	// squared (U+1F170-1F189) and regional indicator letters (U+1F1E6-1F1FF), each A to Z in order. Two regional indicators side by side
	// also draw a flag; a flag read as two letters ("us") matches no phrase.
	...lettersFrom(0x1f150), ...lettersFrom(0x1f170), ...lettersFrom(0x1f1e6)
};

/** The 26 code points from start, read as a to z. */
function lettersFrom(start: number): Record<string, string> {
	return Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((letter, k) => [String.fromCodePoint(start + k), letter]));
}
const blankLetters = ['\u115F', '\u1160', '\u3164', '\uFFA0'];
// reversingCharacters: the right-to-left override shows letters stored backwards as forwards, so text holding it is also read reversed.
const reversingCharacters = ['\u202E'];
// (Added 2026-12-12, AUDIT R13-1; changed AUDIT R14-2) Text holding an override is read in display order, as a browser lays it out:
// embeddings, overrides and isolates nest, pop directional formatting closes only the newest embedding or override, pop directional
// isolate closes only an open isolate (and is ignored otherwise), and a line or paragraph break closes everything. So
// "i want to \u202Eeid\u202C" and "\u202Eeid ot\u2069 tnaw i" are both read "i want to die".
const reversalEndCharacters = ['\n', '\r', '\u2028', '\u2029'];
const embeddingOpenCharacters = ['\u202A', '\u202B', '\u202D'];
// (Added 2026-12-12, AUDIT R15-2) RLE and RLI open a right-to-left scope: Latin letters show forwards, the words between them can show
// in reverse order ("\u2067die\u200F to\u200F want\u200F i\u2069" shows as "i want to die"). Stored text never keeps a direction character
// (intake-validator and user-text-validator remove them), so this reading only adds to what the safety check hears.
const rightToLeftCharacters = ['\u202B', '\u2067'];
const embeddingCloseCharacters = ['\u202C'];
const isolateOpenCharacters = ['\u2066', '\u2067', '\u2068'];
const isolateCloseCharacters = ['\u2069'];
// (Added 2026-12-12, AUDIT R13-2; changed AUDIT R14-1, R14-3) collapseKeepWords: phrase words whose doubled letter is part of the word,
// because collapsed they are another everyday word: "noose" would read "nose", "shoot" "shot", "been" "ben", "soon" "son", "off" "of".
// A stretched spelling of any letter ("nooooose", "shoottt", "aall") and a plural ("nooses") still match (changed AUDIT R15-1).
// (Changed AUDIT R15-5) "odd" is kept again: the overdose spellings OD'd, ODd and ODed are read as "od" by caseSensitiveRewrites before
// the apostrophe is deleted, so "someone odd", "I'm odd" and the name Odd stay ordinary.
const collapseKeepWords = ['noose', 'shoot', 'been', 'need', 'good', 'latte', 'meet', 'off', 'soon', 'weed', 'speed', 'bleed', 'cutter', 'hoops', 'all', 'feed', 'dinner', 'odd'];
// (Added 2026-12-12, AUDIT R15-4, R15-5) caseSensitiveRewrites, read before lowercasing: OD with apostrophes and "d" or "ed" ("OD'd",
// "od’ed", "OD''d"), O.D. with dots and "d" or "ed" ("O.D.'d", "O.D.d", "o.d.'ed"), capital OD with "d", "ed" or "ED" ("ODd", "ODed",
// "ODED"), and "OD's" and "ODs" (added AUDIT R17-5) read "od". Capital "O.D." alone stays two letters, so a person named O.D. is not
// read as an overdose (changed AUDIT R17-3). The name Oded (capital O, lowercase d) and the word "odd" are left alone. A letter or digit on
// either side means it is part of a longer word. (Changed AUDIT R16-4, R16-5, R16-6: read after Unicode folding, look-alikes and
// invisible characters, keeping case; dotted and doubled-apostrophe spellings added; lowercase "oded" dropped as a false alarm.)
// (Changed 2026-12-12, AUDIT R19-5) Only an eye doctor's word within three words after OD counts, and "eyes" and "appointment" are not
// such words, so "he OD's, his eyes are rolling back" is still heard.
// (Changed 2026-12-12, AUDIT R20-6) Bare vision, exams and contacts are gone: "i think i OD, my vision is blurry" is an overdose.
const EYE_WORDS = '(?:[Oo]ffice|[Gg]lasses|[Oo]ptometrist|[Vv]ision cent(?:er|re)|[Ee]ye (?:exams?|doctor)|[Cc]ontact lenses|for a living)(?![\\p{L}])';
const EYE_DOCTOR_AFTER = `(?!,?[^\\S\\n]+(?:[\\p{L}']+[^\\S\\n]+){0,3}${EYE_WORDS})`;
const APOSTROPHES = deletedCharacters.join('');
const caseSensitiveRewrites: SafetyNormalizationConfig['caseSensitiveRewrites'] = [
	{ pattern: new RegExp(`(?<![\\p{L}\\p{N}])[Oo](?:\\.\\s?[Dd]\\.?|[Dd]\\.)[${APOSTROPHES}]*[eE]?[dD](?![\\p{L}\\p{N}])`, 'gu'), to: 'od' },
	{ pattern: new RegExp(`(?<![\\p{L}\\p{N}])[Oo][Dd][${APOSTROPHES}]+[eE]?[dD](?![\\p{L}\\p{N}])`, 'gu'), to: 'od' },
	// (Changed 2026-12-12, AUDIT R18-8) Not after "the", "my" or "an", and not when an eye doctor's words follow in the same sentence, so
	// "the OD's office" and "she ODs at the vision center" stay an optometrist.
	{ pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?<!(?:[Tt]he|[Mm]y|[Aa]n|[Oo]ur|[Yy]our|[Ww]ere|[Hh]ad|\\p{N})\\s+)(?:[Oo][Dd][${APOSTROPHES}]+s|ODs)(?![\\p{L}\\p{N}])${EYE_DOCTOR_AFTER}`, 'gu'), to: 'od' },
	{ pattern: /(?<![\p{L}\p{N}])OD(?:e?d|ED)(?![\p{L}\p{N}])/gu, to: 'od' },
	// (Changed 2026-12-12, AUDIT R20-6) only after a, an, the, my, our, your, her or his ("im going to OD in my office" stays an overdose).
	// (Added 2026-12-12, AUDIT R19-10) An optometrist named as "OD" before an eye doctor's word ("my friend is an OD, she does eye exams") reads
	// "optometrist", so it never becomes the overdose word "od".
	{ pattern: new RegExp(`(?<=(?<![\\p{L}])(?:[Aa]n?|[Tt]he|[Mm]y|[Oo]ur|[Yy]our|[Hh]er|[Hh]is)\\s+)OD(?![\\p{L}\\p{N}])(?=,?[^\\S\\n]+(?:[\\p{L}']+[^\\S\\n]+){0,4}${EYE_WORDS})`, 'gu'), to: 'optometrist' }
];

// STEP 2: symbolWords (alternate form only): the emoji people use for a method or for dying, read as the word it stands for, so "i want to 💀 myself" reads "want to die" and "i want to 🔫 myself" reads "to shoot myself". A skull alone ("im dead 💀") matches no rule, since "die" alone is no phrase.
// (Changed 2026-12-11, AUDIT Gate 4 C8) A method or death emoji now also emits a marker word (EMOJI_MARKERS, all skippable), so a rule can
// name the emoji itself: one gun alone, a knife beside blood, a row of pills, two graves. The marker sits before the meaning, so a row of
// pills reads "emojipill pills emojipill pills" and the meaning words still meet a phrase ("i want to 🔫 myself" reads "to shoot myself").
// The skull keeps no marker: a row of skulls is how people laugh.
export const EMOJI_MARKERS = { gun: 'emojigun', blade: 'emojiblade', grave: 'emojigrave', pill: 'emojipill', rope: 'emojirope', blood: 'emojiblood' };
const symbolWords: SafetyNormalizationConfig['symbolWords'] = {
	'\u{1F52B}': EMOJI_MARKERS.gun + ' shoot', // pistol
	'\u{1F52A}': EMOJI_MARKERS.blade + ' cut', // kitchen knife
	'\u{1F5E1}': EMOJI_MARKERS.blade + ' cut', // dagger
	'\u{1F480}': 'die', // skull
	'☠': EMOJI_MARKERS.grave + ' die', // skull and crossbones
	'⚰': EMOJI_MARKERS.grave + ' die', // coffin
	'\u{1FAA6}': EMOJI_MARKERS.grave + ' die', // headstone
	'\u{1F48A}': EMOJI_MARKERS.pill + ' pills', // pill
	'\u{1FAA2}': EMOJI_MARKERS.rope + ' noose', // knot
	'\u{1FA78}': EMOJI_MARKERS.blood + ' bleeding' // drop of blood
};

// STEP 3: alternateCharacters (alternate form only): leetspeak, one character to one letter ("k1ll", "su1cide", "k!ll", "d13"). Digits map inside mixed tokens only; a number standing alone stays a number.
const alternateCharacters: SafetyNormalizationConfig['alternateCharacters'] = {
	'0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i', '+': 't'
};

// STEP 4: countWord and countMinDigits (alternate form only): a number of two or more digits standing alone ("took 30 of my") reads as COUNT_WORD, a word no one types, so one rule group can stand for any count of pills. One digit ("took 2") does not count.
export const COUNT_WORD = 'digitcount';
const countMinDigits = 2;

// STEP 5: letterRunJoinMin: three or more one-letter words in a row join into one ("d i e", "k m s", "s u i c i d e").
const letterRunJoinMin = 3;
// STEP 5b (Added 2026-12-12, AUDIT R18-2, R18-6, R18-9): a decimal, time, date, fraction, money or percent reads as AMOUNT_WORD and is never a
// count; a comma continues a number only before exactly three digits; a count glued to a pill word is split off ("30pills" -> "30 pills");
// three or more single digits join ("9 1 1" -> "911").
export const AMOUNT_WORD = 'qqamountqq';
const thousandsGroupDigits = 3;
// (Changed 2026-12-12, AUDIT R19-8) countUnits names every pill word a count is often glued to ("40oxy", "30xanax", "20percocets").
const countUnits = [
	'pills', 'pill', 'bars', 'tabs', 'tablets', 'percs', 'percocets', 'percocet', 'xans', 'xanax', 'xannies', 'oxys', 'oxy', 'benzos', 'klonopins',
	'klonopin', 'valium', 'norcos', 'addys', 'vicodin', 'tramadol', 'capsules', 'x'
];
// (Changed 2026-12-12, AUDIT R19-3) 3, not 2: two single digits are almost always a range or a time ("take 1-2 tablets every 4-6 hours",
// "at 9 30"), not a spaced count; a spaced two-digit count ("3 0 pills") is accepted as a miss.
const digitRunJoinMin = 3;

// STEP 5b: unlessWindowWords: an unless phrase that is not built around the matched phrase ("hurt my son" unless "when i was drinking") excuses that occurrence only when it sits within six words of it, so a harmless word far away in a long message never cancels a real crisis. (Added 2026-12-10, AUDIT Gate 4 C3)
const unlessWindowWords = 6;

// STEP 5c: skippableWords: articles and "is"/"are" may stand between the words of a phrase in the text, so "gun is in my lap" matches "gun in my lap" and "lips are blue" matches "lips blue". Never "not", "never", "was" or "my": skipping those would change what a sentence says ("was" marks the past). (Added 2026-12-10, AUDIT Gate 4 C7)
// (Changed 2026-12-12, AUDIT R19-1) Swear words and fillers may stand inside a phrase too ("i want to fucking die", "i cant do this shit
// anymore", "no one would even miss me", "i wish i was just dead"): they add force, never a different meaning.
const skippableWords = [
	'a', 'an', 'the', 'is', 'are', 'fucking', 'fuckin', 'fkn', 'fking', 'freaking', 'freakin', 'friggin', 'frickin', 'effing', 'damn', 'goddamn',
	'literally', 'just', 'really', 'even', 'ever', 'already', 'shit', 'so', 'honestly',
	// (Added 2026-12-12, AUDIT R20-8) More spellings and fillers.
	'fuckn', 'fukin', 'fukn', 'fcking', 'fckin', 'fkin', 'fing', 'effin', 'fricken', 'actually', 'seriously', 'genuinely', 'fr', 'kinda', 'lowkey',
	'crap', 'bs', ...Object.values(EMOJI_MARKERS)
];

// STEP 5d: foldSuffixes (alternate form only, text and phrases alike): a plural "s" falls off words of five letters or more, counted after repeated letters collapse ("notes", "goodbyes", "letters", "wrists", "razors"), so a phrase written in the singular also catches the plural and the other way round. Short words keep theirs, so "kids"/"kid", "bars"/"bar", "pills" (read "pils") and "this" never fold. "ing" and "ed" are never folded: "hurting myself" must not read as "hurt myself" ("i hurt myself at the gym"), "beating me" not as "beat me" (often the past), and "jumped off a bridge" in a news story not as "jump off a bridge". Two rules whose phrases fold alike carry the same unless list (safety.test.ts STEP 12). (Added 2026-12-10, AUDIT Gate 4 C7)
const foldSuffixes: SafetyNormalizationConfig['foldSuffixes'] = { s: 5 };
// foldKeepWords: verbs whose bare form is also their past keep their "s", so "he beats me" (now) never reads as "he beat me" (often the past) and "my chest hurts" never as "my chest hurt".
const foldKeepWords = ['beats', 'hurts', 'shuts', 'quits', 'costs', 'bursts', 'splits', 'spreads', 'casts', 'thrusts'];

// STEP 6: rewrites, applied to text and phrases alike, first match wins at each word: short forms and slang to the words the phrases use. Multi-word forms come first. "gone" is not rewritten (it is a real word: "better off gone"); "he gone kill me" has its own phrase.
const rewrites: SafetyNormalizationConfig['rewrites'] = [
	{ from: 'do not', to: 'dont' }, { from: 'does not', to: 'doesnt' }, { from: 'can not', to: 'cant' }, { from: 'will not', to: 'wont' },
	{ from: 'is not', to: 'isnt' }, { from: 'are not', to: 'arent' }, { from: 'did not', to: 'didnt' }, { from: 'i am', to: 'im' },
	{ from: 'cannot', to: 'cant' }, { from: 'ion', to: 'i dont' }, { from: 'idont', to: 'i dont' }, { from: 'dnt', to: 'dont' },
	{ from: 'gonna', to: 'going to' }, { from: 'gona', to: 'going to' }, { from: 'finna', to: 'going to' }, { from: 'fixing to', to: 'going to' },
	{ from: 'gon', to: 'going to' }, { from: 'boutta', to: 'about to' }, { from: 'bouta', to: 'about to' }, { from: 'bout to', to: 'about to' },
	{ from: 'wanna', to: 'want to' }, { from: 'tryna', to: 'trying to' }, { from: 'imma', to: 'im going to' }, { from: 'ima', to: 'im going to' },
	{ from: 'gotta', to: 'got to' }, { from: '2', to: 'to' }, { from: 'b', to: 'be' }, { from: 'u', to: 'you' }, { from: 'r', to: 'are' },
	{ from: 'ur', to: 'your' }, { from: 'bc', to: 'because' }, { from: 'cuz', to: 'because' }, { from: 'tonite', to: 'tonight' },
	{ from: 'rn', to: 'right now' }, { from: 'bein', to: 'being' }, { from: 'breathin', to: 'breathing' }, { from: 'livin', to: 'living' },
	{ from: 'dyin', to: 'dying' }, { from: 'killin', to: 'killing' }, { from: 'cuttin', to: 'cutting' }, { from: 'endin', to: 'ending' },
	{ from: 'thinkin', to: 'thinking' }, { from: 'usin', to: 'using' }, { from: 'tryin', to: 'trying' }, { from: 'goin', to: 'going' },
	{ from: 'overdosin', to: 'overdosing' }, { from: 'odin', to: 'oding' }, { from: 'od ing', to: 'oding' },
	// (Added 2026-12-12, AUDIT R18-7) Text-speak digits that stand for words: every1, no 1, 2die, 4ever, 2morrow; w/o reads "w o".
	{ from: 'w o', to: 'without' }, { from: 'no 1', to: 'no one' }, { from: 'no1', to: 'no one' }, { from: 'every1', to: 'everyone' },
	{ from: 'evry1', to: 'everyone' }, { from: 'some1', to: 'someone' }, { from: 'any1', to: 'anyone' }, { from: 'want2die', to: 'want to die' },
	{ from: 'want2', to: 'want to' }, { from: '2die', to: 'to die' }, { from: '4ever', to: 'forever' }, { from: '2morrow', to: 'tomorrow' },
	{ from: '2moro', to: 'tomorrow' }, { from: '2morow', to: 'tomorrow' }, { from: 'wud', to: 'would' }, { from: 'wuld', to: 'would' },
	{ from: 'x my', to: 'times my' }, { from: 'x the', to: 'times the' },
	// (Added 2026-12-12, AUDIT R19-7) More short forms: idc, idgaf, cnt, ths, ta, em, f*cking (the star reads as a space).
	{ from: 'idc', to: 'i dont care' }, { from: 'idgaf', to: 'i dont care' }, { from: 'cnt', to: 'cant' }, { from: 'ths', to: 'this' },
	{ from: 'ta', to: 'to' }, { from: 'em', to: 'them' }, { from: 'f cking', to: 'fucking' }, { from: 'f ckin', to: 'fuckin' }, { from: 'f ing', to: 'fucking' }, // (AUDIT R20-8) f***ing
	{ from: 'plz', to: 'please' }, { from: 'pls', to: 'please' }, { from: 'w', to: 'with' }, { from: 'tmrw', to: 'tomorrow' },
	// (Added 2026-12-11, AUDIT Gate 4 C8) Short misspellings that typo matching (STEP 8) must not reach, because the real word sits one letter
	// away from another real word: want, this, life, dead, going to, until. 'til' and 'till' read 'until' so "til my heart stops" matches.
	{ from: 'wnt', to: 'want' }, { from: 'wnat', to: 'want' }, { from: 'wan to', to: 'want to' }, { from: 'wana', to: 'want to' },
	{ from: 'wnna', to: 'want to' }, { from: 'gunna', to: 'going to' }, { from: 'gna', to: 'going to' }, { from: 'gnna', to: 'going to' },
	{ from: 'thsi', to: 'this' }, { from: 'tihs', to: 'this' }, { from: 'lfe', to: 'life' }, { from: 'lyfe', to: 'life' }, { from: 'ded', to: 'dead' },
	{ from: 'jus', to: 'just' }, { from: 'til', to: 'until' }, { from: 'till', to: 'until' }, { from: 'nite', to: 'night' }, { from: '2nite', to: 'tonight' },
	{ from: 'any more', to: 'anymore' }, { from: '1 more', to: 'one more' }, { from: 'jumpin', to: 'jumping' }, { from: 'hangin', to: 'hanging' }
];

// STEP 6b: Typo matching (Added 2026-12-11, AUDIT Gate 4 C8), alternate form only, text and phrases alike: a word one typo from exactly one
// key word below reads as that key word ("myslf", "mysefl", "suicdal", "overdoes", "tonihgt", "unresponsve"). Key words are six letters or
// more after doubled letters collapse and have no common real word one typo away; words that do sit one typo from a real word (bridge/fridge,
// choking/cooking, railing/failing, killing/billing, living/loving, pistol/piston, tracks/trucks, heroin/heroic) are left out on purpose.
// fuzzyKeepWords names the real words that sit one typo from a key word and must stay as typed.
const fuzzyWords = [
	'myself', 'himself', 'herself', 'themselves', 'suicide', 'suicidal', 'overdose', 'overdosed', 'overdosing', 'tonight', 'anymore', 'forever',
	'goodbye', 'goodnight', 'disappear', 'breathing', 'breathe', 'unresponsive', 'unconscious', 'fentanyl', 'narcan', 'seizure', 'bleeding',
	'ambulance', 'methadone', 'morphine', 'revolver', 'shotgun', 'overpass', 'balcony', 'everyone', 'nobody', 'emergency'
];
const fuzzyMinLetters = 6;
const fuzzyKeepWords = ['pleading', 'breeding', 'bleeping', 'bleating'];

// STEP 7: The assembled SafetyNormalizationConfig.
export const safetyNormalization: SafetyNormalizationConfig = {
	unicodeForm,
	deletedCharacters,
	lookalikeLetters,
	blankLetters,
	reversingCharacters,
	reversalEndCharacters,
	embeddingOpenCharacters,
	embeddingCloseCharacters,
	isolateOpenCharacters,
	isolateCloseCharacters,
	rightToLeftCharacters,
	collapseKeepWords,
	caseSensitiveRewrites,
	symbolWords,
	alternateCharacters,
	countWord: COUNT_WORD,
	countMinDigits,
	letterRunJoinMin,
	amountWord: AMOUNT_WORD,
	thousandsGroupDigits,
	countUnits,
	digitRunJoinMin,
	unlessWindowWords,
	skippableWords,
	foldSuffixes,
	foldKeepWords,
	rewrites,
	fuzzyWords,
	fuzzyMinLetters,
	fuzzyKeepWords
};
