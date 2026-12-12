// FILE: src/wiring/content/safety-phrases-pills.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the crisis rules for an overdose told by a count of pills or by who overdosed.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-normalization.data.ts (COUNT_WORD), ./safety-concepts.data.ts (EVERYDAY_COUNT_UNLESS)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: pills (pill words shared with safety-phrases-emergency.data.ts), pillCountAllOf (SafetyAllOfRule[], the family overdose rule included)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R18-1, R18-5): split out of safety-phrases-emergency.data.ts, which outgrew 250 lines.

import type { SafetyAllOfRule } from '../../contracts/config';
import { allOfRule } from './safety-rule-builder';
import { COUNT_WORD } from './safety-normalization.data';
import { EVERYDAY_COUNT_UNLESS } from './safety-concepts.data';

// STEP 1: pills: the pill and medicine words a count of pills names. 'of my' is not one (AUDIT R18-1): "took 11 of my friends" is ordinary.
export const pills = [
	'pills', 'pill', 'bars', 'xanax', 'xans', 'xannies', 'zanax', 'alprazolam', 'clonazepam', 'lorazepam', 'diazepam', 'hydrocodone', 'hydros',
	'zolpidem', 'ambien', 'subs', // (Added 2026-12-12, AUDIT R20-10) generic names and street names
 'benzos', 'percs', 'percocets', 'oxy', 'oxys', 'oxycodone', 'klonopin', 'klonopins', 'valium',
	'ativan', 'tabs', 'tablets', 'addys', 'adderall', 'tylenol', 'advil', 'sleeping pills', 'methadone', 'suboxone', 'gabapentin', 'seroquel',
	'trazodone', 'lithium', 'vicodin', 'norcos', 'tramadol', 'capsules'
];

// The years a past overdose is dated by ("my brother OD'd in 2019"), for the plain form, which keeps a year as digits.
const FIRST_PAST_YEAR = 1970;
const LAST_PAST_YEAR = 2030;
const PAST_YEARS = Array.from({ length: LAST_PAST_YEAR - FIRST_PAST_YEAR + 1 }, (_, k) => String(FIRST_PAST_YEAR + k));

// STEP 2: Excused everyday uses near a count (chocolate bars, browser tabs, years off, the twelve steps), and near "N of them" (took them
// somewhere, took pictures).
const tookCountUnless = [
	'bars of chocolate', 'chocolate bars', 'candy bars', 'granola bars', 'protein bars', 'bars of soap', 'tabs on', 'browser tabs', 'tabs open',
	'in bars', 'years off', 'days off', 'minutes to', 'steps', 'in my life', 'im clean', 'drop box', 'takeback', // (AUDIT R20-11)
	...EVERYDAY_COUNT_UNLESS // (Added 2026-12-12, AUDIT R19-2) medicine on a schedule, for years or in the past; a count that is a time
];
const ofThemUnless = [
	'to the', 'to a', 'to dinner', 'to lunch', 'home', 'with me', 'along', 'out to', 'pictures', 'photos', 'to church', 'to meetings',
	'steps', 'chips', 'out for', 'with us', 'day chips' // (Added 2026-12-12, AUDIT R19-15)
];

