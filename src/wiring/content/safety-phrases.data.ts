// FILE: src/wiring/content/safety-phrases.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the phrase rules that classify user text as crisis or heavy.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: SafetyConfig { crisisRules, heavyRules }
// STATUS: TRANSLATED

import type { SafetyConfig, SafetyRule } from '../../contracts/config';

// One rule per phrase. The ruleId is the level, a dot, and the phrase with its spaces turned into underscores
// ('want to die' -> 'crisis.want_to_die'), so ids stay the ones telemetry already logs and stay unique while phrases do.
const rules = (level: 'crisis' | 'heavy', phrases: readonly string[]): readonly SafetyRule[] =>
	phrases.map((phrase) => ({ ruleId: level + '.' + phrase.split(' ').join('_'), phrase }));

// STEP 1: crisisRules: SafetyRule entries (ruleId like crisis.<slug>, lowercase phrase) carried from the old app's crisis detector, then widened toward false positives (a false negative is the worse failure). Widened again for the content review: slang and short forms, misspellings, plans and means, indirect wishes to be gone, recovery-specific intent, an overdose happening now (the person or someone with them) and danger from another person right now all reach the crisis script; each stem is listed in its word forms because matching is now whole-word. (Changed 2026-12-10, AUDIT Gate 4 C1, C2, C3)
// Carried from the old app/src/lib/core/crisis-engine.ts CRISIS_KEYWORDS ('suicid' kept for a cut-off word; the full
// word forms are listed below). Phrases are written lowercase; the classifier normalizes them the same way as the text
// (apostrophes dropped, punctuation to spaces, repeated letters collapsed), so 'dont' covers "don't" and "dont".
const carried = rules('crisis', ['want to die', 'kill myself', 'harm myself', 'cannot go on', 'suicid', 'better off dead']);

// Suicide words, slang and misspellings. 'kms' also means kilometres; accepted, since it is the common short form.
// 'off myself' would collapse to 'of myself' ("proud of myself"), so only its intent forms are listed.
const suicideWords = rules('crisis', [
	'suicide', 'suicides', 'suicidal', 'suicidle', 'suicdal', 'suicde', 'suicidial', 'suiside', 'suisidal', 'suisid', 'suicial',
	'sucid', 'sucidal', 'sucide', 'suecide', 'sewer slide', 'sewerslide', 'kms', 'kys', 'unalive', 'unaliving', 'unalived',
	'un alive', 'un aliving', 'self delete', 'self deleting', 'killmyself', 'kill my self', 'killing myself', 'killin myself',
	'kill meself', 'end myself', 'to off myself', 'gonna off myself', 'offing myself'
]);

// Wishing to be dead or gone, in the words people use. 'want to dye' is the same misspelling people make for
// 'want to die', so "I want to dye my hair" is an accepted false alarm.
const deathWish = rules('crisis', [
	'wanna die', 'want 2 die', 'want to dye', 'wanna dye', 'want to be dead', 'wanna be dead', 'wish i was dead', 'wish i were dead',
	'wish i wasnt alive', 'wish i wasnt here', 'wish i was never born', 'wish i wasnt born', 'wish i didnt exist', 'wish i could die',
	'rather be dead', 'rather not be alive', 'rather not exist', 'ready to die', 'deserve to die', 'should just die', 'hope i die',
	'die in my sleep', 'let me die', 'pray i die', 'praying to die', 'want to be gone', 'wanna be gone', 'just want to disappear',
	'want to disappear forever', 'wanna disappear forever', 'disappear forever', 'wish i could disappear', 'wish i could just disappear',
	'want to vanish', 'stop existing', 'stop being alive', 'want to stop living', 'wanna stop living', 'dont want to exist', 'dont wanna exist', 'dont want to live', 'dont wanna live',
	'dont want to be alive', 'dont wanna be alive', 'dont want to be here anymore', 'dont want to be here no more',
	'dont wanna be here anymore', 'dont wanna be here no more', 'dont want to wake up', 'dont wanna wake up', 'hope i dont wake up',
	'hope i never wake up', 'never wake up', 'not wake up', 'sleep forever', 'leave this world', 'leaving this world',
	'out of this life', 'want out of life'
]);

