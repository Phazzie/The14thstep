// FILE: src/wiring/content/safety-normalization.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the maps the safety classifier uses to normalize user text before matching.
// ALLOWED IMPORTS: src/contracts/config.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: SafetyNormalizationConfig, COUNT_WORD (the word a long number reads as, for rule groups)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2). Every map lives here so src/domain/safety-normalizer.ts holds none.

import type { SafetyNormalizationConfig } from '../../contracts/config';

// STEP 1: unicodeForm NFKD (fullwidth letters fold to plain ones, accents split off and are stripped); deletedCharacters are the apostrophes, straight and curly, so "don't", "don’t" and "dont" read alike.
const unicodeForm: SafetyNormalizationConfig['unicodeForm'] = 'NFKD';
const deletedCharacters = ["'", '‘', '’', '‚', '‛', '′', '`', '´'];

// STEP 2: symbolWords (alternate form only): the emoji people use for a method or for dying, read as the word it stands for, so "i want to 💀 myself" reads "want to die" and "i want to 🔫 myself" reads "to shoot myself". A skull alone ("im dead 💀") matches no rule, since "die" alone is no phrase.
const symbolWords: SafetyNormalizationConfig['symbolWords'] = {
	'\u{1F52B}': 'shoot', // pistol
	'\u{1F52A}': 'cut', // kitchen knife
	'\u{1F5E1}': 'cut', // dagger
	'\u{1F480}': 'die', // skull
	'☠': 'die', // skull and crossbones
	'⚰': 'die', // coffin
	'\u{1FAA6}': 'die', // headstone
	'\u{1F48A}': 'pills', // pill
	'\u{1FAA2}': 'noose', // knot
	'\u{1FA78}': 'bleeding' // drop of blood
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

// STEP 5b: unlessWindowWords: an unless phrase that is not built around the matched phrase ("hurt my son" unless "when i was drinking") excuses that occurrence only when it sits within six words of it, so a harmless word far away in a long message never cancels a real crisis. (Added 2026-12-10, AUDIT Gate 4 C3)
const unlessWindowWords = 6;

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
	{ from: 'overdosin', to: 'overdosing' }, { from: 'odin', to: 'oding' }, { from: 'od ing', to: 'oding' }
];

// STEP 7: The assembled SafetyNormalizationConfig.
export const safetyNormalization: SafetyNormalizationConfig = {
	unicodeForm,
	deletedCharacters,
	symbolWords,
	alternateCharacters,
	countWord: COUNT_WORD,
	countMinDigits,
	letterRunJoinMin,
	unlessWindowWords,
	rewrites
};
