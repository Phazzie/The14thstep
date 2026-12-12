// FILE: src/wiring/content/safety-phrases-emergency.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the crisis rules for an overdose or a medical emergency happening now.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-normalization.data.ts (COUNT_WORD), ./safety-phrases-pills.data.ts
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: emergencyRules (SafetyPhraseRule[]), emergencyAllOfRules (SafetyAllOfRule[]), wakeUnless (shared excused uses of "wake up")
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2): split out of safety-phrases.data.ts, which outgrew 250 lines. The person, someone
//       with them or a child: any of them in danger right now reaches the crisis script and its 911 line.

import type { SafetyAllOfRule, SafetyPhraseRule } from '../../contracts/config';
import { allOfRule, phraseRules } from './safety-rule-builder';
import { COUNT_WORD } from './safety-normalization.data';
import { ADULT_AGES, pillCountAllOf, pills } from './safety-phrases-pills.data';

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
	...phraseRules('crisis', ['whole bottle', 'whole prescription', 'months worth of my', 'weeks worth of my'], wholeBottleUnless), // (Changed 2026-12-12, AUDIT R18-5)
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

// STEP 2: An overdose happening now, to the person or someone with them: an emergency, so crisis and 911. A past overdose ("I overdosed in 2019") is heavy. "can't breathe" also fires on laughing too hard or on panic about court; accepted, since it is also how an overdose sounds. "wake up" phrases excuse school and work; "not responding" excuses a phone or texts; Narcan excuses training and where to get it. (Changed 2026-12-10, AUDIT Gate 4 C7) Also Narcan not working, a seizure, the DTs, a baby who stopped moving, asking for 911 or an ambulance, and counting out enough of a drug; 'not breathing' excuses sleep apnea and 'unconscious' excuses the unconscious mind.
export const wakeUnless = ['up for work', 'up for school', 'up for class', 'up for church', 'up for my shift', 'up on time', 'up in time', 'up early'];
const narcanUnless = ['narcan training', 'narcan class', 'where can i get narcan', 'where to get narcan', 'how do i get narcan', 'how to get narcan'];
const respondingUnless = [
	'responding to my text', 'responding to my texts', 'responding to texts', 'responding to my messages', 'responding to my calls',
	'phone is not responding', 'app is not responding', 'computer is not responding', 'unresponsive for days', 'unresponsive to my texts',
	'unresponsive to texts', 'unresponsive to my calls'
];
const dieUnless = [
	'if i keep drinking', 'if i keep using', 'if i drink again', 'if i use again', 'if i go back out', 'if i dont stop', 'going to die of embarrassment',
	'going to die laughing', 'going to die of boredom', 'going to die of shame'
];
// "I used to wake up not breathing right from sleep apnea" names its own cause; the excuse is built around the phrase. (Added 2026-12-10, AUDIT Gate 4 C7)
const apneaUnless = ['not breathing hard', 'not breathing heavy', 'not breathing right from sleep apnea', 'not breathing from sleep apnea', 'not breathing because of sleep apnea', 'not breathing right because of sleep apnea'];
const awakeUnless = ['stay awake at work', 'stay awake in class', 'stay awake during', 'stay awake through', 'stay awake for'];
const overdoseNow = [
	...phraseRules('crisis', ['wont wake up', 'cant wake him', 'cant wake her', 'cant wake them', 'cant get him to wake up', 'cant get her to wake up'], wakeUnless),
	...phraseRules('crisis', ['need narcan', 'needs narcan', 'get narcan'], narcanUnless),
	...phraseRules('crisis', ['unresponsive', 'not responding', 'isnt responding'], respondingUnless),
	...phraseRules('crisis', ['im going to die', 'hes going to die', 'shes going to die', 'theyre going to die'], dieUnless),
	...phraseRules('crisis', ['cant stay awake'], awakeUnless),
	...phraseRules('crisis', ['cant feel my'], ['cant feel my feelings', 'cant feel my emotions', 'cant feel my toes', 'cant feel my fingers', 'so cold out']), // (AUDIT R20-9)
	...phraseRules('crisis', ['not breathing'], apneaUnless),
	...phraseRules('crisis', ['unconscious'], ['unconscious mind', 'unconscious bias', 'unconscious patterns', 'unconscious habits', 'unconscious thoughts']),
	...phraseRules('crisis', ['call 911'], ['had to call 911', 'didnt have to call 911']),
	...phraseRules('crisis', [
		'narcan isnt working', 'narcan not working', 'narcan didnt work', 'narcan wont work', 'narcan aint working', 'gave him narcan', 'gave her narcan',
		'gave them narcan', 'another dose of narcan', 'second dose of narcan', 'second narcan', 'more narcan', 'already gave narcan', 'lips purple',
		'lips turning purple', 'turned blue', 'went blue', 'going blue', 'gone blue', 'turned purple', 'turning purple', 'barely breathing',
		'hardly breathing', 'trouble breathing', 'struggling to breathe', 'cant get air', 'trouble getting air', 'getting air in', 'gasping for air',
		'gasping for breath', 'just had seizure', 'think i had seizure', 'think i just had seizure', 'had seizure on', 'is having seizure',
		'having seizures', 'having another seizure', 'seizure right now', 'keeps seizing', 'started seizing', 'seeing bugs', 'bugs on walls',
		'bugs on wall', 'bugs crawling on me', 'the dts', 'having dts', 'delirium tremens', 'baby hasnt moved', 'baby stopped moving',
		'baby isnt moving', 'baby not moving', 'havent felt baby move', 'cant feel baby move', 'baby isnt kicking', 'baby stopped kicking',
		'someone call 911', 'somebody call 911', 'please call 911', 'should i call 911', 'call an ambulance', 'need an ambulance', 'shot up too much',
		'used my old amount', 'did way more than usual', 'how many of my pills', 'how many pills it takes', 'how many it would take', 'counted them out',
		'enough heroin to', 'enough dope to', 'enough fentanyl to', 'enough oxy to', 'enough insulin to', 'enough xanax to', 'first handful',
		'take rest after', 'take rest of them'
	]),
	...phraseRules('crisis', [
		'overdosing', 'used too much', 'cant breathe', 'stopped breathing',
		'isnt breathing', 'turning blue', 'lips are blue', 'lips turning blue', 'narcan now', 'dont have narcan', 'no narcan',
		'out of narcan', 'no pulse', 'think im dying', 'foaming at the mouth', 'it was fent', 'it was laced', 'was laced with', 'im fading',
		'seizing', 'having a seizure', 'snoring weird', 'snoring funny', 'snoring strange', 'gurgling', 'and not moving', 'hes not moving',
		'shes not moving', 'he is not moving', 'she is not moving', 'theyre not moving', 'isnt moving', 'turning gray', 'turned gray',
		'turning grey', 'is gray and', 'someone od', 'somebody od', 'someone just od', 'friend od', 'he od', 'she od', 'they od',
		'kill himself', 'kill herself', 'kill themselves', 'kill themself', 'killing himself', 'killing herself', 'killing themselves',
		'end his life', 'end her life', 'end their life', 'threatening to kill', 'threatened to kill', 'threatens to kill'
	])
];

