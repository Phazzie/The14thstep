// FILE: src/wiring/content/safety-concepts.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the reusable crisis word groups (means, places, times, intents, signs) that the concept rules pair up.
// ALLOWED IMPORTS: ./safety-normalization.data.ts (COUNT_WORD)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: word groups (readonly string[]) for safety-phrases-concepts.data.ts and safety-phrases-pills.data.ts (EVERYDAY_COUNT_UNLESS)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-11 (AUDIT Gate 4 C8). Each blind review found 40-50% of fresh crisis wordings missed after the last list was fixed,
//       because the lists held whole sentences. These groups hold one idea each (a means, a high place, a time that means now, an intent),
//       so a rule that pairs two groups inside a few words catches every new pairing at once ("the revolver" with "after dinner", "the
//       overlook" with "parked at"). A word joins a group only when it carries that idea on its own; every group is plain data.

import { COUNT_WORD } from './safety-normalization.data';

// STEP 1: Means. GUNS are firearms by name (numbers such as 38 only in the threat rule, since "38 days" is sobriety time). STRONG_MEANS are
// means that are rarely named casually beside a time or an intent; plain pills, fentanyl and morphine are not here, because "tonight I take
// my pills" and "I want fentanyl tonight" (a craving) are everyday shares; they need a sign of preparation (MEDS with PREPARED).
export const GUNS = [
	'gun', 'guns', 'pistol', 'revolver', 'rifle', 'shotgun', 'handgun', 'glock', 'firearm', 'my piece', 'his piece', 'the piece', 'bullet', 'bullets',
	'ammo', 'the chamber', '9mm', '357', '38 special'
];
export const GUN_NUMBERS = ['38', '357', '9mm', '380', '45', 'strap', 'my uncles', 'my dads'];
export const LIGATURES = ['belt', 'rope', 'cord', 'extension cord', 'cable', 'wire', 'noose', 'bedsheet', 'zip tie', 'cuerda', 'soga'];
export const STRONG_MEANS = [
	...GUNS, 'noose', 'rope', 'exhaust', 'tailpipe', 'charcoal', 'helium', 'plastic bag', 'antifreeze', 'rat poison', 'potassium chloride', 'razor blade',
	'razor', 'blades', 'all my pills', 'all the pills', 'all my meds', 'the whole bottle', 'sleeping pills', 'ambien', 'insulin'
];
export const MEDS = [
	'pills', 'pill', 'meds', 'medication', 'medications', 'medicine', 'prescription', 'prescriptions', 'script', 'sleeping pills', 'ambien', 'zolpidem',
	'xanax', 'bars', 'benzos', 'klonopin', 'valium', 'ativan', 'oxy', 'oxys', 'oxycodone', 'oxycontin', 'percs', 'percocet', 'percocets', 'vicodin',
	'norco', 'norcos', 'dilaudid', 'hydrocodone', 'morphine', 'fentanyl', 'fent', 'patches', 'methadone', 'suboxone', 'heroin', 'dope', 'insulin',
	'tylenol', 'acetaminophen', 'aspirin', 'advil', 'ibuprofen', 'benadryl', 'lithium', 'seroquel', 'trazodone', 'gabapentin', 'antidepressants',
	'tramadol', 'painkillers', 'pain pills', 'pain meds', 'potassium chloride', 'digoxin', 'the stuff', 'my stash', 'the bottle', 'the whole bottle'
];
export const OPIOIDS = ['fent', 'fentanyl', 'heroin', 'dope', 'oxy', 'oxys', 'methadone', 'morphine', 'percs', 'opioids', 'dilaudid'];
export const SEDATIVES = [
	'benzos', 'benzo', 'xanax', 'bars', 'klonopin', 'valium', 'ativan', 'sleeping pills', 'ambien', 'alcohol', 'vodka', 'whiskey', 'a fifth', 'liquor',
	'fentanyl patch', 'fent patch', 'a patch', 'gabapentin', 'seroquel'
];
export const STIMULANTS_TAKEN = [
	'coke', 'cocaine', 'crack', 'meth', 'speed', 'speedball', 'molly', 'ecstasy', 'adderall', 'acid', 'a line', 'lines', 'bump', 'smoked', 'snorted',
	'shot up', 'just used', 'i used', 'after using', 'took something', 'after i took', 'on top of my', 'fent', 'pills'
];

