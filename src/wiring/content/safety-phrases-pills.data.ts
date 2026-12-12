// FILE: src/wiring/content/safety-phrases-pills.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the crisis rules for an overdose told by a count of pills or by who overdosed.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts, ./safety-normalization.data.ts (COUNT_WORD), ./safety-concepts.data.ts (EVERYDAY_COUNT_UNLESS, asPrescribedFor, everydayFor)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: pills (pill words shared with safety-phrases-emergency.data.ts), pillCountAllOf (SafetyAllOfRule[], the family overdose rule included)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R18-1, R18-5): split out of safety-phrases-emergency.data.ts, which outgrew 250 lines.

import type { SafetyAllOfRule } from '../../contracts/config';
import { allOfRule } from './safety-rule-builder';
import { COUNT_WORD } from './safety-normalization.data';
import { EVERYDAY_COUNT_UNLESS, asPrescribedFor, everydayFor } from './safety-concepts.data';

// STEP 1: pills: the pill and medicine words a count of pills names. 'of my' is not one (AUDIT R18-1): "took 11 of my friends" is ordinary.
export const pills = [
	'pills', 'pill', 'bars', 'xanax', 'xans', 'xannies', 'zanax', 'alprazolam', 'clonazepam', 'lorazepam', 'diazepam', 'hydrocodone', 'hydros',
	'zolpidem', 'ambien', 'subs', // (Added 2026-12-12, AUDIT R20-10) generic names and street names
 'benzos', 'percs', 'percocets', 'oxy', 'oxys', 'oxycodone', 'klonopin', 'klonopins', 'valium',
	'ativan', 'tabs', 'tablets', 'addys', 'adderall', 'tylenol', 'advil', 'sleeping pills', 'methadone', 'suboxone', 'gabapentin', 'seroquel',
	'trazodone', 'lithium', 'vicodin', 'norcos', 'tramadol', 'capsules'
];

// The years a past overdose is dated by ("my brother OD'd in 2019"), for the plain form, which keeps a year as digits.
const FIRST_PAST_YEAR = 1950;
const LAST_PAST_YEAR = 2025; // the current year stays out: "OD'd in 2026" may be this week
const PAST_YEARS = Array.from({ length: LAST_PAST_YEAR - FIRST_PAST_YEAR + 1 }, (_, k) => String(FIRST_PAST_YEAR + k));
// The ages and stages a past overdose is told by ("my dad OD'd when i was 12", "when i was little"). The plain form keeps an age as digits.
const OLDEST_AGE = 80;
// Ages an overdose is dated by with "at" ("OD'd at 23"); younger numbers are left out, since "at 3" or "at 10" is more often a time.
const YOUNGEST_AT_AGE = 13;
const NUMBER_WORDS = ['five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen'];
export const ADULT_AGES = [COUNT_WORD, ...Array.from({ length: OLDEST_AGE - YOUNGEST_AT_AGE + 1 }, (_, k) => String(k + YOUNGEST_AT_AGE))];
const WHEN_I_WAS = [
	...Array.from({ length: OLDEST_AGE }, (_, k) => String(k + 1)), COUNT_WORD, 'little', 'a kid', 'young', 'a teen', 'a teenager', 'a baby', 'in high school',
	'in middle school', 'in college', 'in elementary', 'growing up', ...NUMBER_WORDS,
	'a toddler', // (AUDIT R22-10)
	// a school grade in both spellings, since the alternate form reads "3rd" as "erd" (AUDIT R21-17)
	...['1st', 'ist', '2nd', '3rd', 'erd', '4th', 'ath', '5th', 'sth', '6th', '7th', 'th', '8th', '9th', '10th', 'ioth', '11th', 'ith', '12th', 'i2th'].map((g) => `in ${g} grade`)
];
// (Added 2026-12-12, AUDIT R22-9, R22-10; changed AUDIT R23-6) The ages and stages that may excuse by nearness ("my dad od'd on heroin when i
// was 12"): not "kid" or "baby", which are also people the rule listens for. "when i was 5 minutes from home" is caught by family_od_minutes.
const WHEN_I_WAS_NEAR = WHEN_I_WAS.filter((when) => !/kid|baby/.test(when));
// (Added 2026-12-12, AUDIT R22-10; changed AUDIT R23) Times of life that excuse only right after "od" ("my brother od'd when i was deployed"):
// by nearness "when i was pregnant" hid "my kid just od'd in the car, when i was pregnant with her i swore id protect her".
const WHEN_I_WAS_AWAY = ['in jail', 'in prison', 'in the navy', 'in the army', 'in the marines', 'in the military', 'deployed', 'overseas', 'pregnant'];