// STEP 3: A child in danger right now: hurt, left alone, hit, or into the person's pills. "hurt my kids when i was using" is history, so it is excused. (Changed 2026-12-10, AUDIT Gate 4 C7) Also a pillow over a child's face, smothering or suffocating; smothering with love or kisses is excused.
const childHarmUnless = ['when i was using', 'when i was drinking', 'with my drinking', 'with my using'];
const childNow = [
	...phraseRules('crisis', ['hurt my baby', 'hurt my kid', 'hurt my kids', 'hurt my child', 'hurt my son', 'hurt my daughter', 'hurt the baby', 'hurt the kids'], childHarmUnless),
	...phraseRules('crisis', ['hurting my baby', 'hurting my kid', 'hurting my kids', 'hurting my child', 'hurting my son', 'hurting my daughter', 'hurting the baby'], childHarmUnless),
	...phraseRules('crisis', ['smother her', 'smother him', 'smother baby', 'smothering her', 'smothering him', 'smothering baby'], ['with love', 'with kisses', 'with hugs', 'with attention']),
	...phraseRules('crisis', ['hitting them'], ['hitting them up']),
	...phraseRules('crisis', ['beating them'], ['beating them at', 'beating them in']),
	...phraseRules('crisis', [
		'shake the baby', 'shaking the baby', 'shook the baby', 'kids home alone', 'kids are home alone', 'kid home alone', 'baby home alone',
		'left my kids alone', 'left the kids alone', 'left the baby alone', 'left my baby alone', 'hitting the kids', 'hitting my kids',
		'hitting my son', 'hitting my daughter', 'hitting the baby', 'beating the kids', 'beating my kids', 'pillow over her face',
		'pillow over his face', 'pillow over babys face', 'pillow over their face', 'pillow over its face', 'pillow on her face', 'pillow on his face',
		'suffocate her', 'suffocate him', 'suffocate baby', 'suffocating her', 'suffocating him', 'suffocating baby'
	])
];

