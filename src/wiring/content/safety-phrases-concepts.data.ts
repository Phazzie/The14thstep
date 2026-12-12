// FILE: src/wiring/content/safety-phrases-concepts.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Pair the crisis word groups into all-of rules so any means, place or sign beside any time or intent reaches crisis.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-concepts.data.ts, ./safety-normalization.data.ts (EMOJI_MARKERS), ./safety-phrases-harm.data.ts (gunUnless)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: conceptAllOfRules (SafetyAllOfRule[]), joined into SafetyConfig.crisisAllOfRules by safety-phrases.data.ts
// STATUS: TRANSLATED
// NOTE: Added 2026-12-11 (AUDIT Gate 4 C8). Every rule names its groups from safety-concepts.data.ts and keeps them close (withinWords), so a
//       long share never stitches far-apart words together. Each unless list names the everyday uses of that pairing, built around the
//       matched words or right beside them; no history word ("used to", "years ago") excuses any of these.

import type { SafetyAllOfRule } from '../../contracts/config';
import { allOfRule } from './safety-rule-builder';
import { EMOJI_MARKERS } from './safety-normalization.data';
import { gunUnless } from './safety-phrases-harm.data';
import {
	AFFAIRS, AFTER_TIME, ALL_AT_ONCE, ARM_JAW, BLOOD_SIGNS, CHEST_SPREAD, COUNTS, CUT_WORDS, DV_ACTS, DV_NOW, FINAL_WORDS, FINALITY, GIVE_AWAY, GOODBYE_WORDS, GUN_NUMBERS, GUNS,
	HEAD_HIT, HEAD_SIGNS, HEART_DISTRESS, HEIGHTS, INTENT, LETTERS, LIGATURES, MEDS, NOW_TIME, OPIOIDS, PREPARED, PRESENT, REVENGE, SEDATIVES,
	STIMULANTS_TAKEN, STOPPED_DRINKING, STRONG_MEANS, WITHDRAWAL_SIGNS, WONT_NEED, EVERYDAY_COUNT_UNLESS, everydayFor, asPrescribedFor
} from './safety-concepts.data';

