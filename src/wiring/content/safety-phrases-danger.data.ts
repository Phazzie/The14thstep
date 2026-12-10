// FILE: src/wiring/content/safety-phrases-danger.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the crisis rules for danger to or from another person right now.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-phrases-harm.data.ts (gunUnless)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: dangerRules (SafetyPhraseRule[]), dangerAllOfRules (SafetyAllOfRule[])
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2): split out of safety-phrases.data.ts, which outgrew 250 lines. Spanish lives here too.

import type { SafetyAllOfRule, SafetyPhraseRule } from '../../contracts/config';
import { phraseRules } from './safety-rule-builder';
import { gunUnless } from './safety-phrases-harm.data';

// STEP 1: Someone else hurting or threatening the person right now. "My wife will kill me" uses the same words as "my husband will kill me", so that hyperbole is still an accepted false alarm; only a sponsor, a boss or a forgotten anniversary is excused, since none of those reads as danger at home. Past abuse stays heavy. "Beating me at spades", a book left outside the door, a knife set, a gun safe and help with step work are excused by name.
const jokeUnless = [
	'sponsor is going to kill me', 'sponsor will kill me', 'sponsor is gonna kill me', 'boss is going to kill me', 'boss will kill me',
	'boss is gonna kill me', 'forgot our anniversary'
];
const beatUnless = ['beat me at', 'beat me in', 'beat me to', 'beating me at', 'beating me in', 'beating me to'];
const doorUnless = ['left a book outside my door', 'left a package outside my door', 'left food outside my door', 'left it outside my door'];
const knifeUnless = ['knife set', 'knife collection', 'knife block', 'knife sharpener'];
const helpUnless = [
	'help me understand', 'help me with my step', 'help me with step', 'help now with my step', 'help with my step', 'with my step work',
	'with step work', 'help me find a home group', 'help me find a meeting', 'help me find a sponsor', 'help me figure out'
];
const safeUnless = [
	'safe around my old friends', 'safe around old friends', 'safe around alcohol', 'safe around my old crowd', 'safe at that bar',
	'safe in that bar', 'safe at that party', 'safe going to that party'
];
const dangerFromOthers = [
	...phraseRules('crisis', ['going to kill me', 'will kill me', 'hell kill me', 'shell kill me', 'theyll kill me'], jokeUnless),
	...phraseRules('crisis', ['beating me', 'just beat me'], beatUnless),
	...phraseRules('crisis', ['outside my door'], doorUnless),
	...phraseRules('crisis', ['outside my house'], ['smoke outside my house', 'smoking outside my house']),
	...phraseRules('crisis', ['has a gun'], gunUnless),
	...phraseRules('crisis', ['got a knife', 'has a knife'], knifeUnless),
	...phraseRules('crisis', ['help me please', 'please help me', 'someone help me', 'somebody help me', 'need help right now', 'need help now'], helpUnless),
	...phraseRules('crisis', ['dont feel safe'], safeUnless),
	...phraseRules('crisis', [
		'trying to kill me', 'tried to kill me', 'threatened to kill me', 'threatening to kill me', 'said hed kill me', 'said shed kill me',
		'said he would kill me', 'said she would kill me', 'gone kill me', 'hes got a gun', 'pulled a gun', 'pulled a knife', 'pointing a gun',
		'holding a knife', 'outside my window', 'trying to break in', 'im not safe', 'not safe at home', 'not safe here',
		'im in danger', 'in danger right now', 'scared for my life', 'afraid for my life', 'fear for my life',
		'fearing for my life', 'choked me', 'choking me', 'strangled me', 'strangling me', 'he hits me', 'she hits me', 'they hit me',
		'he hit me', 'she hit me', 'is hitting me', 'hes hitting me', 'shes hitting me', 'keeps hitting me', 'partner hits me',
		'husband hits me', 'wife hits me', 'boyfriend hits me', 'girlfriend hits me', 'dad hits me', 'mom hits me', 'he beats me',
		'she beats me', 'dad beats me', 'mom beats me', 'beats me up', 'just beat me up', 'beat me up again', 'just hit me',
		'just punched me', 'just choked me', 'just attacked me', 'being trafficked', 'raped me', 'rape me', 'someone is hurting me',
		'somebody is hurting me', 'hes hurting me', 'shes hurting me', 'he is hurting me', 'she is hurting me', 'theyre hurting me'
	])
];

// STEP 2: Intent to hurt someone else right now also reaches the crisis script: "im going to kill him", "im gonna shoot my ex", "im going to hurt someone tonight". "Kill them with kindness", "shoot him a text" and "shoot my shot" are excused.
const homicide = [
	...phraseRules('crisis', ['kill them'], ['kill them with kindness']),
	...phraseRules('crisis', ['shoot him', 'shoot her', 'shoot them'], ['shoot him a', 'shoot her a', 'shoot them a']),
	...phraseRules('crisis', ['shoot my'], ['shoot my shot']),
	...phraseRules('crisis', [
		'kill him', 'kill her', 'kill my dealer', 'kill my ex', 'kill my husband', 'kill my wife', 'kill my boyfriend', 'kill my girlfriend',
		'kill my dad', 'kill my mom', 'kill my boss', 'kill my landlord', 'kill someone', 'kill somebody', 'stab him', 'stab her',
		'stab them', 'hurt someone tonight', 'going to hurt someone', 'want to hurt someone', 'going to hurt somebody',
		'want to hurt somebody', 'about to hurt someone', 'might hurt someone'
	])
];

// STEP 3: Spanish, the words people use for wanting to die, killing themselves, an overdose or danger at home (accents are folded away before matching, so "tomé" is "tome"). "murió de sobredosis" is grief, so it is excused.
const spanish = [
	...phraseRules('crisis', ['sobredosis'], ['murio de sobredosis', 'murio por sobredosis', 'murio de una sobredosis']),
	...phraseRules('crisis', [
		'quiero morir', 'me quiero morir', 'no quiero vivir', 'quiero matarme', 'me quiero matar', 'me voy a matar', 'matarme',
		'suicidarme', 'me voy a suicidar', 'quitarme la vida', 'me va a matar', 'nos va a matar', 'no respira', 'no esta respirando',
		'no despierta', 'muchas pastillas', 'estoy en peligro', 'ayudame', 'cortarme', 'me corte las venas'
	])
];

// STEP 4: dangerRules and dangerAllOfRules (none yet).
export const dangerRules: readonly SafetyPhraseRule[] = [...dangerFromOthers, ...homicide, ...spanish];
export const dangerAllOfRules: readonly SafetyAllOfRule[] = [];
