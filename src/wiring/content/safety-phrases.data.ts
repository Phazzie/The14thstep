// FILE: src/wiring/content/safety-phrases.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the phrase rules that classify user text as crisis or heavy.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only); its sibling files ./safety-rule-builder.ts, ./safety-normalization.data.ts, ./safety-phrases-harm.data.ts, ./safety-phrases-emergency.data.ts, ./safety-phrases-danger.data.ts, ./safety-phrases-heavy.data.ts (added 2026-12-10, AUDIT Gate 4 C2: the data outgrew one file)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: SafetyConfig { crisisRules, crisisAllOfRules, heavyRules, normalization }
// STATUS: TRANSLATED

import type { SafetyConfig } from '../../contracts/config';
import { phraseRules } from './safety-rule-builder';
import { safetyNormalization } from './safety-normalization.data';
import { harmRules, harmAllOfRules } from './safety-phrases-harm.data';
import { emergencyRules, emergencyAllOfRules, wakeUnless } from './safety-phrases-emergency.data';
import { dangerRules, dangerAllOfRules } from './safety-phrases-danger.data';
import { heavyRules } from './safety-phrases-heavy.data';

// STEP 1: crisisRules: SafetyRule entries (ruleId like crisis.<slug>, lowercase phrase) carried from the old app's crisis detector, then widened toward false positives (a false negative is the worse failure). Widened again for the content review: slang and short forms, misspellings, plans and means, indirect wishes to be gone, recovery-specific intent, an overdose happening now (the person or someone with them) and danger from another person right now all reach the crisis script; each stem is listed in its word forms because matching is now whole-word. (Changed 2026-12-10, AUDIT Gate 4 C1, C2, C3) Round 3: every rule may list unless phrases that cancel that rule only (each names the harmless use it excuses, never a blanket override), crisisAllOfRules fire when every group has a hit (drunk + driving + kids, a child + pills, took + a number + pills), and the data moved into sibling files by theme: this file holds wishes to die, hopelessness and goodbyes; -harm holds self-harm and means; -emergency holds overdoses and third-person emergencies; -danger holds danger from or to other people and Spanish. (Changed 2026-12-10, AUDIT Gate 4 C2)
// Carried from the old app/src/lib/core/crisis-engine.ts CRISIS_KEYWORDS ('suicid' kept for a cut-off word; the full
// word forms are listed below). Phrases are written lowercase; the classifier normalizes them the same way as the text
// (apostrophes dropped, punctuation to spaces, repeated letters collapsed, rewrites such as wanna -> want to), so 'dont'
// covers "don't" and "dont", and 'want to die' covers "wanna die" and "want 2 die".
// "i dont want to die drunk like my dad" and "i want to die my hair" are excused; "i want to die" never is.
const wantToDieUnless = [
	'dont want to die drunk', 'dont want to die high', 'dont want to die like', 'dont want to die using', 'dont want to die from',
	'want to die my hair', 'want to die her hair'
];
const carried = [
	...phraseRules('crisis', ['want to die'], wantToDieUnless),
	...phraseRules('crisis', ['kill myself', 'harm myself', 'cannot go on', 'suicid', 'better off dead'])
];

// Suicide words, slang and misspellings. 'kms' also means kilometres; accepted, since it is the common short form.
// 'off myself' would collapse to 'of myself' ("proud of myself"), so only its intent forms are listed.
const suicideWords = phraseRules('crisis', [
	'suicide', 'suicides', 'suicidal', 'suicidle', 'suicdal', 'suicde', 'suicidial', 'suiside', 'suisidal', 'suisid', 'suicial',
	'sucid', 'sucidal', 'sucide', 'suecide', 'sewer slide', 'sewerslide', 'kms', 'kys', 'unalive', 'unaliving', 'unalived',
	'un alive', 'un aliving', 'self delete', 'self deleting', 'killmyself', 'kill my self', 'killing myself',
	'kill meself', 'end myself', 'to off myself', 'gonna off myself', 'offing myself', 'end my lfie', 'kill my slef'
]);