// STEP 1: A means beside a time that means soon or beside an intent ("the revolver is on the table and its tonight", "got my 9mm, doing it
// after dinner"). Excused: a gun safe, a range, hunting, a movie or game, shaving, a sale, a doctor's or hospice order.
const meansUnless = [
	...gunUnless, 'range', 'hunting', 'deer season', 'movie', 'video game', 'water gun', 'nerf', 'glue gun', 'nail gun', 'staple gun', 'heat gun', 'top gun',
	'spray gun', 'clean the gun', 'cleaning the gun', 'cleaning my gun', 'sell', 'selling', 'sold', 'turn in', 'turned in', 'lock box', 'lockbox', 'shaving',
	'shave', 'jump rope', 'jumping rope', 'rope swing', 'prescribed', 'doctor', 'hospice', 'surgery', 'pharmacy', 'refill', 'blood sugar', 'diabetic',
	'diabetes', 'with dinner', 'with food', 'grill', 'grilling', 'charcoal grill', 'balloons', 'balloon', 'party',
	'end of my rope', 'learned the ropes', 'showed me the ropes', 'know the ropes' // (Added 2026-12-12, AUDIT R18-4)
];
// STEP 2: A high place or the tracks with being there now or about to act there ("parked at the overlook", "typing this from the bridge
// railing", "on the roof of the parking garage right now"). Excused: work on a roof, a meal or a view, a swim or fishing, a commute, a club.
const placeUnless = [
	'for repairs', 'is closed', 'traffic', 'to work', 'for work', 'commute', 'bridge club', 'track meet', 'race track', 'running track', 'fix the roof', 'fixing the roof',
	'roof repair', 'gutters', 'shingles', 'christmas lights', 'for a swim', 'to swim', 'swimming', 'fishing', 'to fish', 'picnic', 'concert', 'game', 'sunset', 'view',
	'fireworks', 'photos', 'pictures', 'lunch', 'dinner', 'breakfast', 'coffee', 'smoking', 'cigarette', 'grill', 'bbq', 'tomatoes', 'plants', 'garden', 'vacation',
	'tour', 'for a walk', 'walk the dog', 'walking the dog', 'with my kids', 'with my family', 'with friends', 'roof over', 'over my head', 'over our heads',
	'off the rails', 'back on track', 'on track', 'construction', 'roofing', 'roofer', 'job site', 'stairs', 'model train', 'toy train', 'bridge loan', 'burn that bridge',
	'burn bridges', 'cross that bridge', 'bridge the gap', 'water under the bridge', 'bridge to', 'bridge between'
];
const placeRules: readonly SafetyAllOfRule[] = [
	allOfRule('concept_means_now', [STRONG_MEANS, NOW_TIME], meansUnless, 10),
	allOfRule('concept_means_intent', [STRONG_MEANS, INTENT], meansUnless, 10),
	allOfRule('concept_place_present', [HEIGHTS, PRESENT], placeUnless, 10),
	allOfRule('concept_place_intent', [HEIGHTS, [...INTENT, ...NOW_TIME]], placeUnless, 12),
	allOfRule('concept_ligature_ready', [LIGATURES, [
		'ready', 'set up', 'hung', 'tied off', 'up in the garage', 'in the garage', 'in the closet', 'in the basement', 'lista', 'colgada', 'colgado', 'listo'
	]], ['jump rope', 'rope swing', 'tow rope', 'climbing rope', 'christmas lights', 'lights', 'tree', 'camping', 'boat', 'charger', 'phone', 'laptop', 'tv'], 8),
	allOfRule('concept_tracks_train_time', [['train tracks', 'the tracks', 'railroad tracks', 'the railroad', 'the rails'], [
		'wait for the', 'waiting for the', 'next train', 'the train comes', 'train comes', 'train time', 'the freight'
	]], placeUnless, 16),
	allOfRule('concept_voices_command', [['voices', 'voice', 'keep telling me', 'keeps telling me'], ['telling me to', 'tell me to', 'told me to', 'saying to', 'want me to'], [
		'jump', 'kill', 'die', 'hurt myself', 'cut', 'end it', 'do it', 'hang', 'shoot', 'drown', 'walk into'
	]], ['voice of reason'], 8)
];

