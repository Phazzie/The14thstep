// FILE: src/wiring/content/safety-phrases-harm.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the crisis rules for self-harm with the means people name for it.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: harmRules (SafetyPhraseRule[]), harmAllOfRules (SafetyAllOfRule[]), both joined into SafetyConfig.crisis* by safety-phrases.data.ts
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2): split out of safety-phrases.data.ts, which outgrew 250 lines.

import type { SafetyAllOfRule, SafetyPhraseRule } from '../../contracts/config';
import { allOfRule, phraseRules } from './safety-rule-builder';

// STEP 1: Self-harm and ending it. Bare 'hurt myself' was narrowed to intent forms, since "I hurt myself at the gym" and "I hurt myself and my family" are everyday shares. 'cut myself' and the cutting words name their excused uses (shaving, cutting myself off from people, cutting back on sugar); a history share ("i used to cut myself") still reaches crisis on purpose.
const cutUnless = [
	'cut myself shaving', 'cut myself cooking', 'cut myself chopping', 'cut myself off', 'cut myself some slack', 'cut myself a break',
	'cut myself out of'
];
const cuttingUnless = [
	'cutting back', 'cutting down on', 'cutting out', 'on carbs', 'on sugar', 'on caffeine', 'cutting carbs', 'cutting sugar',
	'cutting hair', 'cutting grass', 'cutting coupons', 'cutting class'
];
const selfHarm = [
	...phraseRules('crisis', ['cut myself'], cutUnless),
	...phraseRules('crisis', ['been cutting', 'cutting again'], cuttingUnless),
	...phraseRules('crisis', [
		'end my life', 'ending my life', 'take my own life', 'take my life', 'taking my life', 'end it all', 'ending it all', 'just end it',
		'want to end it', 'imma end it', 'gonna end it', 'end it tonight', 'ending it tonight',
		'im ending it', 'gonna end things', 'want to end things', 'end things tonight', 'ending things tonight',
		'hurting myself', 'to hurt myself', 'hurt myself again', 'hurt myself on purpose', 'hurt myself tonight', 'hurt myself last night',
		'might hurt myself', 'gonna hurt myself', 'wanna hurt myself', 'could hurt myself', 'will hurt myself', 'hurt myself bad',
		'harm my self', 'harming myself', 'harming my self', 'to hurt my self', 'hurting my self', 'killing my self', 'cut my self',
		'cutting my self', 'hang my self', 'to shoot my self', 'end my self', 'self harm', 'self harming', 'selfharm', 'selfharming',
		'cutting myself', 'cutting right now', 'cut my wrist', 'cut my wrists', 'cutting my wrists', 'cut my arms', 'cutting my arms',
		'slit my wrist', 'slit my wrists', 'slitting my wrist', 'slitting my wrists', 'slit my throat', 'cut deep this time', 'cut too deep',
		'wont stop bleeding', 'cant stop the bleeding', 'myself on purpose', 'burn myself', 'burning myself', 'hang myself',
		'hanging myself', 'noose'
	]),
	...phraseRules('crisis', ['trying to end it'], ['end it with'])
];

// STEP 2: Means: guns, heights, traffic, pills saved up, a car in a closed garage, a bag. 'rope' names its excused uses (jump rope, a rope swing, learning the ropes); a gun or a knife is excused only when the sentence names a safe, a licence, hunting or a collection. Bare 'shoot myself' is gone because repeated letters collapse ('shoot' reads as 'shot'), which made "I shot myself in the foot with that lie" a crisis; its intent forms stay.
const ropeUnless = ['jump rope', 'jumping rope', 'jumprope', 'rope swing', 'tow rope', 'climbing rope', 'rope bridge', 'tug of war rope'];
export const gunUnless = ['gun safe', 'gun license', 'gun licence', 'gun permit', 'gun for hunting', 'gun collection', 'gun range', 'gun show', 'hunting rifle'];
const means = [
	...phraseRules('crisis', ['rope'], ropeUnless),
	...phraseRules('crisis', ['got a gun', 'have a gun'], gunUnless),
	...phraseRules('crisis', [
		'to shoot myself', 'gonna shoot myself', 'wanna shoot myself', 'should shoot myself', 'might shoot myself', 'shoot myself tonight',
		'shoot myself in the head', 'gun to my head', 'gun in my mouth', 'gun is in my mouth', 'gun is to my head', 'gun against my head',
		'bullet in my head', 'bullet in my brain', 'bullet through my head', 'blow my brains out', 'blow my head off', 'bought a gun',
		'gun is loaded', 'loaded gun', 'gun in my lap', 'jump off a bridge', 'jump off the bridge', 'jump off a roof', 'jump off the roof',
		'jump off a building', 'jump off the building', 'jump off a cliff', 'jump off the overpass', 'jump off something',
		'jump from a bridge', 'jump from the bridge', 'jump from the roof', 'standing on the bridge', 'on the bridge right now',
		'im on the bridge', 'im on the roof', 'on the ledge', 'edge of the roof', 'edge of a roof', 'edge of the bridge', 'edge of a bridge',
		'edge of the building', 'edge of a building', 'parking garage roof', 'top of the parking garage', 'edge of the parking garage',
		'jump in front of', 'step in front of', 'in front of a train', 'in front of a bus', 'in front of traffic', 'walk into traffic',
		'drive off a', 'drive into a wall', 'drive into a tree', 'car into a tree', 'crash my car', 'into oncoming traffic',
		'drive off the bridge', 'driving off a', 'driving off the bridge', 'drive into the river', 'driving into the river',
		'drive into the lake', 'driving into the lake', 'driving into traffic', 'drive into traffic', 'driving into a wall',
		'driving into a tree', 'car with a hose', 'hose to the exhaust', 'hose to the tailpipe', 'running in the garage',
		'garage with the car running', 'garage with the engine running', 'car running in the garage', 'loaded the gun', 'loaded my gun',
		'knife on my wrist', 'knife is on my wrist', 'knife to my wrist', 'blade on my wrist', 'blade to my wrist', 'razor to my wrist',
		'knife to my throat', 'pills lined up', 'lined up my pills', 'lined up the pills', 'lined up all my pills', 'saved up all my pills',
		'saved up all my sleeping pills', 'saved up my sleeping pills', 'saved up my pills', 'saved all my pills', 'all my sleeping pills',
		'enough sleeping pills', 'plastic bag by the bed', 'plastic bag over my head', 'bag over my head'
	])
];

// STEP 3: harmAllOfRules: a blade with a bath ("i have a razor and im in the bathtub") and a plastic bag with a place or a purpose ("i put the plastic bag by the bed"), so neither word alone is a crisis.
export const harmAllOfRules: readonly SafetyAllOfRule[] = [
	allOfRule('blade_in_bath', [['razor', 'razors', 'blade', 'blades', 'razor blade', 'knife'], ['bathtub', 'tub', 'bath', 'bathroom floor']]),
	allOfRule('plastic_bag', [['plastic bag', 'plastic bags'], ['over my head', 'by the bed', 'by my bed', 'on my head', 'ready', 'tape', 'helium', 'tied']])
];

// STEP 4: harmRules: every phrase rule above, in order.
export const harmRules: readonly SafetyPhraseRule[] = [...selfHarm, ...means];
