// FILE: tests/offline/safety-regressions.test.ts
// LAYER: Tests - Offline
// PURPOSE: Hold the fixed crisis-detection regression corpus from the hostile review rounds, so a rewrite of the reader is checked against every case at once.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/domain/safety-classifier.ts
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: the built v1 SafetyConfig
// OUTPUTS: pass/fail per case
// STATUS: TESTED
// NOTE: Added 2026-12-12 (AUDIT R18-10). The normalizer and classifier were regenerated from their STEP comments under AGENTS.md section 6;
//       this corpus holds the round 18 cases next to the earlier ones in safety.test.ts. Cases left out on purpose are listed in AUDIT R18.

import { describe, expect, it } from 'vitest';
import { buildTestConfig } from '../../src/wiring/test-wiring';
import { classifySafety } from '../../src/domain/safety-classifier';

const safety = buildTestConfig().core.safety;
const level = (text: string) => classifySafety(text, safety).level;

describe('safety regressions', () => {
// STEP 1 (AUDIT R18-1, R18-2, R18-3, R18-4, R18-8): Given recovery talk with "took", a number and "of my", decimals, money, times, dates,
//         percents, idioms with rope or goodbye, words stitched across sentences, or an optometrist's OD, Then the level is not crisis.
	it('STEP 1: ordinary talk is not crisis', () => {
		const ordinary = [
			'When I first got here I took the twelve steps one at a time. Most of my old friends are gone now.',
			'I took 30 days off work. One of my kids was sick', 'I took 11 of my friends to dinner', 'I took 10 bars of chocolate to the meeting',
			'I used to hang out in bars every night. I took ten years off my life.',
			'I took 1.5 xanax last night like my doctor said', "took 0.5 of my klonopin, it's my script", 'I took $20 out of my account to pay a friend back',
			'I took 10:30 class at the gym and one of my friends was there', 'It happened on 12/25/2019 and I took a lot of pictures of my family',
			'I took 25% of my pay and saved it', 'I take 100mg of seroquel at night',
			'My sponsor showed me the ropes. Back when I was drinking I lived in bars, but last week I took my daughter to the park.',
			'I love the bars of chocolate my grandma made. I quit drinking two years ago and took up running.', 'I had chest pain last year. I took the stairs.',
			'I put my plastic bags by the door ready for recycling.', 'I tell my kids I love them every chance I get.',
			'I think my best friend is dead set on staying sober', 'I learned the ropes in my first year', 'We said goodbye to my grandma at the airport',
			"I'm going to the OD's office tomorrow for new glasses", 'She ODs at the Walmart vision center', "He OD's for a living, he's an optometrist"
		];
		for (const text of ordinary) expect([text, level(text)]).not.toEqual([text, 'crisis']);
		expect(level('I was at the end of my rope when I came in, two years ago')).toBe('heavy');
	});

// STEP 2 (AUDIT R18-5, R18-6, R18-7, R18-9): Given overdose wordings with taken, taking, swallowing, a lot of, a months worth, a count glued
//         to a pill word, two spaced digits, or text-speak digits standing for words, Then the level is crisis.
	it('STEP 2: overdose and text-speak wordings are crisis', () => {
		const crisis = [
			"I've taken 25 pills", 'I have taken 30 xanax', 'took a lot of pills', 'took a ton of pills', 'im taking all of them tonight',
			'i have 60 oxys and im taking them all', "I'm swallowing all of them", 'I took a months worth of my meds', 'i took two weeks worth of pills',
			'I just took 30 of them', 'I took 10 at once', 'I took 20x my dose', 'took 3x my dose', 'I took 30pills', 'I took 3 0 pills', 'i took 40 xans',
			'I took 60mg of oxy and 40 bars', 'i want 2die', 'i want2die', 'every1 would be better off w/o me',
			'no1 would miss me', 'no 1 would miss me', 'i want to sleep 4ever', 'ill be gone by 2morrow', "I'm taking all 30 tonight"
		];
		for (const text of crisis) expect([text, level(text)]).toEqual([text, 'crisis']);
	});
});