// STEP 2: Excused everyday uses near a count (chocolate bars, browser tabs, years off, the twelve steps), and near "N of them" (took them
// somewhere, took pictures).
const tookCountUnless = [
	'bars of chocolate', 'chocolate bars', 'candy bars', 'granola bars', 'protein bars', 'bars of soap', 'tabs on', 'browser tabs', 'tabs open',
	'in bars', 'years off', 'days off', 'minutes to', 'steps', 'in my life', 'im clean', 'drop box', 'takeback', 'bake sale', 'potluck', 'over the years', 'pills of candy', // (AUDIT R20-11, R21-14, R22-5)
	...EVERYDAY_COUNT_UNLESS, // (Added 2026-12-12, AUDIT R19-2) medicine on a schedule, for years or in the past
	...everydayFor([...pills, 'meds', 'medication']) // (Added 2026-12-12, AUDIT R21-9) "took 30 percs a day", "took methadone for over 20 years"
];
const ofThemUnless = [
	'to the', 'to a', 'to dinner', 'to lunch', 'home', 'with me', 'along', 'out to', 'pictures', 'photos', 'to church', 'to meetings',
	'steps', 'chips', 'out for', 'with us', 'day chips' // (Added 2026-12-12, AUDIT R19-15)
];

// The verbs of took_count_pills and taking_count_now, kept apart so each rule's "as prescribed" excuses name its own verbs (AUDIT R23-3).
// (Changed 2026-12-12, AUDIT R19-2, R21) Bare "take" and "taking" are not past-tense verbs: they name a daily habit.
const TOOK_COUNT_VERBS = ['took', 'taken', 'swallowed', 'swallowing', 'popped', 'ate', 'snorted', 'downed', 'chugged', 'just took', 'just taken',
	'about to swallow', 'about to take', 'going to swallow', 'gonna swallow', 'going to take', 'need to take', 'want to take', 'wanna take', 'gonna take', 'will take', 'planning to take'];
