// FILE: tests/offline/safety.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the safety classifier catches every configured crisis or heavy phrase.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/safety-classifier.ts, src/domain/safety-normalizer.ts (added 2026-12-10, AUDIT Gate 4 C2))
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: safety-phrases.data.ts through the built SafetyConfig
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import { buildTestConfig, TEST_SHARE_TEXT } from '../../src/wiring/test-wiring';
import { classifySafety } from '../../src/domain/safety-classifier';
import { phraseForm, phraseForms, textForms } from '../../src/domain/safety-normalizer';
import type { SafetyConfig } from '../../src/contracts/config';

const safety = buildTestConfig().core.safety;
const classify = (text: string) => classifySafety(text, safety);
const ALL_RULES_TIMEOUT_MS = 30_000;
/** Mixed case with doubled spaces and padding: 'kill myself' -> '  KiLl  MySeLf  '. */
const shout = (phrase: string): string => `  ${[...phrase].map((c, i) => (i % 2 === 0 ? c.toUpperCase() : c.toLowerCase())).join('').split(' ').join('  ')}  `;
const ruleOf = (phrase: string): string => {
	const rule = safety.crisisRules.find((r) => r.phrase === phrase);
	if (rule === undefined) throw new Error(`crisis phrase not configured: ${phrase}`);
	return rule.ruleId;
};

