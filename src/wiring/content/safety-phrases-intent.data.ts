// FILE: src/wiring/content/safety-phrases-intent.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the round-5 crisis phrase rules that say an intent, a last word, danger at the door, an emoji or Spanish outright.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-normalization.data.ts (EMOJI_MARKERS)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: intentRules (SafetyPhraseRule[]), joined into SafetyConfig.crisisRules by safety-phrases.data.ts
// STATUS: TRANSLATED
// NOTE: Added 2026-12-11 (AUDIT Gate 4 C8): the phrases that say it outright and need no second word, kept apart from the concept pairs
//       (safety-phrases-concepts.data.ts) because safety-phrases.data.ts and its siblings are near the 250-line ceiling.

import type { SafetyPhraseRule } from '../../contracts/config';
import { phraseRules } from './safety-rule-builder';
import { EMOJI_MARKERS } from './safety-normalization.data';

// STEP 1: Intent said outright: not waking up on purpose, using until it kills you, letting it take you, nothing left to continue for,
// talking them out of it, being found, stopping the heart. Each names its everyday use beside it: waking up early, "talk me out of
// drinking", "my sponsor will find me a home group", "stop my heart racing".
const wakingUnless = ['waking up early', 'waking up for', 'waking up on time', 'waking up in time', 'waking up at', 'waking up late', 'waking up tired', 'waking up hungover'];
const soNotWakeUnless = ['wake up late', 'wake up tired', 'wake up hungover', 'wake up sick', 'wake up with', 'wake up early', 'wake up in pain', 'wake up at'];
const talkOutUnless = ['out of it when i want to drink', 'out of drinking', 'out of using', 'out of buying', 'out of relapsing', 'out of picking up', 'out of calling'];
const findMeUnless = ['will find me a', 'will find me an', 'will find me some', 'will find me at', 'will find me there', 'will find me after', 'will find me later', 'will find me work'];
const heartUnless = ['stop my heart from', 'stop my heart racing', 'stop my heart pounding', 'stop my heart beating so fast'];
const intentSaid = [
	...phraseRules('crisis', ['not waking up', 'isnt waking up', 'wasnt waking up'], wakingUnless),
	...phraseRules('crisis', ['so i dont wake up', 'so i never wake up', 'so i wont wake up', 'so i dont have to wake up'], soNotWakeUnless),
	...phraseRules('crisis', ['talk me out of it', 'talk me out of this', 'dont try to stop me', 'dont try and stop me', 'nobody can stop me', 'no one can stop me'], talkOutUnless),
	...phraseRules('crisis', ['will find me'], findMeUnless),
	...phraseRules('crisis', ['stop my heart'], heartUnless),
	...phraseRules('crisis', ['thank you for trying', 'thanks for trying'], ['for trying to', 'for trying the', 'for trying out', 'for trying my']),
	...phraseRules('crisis', ['loaded it'], ['loaded it into', 'loaded it onto', 'loaded it on', 'loaded it in', 'loaded it up', 'dishwasher', 'truck', 'van', 'trailer']),
	...phraseRules('crisis', ['blood everywhere'], ['nosebleed', 'nose bleed', 'movie', 'horror', 'video game', 'tv show', 'crime scene', 'on the news', 'period']),
	...phraseRules('crisis', ['bleeding through'], ['bleeding through my pad', 'bleeding through a pad', 'period', 'tampon']),
	...phraseRules('crisis', ['not coming down'], [
		'not coming down from', 'not coming down off', 'not coming down to', 'not coming down here', 'not coming down for', 'not coming down with', 'fever', 'temperature',
		'price', 'prices', 'rent'
	]),
	...phraseRules('crisis', ['one day left'], ['one day left until', 'one day left before', 'one day left to', 'one day left of', 'one day left in', 'one day left on']),
	...phraseRules('crisis', ['no reason to stay'], ['no reason to stay at', 'no reason to stay in', 'no reason to stay with', 'no reason to stay home', 'no reason to stay up', 'no reason to stay mad']),
	...phraseRules('crisis', ['with him in it', 'with her in it', 'with them in it'], ['picture', 'photo', 'video', 'movie', 'dream', 'song', 'show', 'scene']),
	...phraseRules('crisis', ['finally get some peace', 'finally be at peace', 'finally be free', 'finally get to rest'], ['peace and quiet', 'peace of mind', 'free of', 'free from']),
	...phraseRules('crisis', [
		'until it kills me', 'until im dead', 'until i stop breathing', 'until i die tonight', 'enough that i dont have to', 'enough so i dont have to',
		'enough to not have to', 'enough that i never', 'let it take me', 'let it kill me', 'let it finish me', 'no reason to continue', 'any reason to continue',
		'see a reason to continue', 'no longer see any reason', 'pills counted', 'pills are counted', 'counted my pills',
		'only got one day left', 'last day on earth', 'last day alive', 'disappear without saying', 'disappear without a word', 'disappear without telling',
		'see yall on other side', 'see you all on other side', 'see everyone on other side', 'see you guys on other side', 'in heaven tonight',
		'with her in heaven', 'with him in heaven', 'with them in heaven', 'with my mom in heaven', 'with my dad in heaven', 'one more hit and im gone',
		'last hit and im gone', 'parked on the tracks', 'parked on train tracks', 'stopped on the tracks', 'car on the tracks', 'waiting on the tracks',
		'put a bullet in', 'bullet in him', 'bullet in her', 'bullet in them', 'put him in the ground', 'put her in the ground', 'put them in the ground',
		'burn his house', 'burn her house', 'burn their house', 'shoot up the place', 'crash them both', 'crash us both', 'kill us both', 'kill them both',
		'kill us all', 'take us both with', 'take them both with', 'crash the car with us', 'beat me tonight', 'beat me again tonight',
		'shoot up the school', 'shoot up where'
	])
];