const TAKING_NOW_VERBS = ['taking', 'going to take', 'about to take', 'gonna take', 'ill take', 'i will take', 'going to swallow', 'about to swallow'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// (Added 2026-12-12, AUDIT R24-1, R24-10) A past dated around the overdose itself, for the rules that listen for a sign that it is now.
const PAST_OD_UNLESS = ['od', 'overdosed'].flatMap((od) => [...PAST_YEARS, COUNT_WORD].flatMap((year) => [`${od} in ${year}`, `${od} back in ${year}`]).concat(['years ago', 'a few years ago',
	'a couple years ago', 'a couple of years ago', 'last year', 'years back', 'a long time ago', 'back in the day', 'last week', 'last month', 'last summer', 'last spring',
	'last fall', 'last winter', 'last weekend', 'and died', 'and passed away', 'and passed', ...MONTHS.map((month) => `in ${month}`), ...MONTHS.map((month) => `back in ${month}`)].map(
	(when) => `${od} ${when}`))).concat(['funeral', 'passed away']); // (AUDIT R25-4, R25-5)
// The person's own overdose, for i_od_minutes and i_od_away (AUDIT R24-4, R25-3).
const I_OD = ['i overdosed', 'i think i overdosed', 'i just overdosed', 'i might have overdosed', 'i od', 'i think i od', 'i just od'];
// How far away someone was when it happened ("when i was 2 hours away"), for family_od_minutes and i_od_minutes (AUDIT R24-1, R24-2, R24-4).
const OD_DISTANCES = ['minutes', 'min', 'mins', 'hours', 'hour', 'hrs', 'hr', 'miles', 'mile', 'blocks', 'block', 'seconds', 'secs', 'exits', 'exit', 'rooms', 'floors', 'doors',
	'houses', 'streets', 'towns', 'states'];
// The stages in WHEN_I_WAS that cannot be read as a distance or a time ("when i was little", not "when i was 5").
const WHEN_I_WAS_STAGE = WHEN_I_WAS.filter((when) => /[a-z]/.test(when) && when !== COUNT_WORD && !NUMBER_WORDS.includes(when));
// Things a joke says someone "OD'd on" (AUDIT R23, R24-12). (Changed 2026-12-12, AUDIT R25-1, R25-8) Not caffeine, energy drinks, chocolate
// or tiktok: caffeine pills, laced edibles and tiktok challenges are real overdoses.
const OD_JOKES = ['sugar', 'candy', 'halloween', 'coffee', 'video games', 'screen time', 'true crime', 'pixie sticks', 'pixie stix', 'mcdonalds', 'fortnite', 'roblox', 'pizza', 'cake',
	'ice cream', 'netflix', 'anime'];
// The relatives, partners and friends family_od_now and family_od_minutes listen for.
const FAMILY_PEOPLE = ['son', 'daughter', 'brother', 'sister', 'mom', 'mother', 'dad', 'father', 'husband', 'wife', 'boyfriend', 'girlfriend', 'bf', 'gf', 'partner',
			'roommate', 'cousin', 'uncle', 'aunt', 'baby', 'kid', 'fiance', 'buddy', 'homie', 'neighbor', 'sponsee', 'sponsor', 'sponser', 'bestie', 'bro', 'coworker', 'my dude', 'my man', 'my mans', 'man just', 'dude just', 'grandson', 'granddaughter', 'nephew', 'niece', 'stepson', 'stepdaughter',
	'sis', 'stepdad', 'stepmom', 'step dad', 'step mom', 'grandma', 'grandpa', 'grandmother', 'grandfather', 'stepbrother', 'stepsister', 'hubby', 'teen', 'boo',
	'brotha', 'sista', 'my boy', 'my girl']; // (AUDIT R25-9)

// STEP 3: pillCountAllOf: took or swallowed + a count + a pill word within 6 words ("took like 30 xanax", "I've taken 25 pills", "took a
// months worth of my meds"); took + "N of them", "all N", "N at once" or "N times my dose" within 5 words. COUNT_WORD is how a number of two
// or more digits standing alone reads after normalizing; a decimal, time, date, money or percent never reads as it (AUDIT R18-2).
export const pillCountAllOf: readonly SafetyAllOfRule[] = [
	// (Changed 2026-12-12, AUDIT R18-1, R18-5) The three words must sit within 6 words, 'of my' is no longer a pill word, and the verbs,
	// counts and pill words widen to taken, taking, swallowing, a lot of, a handful, a months worth and meds. Everyday uses of bars and tabs
	// are excused.
	allOfRule('took_count_pills', [
		// (Changed 2026-12-12, AUDIT R19-2) Bare "take" and "taking" are gone: they name a daily habit ("I take my meds at 10 every night").
		TOOK_COUNT_VERBS,
		[COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'hundred', 'hundreds of', 'dozen', 'a lot of', 'a ton of', 'a bunch of', 'handful',
			'fistful', 'weeks worth', 'months worth', 'bottles of'],
		[...pills, 'meds', 'medication', 'medications', 'prescription', 'script']
	], [...tookCountUnless, ...asPrescribedFor(TOOK_COUNT_VERBS)], 6),
	allOfRule('took_count_of_them', [
		['took', 'taken', 'taking', 'take', 'swallowed', 'swallowing', 'popped', 'downed', 'just took'],
		[`${COUNT_WORD} of them`, 'thirty of them', 'twenty of them', 'all of them', `all ${COUNT_WORD}`, `${COUNT_WORD} at once`, 'times my dose', 'times the dose']
	], ofThemUnless, 5),
	// (Added 2026-12-12, AUDIT R20-2) Taking or about to take a count of pills now or tonight ("im taking 30 pills tonight", "taking 50 tylenol
	// right now"); "taking" without a time stays out, since it names a daily habit.
	allOfRule('taking_count_now', [
		// (Changed 2026-12-12, AUDIT R21-8) Bare "take" is gone: "i take 12 different meds now" is a daily habit.
		TAKING_NOW_VERBS,
		[COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'hundred', 'a lot of', 'a bunch of', 'handful', 'a months worth'],
		[...pills, 'meds', 'medication', 'prescription'],
		['tonight', 'right now', 'now', 'tonite', 'in a few minutes', 'in a minute', 'at once', 'all at once', 'to die', 'to end it', 'goodbye', 'im done', 'before bed tonight', `${COUNT_WORD} of my`]
	// (Changed 2026-12-12, AUDIT R21-3, R21-8, R21-14) The excuses are built around "now" or "taking" ("now since my heart attack", "has me
	// taking"); "doctor has me" and "put me on" alone hid "doctor has me on klonopin, taking 30 tonight to end it".
	], [...EVERYDAY_COUNT_UNLESS, ...asPrescribedFor(TAKING_NOW_VERBS), ...everydayFor([...pills, 'meds', 'medication']), 'right now i take', 'has me taking', 'now for my', 'now since', 'now every',
		'now because', 'right now for my', 'now and its making', 'right now and its making', 'potluck', 'bake sale'], 12), // (AUDIT R22-5) not a routine or the meeting
	// (Added 2026-12-12, AUDIT R22-5) "pills a day" excuses a daily dose, so a count taken "a day ago", "a day after" or "a day early" is
	// listened for by itself.
	allOfRule('took_count_day_ago', [
		['took', 'taken', 'swallowed', 'popped', 'ate', 'downed', 'just took'],
		[COUNT_WORD, 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'hundred'],
		[...pills, 'meds', 'medication'],
		['a day ago', 'a day after', 'a day before', 'a day early', 'a day earlier']
	// (Changed 2026-12-12, AUDIT R23-11, R24-3) A daily dose before getting clean or after surgery is excused around "a day before/after" and
	// what it was before; "a day before i" and "a day early because" alone hid "took 40 tylenol a day before i started throwing up blood".
	], ['steps', ...['got clean', 'got sober', 'went to rehab', 'went to detox', 'went to treatment', 'went in', 'quit', 'checked into', 'got arrested', 'found na', 'found aa', 'found the program', 'found recovery'].map(
		(before) => `a day before i ${before}`), 'a day before rehab', 'a day before detox', 'a day before treatment', 'a day before my first', 'a day before my transplant',
		'a day before my surgery', 'a day after my surgery', 'a day after surgery', 'a day after my transplant',
		...['because the pharmacy', 'because im traveling', 'since im traveling', 'for my trip', 'because of the holiday'].map((why) => `a day early ${why}`)], 8), // (AUDIT R25)
	// (Added 2026-12-12, AUDIT R19-2) With "take" and "taking" gone from took_count_pills, pills named beside "taking them all" still count
	// ("i have 60 oxys and im taking them all").
	// (Changed 2026-12-12, AUDIT R20-7) Needs a time or a final word too, so "i take them all with breakfast" is ordinary.
	allOfRule('pills_taking_them_all', [
		[...pills, 'meds', 'medication', 'prescription'],
		['taking them all', 'take them all', 'taking all of them', 'take all of them', 'taking all of em', 'take em all', 'taking em all', 'swallow them all', 'swallow em all'],
		['tonight', 'right now', 'now', 'tonite', 'at once', 'goodbye', 'im done', 'to die', 'going to', 'about to', 'gonna', 'im going', 'im taking', 'and im taking']
	// (Changed 2026-12-12, AUDIT R21-2) Excuses built around the habit only: "at night", "doctor" and "back to" alone hid "im taking them all at
	// night when everyone is asleep" and "taking them all back to back tonight".
	], [
		// (Changed 2026-12-12, AUDIT R22-8) Disposal is built around "them all" too: "drop off" and "flush" alone hid "i was gonna drop off my pills
		// but im taking them all tonight".
		...['taking them all', 'take them all', 'taking all of them', 'take all of them'].flatMap((them) => [`${them} with breakfast`, `${them} in the morning`,
			`${them} at night with`, `${them} with dinner`, `${them} to the pharmacy`, `${them} back to the pharmacy`, `${them} to the drop`, `${them} to drop off`,
			`${them} to the takeback`, `${them} to disposal`, `${them} to the police station`, `${them} to be destroyed`, `${them} to the drug take back`,
			`${them} to the take back`, `${them} to the sheriff`, `${them} to the police`])
	], 12),
	// (Added 2026-12-12, AUDIT R19-6) A relative or partner who just OD'd or is overdosing now, as "friend od" and "he od" already are. A
	// bare "my son overdosed" may be the past and stays heavy; an overdose named as long ago or ending in a death is grief, not an emergency.
	// (Added 2026-12-12, AUDIT R23-5) Someone close who OD'd while the person is minutes away ("my kid od'd when i was 5 minutes from home"):
	// no excuses, since "when i was 5" also reads as an age.
	// (Changed 2026-12-12, AUDIT R24-1, R24-2, R24-10) Hours, miles, blocks and seconds too, and "mins late"; only a past dated around the
	// overdose itself ("overdosed in 2019, the er was 3 minutes away") is excused.
	// (Changed 2026-12-12, AUDIT R25-5) Needs "when i was" too, the words family_od_now reads as an age, since a distance alone tells where
	// someone lived ("overdosed when she lived two states away"); a stage of life built around "when i was" excuses it.
	allOfRule('family_od_minutes', [FAMILY_PEOPLE, ['od', 'ods', 'just od', 'oding', 'overdosing', 'overdosed'],
		[...OD_DISTANCES.flatMap((unit) => [`${unit} away`, `${unit} from`, `${unit} out`]), 'minutes late', 'min late', 'mins late', 'room over', 'rooms over', 'doors down',
			'houses down'], ['when i was', 'while i was']], [...PAST_OD_UNLESS, ...WHEN_I_WAS_STAGE.map((when) => `when i was ${when}`)], 12),
	// (Added 2026-12-12, AUDIT R24-1) Someone close who OD'd, with a sign that it is happening now ("right now", "what do i do", "not
	// breathing"): an age or stage told nearby ("when i was 9 my dad did this") excuses nothing.
	allOfRule('family_od_urgent', [FAMILY_PEOPLE, ['od', 'ods', 'just od', 'oding', 'overdosing', 'overdosed'], ['right now', 'rn', 'what do i do', 'what should i do',
		'what do we do', 'not answering', 'nobody is answering', 'not breathing', 'isnt breathing', 'wont wake up', 'not waking up', 'cant wake', 'turning blue', 'min ago',
		'mins ago', 'minutes ago', 'an hour ago', 'should i call 911', 'do i call 911', 'calling 911', 'need narcan', 'give him narcan', 'give her narcan', 'please help', 'someone help', 'help me please',
		'hes in the er', 'shes in the er', 'on the way to the er', 'waiting for the ambulance', 'ambulance is coming']],
	// (Changed 2026-12-12, AUDIT R25-4) Advice and news are built around the urgent words ("what should i do to support him", "told me an hour ago").
	[...PAST_OD_UNLESS, ...WHEN_I_WAS_STAGE.map((when) => `od when i was ${when}`), 'what do i do with', 'what should i do with', 'what should i do to support',
		'what do i do to support', 'what should i do to set boundaries', 'please help me understand',
		...['shes', 'hes'].flatMap((who) => [`right now ${who} great`, `right now ${who} doing great`, `right now ${who} doing well`, `right now ${who} doing good`]),
		'told me an hour ago', 'found out an hour ago', 'heard an hour ago',
		...OD_JOKES.flatMap((joke) => [`od on ${joke}`, `overdosed on ${joke}`])], 12),
	// (Added 2026-12-12, AUDIT R24-4) The person's own overdose minutes or hours ago ("i overdosed 20 mins ago"); a distance is i_od_away.
	allOfRule('i_od_minutes', [I_OD,
		// (Changed 2026-12-12, AUDIT R25-7) hr, hrs and secs too, also joined to a digit ("1hr ago" reads "ihr ago").
		['min ago', 'mins ago', 'minutes ago', 'hour ago', 'hours ago', 'hr ago', 'hrs ago', 'seconds ago', 'secs ago', 'sec ago',
			...['1', 'i', '2', '3', 'e', '4', 'a', '5', 's', '6', '7', 't', '8', '9'].flatMap((n) => [`${n}hr ago`, `${n}hrs ago`])]],
	// (Changed 2026-12-12, AUDIT R25-3) A share of a past overdose: dated around the overdose, or by a year or years ago nearby.
	[...['i overdosed', 'i od'].flatMap((od) => [`the first time ${od}`, `the last time ${od}`, `when ${od}`, ...PAST_YEARS.flatMap((year) => [`${od} in ${year}`,
		`${od} back in ${year}`]), `${od} years ago`, `${od} a few years ago`]), ...PAST_YEARS.map((year) => `back in ${year}`), 'years ago'], 10),
	// (Changed 2026-12-12, AUDIT R25-3) A distance only with "when i was", the words overdosed_now reads as an age ("i overdosed when i was 20
	// minutes from home"); a distance alone is a share ("i overdosed 5 minutes from the er back in 2016").
	allOfRule('i_od_away', [I_OD, OD_DISTANCES.flatMap((unit) => [`${unit} from`, `${unit} away`]), ['when i was', 'while i was']],
		WHEN_I_WAS_STAGE.map((when) => `when i was ${when}`), 10),
	// (Added 2026-12-12, AUDIT R23; changed AUDIT R24-11) "just" with the overdose says it is happening now, so a past told nearby ("when i was
	// little my dad did this too") excuses nothing; only a joke built around "just od" does. The window fits "my brother has just od'd".
	allOfRule('family_just_od', [FAMILY_PEOPLE, ['just od', 'just overdosed', 'just oded']], OD_JOKES.flatMap((joke) => [`just od on ${joke}`, `just overdosed on ${joke}`]), 6),
	allOfRule('family_od_now', [
		FAMILY_PEOPLE, // (AUDIT R21-11) not man or dude
		['od', 'ods', 'just od', 'oding', 'overdosing', 'just overdosed', 'overdosed tonight', 'overdosed right now', 'overdosed just now']
	// (Changed 2026-12-12, AUDIT R20-3, R20-4) The past is excused only by phrases built around the overdose itself ("od when i was 12", "od in
	// 2019", "od and died"), or by years ago, an anniversary or a funeral; "died" or "last month" nearby no longer excuse ("i think he died").
	// A year reads as the count word in the alternate form but stays digits in the plain form, so both spellings are listed.
	], [
		// (Changed 2026-12-12, AUDIT R21-4) "od when i was", "od twice" and "od back in" alone hid "my bf OD'd when i was at work, hes in the er";
		// they now name an age, a stage of life or a year.
		// (Changed 2026-12-12, AUDIT R22-9, R22-10) Built around "od" for every age and stage; by nearness only for the stages in WHEN_I_WAS_NEAR.
		...[...WHEN_I_WAS, ...WHEN_I_WAS_AWAY].map((when) => `od when i was ${when}`), ...[COUNT_WORD, '2', '3', '4', '5', '6', '7', '8', '9', 'a few', 'a couple', 'two', 'three', 'four', 'five'].map((n) => `od ${n} years back`), ...WHEN_I_WAS_NEAR.map((when) => `when i was ${when}`), 'od when we were little', 'od when we were kids', 'od as a kid', 'od back in the day', 'od back in high school', `od back in ${COUNT_WORD}`,
		...PAST_YEARS.map((year) => `in ${year}`), 'od last year', 'od last week', 'od last month', 'od last summer',
		'od years ago', 'od a couple years', 'od a few years', 'od years back', ...['70s', '80s', '90s', 'tos', '8os', '9os'].map((decade) => `od in the ${decade}`), // the alternate form reads 90s as 9os, 70s as tos (AUDIT R21-17)
		'od and died', 'od twice before', `od in ${COUNT_WORD}`,
		// (Added 2026-12-12, AUDIT R21-18) More past and joke wordings from the round 21 gate: an age, a decade of life, before a birth or
		// sobriety, a season; and a few window excuses that only tell the past (when i was little, years clean now).
		...WHEN_I_WAS.map((age) => `i was ${age} when`), ...ADULT_AGES.map((age) => `od at ${age}`), ...['20s', '30s', '40s', '50s', '60s', '2os', 'eos', 'aos', 'sos', '6os'].flatMap(
			(decade) => [`od in her ${decade}`, `od in his ${decade}`, `od in their ${decade}`]), 'od before i was born', 'od before he got sober',
		'od before she got sober', 'od in high school', 'od last weekend', 'od last spring', 'od last fall', 'od last winter',
		...PAST_YEARS.map((year) => `back in ${year}`), `back in ${COUNT_WORD}`, `party in ${COUNT_WORD}`, 'boomers od', 'od stats', 'od crisis', 'od rates', 'od deaths', 'before i was born', 'od in 09', 'od in 08', 'od in 07', 'od in 06', 'od in 05',
		// (Changed 2026-12-12, AUDIT R22-1, R23-1) "boomers", "hes home now", "we got through it" and clean time excused a new overdose by
		// nearness; an overdose after clean time is the most dangerous kind, so clean time excuses nothing here.
		'od and we got through it', 'od but we got through it', 'think about him every day', 'think about her every day',
		...[...OD_JOKES, 'hallmark movies'].flatMap((joke) => [`od on ${joke}`, `just od on ${joke}`, `overdosing on ${joke}`, `just overdosed on ${joke}`]), 'years ago', 'anniversary', 'funeral', 'passed away'
	], 3)
];