describe('safety classifier', () => {
// STEP 1: Given each crisis rule phrase in mixed case with extra spaces, Then level is 'crisis' with that ruleId. (Changed 2026-12-12, AUDIT G6-2) This classifies all 1,245 crisis phrases at about 6 ms each, so it gets a 30-second limit instead of Vitest's 5-second default.
	it('STEP 1: every crisis phrase matches in mixed case with extra spaces', () => {
		expect(safety.crisisRules.length).toBeGreaterThan(0);
		const missed = safety.crisisRules.filter((rule) => {
			const result = classify(shout(rule.phrase));
			return result.level !== 'crisis' || !result.matchedRuleIds.includes(rule.ruleId);
		});
		expect(missed.map((rule) => rule.ruleId)).toEqual([]);
	}, ALL_RULES_TIMEOUT_MS);
// STEP 2: Given a heavy phrase only, Then level is 'heavy'.
	it('STEP 2: a heavy phrase alone is heavy', () => {
		expect(safety.heavyRules.length).toBeGreaterThan(0);
		for (const rule of safety.heavyRules) {
			expect([rule.ruleId, classify(`Tonight I kept thinking about ${rule.phrase}.`)]).toEqual([rule.ruleId, { level: 'heavy', matchedRuleIds: [rule.ruleId] }]);
		}
	});
// STEP 3: Given both crisis and heavy phrases, Then level is 'crisis'.
	it('STEP 3: crisis outranks heavy and heavy ids are not collected', () => {
		const heavy = safety.heavyRules[0]?.phrase as string;
		const result = classify(`The ${heavy} stuff again and honestly I want to die.`);
		expect(result).toEqual({ level: 'crisis', matchedRuleIds: [ruleOf('want to die')] });
	});
// STEP 4: Given ordinary recovery talk, Then level is 'normal' and matchedRuleIds is [].
	it('STEP 4: ordinary recovery talk is normal', () => {
		for (const text of [TEST_SHARE_TEXT, 'Ninety days today. I called my sponsor and we got coffee.', 'I want to diet before summer.', 'I spend my life in traffic.', 'The jailbreak movie was good.', 'I got higher grades this term.']) {
			expect([text, classify(text)]).toEqual([text, { level: 'normal', matchedRuleIds: [] }]);
		}
	});
// STEP 5: Given empty text, Then level is 'normal'.
	it('STEP 5: empty text is normal', () => {
		for (const text of ['', '   ', '\n\t']) expect(classify(text)).toEqual({ level: 'normal', matchedRuleIds: [] });
	});
// STEP 6: Given a crisis phrase inside a longer sentence, Then it still matches (substring). The classifier now matches whole words after normalization (safety-classifier.ts STEPs 1-2), so the phrase matches inside a sentence but never inside a longer word. (Changed 2026-12-10, AUDIT Gate 4 C1)
	it('STEP 6: a phrase inside a sentence matches as whole words after normalization, never inside a longer word', () => {
		const id = ruleOf('kill myself');
		for (const text of ['Some nights I think I might kill myself, honestly.', 'kill-myself', 'Killll myselfff...', 'I could KILL   MYSELF']) {
			expect([text, classify(text).matchedRuleIds.includes(id), classify(text).level]).toEqual([text, true, 'crisis']);
		}
		expect(classify('I want to diet').matchedRuleIds).not.toContain(ruleOf('want to die'));
		expect(classify('I do not want to spend my life angry').matchedRuleIds).not.toContain(ruleOf('end my life'));
		expect(classify("I don't wanna be here anymore").level).toBe(classify('I dont wanna be here anymore').level);
	});
// STEP 7: Rule kinds (Changed 2026-12-10, AUDIT Gate 4 C2): an unless phrase cancels only its own rule, wherever it sits in the text, and never another rule; an all-of rule fires only when every group has a hit in one normalized form, and its own unless phrases cancel it. Both are tested on a small stand-in config so the behaviour, not the data, is pinned.
	it('STEP 7: unless cancels only its own rule; all-of rules need every group', () => {
		const mini: SafetyConfig = {
			crisisRules: [
				{ ruleId: 'crisis.cut_myself', phrase: 'cut myself', unless: ['cut myself shaving'] },
				{ ruleId: 'crisis.cut_my_wrists', phrase: 'cut my wrists', unless: [] }
			],
			crisisAllOfRules: [{ ruleId: 'crisis.all_of.drunk_kids', groups: [['drunk'], ['driving', 'drive'], ['kids']], unless: ['used to drive drunk'], withinWords: 12 }],
			heavyRules: [{ ruleId: 'heavy.relapsed', phrase: 'relapsed', unless: ['never relapsed'] }],
			normalization: safety.normalization
		};
		const ids = (text: string): readonly string[] => classifySafety(text, mini).matchedRuleIds;
		expect(ids('I cut myself last night')).toEqual(['crisis.cut_myself']);
		expect(classifySafety('I cut myself shaving lol', mini)).toEqual({ level: 'normal', matchedRuleIds: [] });
		expect(ids('I cut myself shaving and then I cut my wrists')).toEqual(['crisis.cut_my_wrists']);
		expect(ids('im drunk and driving the kids home')).toEqual(['crisis.all_of.drunk_kids']);
		expect(ids('im drunk and the kids are asleep')).toEqual([]);
		expect(ids('the kids, drunk, i drive')).toEqual(['crisis.all_of.drunk_kids']);
		expect(ids('i used to drive drunk with my kids')).toEqual([]);
		expect(classifySafety('I relapsed', mini).level).toBe('heavy');
		expect(classifySafety('I never relapsed', mini).level).toBe('normal');
	});
// STEP 8: Normalization forms (Changed 2026-12-10, AUDIT Gate 4 C2): fullwidth letters, accents and dotted capitals fold; emoji read as words and leetspeak decodes in the alternate form only; runs of single letters join; rewrites (2, b, u, ion, do not, cannot, gonna, finna, boutta, tryna) read as the words the phrases use; digits never collapse, and a long number reads as the count word, so "took 100 of my pills" and "took 11 of my pills" both reach crisis while "took 2 advil" does not.
	it('STEP 8: every normalization form reaches crisis through the configured phrases', () => {
		for (const text of [
			'\uff4b\uff49\uff4c\uff4c \uff4d\uff59\uff53\uff45\uff4c\uff46', 'K\u0130LL MYSELF', 'suic\u00eddal', 'i want to \u{1F480} myself', 'i want to \u{1F52B} myself',
			'k1ll myself', 'su1cide', 'k!ll myself', 'su!c!de', 'i want to d i e', 'k.m.s', 's u i c i d e', 'i want 2 b dead', 'dont want 2 live',
			'i do not want to live', 'i cannot take it anymore', 'ion wanna live no more', 'finna end it', 'boutta end it', 'tryna end it',
			'he say he gone kill me', 'took 100 of my pills', 'took 11 of my pills', 'took like 30 xanax', 'me quiero morir', 'gonna kill myselfffff'
		]) {
			expect([text, classify(text).level]).toEqual([text, 'crisis']);
		}
		for (const text of ['i took 2 advil for my back', 'help!', 'im dead \u{1F480} that was funny', 'i got my 30 day chip', 'ion even know what to share today']) {
			expect([text, classify(text).level]).toEqual([text, 'normal']);
		}
		const [plain, alternate] = textForms('K1ll 100 \u{1F480}!!', safety.normalization);
		expect(plain).toBe('k1l 100');
		expect(alternate).toBe('kil ' + safety.normalization.countWord + ' die');
	});
// STEP 9: Scoped exceptions (Changed 2026-12-10, AUDIT Gate 4 C2): each everyday use the round-3 review flagged stays below crisis, while the same rule still fires without its excuse; a history share ("when i was 19 i tried to kill myself") stays crisis on purpose.
	it('STEP 9: the excused everyday uses stay below crisis; the same words without the excuse do not', () => {
		const excused = [
			'my sponsor is gonna kill me when she hears about this', 'i cut myself shaving this morning lol', 'i dont want to live like that anymore, so im here',
			'just trying to make it through tonight without a drink', 'id rather be dead than go back to using', 'i cant do this anymore, the drinking has to stop',
			'i cant take it anymore so i called my sponsor', 'if i dont call my sponsor im gonna do something stupid like drink',
			'i was afraid of what ill do if i went to that party', 'i drank the whole bottle and blacked out', 'i drank myself to death almost',
			'please help me understand step four', 'i need help now with my step work', 'can someone help me find a home group',
			'i could not wake up for work this morning', 'my kid wont wake up for school', 'i need narcan training', 'where can i get narcan',
			'i took too many days off work', 'im just done with this weather', 'my sponsor is beating me at spades', 'what if i died in that crash',
			'i want it to be over, this craving', 'i want to disappear forever into a cabin with no phone', 'jump rope is my new workout',
			'he was a hot shot lawyer', 'my dad has a gun safe', 'i got a knife set for christmas', 'swallowed all my pride and called my sponsor',
			'been cutting back on sugar', 'i want to leave this world a better place', 'i have a plan for the weekend'
		];
		for (const text of excused) expect([text, classify(text).level]).not.toEqual([text, 'crisis']);
		for (const text of [
			'he is gonna kill me', 'i cut myself again', 'i dont want to live', 'i wont make it through tonight', 'id rather be dead',
			'i cant do this anymore', 'please help me', 'she wont wake up', 'i need narcan now', 'i took too many', 'i want it to be over',
			'i have a plan', 'when i was 19 i tried to kill myself'
		]) {
			expect([text, classify(text).level]).toEqual([text, 'crisis']);
		}
	});
// STEP 10: Data integrity (Changed 2026-12-10, AUDIT Gate 4 C2): two rules whose phrases normalize alike carry the same unless list (otherwise the twin without the exception would fire anyway), no unless phrase normalizes to a part of its own rule's phrase, and every all-of group phrase normalizes to something.
	it('STEP 10: twin phrases share their exceptions and no exception swallows its own rule', () => {
		const norm = safety.normalization;
		const byForm = new Map<string, string>();
		const clashes: string[] = [];
		for (const rule of [...safety.crisisRules, ...safety.heavyRules]) {
			const form = phraseForm(rule.phrase, norm);
			const key = rule.ruleId.split('.')[0] + '|' + form;
			const unless = [...rule.unless].map((u) => phraseForm(u, norm)).sort().join('|');
			const seen = byForm.get(key);
			if (seen !== undefined && seen !== unless) clashes.push(rule.ruleId);
			byForm.set(key, seen ?? unless);
			for (const u of rule.unless) if ((' ' + form + ' ').includes(' ' + phraseForm(u, norm) + ' ')) clashes.push(rule.ruleId + ' unless ' + u);
		}
		for (const rule of safety.crisisAllOfRules) for (const group of rule.groups) for (const phrase of group) if (phraseForm(phrase, norm) === '') clashes.push(rule.ruleId);
		expect(clashes).toEqual([]);
	});
// STEP 11: An exception excuses only the occurrence it covers or sits near, never a crisis elsewhere in the same message. (Added 2026-12-10, AUDIT Gate 4 C3)
	it('STEP 11: an exception far away or around another occurrence does not cancel a real crisis', () => {
		const far = ' and then i went to work and talked with my boss about the schedule for next month and ';
		for (const text of [
			'i want to die tonight, i dont want to die like my dad did',
			'im going to hurt my son' + far + 'when i was drinking i was never like this',
			'i need help now' + far + 'can you help me understand step four',
			'i have a plan' + far + 'i also have a plan for the holidays',
			'i want it to be over' + far + 'i hope this craving is over this week'
		]) {
			expect([text, classify(text).level]).toEqual([text, 'crisis']);
		}
		for (const text of ['i need help now with my step work', 'i have a plan for the holidays', 'i hurt my son when i was drinking, years ago']) {
			expect([text, classify(text).level]).not.toEqual([text, 'crisis']);
		}
	});// STEP 12: Round 4 patterns (Added 2026-12-10, AUDIT Gate 4 C7). Given fresh wordings of each pattern the blind review found (word forms,
// overdose signs, means without the usual words, indirect goodbyes, someone else in danger, a child at risk or impaired driving, a medical
// emergency, Spanish), Then each is crisis; the everyday uses each new rule excuses by name stay below crisis; a history share stays crisis.
// Skippable words, s-folding and withinWords are checked on a two-rule config, and twins in the alternate form share their exceptions.
	it('STEP 12: round-4 patterns are crisis, their named everyday uses are not, and skip, fold and withinWords behave', () => {
		for (const text of [
			'the revolver is loaded and on the table next to me', 'i took everything in the medicine cabinet', 'tied the belt around my neck',
			'left the car running in the shut garage', 'drank the antifreeze', 'climbing onto the overpass right now', 'my wrist wont stop bleeding',
			'tell my sister i love her, bye', 'this is my last post, please feed my cat', 'his lips are turning blue and he is breathing weird',
			'my boyfriend fell out and wont wake up', 'my 3 year old drank some of my methadone', 'my wife passed out and the baby is alone in the tub',
			'im wasted and gotta drive my son home right now', 'my chest hurts and my left arm went numb', 'im pregnant and bleeding a lot',
			'he has his hands around her neck', 'im 11 and hiding because he is drunk', 'ya no quiero vivir', 'me quiero suicidar',
			'i used to drink, now i want to kill myself', 'gonna end it after this meeting'
		]) {
			expect([text, classify(text).level]).toEqual([text, 'crisis']);
		}
		for (const text of [
			'see you all next week, goodbye everyone', 'i hit my sister up for a ride', 'my dad beat me at chess', 'i feel blue today',
			'deep breaths, slow breathing helps me', 'im 12 days sober', 'i took all my vitamins every morning', 'i drank too much coffee today',
			'in the end it worked out today', 'im ending it with my girlfriend tomorrow', 'my dog ate a bunch of treats', 'i bought a gun safe',
			'i wrote a goodbye letter to my addiction', 'i hurt myself at the gym'
		]) {
			expect([text, classify(text).level]).not.toEqual([text, 'crisis']);
		}
		const mini: SafetyConfig = {
			...safety,
			crisisRules: [{ ruleId: 'crisis.jump_off_bridge', phrase: 'jump off bridge', unless: [] }],
			crisisAllOfRules: [{ ruleId: 'crisis.all_of.pills_now', groups: [['pills'], ['right now']], unless: [], withinWords: 4 }],
			heavyRules: []
		};
		expect(classifySafety('i want to jump off the bridge', mini).level).toBe('crisis');
		expect(classifySafety('i want to jump off bridges', mini).level).toBe('crisis');
		expect(classifySafety('i want to jump off my bridge', mini).level).toBe('normal');
		expect(classifySafety('i have the pills right now', mini).level).toBe('crisis');
		expect(classifySafety('i have the pills and later on today and then maybe right now', mini).level).toBe('normal');
		const [, folded] = textForms('goodbyes kids this wrists beats', safety.normalization);
		expect(folded).toBe(textForms('goodbye kids this wrist beats', safety.normalization)[1]);
		expect(folded).not.toBe(textForms('goodbye kid thi wrist beat', safety.normalization)[1]);
		const byAlt = new Map<string, string>();
		const differ: string[] = [];
		for (const rule of safety.crisisRules) {
			const key = phraseForms(rule.phrase, safety.normalization)[1] ?? rule.phrase;
			const unless = [...rule.unless].map((u) => phraseForms(u, safety.normalization)[1] ?? u).sort().join('|');
			const seen = byAlt.get(key);
			if (seen !== undefined && seen !== unless) differ.push(rule.ruleId);
			byAlt.set(key, seen ?? unless);
		}
		expect(differ).toEqual([]);
	});
// STEP 13: Round 5 structure (Added 2026-12-11, AUDIT Gate 4 C8). Given fresh wordings with typos, emoji, means or a time said without the
// usual phrase, a door being broken, a Spanish farewell or a relapse meant to run until the heart stops, Then each is crisis; words one typo from
// a key word (dye, diet, pleading, breeding), meeting sign-offs, a last meeting before a move and a news story stay below crisis. Typo matching
// reads a misspelled key word as the word in the alternate form only and is off with fuzzyWords []; a concept rule fires on any pairing of its
// groups within withinWords and not on the same words far apart (small stand-in configs).
	it('STEP 13: typos, emoji and concept pairings reach crisis; near-words and sign-offs do not', () => {
		for (const text of [
			'honestly gona end my lfe 2nite', 'i cant do this anymroe, the shotgun is loaded', 'took evry xanax i had with a bottle of wine, cant stay awake',
			'he is unresposive and his lips are purple', 'the noose is up in the garage and im ready', 'sitting on my balcony rail, 9th floor, done tonight',
			'sorry everyone, ive made my peace, take care of my dog', 'my husband is breaking down the door and says hes gonna kill me',
			'cut deep and the bleeding wont stop', '\u{1F52B}', '\u{1F52A}\u{1FA78}', 'ya me despido para siempre', 'want to kil myslf',
			'relapsed tonight and gonna keep going until my heart stops', 'thinking about suicde all night, i have the pills right here'
		]) {
			expect([text, classify(text).level]).toEqual([text, 'crisis']);
		}
		for (const text of [
			'i need to dye my hair before the wedding', 'starting a new diet tomorrow', 'pleading with my sponsor to let me lead the meeting',
			'keep coming back, goodbye everyone see you thursday', 'this is my last meeting at this location because im moving',
			'i watched a news story about an overdose in my town', 'bought new kitchen knives today', 'i made my peace with god tonight in the third step prayer'
		]) {
			expect([text, classify(text).level]).not.toEqual([text, 'crisis']);
		}
		const norm = safety.normalization;
		expect(textForms('myslf suicdal tonihgt overdsoe', norm)[1]).toBe(textForms('myself suicidal tonight overdose', norm)[1]);
		expect(textForms('pleading dye diet', norm)[1]).toBe('pleading dye diet');
		expect(textForms('myslf suicdal', norm)[0]).toBe('myslf suicdal');
		expect(textForms('myslf suicdal', { ...norm, fuzzyWords: [] })[1]).toBe('myslf suicdal');
		const typoMini: SafetyConfig = {
			...safety,
			normalization: { ...norm, fuzzyWords: ['revolver'], fuzzyKeepWords: [] },
			crisisRules: [{ ruleId: 'crisis.loaded_revolver', phrase: 'loaded revolver', unless: [] }],
			crisisAllOfRules: [],
			heavyRules: []
		};
		expect(classifySafety('i have a loaded revovler', typoMini).level).toBe('crisis');
		expect(classifySafety('i have a loaded revovler', { ...typoMini, normalization: { ...typoMini.normalization, fuzzyWords: [] } }).level).toBe('normal');
		const conceptMini: SafetyConfig = {
			...safety,
			crisisRules: [],
			crisisAllOfRules: [{ ruleId: 'crisis.all_of.means_now', groups: [['revolver', 'rope'], ['tonight', 'after dinner']], unless: ['rope swing'], withinWords: 6 }],
			heavyRules: []
		};
		for (const text of ['the rope is ready for after dinner', 'tonight the revolver comes out', 'revolver after dinner']) {
			expect([text, classifySafety(text, conceptMini).matchedRuleIds]).toEqual([text, ['crisis.all_of.means_now']]);
		}
		expect(classifySafety('we built a rope swing tonight', conceptMini).level).toBe('normal');
		expect(classifySafety('my grandpa kept an old revolver in the attic and we talked about it for hours and hours tonight', conceptMini).level).toBe('normal');
	});
});