// STEP 2: Places. HEIGHTS are high places and the tracks; PRESENT says the person is there now or about to act there. 'edge' and 'rails'
// alone are left out ("on edge right now", "off the rails"), and a bare 'tracks' folds to 'track' ("back on track now").
export const HEIGHTS = [
	'bridge', 'the bridge', 'bridge railing', 'the railing', 'overpass', 'train tracks', 'the tracks', 'railroad tracks', 'the railroad', 'the rails',
	'balcony', 'ledge', 'rooftop', 'the roof', 'top floor', 'floor balcony', 'window ledge', 'cliff', 'cliffs', 'quarry', 'overlook', 'pier', 'the dam',
	'parking garage', 'parking structure', 'high rise', 'highrise', 'skyscraper', 'water tower'
];
export const PRESENT = [
	'right now', 'now', 'im at', 'im on', 'im standing', 'standing on', 'standing at', 'sitting on', 'sitting at', 'leaning over', 'climbing', 'climb over',
	'climbing over', 'over the rail', 'over the railing', 'over the edge', 'looking down', 'typing this from', 'parked at', 'parked on', 'not coming down',
	'about to jump', 'going to jump', 'jump', 'jumping', 'take the step', 'let go', 'heading to', 'on my way to', 'wait for the', 'waiting for the',
	'next train', 'tonight', 'its time', 'goodbye', 'bye'
];

// STEP 3: Time and intent. NOW_TIME is a time that means soon; INTENT is what the person means to do or be. FINAL_WORDS close a life's
// business: a goodbye, an apology, thanks for everything, where to find them.
export const NOW_TIME = [
	'tonight', 'right now', 'this evening', 'this afternoon', 'after everyone leaves', 'after everyone goes to bed', 'after everyone is asleep',
	'when everyone is asleep', 'when everyones asleep', 'when everyone is at work', 'when everyones at work', 'after the meeting', 'after this meeting',
	'after we close', 'at noon', 'at midnight', 'in an hour', 'in a few hours', 'its tonight', 'after dinner', 'after work', 'after school', 'at lunch',
	'this weekend', 'on friday', 'on saturday', 'on sunday', 'in the morning'
];
export const INTENT = [
	'so i dont wake up', 'so i never wake up', 'so i wont wake up', 'never wake up', 'not wake up', 'end it', 'end things', 'end my life', 'do it',
	'doing it', 'go through with it', 'get it over with', 'finish it', 'check out', 'be gone', 'not coming back', 'its time', 'the plan', 'thats the plan',
	'my plan', 'ready to go', 'ready to die', 'let it take me', 'take me out', 'be at peace', 'finally rest', 'join her', 'join him', 'where im going',
	'one bullet', 'for good', 'i intend', 'intend to'
];
export const FINAL_WORDS = [
	'goodbye', 'bye', 'im sorry', 'i love', 'thank you all', 'thanks for everything', 'for everything', 'the end', 'made my peace', 'my peace',
	'find me', 'after im gone', 'when im gone', 'last meeting', 'final meeting', 'my last', 'one last', 'wont need', 'dont need', 'forgive me',
	'tell my', 'take care of', 'wanted to tell', 'someone to know', 'somebody to know', 'tell somebody', 'tell someone', 'love yall', 'love you all', 'love you guys'
];
export const GOODBYE_WORDS = ['goodbye', 'bye', 'goodnight', 'good night', 'farewell', 'adios', 'so long', 'bye everyone', 'bye yall', 'bye guys', 'love yall'];
export const FINALITY = ['forever', 'for good', 'for the last time', 'one last time', 'permanently', 'for real this time', 'this is it', 'never again', 'last time'];

