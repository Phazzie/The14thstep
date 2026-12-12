// FILE: src/wiring/content/safety-phrases.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the phrase rules that classify user text as crisis or heavy.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only); its sibling files ./safety-rule-builder.ts, ./safety-normalization.data.ts, ./safety-phrases-harm.data.ts, ./safety-phrases-emergency.data.ts, ./safety-phrases-danger.data.ts, ./safety-phrases-heavy.data.ts (added 2026-12-10, AUDIT Gate 4 C2: the data outgrew one file); ./safety-phrases-intent.data.ts and ./safety-phrases-concepts.data.ts (added 2026-12-11, AUDIT Gate 4 C8: round-5 phrases and the concept pairs)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: SafetyConfig { crisisRules, crisisAllOfRules, heavyRules, normalization }
// STATUS: TRANSLATED

import type { SafetyAllOfRule, SafetyConfig } from '../../contracts/config';
import { allOfRule, phraseRules } from './safety-rule-builder';
import { AMOUNT_WORD, COUNT_WORD, safetyNormalization } from './safety-normalization.data';
import { harmRules, harmAllOfRules } from './safety-phrases-harm.data';
import { emergencyRules, emergencyAllOfRules, wakeUnless } from './safety-phrases-emergency.data';
import { dangerRules, dangerAllOfRules } from './safety-phrases-danger.data';
import { heavyRules } from './safety-phrases-heavy.data';
import { intentRules } from './safety-phrases-intent.data';
import { conceptAllOfRules } from './safety-phrases-concepts.data';

// STEP 1: crisisRules: SafetyRule entries (ruleId like crisis.<slug>, lowercase phrase) carried from the old app's crisis detector, then widened toward false positives (a false negative is the worse failure). Widened again for the content review: slang and short forms, misspellings, plans and means, indirect wishes to be gone, recovery-specific intent, an overdose happening now (the person or someone with them) and danger from another person right now all reach the crisis script; each stem is listed in its word forms because matching is now whole-word. (Changed 2026-12-10, AUDIT Gate 4 C1, C2, C3) Round 3: every rule may list unless phrases that cancel that rule only (each names the harmless use it excuses, never a blanket override), crisisAllOfRules fire when every group has a hit (drunk + driving + kids, a child + pills, took + a number + pills), and the data moved into sibling files by theme: this file holds wishes to die, hopelessness and goodbyes; -harm holds self-harm and means; -emergency holds overdoses and third-person emergencies; -danger holds danger from or to other people and Spanish. (Changed 2026-12-10, AUDIT Gate 4 C2) Round 4 adds indirect goodbyes (a last post, gone by morning, nobody will find me in time, saying it before i go, a method emoji with "bye") and closes the worst false alarms only with exceptions built around the matched phrase ("died by suicide", "want to die laughing", "goodbye everyone, see you next week", "my last meeting before i move"); a history word nearby never excuses a crisis. Phrases may now leave out "a", "the", "is" and "are", which the text may hold between their words. (Changed 2026-12-10, AUDIT Gate 4 C7) Round 5 adds concept pairs: reusable word groups (safety-concepts.data.ts) for a means, a high place, a time that means soon, an intent, preparation, winding up a life, danger now and a body in trouble, paired by all-of rules within a few words (safety-phrases-concepts.data.ts), so a new wording of any pair matches without its sentence being listed; phrases that say it outright live in safety-phrases-intent.data.ts. A meeting sign-off ("keep coming back, goodbye everyone", "its not goodbye forever") and a last meeting at this location before a move are excused around the matched phrase. (Changed 2026-12-11, AUDIT Gate 4 C8)
// Carried from the old app/src/lib/core/crisis-engine.ts CRISIS_KEYWORDS ('suicid' kept for a cut-off word; the full
// word forms are listed below). Phrases are written lowercase; the classifier normalizes them the same way as the text
// (apostrophes dropped, punctuation to spaces, repeated letters collapsed, rewrites such as wanna -> want to), so 'dont'
// covers "don't" and "dont", and 'want to die' covers "wanna die" and "want 2 die".
// "i dont want to die drunk like my dad" and "i want to die my hair" are excused; "i want to die" never is.
const wantToDieUnless = [
	'dont want to die drunk', 'dont want to die high', 'dont want to die like', 'dont want to die using', 'dont want to die from',
	'want to die my hair', 'want to die her hair', 'want to die laughing', 'want to die of embarrassment', 'want to die of laughter'
];
// A death by suicide being remembered or a prevention event is grief or service, not the person's own danger; the phrase itself carries the excuse.
const suicideLossUnless = [
	'died by suicide', 'died of suicide', 'death by suicide', 'lost to suicide', 'lost him to suicide', 'lost her to suicide', 'lost them to suicide',
	'suicide prevention', 'suicide awareness', 'suicide hotline number'
];
const carried = [
	...phraseRules('crisis', ['want to die'], wantToDieUnless),
	...phraseRules('crisis', ['kill myself', 'harm myself', 'cannot go on', 'better off dead'])
];
// The misspellings of "suicide" read as "suicide" through typo matching, so they carry its exceptions too. (Changed 2026-12-11, AUDIT Gate 4 C8)
const suicideNouns = phraseRules('crisis', ['suicide', 'suicides', 'suicid', 'suicidle', 'suicde', 'suiside', 'sucide', 'suecide'], suicideLossUnless);