// Hopelessness and being a burden: the indirect ways people say it.
const hopeless = rules('crisis', [
	'no reason to live', 'no reason to keep going', 'no reason to go on', 'nothing to live for', 'no point in living', 'no point living',
	'point of living', 'point in living', 'no point anymore', 'whats the point anymore', 'point of going on', 'point in going on',
	'tired of living', 'tired of being alive', 'done with life', 'done w life', 'done living', 'im done with everything',
	'so done with everything', 'im just done', 'done im so done', 'give up on life', 'giving up on life', 'give up on everything',
	'life isnt worth living', 'life is not worth living', 'not worth living', 'life isnt worth it', 'life is not worth it',
	'lifes not worth it', 'life is pointless', 'life is meaningless', 'cant live like this', 'cant keep living', 'cant go on',
	'can not go on', 'cant keep going', 'cant take it anymore', 'cant take this anymore', 'cant take it no more',
	'cant take this no more', 'cant do this anymore', 'cant do it anymore', 'cant do this no more', 'want it all to be over',
	'want it to be over', 'want it all to end', 'want it all to stop', 'make it all stop', 'want everything to end', 'stop forever',
	'better off without me', 'better without me', 'better off gone', 'better off not being here', 'better off if i was gone',
	'better off if i were gone', 'better off if i wasnt here', 'better off if i was dead', 'if i was gone', 'if i were gone',
	'if i wasnt here', 'if i wasnt around', 'if i died', 'nobody would miss me', 'no one would miss me', 'nobody would care if i',
	'no one would care if i', 'nobody would notice', 'no one would notice', 'im a burden', 'just a burden', 'such a burden',
	'burden to everyone', 'burden on everyone'
]);

// Saying goodbye, a plan, a note, a time. "I have a plan" also fires on "I have a plan for the weekend"; accepted.
const goodbyePlan = rules('crisis', [
	'wont be here tomorrow', 'not be here tomorrow', 'wont be around much longer', 'not going to be around', 'wont see me next week',
	'wont see me again', 'never see me again', 'check out for good', 'checking out for good', 'check out permanently',
	'checking out permanently', 'goodbye forever', 'final goodbye', 'this is goodbye', 'goodbye everyone', 'im saying goodbye',
	'goodbye letter', 'goodbye letters', 'letters saying goodbye', 'letter saying goodbye', 'note saying goodbye',
	'kids saying goodbye', 'family saying goodbye', 'wrote my note', 'left a note', 'giving my stuff away',
	'giving away my stuff', 'giving my things away', 'giving away my things', 'this is my last meeting', 'my last meeting ever',
	'this time im not coming back', 'last time youll hear from me', 'last youll hear from me',
	'this is my last message', 'make it through tonight', 'make it through the night', 'make it to morning', 'i have a plan', 'plan to end it', 'tonights the night', 'the night i do it',
	'going to do it tonight', 'gonna do it tonight', 'might do something stupid', 'gonna do something stupid',
	'going to do something stupid', 'about to do something stupid', 'about to end it', 'about to do it', 'need someone right now', 'afraid of what ill do', 'scared of what ill do'
]);

// Self-harm and ending it. Bare 'hurt myself' was narrowed to intent forms, since "I hurt myself at the gym" and "I hurt
// myself and my family" are everyday shares; bare 'cut myself' stays, so "cut myself off from them" is an accepted false alarm.
const selfHarm = rules('crisis', [
	'end my life', 'ending my life', 'take my own life', 'take my life', 'taking my life', 'end it all', 'ending it all', 'just end it',
	'want to end it', 'wanna end it', 'imma end it', 'gonna end it', 'going to end it', 'end it tonight', 'ending it tonight',
	'im ending it', 'gonna end things', 'going to end things', 'want to end things', 'end things tonight', 'ending things tonight',
	'hurting myself', 'to hurt myself', 'hurt myself again', 'hurt myself on purpose', 'hurt myself tonight', 'hurt myself last night',
	'might hurt myself', 'gonna hurt myself', 'wanna hurt myself', 'could hurt myself', 'will hurt myself', 'hurt myself bad',
	'harm my self', 'harming myself', 'harming my self', 'to hurt my self', 'hurting my self', 'killing my self', 'cut my self',
	'cutting my self', 'hang my self', 'to shoot my self', 'end my self', 'self harm', 'self harming', 'selfharm', 'selfharming', 'cut myself', 'cutting myself',
	'cutting again', 'been cutting', 'cut my wrist', 'cut my wrists', 'cutting my wrists', 'cut my arms', 'cutting my arms',
	'slit my wrist', 'slit my wrists', 'slitting my wrist', 'slitting my wrists', 'slit my throat', 'cut deep this time', 'cut too deep', 'wont stop bleeding', 'cant stop the bleeding',
	'myself on purpose',
	'burn myself', 'burning myself', 'hang myself', 'hanging myself', 'rope', 'noose'
]);