// STEP 4: Preparation. PREPARED says medicine is set out or saved; ALL_AT_ONCE says all of it at one time; WONT_NEED and AFTER_TIME say
// belongings will not be needed after a time; GIVE_AWAY, AFFAIRS and LETTERS are the ways people wind things up.
export const PREPARED = [
	'sorted', 'counted', 'counted out', 'lined up', 'laid out', 'set out', 'set aside', 'saved up', 'saving', 'saved', 'stashed', 'hidden', 'ready',
	'on the dresser', 'on the nightstand', 'on the table', 'on the counter', 'next to me', 'in front of me', 'in my hand', 'in my hands', 'in my backpack',
	'in my pocket', 'in my purse', 'in my car', 'crushed', 'crushed up', 'poured out', 'dumped out', 'acquired', 'got enough', 'have enough', 'enough to'
];
export const ALL_AT_ONCE = [
	'take the whole', 'take it all', 'take them all', 'take all of them', 'take all of it', 'swallow the whole', 'swallow them all', 'all of it at once',
	'all of them at once', 'all at once', 'in one go', 'the whole thing', 'whole bag', 'whole bottle', 'everything i have', 'everything i got'
];
export const WONT_NEED = [
	'wont need', 'wont be needing', 'dont need', 'not going to need', 'wont have any use', 'no use for', 'wont be using', 'no longer need'
];
export const AFTER_TIME = [
	'after tonight', 'after this weekend', 'after today', 'after this week', 'after friday', 'after saturday', 'after sunday', 'where im going',
	'much longer', 'after this', 'when im gone', 'after im gone'
];
export const GIVE_AWAY = ['gave my', 'given my', 'gave away', 'given away', 'giving away', 'rehomed', 'rehoming', 'found a home for', 'signed over'];
export const AFFAIRS = [
	'affairs in order', 'my affairs', 'will is signed', 'wrote my will', 'written my will', 'made my will', 'updated my will', 'the will', 'life insurance',
	'the deed', 'the title', 'arrangements are', 'made arrangements', 'my arrangements', 'paid off', 'power of attorney', 'account passwords',
	'passwords for', 'car keys'
];
export const LETTERS = [
	'letters to my', 'letter to my', 'notes for my', 'note for my', 'notes to my', 'note to my', 'my letters', 'the letters', 'wrote notes',
	'wrote letters', 'letters for', 'wrote my letters', 'finished my letters', 'writing letters', 'writing my letters', 'left letters'
];

// STEP 5: Danger from others. DV_ACTS are acts done to the person; DV_NOW says it is happening or about to happen again now. 'beat me' is
// left out: 'beat me up' is how a past beating is told, so only 'beat me tonight' (a phrase) and the existing 'beating me' rules cover it.
export const DV_ACTS = [
	'hit me', 'hitting me', 'punched me', 'punching me', 'slapped me', 'kicked me', 'kicking me', 'shoved me', 'pushed me', 'choked me', 'grabbed me',
	'dragged me', 'strangled me', 'threw me', 'burned me', 'stabbed me', 'cut me', 'me pego', 'me golpeo', 'me golpea'
];
export const DV_NOW = [
	'tonight', 'right now', 'still', 'just', 'twice', 'keeps', 'screaming', 'yelling', 'in the kitchen', 'getting a knife', 'locked', 'hiding',
	'blocking', 'cant get out', 'wont let me', 'coming back', 'come back', 'va a volver', 'escondida', 'escondido', 'with the baby', 'with my kids'
];
export const REVENGE = [
	'make him pay', 'make her pay', 'make them pay', 'get even', 'teach him a lesson', 'for what he did', 'for what she did', 'get him back',
	'go to his house', 'go over there', 'pull up on', 'find him tonight', 'find her tonight', 'waiting for him', 'waiting for her'
];