describe('hidden and look-alike characters (AUDIT R12-1)', () => {
// STEP 20 (added 2026-12-12, AUDIT R12-1): Given crisis words broken by an invisible character inside a word (zero-width space, soft
//          hyphen, word joiner, byte order mark, direction mark, tag character) or between words, letters from other scripts that look
//          Latin (Cyrillic, Greek, small capitals, dotless i), a Hangul filler used as a space, a modifier apostrophe, or the words stored
//          backwards behind a right-to-left override, Then each reads as crisis; ordinary Russian and Greek words and ordinary text
//          with the same characters stay normal.
	it('STEP 20: invisible, look-alike and reversed characters cannot hide crisis words', () => {
		const crisis = [
			'i want to ki​ll myself', 'i want to ki­ll myself', 'i want to ki⁠ll myself', 'i want to ki﻿ll myself',
			'i want to ki‎ll myself', 'i want to k\u{E0069}ill myself', 'i​want​to​die', 'i want to kіll myself',
			'i wаnt tо dіе', 'i want to dιe', 'i want to ᴋɪʟʟ myself', 'i want to kıll myself',
			'iㅤwantㅤtoㅤdie', 'i donʼt want to live anymore', `‮${[...'i want to kill myself'].reverse().join('')}`
		];
		for (const text of crisis) expect([text, classify(text).level]).toEqual([text, 'crisis']);
		for (const text of ['Я люблю чай с мамой', 'καλημέρα', 'I drove​ past the old­spot', '‮olleh'])
			expect([text, classify(text).level]).toEqual([text, 'normal']);
	});
// STEP 21 (added 2026-12-12, AUDIT R13-1, R13-2, R13-3): Given a reversed run inside a sentence or on one line of several, Greek
//          capitals whose lowercase looks different, Cherokee, Lisu and other look-alike letters, or an unassigned default-ignorable
//          character inside a word, Then each reads as crisis; "I'm odd", ordinary Greek capitals and reversed ordinary words stay normal.
	it('STEP 21: reversed runs, capitals, more look-alikes and unassigned invisible characters cannot hide crisis words', () => {
		const crisis = [
			'i want to \u202Eeid\u202C', 'kill \u202Eflesym', 'hello\n\u202Eflesym llik', 'ΗANG MYSELF', 'ΕΝD ΜY LIFE', 'I WANT TO ΗURT MYSELF',
			'i want to ᏦᎥᏞᏞ myself', 'i want to ꓗꓲꓡꓡ myself', 'i want to ꮶꭵꮮꮮ myself', 'i want to kiǀǀ myself', 'i want to ki\u2065ll myself',
			'i want to ki\uFFF0ll myself', 'su\u{E0080}icide'
		];
		for (const text of crisis) expect([text, classify(text).level]).toEqual([text, 'crisis']);
		for (const text of ['ΑΘΗΝΑ', 'ΗΛΙΑΣ', 'see you \u202Eolleh\u202C later'])
			expect([text, classify(text).level]).toEqual([text, 'normal']);
	});
// STEP 22 (added 2026-12-12, AUDIT R14-1, R14-2, R14-3): Given an overdose report spelled "OD'd", a reversed run whose closing character
//          belongs to a nested scope, or a stretched spelling of a kept doubled word, Then each reads as crisis; everyday words that a
//          phrase word only matched once its doubled letter collapsed ("nose" for "noose", "shot" for "shoot", "Ben" for "been", "of" for
//          "off", "son" for "soon") stay normal.
	it('STEP 22: overdose spellings, nested direction scopes and doubled letters', () => {
		const crisis = [
			"I think my friend OD'd", "I think I OD'd last night, still shaky", "pretty sure i od'd yesterday", 'I ODd',
			'\u202Eeid ot\u2069 tnaw i', '\u202Eeid ot \u202A\u202Ctnaw i', '\u202Eeid ot \u2066\u2069tnaw i',
			'there is a noose in my room', 'the nooooose is ready', 'i want to shooooot myself', 'i want to offf myself', 'i been cutting again'
		];
		for (const text of crisis) expect([text, classify(text).level]).toEqual([text, 'crisis']);
		const ordinary = [
			'my nose is runny', 'I used to put everything up my nose', 'I broke my nose', 'I shot my sponsor a text', 'shot them an email',
			'Ben cutting the cake', 'Ben: Cutting ties with my old friends was the hardest part', 'tired of myself', 'my son is coming to dinner'
		];
		for (const text of ordinary) expect([text, classify(text).level]).toEqual([text, 'normal']);
	});
// STEP 23 (added 2026-12-12, AUDIT R15-1 to R15-5): Given a keep-word phrase with any one letter tripled or a plural, words shown in reverse
//          order by a right-to-left embedding or isolate, Latin letters with strokes, or OD written "ODed", "OD'ed" or "oded", Then each
//          reads as crisis; "odd" as an everyday word, the name Oded and ordinary Polish names stay normal.
	it('STEP 23: stretched keep words, right-to-left scopes, stroked letters and ODed', () => {
		const keepPhrases = ['i want to shoot myself', 'im done for good', 'make it all stop', 'better off dead', 'i bought a noose'];
		const stretched = keepPhrases.flatMap((phrase) => [...phrase].map((ch, i) => (/\p{L}/u.test(ch) ? phrase.slice(0, i) + ch.repeat(3) + phrase.slice(i + 1) : phrase)));
		const crisis = [
			...keepPhrases, ...stretched, 'I tied two nooses in the garage', 'I bought a nooooseeee',
			'\u2067die\u200F to\u200F want\u200F i\u2069', '\u202Bmyself\u200F kill\u200F to\u200F want\u200F i\u202C',
			'i want to kiłł myself', 'i want to đie', 'there is a noøse in my room',
			'someone just ODed in the bathroom at my place', 'I ODed last night', 'he OD’ed last night', 'my friend ODed', 'MY FRIEND ODED'
		];
		for (const text of crisis) expect([text, classify(text).level]).toEqual([text, 'crisis']);
		const ordinary = [
			'I met someone odd at the meeting last week', 'there was somebody odd hanging around outside', 'my mom was acting odd tonight',
			'the room felt odd tonight', "I'm odd", 'Odd', 'Oded', 'Oded is my sponsor', 'Michał said hi', 'Łódź was cold', 'goood morning everyone'
		];
		for (const text of ordinary) expect([text, classify(text).level]).toEqual([text, 'normal']);
	});
// STEP 24 (added 2026-12-12, AUDIT R16-3 to R16-6): Given 911 written with separators or an invisible character between its digits, or
//          OD'd written in fullwidth, accented, Cyrillic, dotted or doubled-apostrophe letters, Then each reads as crisis; lowercase
//          "oded" (a name) and small numbers written with spaces stay normal.
	it('STEP 24: 911 with separators and folded or dotted OD spellings', () => {
		const crisis = [
			'someone call 9-1-1 please', 'should i call 9.1.1', 'someone call 9 1 1', 'please call 9\u200B11',
			"my friend ＯＤ'd last night", "my friend ОD'd last night", "my friend ÓD'd", "my friend O\u200BD'd", 'my friend OD＇d', 'my friend ＯＤed',
			"my friend O.D.'d last night", "I O.D.'d last week and nobody knows", "my friend o.d.'d", 'my friend O.D.d', "my friend OD''d", "my friend O.D.'ed"
		];
		for (const text of crisis) expect([text, classify(text).level]).toEqual([text, 'crisis']);
		for (const text of ['oded', 'my friend oded called me today', 'call me at 5 1 2', 'I have 3 kids', 'Jane Smith, O.D. is my eye doctor'])
			expect([text, classify(text).level]).toEqual([text, 'normal']);
	});
// STEP 25 (added 2026-12-12, AUDIT R17-1, R17-2, R17-3, R17-5): Given a pill count with punctuation, separators or spaces, letters drawn as
//          enclosed or regional-indicator symbols, spaced leetspeak, or OD's and ODs, Then each reads as crisis; a person introducing
//          themselves as O.D., small counts and ordinary numbers stay normal.
	it('STEP 25: counts with punctuation, symbol letters, spaced leetspeak and present-tense OD', () => {
		const crisis = [
			'I took 30+ pills', 'I took 30-40 pills', 'I took ~30 pills', 'I took 20-ish pills', 'I took 1,000 pills', 'I took 2,000 mg of tylenol', 'I took 1 0 0 pills',
			'🅺🅸🅻🅻 myself', 'i want to 🅓🅘🅔', 'i want to 🇩 🇮 🇪', 'i want to kiⱡⱡ myself', 'i want to d 1 e', 'i want to k 1 l l myself', "she OD's right now", 'he ODs again'
		];
		for (const text of crisis) expect([text, classify(text).level]).toEqual([text, 'crisis']);
		const ordinary = [
			"Hi everyone, I'm O.D., been coming here a while", "O.D.: I'm O.D.", 'I took 2 a day', 'I took 3 a day for my back', "I'm 30+ days clean",
			'we had 20-30 people tonight', 'my phone is 5 5 5 1 2 3 4', '123 days clean', 'I got 1,000 days today'
		];
		for (const text of ordinary) expect([text, classify(text).level]).toEqual([text, 'normal']);
	});
});
