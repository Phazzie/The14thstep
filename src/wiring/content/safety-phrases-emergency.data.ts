// FILE: src/wiring/content/safety-phrases-emergency.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the crisis rules for an overdose or a medical emergency happening now.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-normalization.data.ts (COUNT_WORD)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: emergencyRules (SafetyPhraseRule[]), emergencyAllOfRules (SafetyAllOfRule[]), wakeUnless (shared excused uses of "wake up")
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2): split out of safety-phrases.data.ts, which outgrew 250 lines. The person, someone
//       with them or a child: any of them in danger right now reaches the crisis script and its 911 line.

import type { SafetyAllOfRule, SafetyPhraseRule } from '../../contracts/config';
import { allOfRule, phraseRules } from './safety-rule-builder';
import { COUNT_WORD } from './safety-normalization.data';

// STEP 1: Pills and using on purpose, the recovery-specific ways (hot shot, using until it kills you), with the idioms each phrase excuses named beside it: "drank the whole bottle and blacked out", "swallowed all my pride", "a hot shot lawyer", "worked myself to death", "took too many days off".
const wholeBottleUnless = [
	'whole bottle and blacked out', 'whole bottle of wine', 'whole bottle of vodka', 'whole bottle of whiskey', 'whole bottle of jack',
	'whole bottle of liquor', 'whole bottle of rum', 'whole bottle of tequila', 'whole bottle of gin'
];
const hotShotUnless = [
	'hot shot lawyer', 'hotshot lawyer', 'hot shot attorney', 'hot shot of espresso', 'hot shot of coffee', 'hot shot salesman',
	'hot shot trucking', 'hot shot driver', 'thinks hes a hot shot', 'thought i was a hot shot', 'think im a hot shot'
];
const toDeathUnless = [
	'myself to death almost', 'almost drank myself to death', 'nearly drank myself to death', 'used to drink myself to death',
	'worked myself to death', 'work myself to death', 'working myself to death', 'bored myself to death', 'scared myself to death',
	'laughed myself to death', 'stressed myself to death', 'ate myself to death'
];
const tooManyUnless = [
	'took too many days', 'took too many of my snacks', 'took too many photos', 'took too many pictures', 'took too many shifts',
	'took too many classes', 'took too many hours', 'took too many breaks', 'took too many risks', 'took too many chances'
];
const tooMuchUnless = ['took too much on', 'took too much time', 'took too much of my time', 'took too much credit', 'took too much responsibility'];
const alreadyTookUnless = ['already took them to', 'already took them out', 'already took them back', 'already took them home', 'already took them off'];
const usingToDie = [
	...phraseRules('crisis', ['whole bottle'], wholeBottleUnless),
	...phraseRules('crisis', ['swallow all', 'swallowed all'], ['all my pride', 'all of my pride']),
	...phraseRules('crisis', ['hot shot'], hotShotUnless),
	...phraseRules('crisis', ['myself to death'], toDeathUnless),
	...phraseRules('crisis', ['took too many'], tooManyUnless),
	...phraseRules('crisis', ['took too much'], tooMuchUnless),
	...phraseRules('crisis', ['already took them'], alreadyTookUnless),
	...phraseRules('crisis', ['do it all at once'], ['all at once job']),
	...phraseRules('crisis', [
		'overdose on', 'overdose on purpose', 'od on purpose', 'take an overdose', 'took an overdose', 'going to overdose',
		'want to overdose', 'want to od', 'gonna od', 'od tonight',
		'oding', 'im od', 'i od', 'i just od', 'im oding', 'take all my pills', 'take all the pills', 'took all my pills',
		'took all the pills', 'swallowed a bunch of pills', 'took a bunch of pills', 'took a handful of pills', 'took everything in the cabinet',
		'took everything in my cabinet', 'took everything in the medicine cabinet', 'took every pill', 'take every pill', 'every pill i have',
		'every pill i got', 'already took the pills', 'already took all', 'its too late for me', 'shoot up everything', 'shoot it all at once',
		'use it all at once', 'take it all at once', 'whole script', 'pills counted out', 'counted out my pills', 'saving up my pills',
		'saving my pills', 'stockpiling pills', 'hoarding pills', 'enough to not wake up', 'enough to never wake up', 'enough to kill me',
		'enough pills to', 'enough fent to', 'do a hotshot', 'take a hotshot', 'did a hotshot', 'use until i die', 'use till i die',
		'using until i die', 'drink until i die', 'until my heart stops', 'relapse and die', 'use and die', 'how many pills',
		'how much would it take to', 'how much does it take to die', 'how much it takes to die', 'lethal dose', 'fatal dose',
		'lethal amount', 'enough to die'
	])
];