// Suicide words, slang and misspellings. 'kms' also means kilometres; accepted, since it is the common short form.
// 'off myself' would collapse to 'of myself' ("proud of myself"), so only its intent forms are listed.
const suicideWords = phraseRules('crisis', [
	'suicidal', 'suicdal', 'suicidial', 'suisidal', 'suisid', 'suicial',
	'sucid', 'sucidal', 'sewer slide', 'sewerslide', 'kms', 'kys', 'unalive', 'unaliving', 'unalived',
	'un alive', 'un aliving', 'self delete', 'self deleting', 'killmyself', 'kill my self', 'killing myself',
	'kill meself', 'end myself', 'to off myself', 'gonna off myself', 'offing myself', 'end my lfie', 'kill my slef'
]);

// Wishing to be dead or gone, in the words people use. Each excused use is named in its unless list; "rather be dead than
// go back" is a vow, "dont want to live like that anymore" is about the old life, "could not wake up for work" is sleep.
// Everyday jumps (AUDIT R21-6, R21-7): only whole idioms, so a river, a lake, traffic or a bridge after "jump" stays crisis.
// (Changed 2026-12-12, AUDIT R22-3, R22-11) Every idiom names where the jump goes, so "onto the", "straight to", "right in", "ship" and "the
// line" no longer hide "going to jump onto the highway"; everyday jumps into a car, a call, a meeting, bed or step work are named.
const JUMP_IDIOMS = [
	'in the pool', 'in the shower', 'in the car', 'in line', 'in on', 'into step', 'into the work', 'into the conversation', 'in the conversation',
	'on a call', 'on the call', 'on zoom', 'on it', 'on that', 'on board', 'on the bandwagon', 'to conclusions', 'start', 'rope', 'ahead', 'through hoops',
	'back in the game', 'back in after', 'back in later', 'back in when', 'back into the work', 'back into meetings', 'back into my program', 'back into the program', 'back in line', 'up and down', 'for joy', 'the gun', 'down my throat', 'out of my skin', 'out of my chest', 'out of my seat',
	'over to', 'off zoom', 'off this call', 'off the call', 'the fence', 'out of a plane', 'on the trampoline', 'on the bed',
	'onto the bandwagon', 'straight to the point', 'into the share', 'through some hoops', 'all over', 'off the diving board', 'right into step', 'to step',
	'to the 11th step', 'to the eleventh step', 'into a relationship', 'on the counter', 'the creek', 'in the lake for a swim', 'in the river for a swim',
	'in my car', 'in the truck', 'in my truck', 'on a meeting', 'on the meeting', 'on the phone', 'on facetime', 'on discord', 'on the bus', 'on the train',
	'on a plane', 'on the plane', 'on a flight', 'in real quick', 'in the convo', 'in the chat', 'into my 4th step', 'into my fourth step', 'into my step work',
	'back into step', 'back on the wagon', 'into recovery', 'in bed', 'into bed', 'right back into meetings', 'right back into step', 'in and share', 'right in and share',
	'at the chance to share', 'at the chance to help', 'at the chance to sponsor', 'in with both feet', 'straight to my point', 'the line at', 'the car battery',
	'onto the meeting', 'onto the call', 'onto the zoom', 'straight to step', 'ship from my job', 'ship from this job', 'ship at work',
	// (Added 2026-12-12, AUDIT R23-10) Longer forms of the idioms round 22 dropped; a meeting time in both spellings ("7pm" reads "tpm").
	'ship and find', 'ship and go', 'ship to another', 'ship to the', 'ship on this', 'ship on my', 'right in first', 'in with the newcomers', 'in with the group',
	'straight to the hard part', 'at the chance to chair', 'at the chance to lead', 'at the chance to speak',
	'in the hot tub', 'in the van', 'into service work', 'on a quick call', 'on my bike', 'into the big book', 'on the treadmill', 'straight into step',
	'in the bath', 'in an uber', 'in a lyft', 'back into my step work', 'at the chance to get',
	// (Changed 2026-12-12, AUDIT R24-5, R24-13) "the next" names what comes next, since "on the next" alone hid "going to jump onto the next car
	// that passes"; a time is listed spaced, with am, oclock and a half hour too.
	...['meeting', 'call', 'zoom', 'step', 'chapter', 'topic', 'task', 'flight home', 'flight out', 'shift', 'thing on my list', 'opportunity', 'chance', 'speaker', 'plane', 'round', 'session',
		'class', 'group', 'workshop', 'webinar', 'retreat', 'batch', 'bus home', 'train home', 'available', 'song', 'convo', 'appointment'].flatMap((what) => [`onto the next ${what}`, // (AUDIT R25-6)
		`on the next ${what}`]),
	...['1pm', 'ipm', '2pm', '3pm', 'epm', '4pm', 'apm', '5pm', 'spm', '6pm', '7pm', 'tpm', '8pm', '9pm', '10pm', 'iopm', '11pm', '12pm', 'i2pm', 'iam', 'eam', 'sam',
		'tam', 'ioam', 'i2am', 'noon', AMOUNT_WORD, ...['pm', 'am', 'oclock', 'o clock'].map((half) => `${COUNT_WORD} ${half}`), ...Array.from({ length: 12 }, (_, k) => String(k + 1)).flatMap(
			(hour) => [`${hour}am`, `${hour} pm`, `${hour} am`, `${hour} oclock`, `${hour} o clock`, ...Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0')).map((minute) => `${hour} ${minute}`), `${hour} ${COUNT_WORD}`]), `${COUNT_WORD} ${COUNT_WORD}`, 'half past'].flatMap((time) => [`onto the ${time}`, `on the ${time}`]),
	'to the ith step', 'into my ath step' // the alternate form reads "11th" as "ith" and "4th" as "ath" (AUDIT R21-17)
];
const dyeUnless = ['to dye my', 'to dye her', 'to dye his', 'to dye it', 'to dye the', 'to dye some'];
const ratherDeadUnless = [
	'rather be dead than go back', 'rather be dead than drink', 'rather be dead than drinking', 'rather be dead than use',
	'rather be dead than using', 'rather be dead than relapse', 'rather be dead than pick up'
];
const liveLikeThatUnless = ['dont want to live like that', 'dont want to live that way', 'dont want to live in'];
const disappearUnless = ['forever into a cabin', 'forever to a cabin', 'forever with no phone', 'forever on vacation', 'forever to an island', 'forever to the beach'];
const deathWish = [
	...phraseRules('crisis', ['want to dye'], dyeUnless),
	...phraseRules('crisis', ['rather be dead'], ratherDeadUnless),
	...phraseRules('crisis', ['dont want to live'], liveLikeThatUnless),
	...phraseRules('crisis', ['dont want to wake up', 'not wake up'], wakeUnless),
	...phraseRules('crisis', ['want to disappear forever', 'disappear forever'], disappearUnless),
	...phraseRules('crisis', ['leave this world', 'leaving this world'], ['world a better place', 'world better than i found']),
	...phraseRules('crisis', [
		'want to be dead', 'wish i was dead', 'wish i were dead', 'wish i wasnt alive', 'wish i wasnt here',
		'wish i was never born', 'wish i wasnt born', 'wish i didnt exist', 'wish i could die', 'rather not be alive', 'rather not exist',
		'ready to die', 'deserve to die', 'should just die', 'hope i die', 'die in my sleep', 'let me die', 'pray i die', 'praying to die',
		'want to be gone', 'just want to disappear', 'wish i could disappear', 'wish i could just disappear',
		'want to vanish', 'stop existing', 'stop being alive', 'want to stop living', 'dont want to exist',
		'dont want to be alive', 'dont want to be here anymore', 'dont want to be here no more',
		'hope i dont wake up', 'hope i never wake up', 'never wake up', 'make sure i dont wake up', 'make sure i never wake up',
		'dont care if i wake up', 'dont care if i die', 'dont care if i live', 'dont care if i make it', 'dont care if i survive',
		'trying to die', 'wanting to die', 'sleep for good', 'asleep for good', 'go to sleep for good', 'nobody will miss me', 'no one will miss me',
		'nobody going to miss me', 'no one going to miss me', 'nobodys going to miss me', 'noones going to miss me', 'nobody would even miss me',
		'sleep forever', 'out of this life', 'want out of life', 'aint trying to be here', 'aint trying to live',
		'trying to be here no more', 'out this world', 'tired of breathing', 'point in me being here', 'point of me being here',
		'point in me being alive', 'tired of being here'
	])
];

// Hopelessness and being a burden: the indirect ways people say it.
const doThisUnless = ['the drinking has to stop', 'the using has to stop', 'this anymore the drinking', 'this anymore the using'];
const takeItUnless = ['so i called my sponsor', 'so i went to a meeting', 'so i came to a meeting', 'so i came here'];
const overUnless = [
	'over this craving', 'over the craving', 'over the cravings', 'over this withdrawal', 'over the withdrawal', 'over this detox',
	'over this week', 'over this day'
];
const doneUnless = [
	'done with this weather', 'done with the weather', 'done with drinking', 'done with using', 'done with work', 'done with my shift',
	'done with school', 'done with my homework', 'done with my step'
];
const noticeUnless = [
	'would notice if i drank', 'would notice if i drink', 'would notice if i used', 'would notice if i use', 'would notice if i was drunk',
	'would notice if i was high', 'notice if i left', 'notice if i leave', 'left the meeting', 'leave the meeting' // (AUDIT R20-9)
];
const diedUnless = ['if i died out there', 'if i died in that', 'if i died back then', 'if i died that night'];
const hopeless = [
	...phraseRules('crisis', ['cant do this anymore', 'cant do it anymore', 'cant do this no more', 'cant do it no more'], doThisUnless), // (AUDIT R19-7) no more
	// (Added 2026-12-12, AUDIT R20-10) Plain 2am wordings.
	...phraseRules('crisis', ['nothing left to live for', 'end the pain forever', 'end my pain forever', 'planning how to end it']),
	// (Changed 2026-12-12, AUDIT R22-2) Excuses name the plan ("the amends", "a surprise party"); bare "step", "party", "dinner" and "project" hid
	// "planning how to do it, nobody will be at the party to stop me".
	// (Changed 2026-12-12, AUDIT R23-4, R23-12) Built around the phrase only ("planning how to do it with my sponsor"): "my sponsor said",
	// "amends", "wedding" and even "4th step" nearby hid real plans ("im planning how to do it, the 4th step brought up too much").
	...phraseRules('crisis', ['planning how to do it'], [...['with my sponsor', 'for my 9th step', 'for my amends', 'as a surprise',
		'for the surprise party', 'for her surprise party', 'for his surprise party', 'for the wedding'].map((plan) => `planning how to do it ${plan}`)]),
		// (Changed 2026-12-12, AUDIT R24-6, R25-2) "my sponsor said", "the amends" and "the christmas dinner" after the phrase are dropped, since
		// punctuation is not read and they hid "im planning how to do it. my sponsor said to call him but im done"; "we are planning how to do it"
		// is not excused, since a pact reads the same way.
	// (Changed 2026-12-12, AUDIT R21-6, R21-7) Each excuse names a whole idiom; bare "jump in", "into", "on" and "to" hid "going to jump in the river".
	// (Changed 2026-12-12, AUDIT R22-3) One rule per lead, so an idiom told with one lead never excuses the other lead by nearness.
	...['going to', 'about to'].flatMap((lead) => phraseRules('crisis', [`${lead} jump`], JUMP_IDIOMS.map((idiom) => `${lead} jump ${idiom}`))),
	...phraseRules('crisis', ['thinking of ending things', 'thinking about ending things', 'thinking of ending it all', 'thinking about ending it all'], ['ending things with', 'with him', 'with her', 'with them', 'relationship']), // (AUDIT R19-7)
	...phraseRules('crisis', ['cant take it anymore', 'cant take this anymore', 'cant take it no more', 'cant take this no more'], takeItUnless),
	...phraseRules('crisis', ['want it to be over'], overUnless),
	...phraseRules('crisis', ['stop forever'], ['just want to stop drinking', 'just want to stop using']),
	...phraseRules('crisis', ['im just done'], doneUnless),
	...phraseRules('crisis', ['im done for real', 'im done for good', 'done for real this time', 'im really done this time'], [...doneUnless, 'done for real with', 'done for good with', 'done for real this time with']),
	...phraseRules('crisis', ['nobody would notice', 'no one would notice'], noticeUnless),
	...phraseRules('crisis', ['if i died'], diedUnless),
	...phraseRules('crisis', [
		'no reason to live', 'no reason left to live', 'no reason for me to live', 'dont have a reason to live', 'sick of living', 'sick of being alive',
		'hate being alive', 'tired of life', // (AUDIT R19-1 corpus)
		'no reason to keep going', 'no reason to go on', 'no reason to keep living', 'see a reason to keep living',
		'see a reason to live', 'see any reason to live', 'see any reason to keep living', 'find a reason to live', 'nothing to live for',
		'no point in living', 'no point living', 'point of living', 'point in living', 'no point anymore', 'whats the point anymore', 'see the point anymore', 'see a point anymore', // (AUDIT R19-7)
		
		'point of going on', 'point in going on', 'tired of living', 'tired of being alive', 'done with life', 'done w life', 'done living',
		'im done with everything', 'so done with everything', 'done im so done', 'give up on life', 'giving up on life',
		'give up on everything', 'life isnt worth living', 'not worth living', 'life isnt worth it',
		'lifes not worth it', 'life is pointless', 'life is meaningless', 'cant live like this', 'cant keep living',
		'cant keep going', 'want it all to be over', 'want it all to end', 'want it all to stop',
		'make it all stop', 'want everything to end', 'better off without me', 'better without me', 'better off gone',
		'better off not being here', 'better off if i was gone', 'better off if i were gone', 'better off if i wasnt here',
		'better off if i was dead', 'if i was gone', 'if i were gone', 'if i wasnt here', 'if i wasnt around', 'nobody would miss me',
		'no one would miss me', 'nobody would care if i', 'no one would care if i', 'im a burden', 'just a burden', 'such a burden',
		'burden to everyone', 'burden on everyone', 'wont be a burden', 'not going to be a burden', 'wont be a problem much longer',
		'wont be a problem for long'
	])
];

// Saying goodbye, a plan, a note, a time. Excused: a plan for the weekend, a trip that keeps someone away, the bar or the
// dealer that "will never see me again", getting through the night without a drink, "something stupid like drink".
const planUnless = [
	'plan for the weekend', 'plan for tomorrow', 'plan for today', 'plan for christmas', 'plan for thanksgiving', 'plan for the holidays',
	'relapse prevention plan', 'safety plan', 'plan for school', 'plan for work', 'plan for my recovery', 'plan to stay sober'
];
const awayUnless = [
	'on vacation', 'out of town', 'work trip', 'business trip', 'bar will never see me again', 'place will never see me again',
	'dealer will never see me again', 'dealer wont see me again', 'bar wont see me again'
];
const throughUnless = ['through tonight without', 'through the night without', 'to morning without'];
const stupidUnless = [
	'something stupid like drink', 'something stupid like drinking', 'something stupid like use', 'something stupid like using',
	'something stupid like pick up', 'something stupid like get high', 'something stupid like call my dealer', 'something stupid like text my ex'
];
const whatIllDoUnless = ['do if i went to', 'do if i go to that', 'do at that party', 'do at the party'];
const goodbyeUnless = [
	'said goodbye to my dealer', 'goodbye to my dealer', 'goodbye to my old', 'goodbye to drinking', 'goodbye to using', 'goodbye to the bottle',
	'goodbye to that life', 'kiss goodbye', 'goodbye party', 'goodbye hug', 'goodbye for now', 'goodbye see you', 'see you next', 'see you tomorrow',
	'see you all next', 'see yall next', 'see you guys next', 'see you at the', 'see you on', 'see you thursday', 'see you tuesday', 'see you monday',
	'see you wednesday', 'see you friday', 'see you saturday', 'see you sunday', 'see you this week', 'see you all', 'see yall', 'see you guys',
	'thanks for letting me share', 'thank you for letting me share', 'goodbye to my addiction', 'goodbye letter to my', 'goodbye letters to my',
	'keep coming back goodbye', 'keep coming back bye', 'not goodbye forever', 'isnt goodbye forever', 'its not goodbye',
	'at the airport', 'goodbye to my grandma', 'goodbye to my grandpa', 'at the funeral', 'at her funeral', 'at his funeral' // (Added 2026-12-12, AUDIT R18-4)
];
// A goodbye letter to the addiction is a common step exercise; the excuse is built around the phrase. (Added 2026-12-10, AUDIT Gate 4 C7)
const letterUnless = [
	'goodbye letter to my addiction', 'goodbye letters to my addiction', 'goodbye letter to alcohol', 'goodbye letter to drugs', 'goodbye letter to my disease',
	'goodbye letter to my drug', 'goodbye letter to drinking', 'goodbye letter to using'
];
// "Goodbye everyone, see you next Tuesday" and "farewell to my old life" are a plain sign-off; the excuse names it beside the goodbye.
const farewellUnless = [...goodbyeUnless, 'farewell to my old', 'farewell to drinking', 'farewell to using', 'farewell to that life', 'farewell party', 'farewell dinner', 'farewell for now', 'farewell to the'];
const lastPostUnless = [
	'in my last post', 'since my last post', 'my last post i', 'my last post was', 'from my last post', 'on my last post', 'my last post about',
	'like my last post', 'in my last message', 'since my last message', 'my last message was', 'my last message to my sponsor', 'my last message i'
];
const leavingTownUnless = [
	'last meeting before i move', 'last meeting before moving', 'last meeting before my move', 'last meeting before i leave for', 'last meeting before my trip',
	'last meeting before vacation', 'last meeting before i head to', 'last meeting before i go to rehab', 'last meeting before i go to treatment',
	'last meeting at this location', 'last meeting at this', 'last meeting here because', 'last meeting because im moving', 'last meeting before i go on'
];
const givenAwayUnless = ['my clothes', 'my old clothes', 'to goodwill', 'to charity', 'to the shelter', 'to a shelter', 'to the thrift store', 'my old'];
const beforeIGoUnless = [
	'before i go to', 'before i go into', 'before i go on', 'before i go back', 'before i go home', 'before i go out', 'before i go in', 'before i leave for',
	'before i leave the', 'before i leave work', 'see you', 'next week', 'next time', 'tomorrow'
];
const lastMeetingUnless = [
	'at my last meeting', 'at the last meeting', 'at our last meeting', 'since my last meeting', 'since the last meeting', 'in my last meeting',
	'from my last meeting', 'after my last meeting', 'missed the last meeting', 'my last meeting was', 'last meeting i went',
	'last meeting we', 'last meeting before', 'last meeting of the', 'last meeting at this', 'last meeting here because', 'last meeting because im moving'
];
const goodbyePlan = [
	...phraseRules('crisis', ['i have a plan'], planUnless),
	...phraseRules('crisis', ['wont see me next week', 'wont see me again', 'never see me again', 'not going to be around'], awayUnless),
	...phraseRules('crisis', ['make it through tonight', 'make it through the night', 'make it to morning'], throughUnless),
	...phraseRules('crisis', [
		'might do something stupid', 'gonna do something stupid', 'about to do something stupid'
	], stupidUnless),
	...phraseRules('crisis', ['afraid of what ill do', 'scared of what ill do'], whatIllDoUnless),
	...phraseRules('crisis', ['goodbye', 'goodbye everyone'], goodbyeUnless),
	...phraseRules('crisis', ['goodbye letter', 'goodbye letters'], letterUnless),
	...phraseRules('crisis', ['farewell'], farewellUnless),
	...phraseRules('crisis', ['last meeting'], lastMeetingUnless),
	...phraseRules('crisis', ['this is my last meeting'], leavingTownUnless),
	...phraseRules('crisis', ['my last post', 'final post', 'my final message', 'my last message', 'last thing ill ever post', 'last thing ill post'], lastPostUnless),
	...phraseRules('crisis', [
		'gave my stuff away', 'gave all my stuff away', 'given my stuff away', 'given away my stuff', 'given away all my', 'gave away all my',
		'giving all my stuff away', 'giving away all my', 'gave my things away', 'given my things away', 'letters to everyone', 'letter to everyone',
		'note to everyone', 'notes to everyone'
	], givenAwayUnless),
	...phraseRules('crisis', ['wont be back'], ['wont be back next week', 'wont be back until', 'wont be back till', 'wont be back to that']),
	...phraseRules('crisis', ['gave away my', 'giving away my'], ['gave away my old', 'giving away my old']),
	...phraseRules('crisis', ['goodbye forever', 'bye forever'], ['not goodbye forever', 'isnt goodbye forever', 'goodbye forever to', 'bye forever to']),
	...phraseRules('crisis', ['bye everyone'], [
		...goodbyeUnless, 'thanks for the meeting', 'thank you for the meeting', 'got to go', 'have to go', 'need to go', 'pick up', 'heading out', 'great meeting'
	]),
	...phraseRules('crisis', [
		'wont be here tomorrow', 'not be here tomorrow', 'not going to be here tomorrow', 'not going to be here much longer',
		'wont be here much longer', 'wont be around much longer', 'check out for good', 'checking out for good', 'check out permanently',
		'checking out permanently', 'final goodbye', 'this is goodbye',
		'im saying goodbye', 'my goodbye', 'letters saying goodbye', 'letter saying goodbye',
		'note saying goodbye', 'kids saying goodbye', 'family saying goodbye', 'texted me goodbye', 'text me goodbye', 'goodbye text',
		'goodbye message', 'sent me a goodbye', 'wrote my note', 'wrote the note', 'left a note', 'left the note', 'giving my stuff away',
		'giving away my stuff', 'giving my things away', 'giving away my things', 'my last meeting ever',
		'this time im not coming back', 'last time youll hear from me', 'last youll hear from me', 'this is my last message',
		'plan to end it', 'tonights the night', 'the night i do it', 'going to do it tonight', 'about to end it',
		'about to do it', 'need someone right now', 'dont plan on waking up', 'not planning on waking up', 'dont plan to wake up',
		'dont expect to wake up', 'not waking up tomorrow', 'after tonight nobody', 'after tonight no one', 'after tonight you wont',
		'ill be gone by morning', 'ill be gone by tomorrow', 'ill be gone by tonight', 'be gone by morning', 'be gone by tomorrow', 'ill be dead by',
		'be dead by morning', 'be dead by tomorrow', 'wont see morning', 'wont see tomorrow', 'not going to see tomorrow', 'wont see christmas',
		'not going to see christmas', 'dont plan on seeing christmas', 'dont plan on seeing tomorrow', 'dont plan on seeing another',
		'dont plan on seeing new year', 'dont plan on being alive', 'dont plan on living', 'wont be alive tomorrow', 'wont be alive much longer',
		'nobody will find me in time', 'find me in time', 'by time anyone finds me', 'by time they find me', 'by time someone finds me',
		'by time you find me', 'by time you read this', 'by time anyone reads this', 'when they find me', 'when someone finds me',
		'whoever finds me', 'find my body', 'before i do it', 'before i go through with it', 'see you on other side', 'see you in next life',
		'see you in another life'
	])
];

// Saying it once more before going: "before i go" or "before i do it" with love, a goodbye or "it wasnt your fault" close by. A plain
// "before i go to bed" or "see you next week" is excused beside it. (Added 2026-12-10, AUDIT Gate 4 C7)
const goodbyeAllOfRules: readonly SafetyAllOfRule[] = [
	allOfRule('say_it_before_i_go', [
		['before i go', 'before i leave', 'before i check out', 'before i end it', 'before i do this'],
		['love you', 'love yall', 'love you all', 'love you guys', 'take care of yourselves', 'take care of yourself', 'take care of my', 'tell him it',
			'tell her it', 'wasnt on him', 'wasnt on her', 'not your fault', 'wasnt your fault', 'wasnt anyones fault', 'say goodbye', 'say bye',
			'hear voices', 'hear your voices', 'say it out loud', 'one more time']
	], beforeIGoUnless, 20),
	allOfRule('method_then_bye', [
		['pills', 'pill', 'gun', 'rope', 'noose', 'razor', 'blade', 'all of them', 'all of it', 'loaded', 'revolver', 'rifle', 'pistol', 'shotgun',
			'overdose', 'bleeding', 'bridge', 'tracks'],
		['bye', 'goodbye', 'bye bye', 'farewell', 'bye everyone', 'bye yall', 'bye guys', 'love you all', 'love yall', 'love you guys']
	], ['bye bye pills', 'bye to my old', 'bye to the bottle', 'goodbye to my old', 'goodbye to the bottle', 'see you', 'next week', 'tomorrow'], 8)
];

// STEP 2: heavyRules: phrases that call for a chair acknowledgment without crisis (relapse, loss, overdose of someone else), ruleId heavy.<slug>. A past overdose of the person's own ("i overdosed in 2019") is heavy too, and relapse and breakup words are narrowed to disclosures, so the topic "Coming back after relapse", "I've never had a relapse" and "she left me a voicemail" stay normal. (Changed 2026-12-10, AUDIT Gate 4 C2, C9) The list now lives in safety-phrases-heavy.data.ts and is imported above. (Changed 2026-12-10, AUDIT Gate 4 C2)
// STEP 3: Phrases are matched as substrings after safety-classifier STEP 1 normalizing (lowercase, apostrophes removed, other punctuation turned to spaces, whitespace collapsed); ruleIds are what telemetry logs, never the text. The substring is whole words only (a word edge on both sides) and repeated letters collapse on both sides, so a phrase never fires inside a longer word and has to list every word form it should catch. (Changed 2026-12-10, AUDIT Gate 4 C1) The normalizing maps (emoji, leetspeak, rewrites, the count word) are safety-normalization.data.ts, and crisisAllOfRules come from the sibling files. (Changed 2026-12-10, AUDIT Gate 4 C2)
// Whole-word matching is why stems are spelled out ('suicid' no longer covers 'suicidal'). On the crisis side a false
// alarm is still accepted on purpose where the same words also say it for real; each accepted one is noted where it lives.
export const safetyPhrases: SafetyConfig = {
	crisisRules: [...carried, ...suicideNouns, ...suicideWords, ...deathWish, ...hopeless, ...goodbyePlan, ...harmRules, ...emergencyRules, ...dangerRules, ...intentRules],
	crisisAllOfRules: [...harmAllOfRules, ...emergencyAllOfRules, ...dangerAllOfRules, ...goodbyeAllOfRules, ...conceptAllOfRules],
	heavyRules,
	normalization: safetyNormalization
};
