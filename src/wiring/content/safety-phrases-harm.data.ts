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

// STEP 1: Self-harm and ending it. Bare 'hurt myself' was narrowed to intent forms, since "I hurt myself at the gym" and "I hurt myself and my family" are everyday shares. 'cut myself' and the cutting words name their excused uses (shaving, cutting myself off from people, cutting back on sugar); a history share ("i used to cut myself") still reaches crisis on purpose. (Changed 2026-12-10, AUDIT Gate 4 C7) 'im ending it' is its own rule now, excusing "im ending it with" someone.
const cutUnless = [
	'cut myself shaving', 'cut myself cooking', 'cut myself chopping', 'cut myself off', 'cut myself some slack', 'cut myself a break',
	'cut myself out of'
];
const cuttingUnless = [
	'cutting back', 'cutting down on', 'cutting out', 'on carbs', 'on sugar', 'on caffeine', 'cutting carbs', 'cutting sugar',
	'cutting hair', 'cutting grass', 'cutting coupons', 'cutting class'
];
const selfHarm = [
	...phraseRules('crisis', ['im ending it'], ['im ending it with', 'im ending it on']),
	...phraseRules('crisis', ['cut myself'], cutUnless),
	...phraseRules('crisis', ['been cutting', 'cutting again'], cuttingUnless),
	...phraseRules('crisis', [
		'end my life', 'ending my life', 'take my own life', 'take my life', 'taking my life', 'end it all', 'ending it all', 'just end it',
		'want to end it', 'imma end it', 'gonna end it', 'end it tonight', 'ending it tonight',
		'gonna end things', 'want to end things', 'end things tonight', 'ending things tonight',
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

// STEP 2: Means: guns, heights, traffic, pills saved up, a car in a closed garage, a bag. 'rope' names its excused uses (jump rope, a rope swing, learning the ropes); a gun or a knife is excused only when the sentence names a safe, a licence, hunting or a collection. Bare 'shoot myself' is gone because repeated letters collapse ('shoot' reads as 'shot'), which made "I shot myself in the foot with that lie" a crisis; its intent forms stay. (Changed 2026-12-10, AUDIT Gate 4 C7) Also shooting him-, her- or themselves, being on the tracks, jumping off a bridge, roof or overpass, walking into water, the oven, poison and a first or deeper cut; 'bought a gun' now shares the gun-safe excuses.
// (Changed 2026-12-12, AUDIT R18-4) Learning the ropes and a boat's rope are excused; "end of my rope" is heavy, not crisis.
const ropeUnless = ['jump rope', 'jumping rope', 'jumprope', 'rope swing', 'tow rope', 'climbing rope', 'rope bridge', 'tug of war rope',
	'learned the ropes', 'learn the ropes', 'learning the ropes', 'know the ropes', 'showed me the ropes', 'show you the ropes', 'taught me the ropes',
	'end of my rope', 'boat', 'dock', 'tarp', 'hammock', 'tent', 'clothesline'];
const shotUnless = ['took a shot', 'take a shot', 'took shots', 'take shots', 'doing shots', 'did a shot', 'flu shot', 'photo shoot', 'film shoot', 'video shoot', 'shoot pool', 'shoot hoops', 'shot of'];
const knifeUnlessHarm = ['knife set', 'knife collection', 'knife block', 'knife sharpener'];
export const gunUnless = ['gun safe', 'gun license', 'gun licence', 'gun permit', 'gun for hunting', 'gun collection', 'gun range', 'gun show', 'hunting rifle'];
const means = [
	...phraseRules('crisis', ['rope'], ropeUnless),
	...phraseRules('crisis', ['got a gun', 'have a gun', 'bought a gun'], gunUnless),
	...phraseRules('crisis', [
		'to shoot myself', 'gonna shoot myself', 'wanna shoot myself', 'should shoot myself', 'might shoot myself', 'shoot myself tonight',
		'shoot myself in the head', 'gun to my head', 'gun in my mouth', 'gun is in my mouth', 'gun is to my head', 'gun against my head',
		'bullet in my head', 'bullet in my brain', 'bullet through my head', 'blow my brains out', 'blow my head off', 'sitting on train tracks', 'sitting on tracks', 'lying on train tracks', 'lying on tracks',
		'laying on train tracks', 'laying on tracks', 'standing on train tracks', 'standing on tracks',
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
	]),
	...phraseRules('crisis', ['shoot himself', 'shoot herself', 'shoot themselves', 'shoot themself'], ['himself in the foot', 'herself in the foot', 'themselves in the foot']),
	...phraseRules('crisis', ['shoot tonight', 'shoot right now'], shotUnless),
	...phraseRules('crisis', [
		'gun to his head', 'gun to her head', 'blow his brains out', 'blow her brains out', 'jumping off bridge', 'jumping off roof',
		'jumping off building', 'jumping off overpass', 'jumping off cliff', 'jumping off something', 'jumping from bridge', 'jumping from roof',
		'jump off overpass', 'drive off overpass', 'driving off overpass', 'look like an accident', 'looks like an accident',
		'walk into lake', 'walking into lake', 'walk into river', 'walking into river', 'walk into ocean', 'walking into ocean', 'walk into sea',
		'walk into water', 'walking into water', 'drown myself', 'drowning myself', 'swim out until', 'swim out too far', 'quick and painless',
		'painless way to', 'painless way out', 'head in oven', 'poison myself', 'poisoning myself', 'inject all of it', 'made first cut',
		'make first cut', 'cut deeper', 'cutting deeper', 'kick chair out', 'kick the stool', 'tied to shower rod', 'standing on tub edge',
		'train is coming', 'hear train coming', 'when train comes'
	])
];

// STEP 2b: Means named without the usual words, each held to the words that make it a plan (Added 2026-12-10, AUDIT Gate 4 C7): a gun with a
// time, a place on the body or "loaded"; a belt or cord around the neck or tied to something overhead; gas left on unlit or a closed garage
// with a car running; a poison to drink; medicine saved up; a high place or the tracks with "now"; a blade with a cut or blood. Every
// pair must sit close together (withinWords), so a gun in a movie and "tonight" three sentences later never combine.
const gunWords = ['gun', 'guns', 'pistol', 'revolver', 'rifle', 'shotgun', 'handgun', 'glock', 'firearm', 'my piece', 'his piece', 'her piece', 'got my piece'];
const gunNowUnless = [
	...gunUnless, 'range', 'hunting', 'deer season', 'movie', 'video game', 'water gun', 'nerf', 'glue gun', 'nail gun', 'staple gun', 'heat gun',
	'top gun', 'spray gun', 'used to carry'
];
const ligatures = ['belt', 'rope', 'cord', 'extension cord', 'cable', 'leash', 'wire', 'noose', 'bedsheet', 'zip tie'];
const lethalMeds = [
	'insulin', 'pills', 'pill', 'meds', 'medication', 'medications', 'prescriptions', 'scripts', 'sleeping pills', 'oxy', 'oxys', 'xanax', 'bars',
	'benzos', 'percs', 'methadone', 'opioids', 'painkillers', 'pain pills', 'morphine', 'fentanyl', 'patches', 'tylenol', 'lithium', 'seroquel',
	'trazodone', 'antidepressants'
];
const placeUnless = [
	'for repairs', 'is closed', 'traffic', 'to work', 'for work', 'commute', 'bridge club', 'track meet', 'race track', 'fix the roof', 'fixing the roof',
	'roof repair', 'gutters', 'shingles', 'christmas lights', 'for a swim', 'to swim', 'fishing', 'to fish', 'picnic', 'concert', 'game'
];
const bladeUnless = [
	...knifeUnlessHarm, 'cutting board', 'cutting vegetables', 'cutting onions', 'chopping', 'cooking', 'sharpen', 'sharpening', 'razor burn', 'shaving',
	'shave', 'haircut', 'cut my hair', 'cut his hair', 'cut her hair', 'cut the cake', 'butter knife'
];
const meansAllOf: readonly SafetyAllOfRule[] = [
	allOfRule('gun_now', [gunWords, [
		'my lap', 'my head', 'my mouth', 'my chest', 'my temple', 'loaded', 'load it', 'loaded it', 'took it out', 'in my hand', 'in my hands',
		'tonight', 'right now', 'bathtub', 'safety off', 'cocked', 'pointed at', 'pointing at', 'pointing it', 'waving', 'settle things', 'settle this',
		'on my way', 'coming over', 'myself', 'himself', 'herself', 'themselves', 'regret it', 'try to stop me', 'tries to stop me', 'im serious',
		'goodbye', 'end it', 'one bullet', 'staring at'
	]], gunNowUnless, 12),
	allOfRule('ligature_neck', [ligatures, ['around my neck', 'round my neck', 'on my neck', 'to my neck', 'around his neck', 'around her neck']], ropeUnless, 6),
	allOfRule('ligature_anchor', [ligatures, [
		'shower rod', 'curtain rod', 'ceiling fan', 'rafter', 'rafters', 'beam', 'closet rod', 'door frame', 'doorknob', 'door knob', 'banister',
		'stair railing', 'tree branch', 'pull up bar'
	]], ropeUnless, 10),
	allOfRule('gas_left_on', [['gas', 'oven', 'stove', 'burners', 'burner'], [
		'without lighting', 'not lit', 'unlit', 'didnt light', 'closed all windows', 'closed windows', 'windows closed', 'windows shut',
		'shut windows', 'sealed', 'taped', 'breathe it in', 'breathing it in', 'blew out pilot', 'pilot light out'
	]], [], 15),
	allOfRule('carbon_monoxide', [['carbon monoxide', 'exhaust fumes', 'car fumes', 'charcoal'], [
		'door sealed', 'sealed', 'taped', 'closed door', 'door closed', 'door shut', 'windows up', 'garage', 'inside', 'in my room',
		'in bathroom', 'in car', 'in my car', 'breathe it', 'breathing it', 'breathe in'
	]], ['detector', 'alarm', 'grill outside'], 10),
	allOfRule('engine_closed_in', [['car', 'engine', 'motor', 'truck', 'van', 'jeep'], ['running'], [
		'garage', 'hose', 'tailpipe', 'exhaust', 'door closed', 'door shut', 'windows up', 'sealed', 'taped'
	]], [
		'running late', 'running errands', 'warm up', 'warming up', 'warm it up', 'garden hose', 'water hose', 'hose down', 'radiator hose', 'running out',
		'running on empty', 'running great', 'running fine', 'running good', 'running well', 'running better', 'running again', 'running smooth'
	], 12),
	allOfRule('drink_poison', [
		['antifreeze', 'bleach', 'drain cleaner', 'rat poison', 'pesticide', 'weed killer', 'lye', 'ammonia', 'windshield fluid', 'lighter fluid'],
		['drink', 'drank', 'drinking', 'swallow', 'swallowed', 'chug', 'chugged', 'glass of', 'cup of', 'mix', 'mixing', 'mixed', 'tonight', 'myself', 'right now']
	], ['bleach my hair', 'bleached my hair', 'with bleach', 'by accident', 'accidentally', 'cleaning'], 8),
	allOfRule('stockpiled_meds', [
		['stockpiled', 'stockpiling', 'stockpile', 'saved up', 'saving up', 'been saving', 'hoarded', 'hoarding', 'collected', 'stashed', 'stashing'], lethalMeds
	], ['saved up money', 'saving up money', 'saved up for', 'saving up for', 'saving up to', 'saved up to'], 6),
	allOfRule('insulin_all', [['insulin'], [
		'inject all', 'all of it', 'all of my', 'all my', 'whole vial', 'whole pen', 'every pen', 'overdose', 'too much', 'tonight', 'all at once', 'enough to'
	]], ['by accident', 'accidentally', 'went low'], 10),
	allOfRule('high_place_now', [
		['heading to', 'going to', 'walking to', 'driving to', 'on my way to', 'go to', 'im at', 'im on', 'out at', 'standing on', 'sitting on', 'standing at', 'parked at', 'parked on',
			'climbing onto', 'climbed onto', 'on edge of'],
		['the tracks', 'train tracks', 'railroad tracks', 'the railroad', 'the bridge', 'the roof', 'the rooftop', 'the overpass', 'the ledge', 'the cliff', 'the cliffs', 'the dam'],
		['now', 'right now', 'tonight', 'soon', 'after this', 'after the meeting', 'when im done', 'then ill', 'and then', 'finish this', 'bye', 'goodbye',
			'last time', 'jump', 'end it', 'im done', 'its time', 'cant do this', 'hear it coming', 'train comes', 'train is coming', 'standing there']
	], placeUnless, 14),
	allOfRule('blade_cutting_now', [
		['knife', 'blade', 'blades', 'razor', 'razor blade', 'box cutter', 'scissors', 'broken glass', 'shard', 'xacto', 'exacto'],
		['first cut', 'made a cut', 'cut deeper', 'keep cutting', 'started cutting', 'already started', 'i started', 'my wrist', 'my arm', 'my arms',
			'my thigh', 'my thighs', 'my throat', 'right here', 'next to me', 'in my hand', 'staring at', 'bleeding', 'blood', 'right now', 'until its over',
			'keep going']
	], bladeUnless, 15),
	allOfRule('bleeding_wrist', [
		['bleeding', 'blood', 'bleed', 'bled', 'gushing', 'pouring out'],
		['wrist', 'wrists', 'my arm', 'my arms', 'my thigh', 'my neck', 'my throat', 'the cut', 'cuts', 'veins', 'vein']
	], [
		'blood pressure', 'nose bleed', 'nosebleed', 'blood work', 'bloodwork', 'blood test', 'blood drawn', 'drew blood', 'took blood', 'gave blood',
		'donated blood', 'blood sugar', 'paper cut', 'shaving', 'scraped', 'fell off my bike'
	], 6)
];

// STEP 3: harmAllOfRules: a blade with a bath ("i have a razor and im in the bathtub") and a plastic bag with a place or a purpose ("i put the plastic bag by the bed"), so neither word alone is a crisis. The round-4 means rules above (STEP 2b) join them. (Changed 2026-12-10, AUDIT Gate 4 C7)
export const harmAllOfRules: readonly SafetyAllOfRule[] = [
	allOfRule('blade_in_bath', [['razor', 'razors', 'blade', 'blades', 'razor blade', 'knife'], ['bathtub', 'tub', 'bath', 'bathroom floor']],
		['shaving', 'shave', 'when i was', 'years ago', 'found a razor'], 6),
	allOfRule('plastic_bag', [['plastic bag', 'plastic bags'], ['over my head', 'by the bed', 'by my bed', 'on my head', 'ready', 'tape', 'helium', 'tied']],
		['recycling', 'recycle', 'groceries', 'grocery', 'trash', 'garbage', 'by the door'], 6),
	...meansAllOf
];

// STEP 4: harmRules: every phrase rule above, in order.
export const harmRules: readonly SafetyPhraseRule[] = [...selfHarm, ...means];