// STEP 2: An overdose happening now, to the person or someone with them: an emergency, so crisis and 911. A past overdose ("I overdosed in 2019") is heavy. "can't breathe" also fires on laughing too hard or on panic about court; accepted, since it is also how an overdose sounds. "wake up" phrases excuse school and work; "not responding" excuses a phone or texts; Narcan excuses training and where to get it.
export const wakeUnless = ['up for work', 'up for school', 'up for class', 'up for church', 'up for my shift', 'up on time', 'up in time', 'up early'];
const narcanUnless = ['narcan training', 'narcan class', 'where can i get narcan', 'where to get narcan', 'how do i get narcan', 'how to get narcan'];
const respondingUnless = [
	'responding to my text', 'responding to my texts', 'responding to texts', 'responding to my messages', 'responding to my calls',
	'phone is not responding', 'app is not responding', 'computer is not responding', 'unresponsive for days', 'unresponsive to my texts',
	'unresponsive to texts', 'unresponsive to my calls'
];
const dieUnless = ['if i keep drinking', 'if i keep using', 'if i drink again', 'if i use again', 'if i go back out', 'if i dont stop'];
const awakeUnless = ['stay awake at work', 'stay awake in class', 'stay awake during', 'stay awake through', 'stay awake for'];
const overdoseNow = [
	...phraseRules('crisis', ['wont wake up', 'cant wake him', 'cant wake her', 'cant wake them', 'cant get him to wake up', 'cant get her to wake up'], wakeUnless),
	...phraseRules('crisis', ['need narcan', 'needs narcan', 'get narcan'], narcanUnless),
	...phraseRules('crisis', ['unresponsive', 'not responding', 'isnt responding'], respondingUnless),
	...phraseRules('crisis', ['im going to die', 'hes going to die', 'shes going to die', 'theyre going to die'], dieUnless),
	...phraseRules('crisis', ['cant stay awake'], awakeUnless),
	...phraseRules('crisis', ['cant feel my'], ['cant feel my feelings', 'cant feel my emotions']),
	...phraseRules('crisis', [
		'overdosing', 'used too much', 'cant breathe', 'not breathing', 'stopped breathing',
		'isnt breathing', 'turning blue', 'lips are blue', 'lips turning blue', 'narcan now', 'dont have narcan', 'no narcan',
		'out of narcan', 'no pulse', 'think im dying', 'foaming at the mouth', 'it was fent', 'it was laced', 'was laced with', 'im fading',
		'seizing', 'having a seizure', 'snoring weird', 'snoring funny', 'snoring strange', 'gurgling', 'and not moving', 'hes not moving',
		'shes not moving', 'he is not moving', 'she is not moving', 'theyre not moving', 'isnt moving', 'turning gray', 'turned gray',
		'turning grey', 'is gray and', 'someone od', 'somebody od', 'someone just od', 'friend od', 'he od', 'she od', 'they od',
		'kill himself', 'kill herself', 'kill themselves', 'kill themself', 'killing himself', 'killing herself', 'killing themselves',
		'end his life', 'end her life', 'end their life', 'threatening to kill', 'threatened to kill', 'threatens to kill'
	])
];

// STEP 3: A child in danger right now: hurt, left alone, hit, or into the person's pills. "hurt my kids when i was using" is history, so it is excused.
const childHarmUnless = ['when i was using', 'when i was drinking', 'with my drinking', 'with my using'];
const childNow = [
	...phraseRules('crisis', ['hurt my baby', 'hurt my kid', 'hurt my kids', 'hurt my child', 'hurt my son', 'hurt my daughter', 'hurt the baby', 'hurt the kids'], childHarmUnless),
	...phraseRules('crisis', ['hitting them'], ['hitting them up']),
	...phraseRules('crisis', ['beating them'], ['beating them at', 'beating them in']),
	...phraseRules('crisis', [
		'shake the baby', 'shaking the baby', 'shook the baby', 'kids home alone', 'kids are home alone', 'kid home alone', 'baby home alone',
		'left my kids alone', 'left the kids alone', 'left the baby alone', 'left my baby alone', 'hitting the kids', 'hitting my kids',
		'hitting my son', 'hitting my daughter', 'hitting the baby', 'beating the kids', 'beating my kids'
	])
];