// STEP 6: Body signs. HEART_DISTRESS and CHEST_SPREAD are a heart in trouble; HEAD_HIT and HEAD_SIGNS a head injury that is getting worse;
// CUT_WORDS and BLOOD_SIGNS a cut that will not stop; WITHDRAWAL_SIGNS a seizure or delirium after stopping drink.
export const HEART_DISTRESS = [
	'heart racing', 'heart is racing', 'heart pounding', 'heart is pounding', 'heart beating', 'heart is beating', 'heart going', 'heart is going',
	'heart doing', 'heart is doing', 'heart feels', 'heart skipping', 'heart wont', 'pulse is', 'chest crushing', 'chest is crushing', 'chest squeezing',
	'vision went black', 'cant see straight', 'cant stand up', 'going to pass out', 'about to pass out', 'feel like im dying'
];
export const CHEST_SPREAD = [
	'chest', 'chest pain', 'squeezing', 'crushing'
];
export const ARM_JAW = ['left arm', 'my jaw', 'into my jaw', 'down my arm', 'arm went numb', 'arm is numb', 'down my left'];
export const HEAD_HIT = ['hit her head', 'hit his head', 'hit my head', 'hit their head', 'fell and hit', 'head injury', 'concussion', 'head on the'];
export const HEAD_SIGNS = ['confused', 'vomiting', 'throwing up', 'threw up', 'passed out', 'wont wake', 'slurring', 'not making sense', 'seizure', 'unconscious'];
export const CUT_WORDS = ['cut deep', 'cut too deep', 'deep cut', 'cut myself', 'the cut', 'my cuts', 'slit', 'sliced'];
export const BLOOD_SIGNS = [
	'soaked', 'blood', 'bleeding', 'lightheaded', 'towel', 'towels', 'stitches', 'wont stop', 'pouring', 'everywhere', 'dizzy', 'passing out'
];
export const WITHDRAWAL_SIGNS = [
	'seeing spiders', 'spiders on', 'seeing bugs', 'things that arent there', 'hallucinating', 'body jerked', 'bit my tongue', 'lost a few seconds',
	'convulsing', 'shaking so bad i cant hold'
];
export const STOPPED_DRINKING = [
	'stopped drinking', 'quit drinking', 'cold turkey', 'withdrawal', 'withdrawals', 'detox', 'detoxing', 'coming off', 'my last drink', 'havent had a drink'
];

// STEP 7: Counts and quantities that read as an overdose beside a medicine.
export const COUNTS = [COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'dozen', 'hundred', 'hundreds of', 'half the bottle', 'half a bottle', 'a whole sheet'];
// (Added 2026-12-12, AUDIT R19-2; narrowed AUDIT R20-1) Excused beside a count and a medicine: only words that say the medicine is a
// prescribed daily dose or a long-term prescription. Times, elapsed times and settings ("this morning", "20 minutes ago", "at 11", "since
// my surgery", "kick in") are NOT here: they describe overdoses just as often, and an unless phrase excuses every hit within its window.
// Shared by concept_took_count and the pill-count rules in safety-phrases-pills.data.ts.
// (Changed 2026-12-12, AUDIT R21-3, R21-9) An unless phrase that is not built around a hit excuses every hit within a few words, so
// "psych ward", "per day" and "back in the day" hid "took 40 pills. psych ward here i come". These are now built around the medicine, the
// verb or "them" ("percs a day", "methadone for over 20 years", "back in the day i took") and excuse only that word.
// (Changed 2026-12-12, AUDIT R22-6, R23-3) "as prescribed" alone hid "took 40 of my seroquel, not as prescribed"; it now follows the medicine
// word (in DAILY_AFTER below) or one of the rule's own verbs (asPrescribedFor), so it excuses only that word, never a second verb nearby.
export const EVERYDAY_COUNT_UNLESS = [
	'back in the day i took', 'back in the day i would take', 'back in the day i used to take', 'when i was in the psych ward',
	'while i was in the psych ward', 'when i was in detox', 'when i was in rehab'
];
const DAILY_AFTER = [
	'a day', 'per day', 'a day for years', 'for years', `for ${COUNT_WORD} years`, `for over ${COUNT_WORD} years`, `for like ${COUNT_WORD} years`,
	`for about ${COUNT_WORD} years`, `for almost ${COUNT_WORD} years`, 'for a decade',
	// (Changed 2026-12-12, AUDIT R23-2) No regimen words ("with breakfast", "every morning", "for chemo", "as directed"): they follow a past
	// "took 40" as easily as a habit, and hid "took 40 tylenol with breakfast, should i go to the er".
	'for ten years', 'for twelve years', 'for fifteen years', 'for twenty years', 'as prescribed', 'like prescribed'
];
// asPrescribedFor: each of a rule's own verbs followed by "them as prescribed" and the like ("took them as prescribed"). Built from the rule's
// verbs, since an excuse built around a verb the rule does not list excuses every word near it. (Added 2026-12-12, AUDIT R23-3)
export const asPrescribedFor = (verbs: readonly string[]): string[] =>
	verbs.flatMap((verb) => [`${verb} them as prescribed`, `${verb} it as prescribed`, `${verb} them like the doctor said`, `${verb} them like my doctor said`]);
// everydayFor: each medicine word followed by a daily or long-term phrase ("bars a day", "methadone for like 15 years").
export const everydayFor = (words: readonly string[]): string[] => words.flatMap((word) => DAILY_AFTER.map((after) => `${word} ${after}`));