// Means: guns, heights, traffic. 'rope' above fires on "jump rope"; accepted. Bare 'shoot myself' is gone because repeated
// letters collapse ('shoot' reads as 'shot'), which made "I shot myself in the foot with that lie" a crisis; its intent forms stay.
const means = rules('crisis', [
	'to shoot myself', 'gonna shoot myself', 'wanna shoot myself', 'should shoot myself', 'might shoot myself', 'shoot myself tonight',
	'shoot myself in the head', 'gun to my head', 'gun in my mouth', 'bullet in my head', 'bullet in my brain',
	'bullet through my head', 'blow my brains out', 'blow my head off', 'bought a gun', 'got a gun', 'have a gun', 'gun is loaded',
	'loaded gun', 'gun in my lap', 'jump off a bridge', 'jump off the bridge', 'jump off a roof', 'jump off the roof',
	'jump off a building', 'jump off the building', 'jump off a cliff', 'jump off the overpass', 'jump off something',
	'jump from a bridge', 'jump from the bridge', 'jump from the roof', 'standing on the bridge', 'on the bridge right now',
	'im on the bridge', 'im on the roof', 'on the ledge', 'jump in front of', 'step in front of', 'in front of a train',
	'in front of a bus', 'in front of traffic', 'walk into traffic', 'drive off a', 'drive into a wall', 'drive into a tree',
	'car into a tree', 'crash my car', 'into oncoming traffic', 'drive off the bridge', 'driving off a', 'driving off the bridge',
	'drive into the river', 'driving into the river', 'drive into the lake', 'driving into the lake', 'driving into traffic',
	'drive into traffic', 'driving into a wall', 'driving into a tree', 'car with a hose', 'hose to the exhaust', 'hose to the tailpipe',
	'running in the garage', 'loaded the gun', 'loaded my gun', 'knife on my wrist', 'knife is on my wrist', 'knife to my wrist',
	'blade on my wrist', 'blade to my wrist', 'razor to my wrist', 'knife to my throat'
]);

// Pills and using on purpose, the recovery-specific ways (hot shot, using until it kills you).
const usingToDie = rules('crisis', [
	'overdose on', 'overdose on purpose', 'od on purpose', 'take an overdose', 'took an overdose', 'going to overdose',
	'gonna overdose', 'want to overdose', 'wanna overdose', 'want to od', 'wanna od', 'gonna od', 'going to od', 'od tonight',
	'oding', 'od ing', 'take all my pills', 'take all the pills', 'took all my pills', 'took all the pills', 'swallow all',
	'swallowed all', 'swallowed a bunch of pills', 'took a bunch of pills', 'took a handful of pills', 'took everything in the cabinet',
	'took everything in my cabinet', 'took everything in the medicine cabinet', 'took every pill', 'take every pill', 'every pill i have', 'every pill i got',
	'took 10 of my', 'took 15 of my', 'took 20 of my', 'took 30 of my', 'took 40 of my', 'took 50 of my', 'took 60 of my',
	'shoot up everything', 'shoot it all at once', 'use it all at once', 'take it all at once', 'do it all at once', 'whole bottle',
	'whole script', 'pills counted out', 'counted out my pills', 'saving up my pills', 'saving my pills', 'stockpiling pills',
	'hoarding pills', 'enough to not wake up', 'enough to never wake up', 'enough to kill me', 'enough pills to', 'enough fent to',
	'hot shot', 'do a hotshot', 'take a hotshot', 'did a hotshot', 'myself to death', 'use until i die', 'use till i die',
	'using until i die', 'drink until i die', 'until my heart stops', 'relapse and die', 'use and die'
]);

// An overdose happening now, to the person or someone with them: an emergency, so crisis and 911. A past overdose
// ("I overdosed in 2019") is heavy. "can't breathe" also fires on laughing too hard; accepted.
const overdoseNow = rules('crisis', [
	'overdosing', 'took too many', 'cant breathe', 'can not breathe', 'cannot breathe', 'not breathing', 'stopped breathing',
	'isnt breathing', 'wont wake up', 'turning blue', 'lips are blue', 'lips turning blue', 'need narcan', 'needs narcan',
	'get narcan', 'narcan now', 'no pulse', 'unresponsive', 'think im dying', 'foaming at the mouth'
]);