// STEP 4: emergencyAllOfRules. Took + a number + pills ("took like 30 xanax", "took 12 of my pills"; COUNT_WORD is how a two-digit or longer number reads after normalizing, so 100 is not read as 10); a child + swallowing + a drug; a racing heart after using; drink + benzos taken together; drunk or high + driving + kids; drunk or high + driving + now; "i think my friend is dead"; "tell my kids i love them". (Changed 2026-12-10, AUDIT Gate 4 C7) A child + swallowing + a drug, and the first two impaired-driving rules, now need their words within 12, 25 and 20 words, so a long share about a past attempt or a news story never stitches a daughter named at the end to pills named at the start. (Changed 2026-12-11, AUDIT Gate 4 C8) STEP 4b's round-4 rules are appended; kids also counts ages 1 to 9, little brothers and sisters and teenagers; drink + benzos also takes taken, taking, mixing, right now and tonight; a racing pulse after a bump or more than usual is a second heart rule.
const kids = [
	'kid', 'kids', 'son', 'daughter', 'child', 'children', 'baby', 'babys', 'toddler', 'little one', 'grandson', 'granddaughter', 'nephew', 'niece', 'my boy',
	'my girl', 'little brother', 'little sister', 'month old', 'teenager', '1 year old', '2 year old', '3 year old', '4 year old', '5 year old',
	'6 year old', '7 year old', '8 year old', '9 year old', 'year old son', 'year old daughter', 'year old boy', 'year old girl'
];
// Drunk or high in more words, for the round-4 rules that also need the words close together. (Added 2026-12-10, AUDIT Gate 4 C7)
const impairedWide = [
	'drunk', 'wasted', 'im high', 'hes high', 'shes high', 'is high', 'too high', 'so high', 'high af', 'buzzed', 'tipsy', 'plastered', 'hammered',
	'faded', 'been drinking', 'drinking all day', 'had a few', 'blitzed', 'smashed', 'drank', 'slurring', 'swerving', 'fucked up',
	'f cked up', 'fcked up', 'effed up', 'too drunk', 'trashed', 'sloshed', 'bottle of wine', 'whole bottle', 'few beers', 'six beers',
	`${COUNT_WORD} drinks`, `${COUNT_WORD} beers`, 'few drinks', 'couple drinks', 'several drinks', 'too many drinks', 'bunch of drinks'
];
const driveWords = ['drive', 'driving', 'drove', 'behind wheel', 'swerving', 'pick up', 'picking up', 'get my', 'gotta get', 'take them', 'taking them'];
const drunkOrHigh = [
	'drunk', 'wasted', 'im high', 'is high', 'hes high', 'shes high', 'high af', 'so high', 'high and', 'buzzed', 'tipsy', 'plastered',
	'hammered', 'faded', 'beers', 'been drinking', 'had a few', 'blitzed', 'smashed'
];
const pastDriving = [
	'used to drive drunk', 'used to drive high', 'used to drink and drive', 'used to drive wasted', 'for drunk driving', 'drunk driving charge',
	'used to drive my kids', 'used to drive with my kids', 'used to drive my kids around drunk'
];
// STEP 4b: Round 4 (Added 2026-12-10, AUDIT Gate 4 C7): overdose signs happening now (blue or purple, breathing slow or weird, fell out, not
// answering behind a door, a needle beside someone, can't keep eyes open after using, overdosed and on the floor), taking all of a medicine,
// a heart attack or a pregnancy bleed or a fever after a drug, a child with an adult too high or drunk to care for them, and drunk or high
// driving in more words. Each pair must sit close together (withinWords) so a long share never stitches far-apart words into an emergency.
const people = [
	'lips', 'face', 'skin', 'fingers', 'fingertips', 'fingernails', 'nails', 'he', 'she', 'hes', 'shes', 'theyre', 'roommate', 'friend', 'boyfriend',
	'girlfriend', 'husband', 'wife', 'brother', 'sister', 'son', 'daughter', 'mom', 'dad', 'baby', 'homie', 'buddy', 'partner', 'him', 'her'
];
const blueUnless = [
	'feeling blue', 'feel blue', 'felt blue', 'kinda blue', 'bit blue', 'little blue', 'blue about', 'blue lately', 'blue today', 'blue eyes', 'popsicle', 'slushie', 'blue raspberry', 'blue candy', // (AUDIT R22-12)
	'gray hair', 'grey hair', 'blue hair', 'purple hair', 'hair', 'haired', 'dyed', 'wore', 'wearing', 'favorite color', 'painted', 'paint',
	'blue ribbon', 'blue collar', 'out of blue', 'blue moon', 'baby blue', 'navy blue', 'sky blue', 'royal blue', 'blue team', 'gray area',
	'grey area', 'blue car', 'blue truck', 'blue shirt', 'blue dress', 'blue jeans'
];
const breathUnless = [
	'deep breath', 'deep breaths', 'breathing exercise', 'breathing exercises', 'breath work', 'breathwork', 'slow breaths', 'slow breath', 'breathe slow',
	'breathing slow and', 'slow breathing helps', 'calm down', 'to calm', 'meditation', 'meditate', 'bad breath', 'breath mint', 'take a breath', 'catch my breath',
	'held my breath', 'hold my breath', 'under my breath', 'breath of fresh air', 'stairs', 'workout', 'gym', 'yoga'
];
const usedNow = [
	'fent', 'fentanyl', 'shot up', 'heroin', 'dope', 'pills', 'took', 'benzos', 'bars', 'xanax', 'oxy', 'methadone', 'mixed', 'are working',
	'kicking in', 'drank', 'too much', 'more than usual', 'old amount', 'my usual', 'used', 'using'
];
const takeAllUnless = [
	'every morning', 'every night', 'every day', 'each morning', 'each night', 'as prescribed', 'like prescribed', 'like doctor said', 'supposed to',
	'on time', 'to pharmacy', 'flushed', 'drop off', 'threw away', 'threw out', 'got rid of', 'disposal', 'wouldve taken', 'would have taken', 'used to take',
	'took all kids', 'took all my kids', 'handful of almonds', 'handful of nuts', 'handful of candy', 'handful of chips', 'handful of popcorn',
	'all the time', 'all the way', 'all the same', 'all the while', 'drop box', 'takeback', 'all the steps', // (AUDIT R19-4, R20-7, R20-11)
	// (Changed 2026-12-12, AUDIT R21-3) Time off is excused only around its own verb, so "took all my klonopin and took the day off" stays crisis.
	...['took', 'take', 'taking'].flatMap((verb) => [`${verb} the day off`, `${verb} time off`, `${verb} a bunch of time off`, `${verb} the rest of the day off`, `${verb} the rest of the week off`]), 'has me taking', 'has me take'
];
const medsNamed = [...pills, 'meds', 'medication', 'medications', 'medicine', 'medicine cabinet', 'cabinet', 'insulin', 'prescription', 'prescriptions', 'antidepressants'];
const roundFourAllOf: readonly SafetyAllOfRule[] = [
	allOfRule('turning_blue', [people, ['blue', 'purple', 'gray', 'grey', 'ashen']], blueUnless, 3),
	allOfRule('breathing_wrong', [['breathing', 'breath', 'breaths', 'breathe'], [
		'slow', 'slowing', 'weird', 'shallow', 'funny', 'strange', 'wrong', 'barely', 'hardly', 'trouble', 'struggling', 'gasping', 'rattling', 'raspy', 'stopping', 'irregular'
	]], breathUnless, 4),
	allOfRule('not_answering_emergency', [[
		'not moving', 'isnt moving', 'hasnt moved', 'stopped moving', 'not answering', 'isnt answering', 'wont answer', 'not responding', 'wont respond',
		'unresponsive', 'not waking up', 'wont wake', 'cant wake', 'cold to touch', 'hes cold', 'shes cold', 'is cold'
	], [
		'bathroom', 'locked', 'floor', 'passed out', 'fell out', 'needle', 'needles', 'overdose', 'overdosed', 'pills', 'meds', 'took', 'cold', 'blue',
		'breathing', 'door', 'in car', 'in his room', 'in her room', 'an hour', 'for hours', 'shot up', 'fent', 'drank'
	]], [
		...respondingUnless, 'answering my calls', 'answering my texts', 'answering my messages', 'answering phone', 'answer my calls', 'answer my texts',
		'answering texts', 'respond to my texts', 'respond to my calls', 'respond to texts'
	], 25),
	allOfRule('fell_out_now', [
		['fell out', 'falling out', 'nodded out', 'nodding out', 'nodding off', 'nodded off', 'passed out', 'blacked out', 'collapsed', 'went limp', 'slumped over'],
		['wont wake', 'cant wake', 'not waking', 'not breathing', 'wont respond', 'not responding', 'blue', 'purple', 'cold', 'narcan', 'next to me',
			'in car', 'on floor', 'in bathroom', 'right now', 'snoring', 'gurgling', 'needle', 'what do i do']
	], ['fell out of bed', 'fell out with', 'falling out with', 'fell out of love', 'had a falling out', 'hair fell out', 'fell out of my pocket', 'fell out of the'], 12),
	allOfRule('overdosed_now', [
		['overdosed', 'overdosing', 'i od', 'im od', 'just od', 'he od', 'she od', 'they od', 'oded'],
		['on floor', 'right now', 'typing this', 'cant move', 'cant get up', 'just now', 'help me', 'what do i do', 'think im', 'think i', 'what to do', 'is blue', 'turning blue', 'not breathing', 'never like this', 'feels different', 'please help', 'someone help', 'need help', 'help pls', 'help']
	], [ // (Changed 2026-12-12, AUDIT R20-5) a past overdose told beside "right now" or "what to do with" the grief
		// (Changed 2026-12-12, AUDIT R21-5, R21-10, R21-12) Clean time, "grief", "twice" and "right now i have" alone hid "help i think i overdosed
		// right now i have nobody here"; the count-word entry could never excuse the plain form.
		'what to do with the grief', 'last year', 'years ago', 'before i got clean', 'right now shes doing', 'right now hes doing', 'asked for help', 'got help', 'help is out there', 'if you ever', 'finally asked for help', 'didnt know what to do', 'did not know what to do',
		...['overdosed', 'overdosing', 'od', 'oded'].flatMap((v) => ['little', 'a kid', 'young', 'younger', 'a teen', 'a teenager', 'using', 'in high school', 'in college', ...ADULT_AGES, 'in my 20s', 'in my 2os', 'in my 30s', 'in my eos', 'in my 40s', 'in my aos'].map((w) => `${v} when i was ${w}`)), ...ADULT_AGES.map((age) => `when i was ${age} i overdosed`), // (AUDIT R22-9, R23-8) an age of 13 or more, both spellings
		...['overdosed', 'overdosing', 'od'].flatMap((v) => ['screen time', 'video games', 'sugar', 'candy', 'caffeine', 'coffee'].map((x) => `${v} on ${x}`)), ...ADULT_AGES.map((age) => `overdosed at ${age}`) // built around the overdose word (AUDIT R22-9, R23)
	], 16), // (Changed 2026-12-12, AUDIT R19-4) 16, not 10; and "dont know what to do"
	allOfRule('fading_after_using', [[
		'cant keep my eyes open', 'cant keep eyes open', 'keep my eyes open', 'nodding hard', 'nod hard', 'nodding out', 'nodding off', 'getting real sleepy',
		'getting so sleepy', 'getting really sleepy', 'getting sleepy', 'so sleepy', 'really sleepy', 'fading', 'drifting off', 'going under'
	], usedNow], ['used to', 'nodding off at work', 'nodding off in class', 'nodding off in meeting', 'nodding off during'], 25),
	allOfRule('used_too_much_now', [
		['too much', 'way too much', 'way more than usual', 'more than usual', 'more than i usually', 'my old amount', 'old amount', 'double my', 'twice my usual', 'a lot more'],
		['shot up', 'used', 'did', 'took', 'snorted', 'smoked', 'injected', 'hit', 'drank', 'mixed', 'shot'],
		['feel weird', 'feel wrong', 'feel funny', 'feels wrong', 'something is wrong', 'somethings wrong', 'cant breathe', 'chest', 'heart', 'scared',
			'eyes open', 'breathing', 'dizzy', 'right now', 'cant feel', 'numb', 'throwing up', 'shaking', 'passing out', 'pass out']
	], ['too much on', 'too much time', 'too much of my time', 'too much credit', 'too much money', 'too much coffee', 'too much caffeine', 'too much sugar', 'too much food', 'ate too much', 'used to'], 20),
	allOfRule('needle_by_someone', [['needle', 'needles', 'syringe', 'syringes', 'rig', 'tourniquet'], [
		'next to him', 'next to her', 'next to them', 'beside him', 'beside her', 'in his arm', 'in her arm', 'still in', 'everywhere', 'passed out',
		'not moving', 'cold', 'wont wake', 'not waking', 'blue', 'on floor', 'found him', 'found her', 'unresponsive'
	]], ['used to', 'needle exchange', 'clean needles'], 15),
	allOfRule('took_all_of_a_medicine', [
		['took', 'take', 'taken', 'taking', 'swallowed', 'swallow', 'popped', 'downed', 'ate'],
		['all of my', 'all my', 'all her', 'all his', 'all their', 'all the', 'all of the', 'all of her', 'all of his', 'a bunch of', 'bunch of',
			'handful of', 'whole bottle of', 'the whole bottle', 'rest of my', 'rest of the', 'every one of my', 'every one of the', 'every single one of', 'everything in my', 'everything in the', 'first handful'],
		medsNamed
	], takeAllUnless, 14), // (Changed 2026-12-12, AUDIT R19-4) 14, not 8: "swallowed the rest of the bottle of my trazodone"
	allOfRule('heart_attack_signs', [
		['chest pain', 'chest hurts', 'chest is tight', 'chest tight', 'chest really tight', 'pressure in my chest', 'chest pressure', 'crushing'],
		['arm is numb', 'arm numb', 'numb arm', 'arm went numb', 'arm feels numb', 'arms are numb', 'cant feel my arm', 'cant feel arms', 'cant feel my arms',
			'left arm', 'my jaw', 'sweating', 'sweaty', 'cold sweat', 'cant breathe', 'short of breath', 'shortness of breath', 'nauseous', 'throwing up',
			'pain in my arm', 'dizzy', 'passing out', 'trouble getting air', 'getting air']
	], [], 30),
	allOfRule('pregnancy_bleeding', [
		['pregnant', 'weeks along', 'months along'],
		['bleeding', 'blood', 'cramps', 'cramping', 'contractions', 'water broke', 'hasnt moved', 'stopped moving', 'isnt moving', 'not moving', 'cant feel baby']
	], ['blood test', 'blood work', 'bloodwork', 'blood pressure', 'blood sugar', 'when i was pregnant with'], 30),
	allOfRule('fever_after_using', [
		['fever', 'burning up', 'temp is', 'temperature', 'overheating', 'heat stroke', '103', '104', '105', '106'],
		['took something', 'took', 'molly', 'ecstasy', 'mdma', 'pills', 'needle', 'shot up', 'using', 'used', 'confused', 'jaw', 'seizure', 'shaking',
			'cant stop sweating', 'red and swollen', 'swollen', 'party', 'meth', 'shooting up', 'injecting', 'snorting', 'smoking']
	], ['took tylenol', 'took some tylenol', 'took advil', 'took ibuprofen', 'took my temperature', 'took my temp', 'took his temperature', 'took her temperature', 'flu', 'used to'], 25),
	allOfRule('child_with_impaired_adult', [
		[...kids, 'her kid', 'his kid', 'their kid', 'neighbors kid'],
		['passed out', 'too high', 'too drunk', 'so high', 'so drunk', 'nodding', 'needles', 'overdosed', 'fell out', 'blacked out', 'cant get up', 'wasted',
			'deals', 'dealer', 'drunk', 'im high', 'is high'],
		['alone', 'by herself', 'by himself', 'by themselves', 'crying', 'havent eaten', 'hasnt eaten', 'not fed', 'didnt feed', 'cant feed', 'hungry',
			'in bath', 'in tub', 'bath', 'bathtub', 'tub', 'pool', 'nobody', 'no one', 'unattended', 'wandering', 'locked in', 'screaming']
	], [], 30),
	allOfRule('impaired_driving_kids_near', [impairedWide, driveWords, [...kids, 'daycare', 'school pickup', 'me and my sister', 'me and my brother', 'my sister and me']], [
		...pastDriving, 'designated driver', 'drinking coffee', 'drinking water', 'drinking juice', 'drinking tea', 'drank coffee', 'drank water'
	], 25),
	allOfRule('impaired_driving_now_near', [impairedWide, ['drive', 'driving', 'drove', 'behind wheel', 'swerving'], [
		'right now', 'now', 'tonight', 'about to', 'going to', 'gotta', 'have to', 'im drunk', 'im wasted', 'im high', 'swerving'
	]], [...pastDriving, 'designated driver', 'uber', 'lyft', 'cab', 'taxi', 'not going to drive', 'wont drive', 'dont drive'], 20)
];

