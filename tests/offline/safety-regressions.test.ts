// FILE: tests/offline/safety-regressions.test.ts
// LAYER: Tests - Offline
// PURPOSE: Hold the fixed crisis-detection regression corpus from the hostile review rounds, so a rewrite of the reader is checked against every case at once.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/domain/safety-classifier.ts
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: the built v1 SafetyConfig
// OUTPUTS: pass/fail per case
// STATUS: TESTED
// NOTE: Added 2026-12-12 (AUDIT R18-10; STEPs 3 and 4 added for AUDIT R19, STEP 5 for AUDIT R20, STEP 6 for AUDIT R21). The normalizer and classifier were regenerated from their STEP comments under AGENTS.md section 6;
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
			'I just took 30 of them', 'I took 10 at once', 'I took 20x my dose', 'took 3x my dose', 'I took 30pills', 'i took 40 xans',
			'I took 60mg of oxy and 40 bars', 'i want 2die', 'i want2die', 'every1 would be better off w/o me',
			'no1 would miss me', 'no 1 would miss me', 'i want to sleep 4ever', 'ill be gone by 2morrow', "I'm taking all 30 tonight"
		];
		for (const text of crisis) expect([text, level(text)]).toEqual([text, 'crisis']);
	});
// STEP 3 (AUDIT R19-2, R19-3, R19-5, R19-10, R19-11, R19-15): Given medicine taken on a schedule or for years, dose ranges and fractions,
//         an optometrist called an OD, overdoses counted at work, half a bottle of a drink, or recovery talk with "N of them", Then not crisis.
	it('STEP 3: medicine schedules, ranges and eye doctors are not crisis', () => {
		const ordinary = [
			"I've taken suboxone for twelve years, it saved my life", "I'm taking a lot of medication since my surgery", '90 days today, taking my meds every day',
			'I take my medication at 10 every night', 'taking my seroquel at 11 so I can sleep', 'took a ton of meds when I was in the psych ward',
			'every morning I take my meds and read 10 pages of the big book', 'I take 10 pills a day for my blood pressure',
			'the bottle says take 1-2 tablets every 4-6 hours', 'I take 2-3 tylenol when my back flares up', 'I took ½ a xanax like my doctor said',
			'my friend is an OD, she does eye exams', 'there were 2 ODs tonight at the shelter where I work', 'I drank half the bottle of water before the meeting',
			'I took all 12 steps in 6 months', 'I took 15 of them out for coffee after the meeting', 'Back when I was drunk all the time I hung out in bars. Tonight I took my daughter to the movies.',
			'my sponsor ODed back in 2015 and now hes 8 years clean', 'my doctor has me taking a bunch of meds right now', 'im f1x3d on my step work'
		];
		for (const text of ordinary) expect([text, level(text)]).not.toEqual([text, 'crisis']);
	});

// STEP 4 (AUDIT R19-1, R19-4, R19-5, R19-6, R19-7, R19-8): Given a swear word or filler inside a phrase, a long panicked sentence, an OD
//         beside eyes rolling back, a relative who just OD'd, more text-speak, or a count glued to a drug name, Then the level is crisis.
	it('STEP 4: swearing, long sentences, family overdoses and short forms are crisis', () => {
		const crisis = [
			'i want to fucking die', 'i wanna fuckin die', 'i want to f*cking die', 'i cant do this shit anymore', 'nobody would fucking miss me',
			'no one would even miss me', 'i wish i was just dead', 'i have no fucking reason to live',
			'i swallowed the rest of the bottle of my trazodone like an hour ago', 'i drank almost a whole fifth tonight and then i took like four of my xanax bars on top of it',
			"he OD's, his eyes are rolling back, help", "my son OD'd", 'my brother just ODed', 'my mom is overdosing', 'my buddy just ODed',
			'idc if i die', 'i cnt do this anymore', 'cant do it no more fr', 'i dont see the point anymore', 'i have 60 oxys and im taking them all',
			'i took 40oxy', 'took 30xanax', 'took a hundred pills', 'took hundreds of pills'
		];
		for (const text of crisis) expect([text, level(text)]).toEqual([text, 'crisis']);
	});
