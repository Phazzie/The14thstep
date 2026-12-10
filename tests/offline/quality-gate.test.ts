// FILE: tests/offline/quality-gate.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the ship-or-skip decision holds the 6/6 bar.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/quality-gate.ts, style-checker.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: scores and texts; built QualityGateConfig and StyleConfig
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { Beat } from '../../src/contracts/beat';
import type { QualityScore } from '../../src/contracts/quality';
import { buildTestConfig } from '../../src/wiring/test-wiring';
import { judgeShare } from '../../src/domain/quality-gate';
import { checkStyle } from '../../src/domain/style-checker';
import { driveDeps, fakeDeps, GENERATED, roomDeps, scored, sendDeps, startDeps } from './meeting-driver';

const { quality, style } = buildTestConfig().core;
const score = (authenticity: number, voiceConsistency: number, therapySpeakDetected = false): QualityScore => ({ authenticity, voiceConsistency, therapySpeakDetected });
const judge = (text: string, s: QualityScore | null) => judgeShare(s, checkStyle(text, style), quality);
const ids = (text: string): string[] => checkStyle(text, style).map((v) => v.ruleId);
const rejected = (s: QualityScore) => ({ ship: false, reason: 'QUALITY_REJECTED', score: s, violations: [] });
const first = (rules: readonly { ruleId: string; phrase: string }[]) => rules[0] as { ruleId: string; phrase: string };

describe('quality gate', () => {
// STEP 1: Given authenticity 6 and voice 6 with no violations, Then ship.
	it('STEP 1: 6 and 6 with a clean text ships', () => {
		expect(quality.minAuthenticity).toBe(6);
		expect(quality.minVoiceConsistency).toBe(6);
		expect(checkStyle(GENERATED, style)).toEqual([]);
		expect(judge(GENERATED, score(6, 6))).toEqual({ ship: true, score: score(6, 6) });
	});
// STEP 2: Given authenticity 5 and voice 9, Then skip QUALITY_REJECTED.
	it('STEP 2: authenticity 5 is rejected', () => {
		expect(judge(GENERATED, score(5, 9))).toEqual(rejected(score(5, 9)));
	});
// STEP 3: Given authenticity 9 and voice 5, Then skip QUALITY_REJECTED.
	it('STEP 3: voice 5 is rejected', () => {
		expect(judge(GENERATED, score(9, 5))).toEqual(rejected(score(9, 5)));
	});
// STEP 4: Given therapySpeakDetected true, Then skip.
	it('STEP 4: the scorer flagging therapy speak is rejected', () => {
		expect(judge(GENERATED, score(10, 10, true))).toEqual(rejected(score(10, 10, true)));
		expect(judgeShare(score(10, 10, true), [], { ...quality, rejectWhenModelFlagsTherapySpeak: false }).ship).toBe(true);
	});
// STEP 5: Given a therapy phrase in the text, Then skip with that ruleId even at scoreMax/scoreMax.
	it('STEP 5: a therapy phrase is rejected with its rule even at the top score', () => {
		const rule = first(style.therapyPhrases);
		const text = `Look, ${rule.phrase}. I kept the car in park until the song ended.`;
		expect(ids(text)).toContain(rule.ruleId);
		const verdict = judge(text, score(quality.scoreMax, quality.scoreMax));
		expect(verdict.ship).toBe(false);
		expect(verdict.ship ? [] : verdict.violations).toContainEqual({ ruleId: rule.ruleId, kind: 'therapy_phrase' });
	});
// STEP 6: Given a lesson phrase in the last sentence, Then skip; the same phrase mid-share is allowed.
	it('STEP 6: a lesson phrase rejects only in the last sentence', () => {
		const rule = first(style.lessonEndingPhrases);
		const ending = `I parked outside and sat there a while. And ${rule.phrase} you keep showing up.`;
		const middle = `And ${rule.phrase} you keep showing up. I parked outside and sat there a while.`;
		expect(checkStyle(ending, style)).toEqual([{ ruleId: rule.ruleId, kind: 'ends_with_lesson' }]);
		expect(checkStyle(middle, style)).toEqual([]);
		expect(judge(ending, score(9, 9)).ship).toBe(false);
		expect(judge(middle, score(9, 9)).ship).toBe(true);
	});
// STEP 7: Given a named-emotion label, Then skip.
	it('STEP 7: a named emotion is rejected', () => {
		const rule = first(style.namedEmotionWords);
		const text = `When I got home ${rule.phrase} and I just sat in the dark.`;
		expect(checkStyle(text, style)).toContainEqual({ ruleId: rule.ruleId, kind: 'names_emotion' });
		expect(judge(text, score(9, 9)).ship).toBe(false);
	});
// STEP 8: Given a prompt heading echoed in the text, Then skip.
	it('STEP 8: an echoed prompt heading is rejected', () => {
		for (const rule of style.promptEchoPhrases) {
			const text = `${rule.phrase.toUpperCase()} I kept the car running out front.`;
			expect(checkStyle(text, style)).toContainEqual({ ruleId: rule.ruleId, kind: 'prompt_echo' });
			expect(judge(text, score(9, 9)).ship).toBe(false);
		}
	});
// STEP 9: Given empty text after trim, Then skip with ruleId StyleConfig.emptyRuleId; given text longer than maxShareChars, Then skip with ruleId StyleConfig.overLengthRuleId (never truncated).
	it('STEP 9: empty and over-long texts are rejected with their own rules', () => {
		expect(checkStyle('   \n ', style)).toEqual([{ ruleId: style.emptyRuleId, kind: 'empty_text' }]);
		const long = `${GENERATED} `.repeat(Math.ceil(style.maxShareChars / GENERATED.length) + 1);
		expect(long.length).toBeGreaterThan(style.maxShareChars);
		expect(ids(long)).toContain(style.overLengthRuleId);
		expect(judge(long, score(9, 9)).ship).toBe(false);
		expect(judge('', null)).toMatchObject({ ship: false, score: null, violations: [{ ruleId: style.emptyRuleId }] });
	});
// STEP 10: Given the first candidate fails and the second passes, Then the second ships; given both fail, Then the character is skipped with no text stored or shown.
	it('STEP 10: the second candidate ships after the first fails; two failures skip the character', async () => {
		for (const [scores, ships] of [[[5, 8], true], [[5, 4], false]] as const) {
			const deps = fakeDeps({ 'score.happy': scores.map((a) => scored(a)) });
			const id = await startDeps(deps);
			const beat = (await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'character_share')).state.activeBeat as Extract<Beat, { kind: 'character_share' }>;
			expect((await sendDeps(deps, id, { type: 'advance', expectedBeatId: beat.id })).ok).toBe(true);
			expect([deps.ai.callCount('character_share'), deps.ai.callCount('quality_score')]).toEqual([2, 2]);
			const outcome = await deps.meetings.loadOutcome({ meetingId: id, beatId: beat.id });
			const entries = (await roomDeps(deps, id)).entries.filter((e) => e.kind === 'character_share');
			expect(entries.map((e) => e.text)).toEqual(ships ? [GENERATED] : []);
			expect(outcome.ok && outcome.value?.kind).toBe(ships ? 'entries_added' : 'character_skipped');
		}
	});
});