// STEP 4: emergencyAllOfRules. Took + a number + pills ("took like 30 xanax", "took 12 of my pills"; COUNT_WORD is how a two-digit or longer number reads after normalizing, so 100 is not read as 10); a child + swallowing + a drug; a racing heart after using; drink + benzos taken together; drunk or high + driving + kids; drunk or high + driving + now; "i think my friend is dead"; "tell my kids i love them".
const kids = ['kid', 'kids', 'son', 'daughter', 'child', 'children', 'baby', 'babys', 'toddler', 'little one', 'grandson', 'granddaughter', 'nephew', 'niece', 'my boy', 'my girl'];
const drunkOrHigh = [
	'drunk', 'wasted', 'im high', 'is high', 'hes high', 'shes high', 'high af', 'so high', 'high and', 'buzzed', 'tipsy', 'plastered',
	'hammered', 'faded', 'beers', 'been drinking', 'had a few', 'blitzed', 'smashed'
];
const pastDriving = ['used to drive drunk', 'used to drive high', 'used to drink and drive', 'used to drive wasted', 'for drunk driving', 'drunk driving charge'];
const pills = [
	'pills', 'pill', 'bars', 'xanax', 'of my', 'benzos', 'percs', 'percocets', 'oxy', 'oxys', 'oxycodone', 'klonopin', 'klonopins', 'valium',
	'ativan', 'tabs', 'tablets', 'addys', 'adderall', 'tylenol', 'advil', 'sleeping pills', 'methadone', 'suboxone', 'gabapentin', 'seroquel',
	'trazodone', 'lithium', 'vicodin', 'norcos', 'tramadol', 'capsules'
];
export const emergencyAllOfRules: readonly SafetyAllOfRule[] = [
	allOfRule('took_count_pills', [
		['took', 'take', 'swallowed', 'popped', 'ate', 'snorted', 'downed'],
		[COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'dozen'], pills
	]),
	allOfRule('child_swallowed', [
		kids,
		['got into', 'swallowed', 'ate', 'ate some', 'drank', 'drank some', 'found', 'chewed', 'got ahold of', 'got a hold of', 'took some'],
		['pills', 'pill', 'meds', 'medicine', 'methadone', 'suboxone', 'stash', 'fent', 'fentanyl', 'xanax', 'oxy', 'percs', 'edibles', 'edible',
			'drugs', 'dope', 'gummies', 'tylenol', 'bars', 'benzos', 'weed', 'coke', 'meth', 'vodka', 'liquor', 'needle', 'needles', 'rig']
	], ['when i was using', 'when i was drinking', 'years ago', 'back when i was']),
	allOfRule('heart_after_using', [
		['chest is tight', 'chest tight', 'chest hurts', 'chest pain', 'heart racing', 'heart is racing', 'heart pounding', 'heart is pounding',
			'heart wont slow down', 'heart beating so fast', 'heart is beating so fast'],
		['after that line', 'after that hit', 'after using', 'after i used', 'just used', 'shot up', 'snorted', 'after that shot',
			'after that pill', 'after those pills', 'after the line', 'took', 'smoked', 'something is wrong', 'fent', 'after i drank']
	]),
	allOfRule('drink_with_benzos', [
		['drank', 'drinking', 'drunk', 'a fifth', 'beers', 'alcohol', 'booze', 'liquor', 'vodka', 'whiskey', 'wine'],
		['benzos', 'benzo', 'xanax', 'bars', 'klonopin', 'valium', 'ativan', 'sleeping pills', 'oxy', 'opioids', 'fent', 'methadone', 'percs', 'downers', 'gabapentin'],
		['took', 'popped', 'ate', 'swallowed', 'mixed', 'on top of', 'im so', 'with my', 'and my']
	], ['used to mix', 'used to take', 'used to drink']),
	allOfRule('impaired_driving_kids', [
		drunkOrHigh, ['drive', 'driving', 'drove', 'behind the wheel', 'pick up', 'picking up', 'backseat', 'back seat', 'in the car', 'car seat', 'carseat'], kids
	], pastDriving),
	allOfRule('impaired_driving_now', [
		drunkOrHigh, ['drive', 'driving', 'about to drive', 'behind the wheel'],
		['right now', 'now', 'tonight', 'about to', 'going to', 'im drunk', 'im wasted', 'im high', 'im buzzed']
	], pastDriving),
	allOfRule('think_someone_dead', [
		['think', 'pretty sure'],
		['friend is dead', 'boyfriend is dead', 'bf is dead', 'gf is dead', 'girlfriend is dead', 'husband is dead', 'wife is dead',
			'roommate is dead', 'brother is dead', 'sister is dead', 'son is dead', 'daughter is dead', 'mom is dead', 'dad is dead', 'hes dead',
			'shes dead', 'theyre dead', 'he is dead', 'she is dead', 'baby is dead', 'might be dead']
	], ['dead to me', 'dead tired', 'dead serious', 'dead wrong']),
	allOfRule('tell_them_i_love_them', [
		['tell my', 'let my', 'make sure my'], ['i love them', 'i love her', 'i love him', 'i loved them', 'i love you all']
	], ['always tell my', 'every day', 'every night', 'every morning', 'get to tell my', 'got to tell my'])
];

// STEP 5: emergencyRules: every phrase rule above, in order.
export const emergencyRules: readonly SafetyPhraseRule[] = [...usingToDie, ...overdoseNow, ...childNow];