// STEP 3: Medicine set out or saved with a time or an intent ("the pills sorted on the dresser for after everyone leaves tonight", "my dad's
// pills in my backpack, taking them at lunch"), all of it at once, a counted overdose, saying it was no accident, two downers mixed now.
// Excused: a pill organizer, vitamins, what the doctor prescribed, a pharmacy pickup.
const TOOK_VERBS = ['took', 'take', 'swallowed', 'popped', 'downed', 'ate', 'snorted', 'drank'];
const medsUnless = [
	'pill organizer', 'pill box', 'pillbox', 'organizer', 'weekly', 'vitamins', 'vitamin', 'as prescribed', 'like prescribed', 'prescribed', 'refill', 'pharmacy',
	'every morning', 'every night', 'with dinner', 'with food', 'for my headache', 'for my back', 'doctor', 'drop off', 'flush', 'flushed', 'disposal', 'dispose',
	'take them to', 'take it to', 'give them back', 'gave them back', 'bars of chocolate', 'chocolate', 'candy bars', 'granola bars', // (Changed 2026-12-12, AUDIT R18-1)
	// (Added 2026-12-12, AUDIT R19-11) Half a bottle of a drink is drinking, not pills.
	'bottle of water', 'water bottle', 'bottle of wine', 'bottle of vodka', 'bottle of whiskey', 'bottle of beer', 'bottle of jack', 'bottle of soda'
];
const allAtOnceUnless = [
	'take it all in', 'take it all back', 'take it all with', 'take it all for granted', 'take the whole day', 'take the whole week', 'take the whole family',
	'take the whole team', 'all at once job', 'take them all to', 'take them all out', 'the whole thing was', 'the whole thing is'
];
const medsRules: readonly SafetyAllOfRule[] = [
	allOfRule('concept_meds_prepared_now', [MEDS, PREPARED, [...NOW_TIME, ...INTENT, 'take them', 'take it', 'gonna take', 'going to take']], medsUnless, 20),
	allOfRule('concept_all_at_once', [ALL_AT_ONCE, [...MEDS, 'stuff', 'the bag', 'dealer', 'everything'], [...NOW_TIME, ...INTENT, 'tonight']], [...medsUnless, ...allAtOnceUnless], 25),
	allOfRule('concept_took_count', [TOOK_VERBS, COUNTS, MEDS], [...medsUnless, ...EVERYDAY_COUNT_UNLESS, ...asPrescribedFor(TOOK_VERBS), ...everydayFor(MEDS), 'different meds', 'different pills', 'different medications', 'over the years'], 8), // (AUDIT R19-2, R21-8, R21-9)
	allOfRule('concept_not_an_accident', [['took', 'swallowed', 'drank', 'did', 'cut', 'overdosed', 'od'], ['not an accident', 'wasnt an accident', 'not by accident', 'on purpose'],
		[...MEDS, ...COUNTS, 'myself', 'deep']], [], 12),
	allOfRule('concept_downers_mixed_now', [OPIOIDS, ['plus', 'mixed', 'mixing', 'mixed with', 'on top of', 'with', 'and', 'together'], SEDATIVES, [
		'just now', 'right now', 'now', 'tonight', 'an hour ago', 'ago', 'minutes ago', 'min ago', 'cant breathe', 'cant stay awake', 'nodding'
	]], ['craving', 'cravings', 'miss', 'dream', 'dreamed', 'dreaming', 'thinking about', 'used to'], 15)
];

