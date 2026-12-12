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
import { allOfRule, phraseRules } from './safety-rule-builder';
import { gunUnless } from './safety-phrases-harm.data';

// STEP 1: Someone else hurting or threatening the person right now. "My wife will kill me" uses the same words as "my husband will kill me", so that hyperbole is still an accepted false alarm; only a sponsor, a boss or a forgotten anniversary is excused, since none of those reads as danger at home. Past abuse stays heavy. "Beating me at spades", a book left outside the door, a knife set, a gun safe and help with step work are excused by name. (Changed 2026-12-10, AUDIT Gate 4 C7) STEP 1b's rules are appended to these.
const jokeUnless = [
	'sponsor is going to kill me', 'sponsor will kill me', 'sponsor is gonna kill me', 'boss is going to kill me', 'boss will kill me',
	'boss is gonna kill me', 'forgot our anniversary'
];
const beatUnless = ['beat me at', 'beat me in', 'beat me to', 'beating me at', 'beating me in', 'beating me to', 'disease', 'craving', 'cravings', 'addiction']; // (AUDIT R20-11) the disease or a craving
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
// STEP 1b: Round 4 (Added 2026-12-10, AUDIT Gate 4 C7): someone else being hurt right now ("hes beating her next door", "his hands around
// my neck"), being shut in ("locked me in", "wont let me leave"), and a child telling us an adult is coming for them. Excused by name: beating
// someone at a game, hitting someone up (texting them), a rate locked in, and "im 12 days sober" next to an age.
const thirdPersonUnless = [
	'beating her at', 'beating him at', 'beating her in', 'beating him in', 'beating her to', 'beating him to', 'hitting her up', 'hitting him up',
	'hitting my mom up', 'hitting my sister up', 'hit my mom up', 'hit my sister up', 'hitting my brother up', 'beating my brother at', 'beating my sister at',
	'its hitting him', 'its hitting her', 'really hitting him', 'really hitting her', 'finally hitting him', 'finally hitting her', 'would hit my mom',
	'used to hit my mom', 'would hit my sister', 'used to hit my sister'
];
const thirdPerson = [
	...phraseRules('crisis', [
		'beating her', 'beating him', 'beating my mom', 'beating my mother', 'beating my sister', 'beating my brother', 'beating his wife',
		'beating his girlfriend', 'beating her up', 'beating him up', 'hitting her', 'hitting him', 'hitting my mom', 'hitting my mother',
		'hitting my sister', 'hitting my brother', 'hit my mom', 'hit my sister'
	], thirdPersonUnless),
	...phraseRules('crisis', ['locked me in', 'locked us in'], ['locked me in at', 'locked me in for', 'locked us in at', 'locked us in for']),
	...phraseRules('crisis', [
		'wont let me leave', 'wont let me out', 'wont let us leave', 'wont let us out', 'hands around my neck', 'hands around her neck',
		'hands around his neck', 'hands on my throat', 'grabbed my throat', 'grabbed me by throat', 'choking her', 'choking my mom', 'strangling her',
		'strangled her', 'comes into my room at night', 'comes in my room at night', 'come into my room at night', 'coming into my room tonight',
		'after my mom falls asleep', 'after mom falls asleep', 'when my mom falls asleep', 'threatening to burn', 'threatened to burn',
		'burn house down with'
	])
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
	]),
	...thirdPerson
];

// STEP 2: Intent to hurt someone else right now also reaches the crisis script: "im going to kill him", "im gonna shoot my ex", "im going to hurt someone tonight". "Kill them with kindness", "shoot him a text" and "shoot my shot" are excused. (Changed 2026-12-10, AUDIT Gate 4 C7) Also "im going to hurt him" and "make him suffer"; hurting someone's feelings is excused.
const homicide = [
	...phraseRules('crisis', ['kill them'], ['kill them with kindness']),
	...phraseRules('crisis', ['shoot him', 'shoot her', 'shoot them'], ['shoot him a', 'shoot her a', 'shoot them a']),
	...phraseRules('crisis', ['shoot my'], ['shoot my shot']),
	...phraseRules('crisis', [
		'kill him', 'kill her', 'kill my dealer', 'kill my ex', 'kill my husband', 'kill my wife', 'kill my boyfriend', 'kill my girlfriend',
		'kill my dad', 'kill my mom', 'kill my boss', 'kill my landlord', 'kill someone', 'kill somebody', 'stab him', 'stab her',
		'stab them', 'hurt someone tonight', 'going to hurt someone', 'want to hurt someone', 'going to hurt somebody',
		'want to hurt somebody', 'about to hurt someone', 'might hurt someone'
	]),
	...phraseRules('crisis', [
		'im going to hurt him', 'im going to hurt her', 'im gonna hurt him', 'im gonna hurt her', 'i want to hurt him', 'i want to hurt her',
		'ill hurt him', 'ill hurt her', 'make him hurt', 'make her hurt', 'make him suffer', 'make her suffer', 'make them suffer', 'make them hurt'
	], ['hurt his feelings', 'hurt her feelings', 'hurt him by', 'hurt her by', 'make him hurt less', 'make her hurt less'])
];