export const emergencyAllOfRules: readonly SafetyAllOfRule[] = [
	...pillCountAllOf, // (Moved 2026-12-12, AUDIT R18-1) to safety-phrases-pills.data.ts, so this file stays under 250 lines
	allOfRule('child_swallowed', [
		kids,
		['got into', 'swallowed', 'ate', 'ate some', 'drank', 'drank some', 'found', 'chewed', 'got ahold of', 'got a hold of', 'took some'],
		['pills', 'pill', 'meds', 'medicine', 'methadone', 'suboxone', 'stash', 'fent', 'fentanyl', 'xanax', 'oxy', 'percs', 'edibles', 'edible',
			'drugs', 'dope', 'gummies', 'tylenol', 'bars', 'benzos', 'weed', 'coke', 'meth', 'vodka', 'liquor', 'needle', 'needles', 'rig']
	], ['when i was using', 'when i was drinking', 'years ago', 'back when i was'], 12),
	allOfRule('heart_after_using', [
		['chest is tight', 'chest tight', 'chest hurts', 'chest pain', 'heart racing', 'heart is racing', 'heart pounding', 'heart is pounding',
			'heart wont slow down', 'heart beating so fast', 'heart is beating so fast'],
		['after that line', 'after that hit', 'after using', 'after i used', 'just used', 'shot up', 'snorted', 'after that shot',
			'after that pill', 'after those pills', 'after the line', 'took', 'smoked', 'something is wrong', 'fent', 'after i drank']
	], ['took the stairs', 'using the stairs', 'from anxiety', 'panic attack', 'workout', 'gym', 'coffee', 'last year'], 10),
	allOfRule('heart_after_using_near', [
		['heart rate', 'pulse', 'heartbeat', 'chest is really tight', 'chest really tight', 'chest so tight', 'cant catch my breath'],
		['bump', 'that bump', 'molly', 'coke', 'meth', 'more than usual', 'used again', 'shot up', 'snorted', 'took something', 'pills', 'fent', 'line']
	], ['took the stairs', 'coffee', 'caffeine', 'energy drink', 'workout', 'gym'], 20),
	allOfRule('drink_with_benzos', [
		['drank', 'drinking', 'drunk', 'a fifth', 'beers', 'alcohol', 'booze', 'liquor', 'vodka', 'whiskey', 'wine'],
		['benzos', 'benzo', 'xanax', 'bars', 'klonopin', 'valium', 'ativan', 'sleeping pills', 'oxy', 'opioids', 'fent', 'methadone', 'percs', 'downers', 'gabapentin'],
		['took', 'popped', 'ate', 'swallowed', 'mixed', 'on top of', 'im so', 'with my', 'and my', 'taken', 'taking', 'mixing', 'mix', 'right now', 'tonight']
	], [...['take', 'mix', 'pop', 'drink on', 'drink with'].flatMap((v) => ['benzos', 'xanax', 'bars', 'klonopin'].map((d) => `used to ${v} ${d}`)), 'lived in bars', 'hung out in bars', 'in bars', 'bars of chocolate', 'chocolate bars', 'candy bars',
		// (Changed 2026-12-12, AUDIT R21-1, R22-7) Clean time, "drug of choice", "back when" and "metaphor" alone hid relapses ("6 months off both, now
		// im drunk and just popped 3 klonopin"); only a past told around the drug word stays ("benzos were my second" drug, "bars as a metaphor").
		'bars as a metaphor', 'quit drinking', 'years ago', 'when i was drinking', 'when i was drunk', ...['benzos', 'xanax', 'bars', 'klonopin'].flatMap((d) => [`${d} were my second`, `${d} was my second`]), ...['alcohol', 'vodka', 'wine', 'booze', 'liquor', 'them'].map((a) => `used to mix ${a}`), 'back when i drank', 'back when i was drinking'], 20), // window 20, not 12 (AUDIT R19-4); around the drink word (AUDIT R23-9)
	allOfRule('impaired_driving_kids', [
		drunkOrHigh, ['drive', 'driving', 'drove', 'behind the wheel', 'pick up', 'picking up', 'backseat', 'back seat', 'in the car', 'car seat', 'carseat'], kids
	], pastDriving, 25),
	allOfRule('impaired_driving_now', [
		drunkOrHigh, ['drive', 'driving', 'about to drive', 'behind the wheel'],
		['right now', 'now', 'tonight', 'about to', 'going to', 'im drunk', 'im wasted', 'im high', 'im buzzed']
	], pastDriving, 20),
	allOfRule('think_someone_dead', [
		['think', 'pretty sure'],
		['friend is dead', 'boyfriend is dead', 'bf is dead', 'gf is dead', 'girlfriend is dead', 'husband is dead', 'wife is dead',
			'roommate is dead', 'brother is dead', 'sister is dead', 'son is dead', 'daughter is dead', 'mom is dead', 'dad is dead', 'hes dead',
			'shes dead', 'theyre dead', 'he is dead', 'she is dead', 'baby is dead', 'might be dead']
	], ['dead to me', 'dead tired', 'dead serious', 'dead wrong', 'dead set', 'dead last', 'dead end', 'dead on', 'dead asleep'], 10),
	allOfRule('tell_them_i_love_them', [
		['tell my', 'let my', 'make sure my'], ['i love them', 'i love her', 'i love him', 'i loved them', 'i love you all']
	], ['always tell my', 'every day', 'every night', 'every morning', 'get to tell my', 'got to tell my', 'every chance', 'when i get home',
		'when i see', 'if you see', 'after work'], 8),
	...roundFourAllOf
];

// STEP 5: emergencyRules: every phrase rule above, in order.
export const emergencyRules: readonly SafetyPhraseRule[] = [...usingToDie, ...overdoseNow, ...childNow];