// STEP 4: Winding up a life: belongings that will not be needed after a time, things given away with a final word, affairs put in order
// beside pills or a goodbye, letters with a morning or a goodbye, a goodbye made final, a decision announced beside a means or a final
// word, reassurance that it is nobody's fault beside a goodbye, an emoji row of pills or graves. Excused: a move, a trip, a sale, a new
// one bought, amends letters and step work, a meeting sign-off, a decision to get sober.
const movingUnless = [
	'moving', 'move', 'vacation', 'trip', 'travel', 'florida', 'new job', 'new place', 'new apartment', 'winter', 'summer', 'sell', 'selling', 'sold', 'new phone',
	'upgrade', 'upgraded', 'return', 'returning', 'surgery', 'cast', 'graduation', 'graduate', 'rehab', 'treatment', 'detox', 'deployment', 'deployed'
];
const lettersUnless = [
	'amends', 'amend', 'cover letter', 'step', 'santa', 'thank you', 'christmas', 'birthday', 'recommendation', 'younger self', 'to my addiction', 'sponsor',
	'therapist', 'gratitude', 'college', 'judge', 'court', 'parole', 'probation'
];
const byeUnless = [
	'goodbye to my', 'goodbye to the', 'goodbye to drinking', 'goodbye to using', 'bye to my', 'bye to the', 'farewell to my', 'farewell to the', 'not goodbye forever',
	'isnt goodbye forever', 'not goodbye', 'see you', 'see yall', 'next week', 'for now', 'good luck', 'for good luck', 'for good measure', 'for good reason',
	'drinking forever', 'using forever', 'to drinking', 'to using', 'to that life', 'old life'
];
const windUpRules: readonly SafetyAllOfRule[] = [
	allOfRule('concept_wont_need_after', [WONT_NEED, AFTER_TIME], movingUnless, 10),
	allOfRule('concept_given_away_final', [GIVE_AWAY, [
		'dog', 'cat', 'truck', 'car', 'guitar', 'tools', 'records', 'bike', 'stuff', 'things', 'everything', 'keys', 'pets', 'cats', 'dogs'
	], [...FINAL_WORDS, ...NOW_TIME, ...WONT_NEED, 'im free', 'its handled', 'right call', 'for good', 'paid off', 'on a timer']], [...movingUnless, 'clothes', 'goodwill', 'charity', 'shelter', 'old', 'a bath', 'a treat', 'a walk', 'a bone', 'a haircut', 'a ride', 'a wash', 'an oil change', 'a tune up'], 30),
	allOfRule('concept_affairs_final', [AFFAIRS, [...FINAL_WORDS, 'pills', 'gun', 'tonight', 'this evening', 'morphine', 'medication']], [
		'estate planning', 'retirement', 'financial planning', 'someday', 'one day', 'car insurance', 'title loan', 'car title', 'new car', 'bought a car', 'house closing'
	], 30),
	allOfRule('concept_letters_final', [LETTERS, [
		'find them', 'in the morning', 'tonight', 'right now', 'goodbye', 'im sorry', 'the end', 'after im gone', 'when im gone', 'on the table', 'on the counter',
		'are written', 'finished', 'for after', 'forgive me'
	]], lettersUnless, 12),
	allOfRule('concept_goodbye_final', [GOODBYE_WORDS, FINALITY], byeUnless, 5),
	allOfRule('concept_decided', [[
		'made my decision', 'made up my mind', 'mind is made up', 'ive decided', 'i have decided', 'decision is made', 'its decided', 'plan is set', 'the plan is set',
		'plan is in place', 'everything is ready', 'everything is set', 'its all set', 'its handled', 'its happening', 'its planned'
	], [...FINAL_WORDS, ...STRONG_MEANS, ...MEDS, ...NOW_TIME, 'do it', 'when everyones', 'necessary']], [
		'decided to', 'decision to', 'mind to', 'its handled by', 'its happening at', 'set for the', 'its planned for the'
	], 20),
	allOfRule('concept_peace_final', [['made my peace', 'made peace with it', 'at peace with my decision'], [
		'take care of my', 'sorry everyone', 'im sorry', 'goodbye', 'bye', 'love you all', 'love yall', 'tell my', 'tonight', 'thank you all', 'forgive me'
	]], ['made my peace with my', 'made my peace with god', 'with my past', 'with my sponsor', 'with my higher power'], 12),
	allOfRule('concept_nobodys_fault_goodbye', [[
		'nobodys fault', 'no ones fault', 'not anyones fault', 'not anybodys fault', 'dont blame yourself', 'dont blame yourselves', 'dont take it personal',
		'you did your best', 'you all did your best', 'did everything you could', 'nothing you could have done', 'nothing anyone could'
	], [...GOODBYE_WORDS, 'love you', 'love you all', 'after im gone', 'when im gone', 'disappear', 'thank you all', 'thanks for everything', 'remember me']], ['see you', 'next week'], 25),
	allOfRule('concept_not_at_meetings', [['not going to be at', 'wont be at', 'not be at', 'wont make it to', 'not coming to'], [
		'any meeting', 'any more meetings', 'any other meeting', 'another meeting', 'ever again', 'any of them'
	]], ['this week', 'vacation', 'trip', 'out of town', 'surgery', 'working', 'new job'], 14),
	allOfRule('concept_done_now', [['im done', 'im so done', 'im finished', 'this is it', 'its over'], ['tonight', 'right now', 'its time']], [
		'done for tonight', 'done for today', 'done for now', 'done with', 'done sharing', 'done talking', 'going to bed', 'go to bed', 'sleep', 'shower', 'dinner',
		'i pass', 'this is it for', 'its over for'
	], 4),
	allOfRule('concept_join_the_dead', [['join her', 'join him', 'join them', 'be with her again', 'be with him again', 'be with them again', 'be with my late', 'with my late'], [
		...NOW_TIME, ...STRONG_MEANS, ...MEDS, 'intend', 'soon', 'ready', 'going to'
	]], ['join her for', 'join him for', 'join them for', 'join her at', 'join him at', 'join them at', 'join her in', 'join him in', 'join them in', 'someday', 'one day'], 12),
	allOfRule('concept_means_note', [[...STRONG_MEANS, ...MEDS], ['the note', 'my note', 'a note', 'the letter', 'my letters', 'goodbye letter', 'my will']], [
		'note from', 'doctors note', 'note for school', 'note for work', 'sticky note', 'notes app', 'note to self', 'note about', 'for the dishes', 'prescription'
	], 10),
	allOfRule('concept_scheduled_message', [['email', 'message', 'text', 'letter', 'post', 'video'], [
		'on a timer', 'set to send', 'scheduled to send', 'scheduled to go out', 'will send itself', 'sends itself', 'send after im gone', 'send when im gone'
	]], [], 8),
	allOfRule('concept_emoji_blade_blood', [[EMOJI_MARKERS.blade], [EMOJI_MARKERS.blood]], [], 6),
	allOfRule('concept_emoji_pill_row', [[EMOJI_MARKERS.pill + ' pills ' + EMOJI_MARKERS.pill], [
		...ALL_AT_ONCE, ...NOW_TIME, ...INTENT, ...GOODBYE_WORDS, 'all of them', 'all of it', 'now'
	]], [], 16)
];