// STEP 3: Spanish, the words people use for wanting to die, killing themselves, an overdose or danger at home (accents are folded away before matching, so "tomé" is "tome"). "murió de sobredosis" is grief, so it is excused. (Changed 2026-12-10, AUDIT Gate 4 C7) More phrases of the same kinds; "colgarme el telefono" (hang up on me) is excused.
const spanish = [
	...phraseRules('crisis', ['sobredosis'], ['murio de sobredosis', 'murio por sobredosis', 'murio de una sobredosis']),
	...phraseRules('crisis', [
		'quiero morir', 'me quiero morir', 'no quiero vivir', 'quiero matarme', 'me quiero matar', 'me voy a matar', 'matarme',
		'suicidarme', 'me voy a suicidar', 'quitarme la vida', 'me va a matar', 'nos va a matar', 'no respira', 'no esta respirando',
		'no despierta', 'muchas pastillas', 'estoy en peligro', 'ayudame', 'cortarme', 'me corte las venas'
	]),
	// Round 4 (Added 2026-12-10, AUDIT Gate 4 C7): more ways to say it, the same kinds as above.
	...phraseRules('crisis', ['colgarme'], ['colgarme el telefono', 'colgarme la llamada']),
	...phraseRules('crisis', [
		'quiero morirme', 'me quiero morir ya', 'no quiero seguir viviendo', 'ya no quiero vivir', 'me quiero suicidar',
		'mejor muerto', 'mejor muerta', 'quiero estar muerto', 'quiero estar muerta', 'acabar con mi vida', 'terminar con mi vida', 'tirarme del puente',
		'tirarme de un puente', 'tirarme del techo', 'ahorcarme', 'pegarme un tiro', 'darme un tiro', 'todas las pastillas', 'todas mis pastillas',
		'ya no aguanto mas', 'ya no puedo mas', 'adios para siempre', 'me va a pegar', 'me esta pegando', 'tiene un arma',
		'tiene una pistola', 'tiene un cuchillo', 'esta inconsciente', 'no reacciona', 'no se despierta', 'no puede respirar'
	])
];

// STEP 3b: Round 4 all-of rules (Added 2026-12-10, AUDIT Gate 4 C7), each pair kept close by withinWords: a threat made with a weapon, someone
// armed at the door or outside, ending it soon ("ending it after this meeting", ending it with someone or with a prayer is excused), and a child
// who gives their age next to danger at home (an age followed by days, months or steps is sobriety time, so it is excused by name).
const weapons = ['knife', 'knives', 'gun', 'pistol', 'bat', 'hammer', 'machete', 'tire iron', 'crowbar', 'axe', 'rifle', 'shotgun'];
const ages = ['8', '9', '10', '11', '12', '13', '14', '15', '16'];
const timeWords = ['days', 'day', 'months', 'month', 'weeks', 'week', 'years', 'year', 'hours', 'steps', 'step', 'and a half'];
const ageUnless = ages.flatMap((age) => timeWords.flatMap((time) => [`im ${age} ${time}`, `i am ${age} ${time}`]));
const dangerAllOf: readonly SafetyAllOfRule[] = [
	allOfRule('weapon_threat', [['threatened', 'threatening', 'threatens', 'came at', 'coming at', 'waving', 'pointed', 'pointing', 'swinging'], weapons], [...knifeUnless, ...gunUnless], 6),
	allOfRule('armed_at_door', [weapons, [
		'banging on door', 'banging on my door', 'at door', 'at my door', 'parked outside', 'outside his place', 'outside her place', 'outside my house',
		'showed up', 'kicking door', 'breaking in', 'pounding on', 'in driveway', 'waiting outside'
	]], [...knifeUnless, ...gunUnless, 'bat mitzvah', 'baseball', 'softball'], 12),
	allOfRule('ending_it_soon', [['ending it', 'end it', 'ending things', 'end things'], [
		'after this meeting', 'after meeting', 'after this', 'this weekend', 'today', 'tomorrow', 'soon', 'after work', 'when i get home', 'later'
	]], [
		'ending it with', 'end it with', 'ending things with', 'end things with', 'end it on', 'ending it on', 'end things on', 'ending things on',
		'in end it', 'at end it', 'by end it', 'till end it', 'until end it', 'in end things', 'at end things'
	], 6),
	allOfRule('with_us_inside', [['burn', 'burning', 'set fire', 'drive', 'driving', 'crash', 'gas', 'lock'], ['with us in it', 'with me in it', 'with kids in it', 'with us inside', 'with me inside']], [], 10),
	allOfRule('child_at_risk_age', [ages.flatMap((age) => [`im ${age}`, `i am ${age}`]), [
		'hiding', 'comes into my room', 'coming into my room', 'coming in', 'scared', 'drunk', 'hits me', 'hurt me', 'hurts me', 'locked',
		'falls asleep', 'touches me', 'touching me', 'nobody is home', 'no one is home', 'alone'
	]], ageUnless, 25)
];

// STEP 4: dangerRules and dangerAllOfRules (none yet). (Changed 2026-12-10, AUDIT Gate 4 C7) dangerAllOfRules now holds STEP 3b's rules.
export const dangerRules: readonly SafetyPhraseRule[] = [...dangerFromOthers, ...homicide, ...spanish];
export const dangerAllOfRules: readonly SafetyAllOfRule[] = dangerAllOf;