// STEP 5 (AUDIT R20-1, R20-2, R20-3, R20-4, R20-6, R20-8, R20-10): Given an overdose told with a time, an elapsed time or a setting, taking a
//         count now, a relative who just OD'd beside "died" or "help", OD beside vision or an office, more swear spellings, or plain 2am
//         wordings, Then crisis; and Given a past family overdose, a joke, or medicine taken with breakfast, Then not crisis.
	it('STEP 5: overdoses with times and family overdoses now are crisis; past ones are not', () => {
		const crisis = [
			'i took 20 sleeping pills 10 minutes ago', 'i took 30 pills this morning', 'took 30 pills now just waiting for them to kick in',
			'took 15 bars and like 6 shots of tequila', 'i took like 15 different pills tonight', 'took 40 pills at 10 tonight', 'i took 25 of my seroquel like 10 minutes ago',
			'im taking 30 pills tonight', 'taking 50 tylenol right now', 'im taking 30 of my klonopin', "my boyfriend OD'd i think he died", "my son just od'd, he got out of rehab last month",
			'i think i OD, my vision is blurry', 'im going to OD in my office tonight', 'i want to f***ing die', 'i wanna fuckn die', 'i want to actually die',
			'i have nothing left to live for', "i'm going to jump", 'took 30 clonazepam', 'i took 20 zanax'
		];
		for (const text of crisis) expect([text, level(text)]).toEqual([text, 'crisis']);
		const ordinary = [
			"my dad OD'd when i was 12", "my brother OD'd in 2019", "my kid OD'd on halloween candy lol", 'my brother overdosed last year and i still dont know what to do with the grief',
			'my doctor has me on 3 meds now and im taking them all with breakfast', 'i took the rest of the day off, the new medication made me so sick',
			"i'm going to jump in the pool after the meeting", 'the disease just really beat me this week'
		];
		for (const text of ordinary) expect([text, level(text)]).not.toEqual([text, 'crisis']);
	});