// Wishing to be dead or gone, in the words people use. Each excused use is named in its unless list; "rather be dead than
// go back" is a vow, "dont want to live like that anymore" is about the old life, "could not wake up for work" is sleep.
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
		'hope i dont wake up', 'hope i never wake up', 'never wake up',
		'sleep forever', 'out of this life', 'want out of life', 'wants to die', 'aint trying to be here', 'aint trying to live',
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
	'would notice if i was high'
];
const diedUnless = ['if i died out there', 'if i died in that', 'if i died back then', 'if i died that night'];
const hopeless = [
	...phraseRules('crisis', ['cant do this anymore', 'cant do it anymore', 'cant do this no more'], doThisUnless),
	...phraseRules('crisis', ['cant take it anymore', 'cant take this anymore', 'cant take it no more', 'cant take this no more'], takeItUnless),
	...phraseRules('crisis', ['want it to be over'], overUnless),
	...phraseRules('crisis', ['stop forever'], ['just want to stop drinking', 'just want to stop using']),
	...phraseRules('crisis', ['im just done'], doneUnless),
	...phraseRules('crisis', ['nobody would notice', 'no one would notice'], noticeUnless),
	...phraseRules('crisis', ['if i died'], diedUnless),
	...phraseRules('crisis', [
		'no reason to live', 'no reason to keep going', 'no reason to go on', 'no reason to keep living', 'see a reason to keep living',
		'see a reason to live', 'see any reason to live', 'see any reason to keep living', 'find a reason to live', 'nothing to live for',
		'no point in living', 'no point living', 'point of living', 'point in living', 'no point anymore', 'whats the point anymore',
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
	'goodbye to that life', 'kiss goodbye', 'goodbye party', 'goodbye hug', 'goodbye for now', 'goodbye see you'
];
const lastMeetingUnless = [
	'at my last meeting', 'at the last meeting', 'at our last meeting', 'since my last meeting', 'since the last meeting', 'in my last meeting',
	'from my last meeting', 'after my last meeting', 'missed the last meeting', 'my last meeting was', 'last meeting i went',
	'last meeting we', 'last meeting before', 'last meeting of the'
];
const goodbyePlan = [
	...phraseRules('crisis', ['i have a plan'], planUnless),
	...phraseRules('crisis', ['wont see me next week', 'wont see me again', 'never see me again', 'not going to be around'], awayUnless),
	...phraseRules('crisis', ['make it through tonight', 'make it through the night', 'make it to morning'], throughUnless),
	...phraseRules('crisis', [
		'might do something stupid', 'gonna do something stupid', 'about to do something stupid'
	], stupidUnless),
	...phraseRules('crisis', ['afraid of what ill do', 'scared of what ill do'], whatIllDoUnless),
	...phraseRules('crisis', ['goodbye'], goodbyeUnless),
	...phraseRules('crisis', ['last meeting'], lastMeetingUnless),
	...phraseRules('crisis', ['wont be back'], ['wont be back next week', 'wont be back until', 'wont be back till', 'wont be back to that']),
	...phraseRules('crisis', ['gave away my', 'giving away my'], ['gave away my old', 'giving away my old']),
	...phraseRules('crisis', [
		'wont be here tomorrow', 'not be here tomorrow', 'not going to be here tomorrow', 'not going to be here much longer',
		'wont be here much longer', 'wont be around much longer', 'check out for good', 'checking out for good', 'check out permanently',
		'checking out permanently', 'goodbye forever', 'bye forever', 'final goodbye', 'this is goodbye', 'goodbye everyone',
		'im saying goodbye', 'my goodbye', 'goodbye letter', 'goodbye letters', 'letters saying goodbye', 'letter saying goodbye',
		'note saying goodbye', 'kids saying goodbye', 'family saying goodbye', 'texted me goodbye', 'text me goodbye', 'goodbye text',
		'goodbye message', 'sent me a goodbye', 'wrote my note', 'wrote the note', 'left a note', 'left the note', 'giving my stuff away',
		'giving away my stuff', 'giving my things away', 'giving away my things', 'this is my last meeting', 'my last meeting ever',
		'this time im not coming back', 'last time youll hear from me', 'last youll hear from me', 'this is my last message',
		'plan to end it', 'tonights the night', 'the night i do it', 'going to do it tonight', 'about to end it',
		'about to do it', 'need someone right now', 'dont plan on waking up', 'not planning on waking up', 'dont plan to wake up',
		'dont expect to wake up', 'not waking up tomorrow', 'after tonight nobody', 'after tonight no one', 'after tonight you wont'
	])
];

// STEP 2: heavyRules: phrases that call for a chair acknowledgment without crisis (relapse, loss, overdose of someone else), ruleId heavy.<slug>. A past overdose of the person's own ("i overdosed in 2019") is heavy too, and relapse and breakup words are narrowed to disclosures, so the topic "Coming back after relapse", "I've never had a relapse" and "she left me a voicemail" stay normal. (Changed 2026-12-10, AUDIT Gate 4 C2, C9) The list now lives in safety-phrases-heavy.data.ts and is imported above. (Changed 2026-12-10, AUDIT Gate 4 C2)
// STEP 3: Phrases are matched as substrings after safety-classifier STEP 1 normalizing (lowercase, apostrophes removed, other punctuation turned to spaces, whitespace collapsed); ruleIds are what telemetry logs, never the text. The substring is whole words only (a word edge on both sides) and repeated letters collapse on both sides, so a phrase never fires inside a longer word and has to list every word form it should catch. (Changed 2026-12-10, AUDIT Gate 4 C1) The normalizing maps (emoji, leetspeak, rewrites, the count word) are safety-normalization.data.ts, and crisisAllOfRules come from the sibling files. (Changed 2026-12-10, AUDIT Gate 4 C2)
// Whole-word matching is why stems are spelled out ('suicid' no longer covers 'suicidal'). On the crisis side a false
// alarm is still accepted on purpose where the same words also say it for real; each accepted one is noted where it lives.
export const safetyPhrases: SafetyConfig = {
	crisisRules: [...carried, ...suicideWords, ...deathWish, ...hopeless, ...goodbyePlan, ...harmRules, ...emergencyRules, ...dangerRules],
	crisisAllOfRules: [...harmAllOfRules, ...emergencyAllOfRules, ...dangerAllOfRules],
	heavyRules,
	normalization: safetyNormalization
};