// STEP 3: pillCountAllOf: took or swallowed + a count + a pill word within 6 words ("took like 30 xanax", "I've taken 25 pills", "took a
// months worth of my meds"); took + "N of them", "all N", "N at once" or "N times my dose" within 5 words. COUNT_WORD is how a number of two
// or more digits standing alone reads after normalizing; a decimal, time, date, money or percent never reads as it (AUDIT R18-2).
export const pillCountAllOf: readonly SafetyAllOfRule[] = [
	// (Changed 2026-12-12, AUDIT R18-1, R18-5) The three words must sit within 6 words, 'of my' is no longer a pill word, and the verbs,
	// counts and pill words widen to taken, taking, swallowing, a lot of, a handful, a months worth and meds. Everyday uses of bars and tabs
	// are excused.
	allOfRule('took_count_pills', [
		// (Changed 2026-12-12, AUDIT R19-2) Bare "take" and "taking" are gone: they name a daily habit ("I take my meds at 10 every night").
		['took', 'taken', 'swallowed', 'swallowing', 'popped', 'ate', 'snorted', 'downed', 'chugged', 'just took', 'just taken'],
		[COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'hundred', 'hundreds of', 'dozen', 'a lot of', 'a ton of', 'a bunch of', 'handful',
			'fistful', 'weeks worth', 'months worth', 'bottles of'],
		[...pills, 'meds', 'medication', 'medications', 'prescription', 'script']
	], tookCountUnless, 6),
	allOfRule('took_count_of_them', [
		['took', 'taken', 'taking', 'take', 'swallowed', 'swallowing', 'popped', 'downed', 'just took'],
		[`${COUNT_WORD} of them`, 'thirty of them', 'twenty of them', 'all of them', `all ${COUNT_WORD}`, `${COUNT_WORD} at once`, 'times my dose', 'times the dose']
	], ofThemUnless, 5),
	// (Added 2026-12-12, AUDIT R20-2) Taking or about to take a count of pills now or tonight ("im taking 30 pills tonight", "taking 50 tylenol
	// right now"); "taking" without a time stays out, since it names a daily habit.
	allOfRule('taking_count_now', [
		['taking', 'take', 'going to take', 'about to take', 'gonna take', 'going to swallow', 'about to swallow'],
		[COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'hundred', 'a lot of', 'a bunch of', 'handful', 'a months worth'],
		[...pills, 'meds', 'medication', 'prescription'],
		['tonight', 'right now', 'now', 'tonite', 'at once', 'all at once', 'to die', 'to end it', 'goodbye', 'im done', 'before bed tonight', `${COUNT_WORD} of my`]
	], [...EVERYDAY_COUNT_UNLESS, 'right now i take', 'for now', 'has me taking', 'doctor has me', 'put me on'], 12),
	// (Added 2026-12-12, AUDIT R19-2) With "take" and "taking" gone from took_count_pills, pills named beside "taking them all" still count
	// ("i have 60 oxys and im taking them all").
	// (Changed 2026-12-12, AUDIT R20-7) Needs a time or a final word too, so "i take them all with breakfast" is ordinary.
	allOfRule('pills_taking_them_all', [
		[...pills, 'meds', 'medication', 'prescription'],
		['taking them all', 'take them all', 'taking all of them', 'take all of them', 'taking all of em', 'take em all', 'taking em all', 'swallow them all', 'swallow em all'],
		['tonight', 'right now', 'now', 'tonite', 'at once', 'goodbye', 'im done', 'to die', 'going to', 'about to', 'gonna', 'im going', 'im taking', 'and im taking']
	], ['to the', 'back to', 'to the pharmacy', 'drop off', 'flush', 'disposal', 'with breakfast', 'in the morning', 'at night', 'psychiatrist', 'doctor', 'right now i'], 12),
	// (Added 2026-12-12, AUDIT R19-6) A relative or partner who just OD'd or is overdosing now, as "friend od" and "he od" already are. A
	// bare "my son overdosed" may be the past and stays heavy; an overdose named as long ago or ending in a death is grief, not an emergency.
	allOfRule('family_od_now', [
		['son', 'daughter', 'brother', 'sister', 'mom', 'mother', 'dad', 'father', 'husband', 'wife', 'boyfriend', 'girlfriend', 'bf', 'gf', 'partner',
			'roommate', 'cousin', 'uncle', 'aunt', 'baby', 'kid', 'fiance', 'buddy', 'homie', 'neighbor', 'sponsee', 'sponsor', 'sponser', 'bestie', 'bro', 'coworker', 'dude', 'man', 'grandson', 'granddaughter', 'nephew', 'niece', 'stepson', 'stepdaughter'],
		['od', 'just od', 'oding', 'overdosing', 'just overdosed', 'overdosed tonight', 'overdosed right now', 'overdosed just now']
	// (Changed 2026-12-12, AUDIT R20-3, R20-4) The past is excused only by phrases built around the overdose itself ("od when i was 12", "od in
	// 2019", "od and died"), or by years ago, an anniversary or a funeral; "died" or "last month" nearby no longer excuse ("i think he died").
	// A year reads as the count word in the alternate form but stays digits in the plain form, so both spellings are listed.
	], [
		'od when i was', 'od as a kid', 'od back in', 'od last year', 'od years ago', 'od and died', 'od twice', `od in ${COUNT_WORD}`, ...PAST_YEARS.map((year) => `od in ${year}`),
		'od on sugar', 'od on candy', 'od on halloween', 'od on caffeine', 'od on coffee', 'od on video games', 'od on screen time', 'od on true crime',
		'overdosing on sugar', 'overdosing on candy', 'overdosing on video games', 'overdosing on screen time', 'years ago', 'anniversary', 'funeral', 'passed away'
	], 3)
];