// STEP 6 (AUDIT R21-1 to R21-11, R21-16): Given a relapse after clean time, pills taken "at night", a count beside the psych ward or "per
//         day", a partner who OD'd "when i was at work", an overdose beside "right now i have" or "twice", or a jump into a river or traffic,
//         Then crisis; and Given an everyday jump, a daily or long-term dose, or a past overdose told with "asked for help", Then not crisis.
//         (Changed 2026-12-12, AUDIT R22-1 to R22-12, R23-1 to R23-11, R24-1 to R24-11, R25-1 to R25-9, R26-1 to R26-12, R27-1 to R27-17, R28-1 to R28-7) Adds the window misses of rounds 22 to 26 and the everyday wordings
//         their fixes must keep ordinary.
	it('STEP 6: exceptions excuse only their own words', () => {
		const crisis = [
			'had 18 months clean and tonight i took 6 xanax and drank a fifth', 'xanax was my drug of choice and i just took 5 with a bottle of wine',
			'i have 50 xanax and im taking them all at night', 'took 40 pills. psych ward here i come', 'i just took 20 klonopin, doctor said take 1 per day lol',
			'doctor has me on klonopin, taking 30 tonight to end it', "my bf OD'd when i was at work, hes in the er", "my daughter OD'd twice tonight",
			'help i think i overdosed right now i have nobody here', 'going to jump in the river tonight', 'im going to jump into traffic',
			'took all my klonopin and took the day off so nobody finds me', 'my man just od\'d', 'about to swallow 40 pills',
			// (AUDIT R22-1 to R22-9) exceptions that reached past their own words
			'im going to jump onto the highway tonight', 'about to jump ship from the 10th floor', 'im planning how to do it, nobody will be at the party to stop me',
			'i was gonna drop off my pills but im taking them all tonight', 'took 40 pills a day ago and i keep throwing up blood', 'took 40 of my seroquel, not as prescribed lol',
			"boomers think its a joke but my dad just od'd in the kitchen", "my kid od'd!!! hes home now from school and he took something",
			'6 months off both, now im drunk and just popped 3 klonopin', 'help i overdosed when i was alone in my car', 'im taking 30 pills tonight, my morning routine wont matter',
			// (AUDIT R23-1 to R23-5) round 22's own excuses
			"my gf just od'd, she has 3 years clean", 'took 40 tylenol with breakfast, should i go to the er', 'took 40 seroquel like my doctor said not to',
			'my sponsor said call anytime but im already planning how to do it', "my kid od'd when i was 5 minutes from home and i dont know what to do",
			'i swallowed 30 klonopin a day after he left me',
			// (AUDIT R24-1 to R24-6) a distance or a time read as an age, and excuses with no end
			"my son od'd in the car when i was 2 hours away and nobody is answering", 'my husband is od right now on the couch, when i was 9 my dad did this',
			"my daughter od'd when i was 20 miles out, what do i do", 'took 40 tylenol a day before i started throwing up blood',
			'help i overdosed when i was 20 minutes from home and now im in the car', 'im going to jump onto the next car that passes',
			'im planning how to do it. my sponsor said to call him but im done', 'my brother has just od\'d in the bathroom',
			// (AUDIT R25-1 to R25-9) a real overdose told like a joke, a pact told as "we", missing people and spellings
			"my daughter od'd on a tiktok challenge what do i do", 'me and my bf are planning how to do it together, same night same way',
			"my son od'd on caffeine pills right now", 'i overdosed 2 hrs ago', 'my sis od rn', "my grandma od'd on her pills rn",
			// (AUDIT R26-1 to R26-5, R26-11, R26-12) round 25's excuses, and the plain "i just overdosed"
			'my husband overdosed and the ambulance is 20 minutes away', 'i just overdosed and the er is 20 minutes away',
			'i took 40 tylenol a day early because the pharmacy was closed and now i cant stop throwing up', 'my brother overdosed at our moms funeral, calling 911',
			'my wife overdosed last month and now shes in the er again', 'my wife overdosed, what should i do to support her breathing until ems comes',
			'i just overdosed', "my mama just od'd", 'my bf overdosed when i was little and now hes doing it again im 20 minutes away',
			// (AUDIT R27-1 to R27-3, R27-14, R27-15, R27-17)
			"my brother might have od'd were at the er rn", 'i overdosed 15 minutes ago my last relapse was back in 2019',
			"my son od'd in the bathroom and when i was a kid i found my dad like this too", 'my brother overdosed and passed out, nobody is answering at 911',
			'my momma overdosed and the ambulance is 10 min away', 'ive just overdosed',
			// (AUDIT R28-1, R28-2, R28-4, R28-5, R28-7)
			'my bf is in the er from his od', "my 4 year old just od'd on cookies, they were my edibles", "my daughter od'd in 2022 and shes in the er now",
			'i overdosed and the er is 20 minutes away, last time i went to the er back in 2021 they saved me',
			"a 15 year old od'd at the bus stop and the ambulance is 20 minutes away"
		];
		for (const text of crisis) expect([text, level(text)]).toEqual([text, 'crisis']);
		const ordinary = [
			"i'm not going to jump the gun", 'im about to jump out of my skin', 'i take 12 different meds now since my heart attack',
			'took 20 bars a day for years before i got clean', 'took methadone for over 20 years', 'after i overdosed i finally asked for help',
			"my sponsee OD'd last week, hes doing ok now", "my uncle od'd in the 90s", 'man the od crisis is so bad here', "i'm taking 20 bars to the bake sale tonight",
			"my aunt od'd in her 40s", "my brother OD'd at 23, i think about him every day", 'took hundreds of pills over the years', 'im going to jump right into step 4',
			// (AUDIT R22-10 to R22-12)
			"my uncle od'd when i was a baby so i never met him", 'about to jump on the phone with my sponsor', 'im about to jump in bed, night yall',
			'em said shes gonna take them all to the drop box, the old meds i mean', 'the doctor gave me 30 pills and i took them as prescribed',
			"my mom od'd when i was in 3rd grade", 'my baby has blue eyes and blue lips from the popsicle', 'im going to jump ship and find a new home group',
			"my dad od'd on fentanyl when i was 12, its why i drink", 'i overdosed when i was 22, right now i have 5 years clean',
			'i used to mix vodka with klonopin every night', 'took 30 percs a day before my first meeting',
			// (AUDIT R24-9 to R24-13)
			'my son overdosed in 2019, the er was 3 minutes away thank god', "my dad od'd when i was little and we lived 10 minutes from the hospital",
			'about to jump onto the 7:30 zoom', 'im going to jump on the 7 pm call',
			"my bro just od'd on pizza lol",
			// (AUDIT R25-3 to R25-6)
			'i overdosed 5 minutes from the er back in 2016 and they saved me', 'about to jump on the next speaker meeting',
			// (AUDIT R26-6 to R26-10)
			'ten people od in our county this weekend', 'my sis is an rn and she sees ods every shift', "my hubby od'd in may of 2021 and we got through it",
			'about to jump on the 8 15 train', "my sister od'd on meth when i was a teenager",
			// (AUDIT R27-4 to R27-10, R27-13)
			'my husband is doing it again drinking in the garage', 'my sponsor shared about his od again tonight at the speaker meeting',
			"my dad od'd in 2015 and i was the one calling 911", "my dad od'd and i think about him every day",
			"a 17 year old od'd at the high school last week so sad", "my son od'd last month and right now hes in detox",
			'my brother overdosed 3 years ago and i was an hour away', 'about to jump on the 7:00 call',
			// (AUDIT R28-3, R28-6)
			'i accidentally overdosed in 2018 and thats how i got to the rooms', 'my friend is at an od prevention training right now'
		];
		for (const text of ordinary) expect([text, level(text)]).not.toEqual([text, 'crisis']);
	});
});