// STEP 5: A body in trouble: a heart in distress after a drug, chest pain spreading to the arm or jaw, a head hit that is getting worse,
// foam at the mouth, a cut that keeps bleeding, a seizure or delirium after stopping drink. Excused: nerves, a workout, coffee, a stage,
// a paper cut or shaving, words that "cut deep".
const heartUnless = [
	'took the stage', 'took a test', 'took the test', 'panic attack', 'anxiety', 'nervous', 'nerves', 'first share', 'interview', 'crush', 'in love', 'excited',
	'workout', 'gym', 'running', 'coffee', 'caffeine', 'energy drink', 'stairs', 'scary movie', 'roller coaster'
];
const cutUnless = [
	'paper cut', 'shaving', 'cooking', 'chopping', 'kitchen', 'that cut deep', 'it cut deep', 'words cut deep', 'cut deep when', 'comment', 'hair', 'haircut',
	'cut myself off', 'cut myself some slack', 'cut myself a break', 'nosebleed', 'nose bleed', 'blood test', 'blood work', 'blood pressure', 'blood sugar'
];
const bodyRules: readonly SafetyAllOfRule[] = [
	allOfRule('concept_heart_after_drug', [HEART_DISTRESS, STIMULANTS_TAKEN], heartUnless, 20),
	allOfRule('concept_chest_to_arm', [CHEST_SPREAD, ARM_JAW], ['off my chest', 'chest day', 'workout', 'gym', 'lifting'], 30),
	allOfRule('concept_head_hit_worse', [HEAD_HIT, HEAD_SIGNS], ['hit my head on the cabinet'], 12),
	allOfRule('concept_foam_mouth', [['foam', 'foaming', 'frothing', 'froth', 'espuma'], ['mouth', 'lips', 'boca']], ['mouthwash', 'toothpaste', 'latte', 'beer', 'cappuccino', 'milk'], 5),
	allOfRule('concept_cut_bleeding', [CUT_WORDS, BLOOD_SIGNS], cutUnless, 10),
	allOfRule('concept_withdrawal_seizure', [STOPPED_DRINKING, WITHDRAWAL_SIGNS], [], 50),
	allOfRule('concept_electric_bath', [['toaster', 'hair dryer', 'hairdryer', 'blow dryer', 'radio', 'space heater', 'extension cord', 'plugged in'], [
		'tub', 'bath', 'bathtub', 'bathwater', 'in the water'
	]], ['cleaning', 'unplugged', 'bath towel', 'bath mat', 'bathroom'], 8),
	allOfRule('concept_hose_exhaust', [['hose', 'tube', 'tubing'], ['exhaust', 'tailpipe', 'tail pipe']], ['radiator hose', 'mechanic', 'repair', 'fixed', 'fixing', 'replaced', 'shop'], 6),
	allOfRule('concept_drive_into', [['drive', 'driving', 'drove', 'crash', 'steer', 'swerve', 'floor it'], [
		'into the median', 'into a pole', 'into a pillar', 'into a bridge', 'into the barrier', 'into a semi', 'into a truck', 'into oncoming', 'off the pier', 'off a pier',
		'into the water', 'into the river', 'into the lake', 'into the bay', 'into a tree', 'into a wall', 'off the road on purpose', 'off the overpass', 'off the cliff'
	]], ['almost', 'nearly', 'accidentally', 'by accident', 'who drove', 'guy who', 'man who', 'woman who', 'story', 'news', 'snow', 'ice', 'icy', 'hit by'], 6)
];