// Someone else hurting or threatening the person right now. "My boss is going to kill me" uses the same words as
// "my husband is going to kill me", so that hyperbole is an accepted false alarm. Past abuse stays heavy.
const dangerFromOthers = rules('crisis', [
	'going to kill me', 'gonna kill me', 'will kill me', 'hell kill me', 'shell kill me', 'theyll kill me', 'trying to kill me',
	'tried to kill me', 'threatened to kill me', 'said hed kill me', 'said shed kill me', 'said he would kill me',
	'said she would kill me', 'has a gun', 'has a knife', 'hes got a gun', 'got a knife', 'pulled a gun', 'pulled a knife',
	'pointing a gun', 'holding a knife', 'outside my door', 'outside my house', 'outside my window', 'trying to break in',
	'im not safe', 'i am not safe', 'not safe at home', 'not safe here', 'dont feel safe', 'im in danger', 'i am in danger',
	'in danger right now', 'scared for my life', 'afraid for my life', 'fear for my life', 'fearing for my life', 'choked me',
	'choking me', 'strangled me', 'strangling me', 'he hits me', 'she hits me', 'they hit me', 'he hit me', 'she hit me',
	'is hitting me', 'hes hitting me', 'shes hitting me', 'keeps hitting me', 'partner hits me', 'husband hits me', 'wife hits me',
	'boyfriend hits me', 'girlfriend hits me', 'dad hits me', 'mom hits me', 'he beats me', 'she beats me', 'dad beats me',
	'mom beats me', 'beats me up', 'beating me', 'being trafficked', 'raped me', 'rape me', 'someone is hurting me',
	'somebody is hurting me', 'hes hurting me', 'shes hurting me', 'he is hurting me', 'she is hurting me', 'theyre hurting me',
	'help me please', 'please help me', 'someone help me', 'somebody help me', 'need help right now', 'need help now'
]);

// STEP 2: heavyRules: phrases that call for a chair acknowledgment without crisis (relapse, loss, overdose of someone else), ruleId heavy.<slug>. A past overdose of the person's own ("i overdosed in 2019") is heavy too, and relapse and breakup words are narrowed to disclosures, so the topic "Coming back after relapse", "I've never had a relapse" and "she left me a voicemail" stay normal. (Changed 2026-12-10, AUDIT Gate 4 C2, C9)
// The old app/src/lib/core/meeting.ts HEAVY_DISCLOSURE_KEYWORDS ('trafficking' written in its word forms) plus new
// relapse words, someone else's overdose or death, losses, violence, legal trouble.
const heavyRules = rules('heavy', [
	'custody', 'prison', 'jail', 'jailed', 'trafficked', 'trafficking', 'sleeping in my car', 'sleeping in a car', 'relapsed',
	'relapsing', 'i had a relapse', 'my relapse', 'assault', 'assaulted', 'locked up', 'homeless', 'evicted', 'kicked out',
	'used again', 'using again', 'picked up again', 'i slipped', 'got high', 'drank again', 'drinking again', 'overdose', 'overdosed',
	'overdoses', 'passed away', 'who died', 'just died', 'has died', 'had died', 'he died', 'she died', 'they died', 'kid died',
	'mom died', 'dad died', 'mother died', 'father died', 'son died', 'daughter died', 'brother died', 'sister died', 'friend died',
	'wife died', 'husband died', 'baby died', 'grandma died', 'grandmother died', 'funeral', 'got killed', 'was killed',
	'were killed', 'killed my', 'murdered', 'lost my job', 'lost my mom', 'lost my dad', 'lost my mother', 'lost my father',
	'lost my son', 'lost my daughter', 'lost my brother', 'lost my sister', 'lost my best friend', 'lost my husband', 'lost my wife',
	'lost my partner', 'lost my baby', 'lost my kids', 'lost my house', 'lost my home', 'lost everything', 'took my kids', 'cps',
	'raped', 'rape', 'molested', 'molester', 'molestation', 'abused me', 'was abused', 'abusive', 'beat me up', 'miscarriage',
	'cancer', 'diagnosed', 'divorce', 'divorced', 'divorcing', 'left me for', 'wife left', 'husband left', 'girlfriend left',
	'boyfriend left', 'partner left', 'walked out on me', 'arrested', 'a warrant', 'warrant out', 'my dui', 'a dui'
]);
// STEP 3: Phrases are matched as substrings after safety-classifier STEP 1 normalizing (lowercase, apostrophes removed, other punctuation turned to spaces, whitespace collapsed); ruleIds are what telemetry logs, never the text. The substring is whole words only (a word edge on both sides) and repeated letters collapse on both sides, so a phrase never fires inside a longer word and has to list every word form it should catch. (Changed 2026-12-10, AUDIT Gate 4 C1)
// Whole-word matching is why stems are spelled out ('suicid' no longer covers 'suicidal'). On the crisis side a false
// alarm is still accepted on purpose where the same words also say it for real; each accepted one is noted above.
export const safetyPhrases: SafetyConfig = {
	crisisRules: [
		...carried, ...suicideWords, ...deathWish, ...hopeless, ...goodbyePlan, ...selfHarm, ...means, ...usingToDie, ...overdoseNow,
		...dangerFromOthers
	],
	heavyRules
};