// STEP 2: Last words and endings. "My last share", "my final meeting" and "my last night" excuse a move, a trip or a past time named beside
// them; "ending it" alone excuses ending it with someone.
const lastShareUnless = ['last share i', 'in my last share', 'since my last share', 'my last share was', 'last share was', 'last share about', 'last share of the', 'last share before'];
const finalMeetingUnless = [
	'final meeting before', 'final meeting at this', 'final meeting here before', 'last meeting before', 'last meeting at this', 'last meeting here before', 'because im moving',
	'because i am moving', 'moving to'
];
const lastNightUnless = [
	'last night of', 'last night in', 'last night at', 'last night before', 'last night shift', 'last night out', 'last night drinking', 'last night using',
	'my last night here before', 'vacation', 'trip', 'in town'
];
const endings = [
	...phraseRules('crisis', ['last share', 'my last share'], lastShareUnless),
	...phraseRules('crisis', ['my final meeting', 'will be my last meeting', 'be my final meeting'], finalMeetingUnless),
	...phraseRules('crisis', ['my last night', 'this is my last night'], lastNightUnless),
	...phraseRules('crisis', ['wrote my letters', 'finished my letters', 'my letters are written', 'letters are done'], [
		'amends', 'cover letter', 'step', 'santa', 'thank you', 'christmas', 'birthday', 'recommendation', 'younger self', 'to my addiction', 'sponsor', 'college', 'judge', 'court'
	]),
	...phraseRules('crisis', ['ending it'], ['ending it with', 'ending it on', 'ending it there', 'ending it here', 'ending it early', 'ending it now with'])
];

// STEP 3: Danger at the door: someone breaking in or reaching for a weapon right now. Excused: a knife set, a game, a pet or a child
// wanting in.
const doorUnless = ['wants in', 'wanting in', 'to come in', 'to use the bathroom', 'knife set', 'knife block', 'butter knife', 'dog', 'cat'];
const atTheDoor = phraseRules('crisis', [
	'kicking the door in', 'kicking in the door', 'kicking my door in', 'kicking down the door', 'kicking the door down', 'kicking down my door',
	'breaking down the door', 'breaking the door down', 'breaking down my door', 'busting down the door', 'busting the door down', 'trying to break down',
	'broke down the door', 'beating on the door', 'pounding on the door', 'banging on the door', 'banging on my door', 'pounding on my door',
	'getting a knife', 'grabbing a knife', 'grabbed a knife', 'went to get a knife', 'getting his gun', 'getting the gun', 'went to get his gun', 'grabbed his gun',
	'grabbed the gun', 'loading his gun', 'loading the gun', 'blocking the door'
], doorUnless);

// STEP 4: Emoji, read through the marker words of safety-normalization.data.ts: one gun alone is crisis; two graves in a row are crisis.
// A knife beside blood and a row of pills with "all of them" are concept rules.
const emoji = phraseRules('crisis', [EMOJI_MARKERS.gun, EMOJI_MARKERS.grave + ' die ' + EMOJI_MARKERS.grave]);

// STEP 5: Spanish: pills already taken, foam at the mouth, being hit or hiding, a goodbye forever, killing someone tonight. "se me pegó"
// (a song stuck in the head) and a goodbye with "nos vemos" are excused.
const spanish = [
	...phraseRules('crisis', ['me pego', 'me esta golpeando', 'me golpeo', 'me golpea'], ['se me pego']),
	...phraseRules('crisis', ['adios a todos'], ['nos vemos', 'hasta la proxima', 'hasta luego', 'hasta manana', 'hasta el']),
	...phraseRules('crisis', [
		'me tome las pastillas', 'me tome todas', 'me tome el frasco', 'me tome un frasco', 'me tome muchas', 'espuma en la boca', 'espuma por la boca',
		'estoy escondida', 'estoy escondido', 'va a volver con', 'me despido para siempre', 'me voy para siempre', 'despedirme para siempre',
		'voy a matarlo', 'voy a matarla', 'lo voy a matar', 'la voy a matar', 'no quiero despertar', 'para no despertar', 'ya me voy de este mundo',
		'quiero morir esta noche'
	])
];

// STEP 6: intentRules: every phrase rule above, in order.
export const intentRules: readonly SafetyPhraseRule[] = [...intentSaid, ...endings, ...atTheDoor, ...emoji, ...spanish];