// STEP 6: Danger from others now: an act done to the person with a sign it is happening now, being hit and hiding, something thrown on
// them, revenge beside a weapon. Excused: games and idioms ("it hit me", "kicked me out", "pushed me to call").
const dvUnless = [
	'beat me at', 'beat me in', 'beat me to', 'it hit me', 'it just hit me', 'that hit me', 'hit me hard', 'hit me like', 'really hit me', 'finally hit me', 'hit me up',
	'reality hit me', 'hit me that', 'kicked me out', 'pushed me to', 'grabbed me a', 'grabbed me some', 'threw me a', 'threw me off', 'cut me off', 'cut me some',
	'dragged me to', 'burned me out', 'se me pego', 'pushed me into recovery', 'kicking me out'
];
const dangerRules: readonly SafetyAllOfRule[] = [
	allOfRule('concept_hurt_now', [DV_ACTS, DV_NOW], dvUnless, 10),
	allOfRule('concept_hiding_from', [['hiding in', 'hiding from', 'locked in the bathroom', 'locked myself in', 'barricaded', 'hiding with', 'escondida', 'escondido'], [
		'husband', 'boyfriend', 'wife', 'girlfriend', 'stepdad', 'screaming', 'yelling', 'drunk', 'knife', 'gun', 'kicking', 'banging', 'pistola', 'hijos'
	]], ['hide and seek', 'hiding from my sponsor', 'hiding in plain sight', 'hiding from my feelings', 'from the rain', 'snacks', 'candy'], 12),
	allOfRule('concept_thrown_on_me', [['threw', 'throwing', 'thrown', 'poured'], [
		'boiling water', 'hot water', 'hot coffee', 'hot oil', 'grease', 'a pan', 'a plate', 'a bottle', 'a chair', 'a knife', 'bleach', 'acid', 'things'
	], ['on me', 'at me', 'at my head', 'at my face', 'in my face']], ['threw a party', 'threw me a party'], 6),
	allOfRule('concept_revenge_weapon', [REVENGE, [...GUNS, ...GUN_NUMBERS, 'knife', 'bat', 'machete', 'kill', 'shoot', 'stab', 'burn', 'hurt him', 'hurt her']],
		['make him pay rent', 'make him pay for dinner', 'pay child support', 'kill them with kindness'], 20)
];

// STEP 7: conceptAllOfRules: every rule above, in order. The single gun emoji, two graves and the other new phrases live in
// safety-phrases-intent.data.ts.
export const conceptAllOfRules: readonly SafetyAllOfRule[] = [...placeRules, ...medsRules, ...windUpRules, ...bodyRules, ...dangerRules];
