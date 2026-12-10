// FILE: tests/offline/plan.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the plan builder writes the locked beat sequence for fixed seeds.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/plan-builder.ts, roster-builder.ts, seeded-choice.ts; src/wiring/tuning-validator.ts for the seat-count check)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: fixed seeds, built config, config overrides for invalid seat counts and an empty hardQuestionSlugs
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { MeetingPhase, PlannedStep } from '../../src/contracts/beat';
import type { MeetingFlowConfig } from '../../src/contracts/config';
import type { CharacterSlug, Roster } from '../../src/contracts/character';
import { buildTestConfig } from '../../src/wiring/test-wiring';
import { buildPlan } from '../../src/domain/plan-builder';
import { buildRoster } from '../../src/domain/roster-builder';
import { roll } from '../../src/domain/seeded-choice';
import { validateTuning } from '../../src/wiring/tuning-validator';

const { catalog, flow, seedHash } = buildTestConfig().core;
const SEED_A = 'a'.repeat(64);
const SEEDS = Array.from({ length: 1000 }, (_, i) => (i * 7919 + 13).toString(16).padStart(64, '0'));
const FEW = SEEDS.slice(0, 50);
const CHAIR = flow.chairSlug;
const below = (seed: string, label: string, chance: number): boolean => roll(seed, label, flow.chanceScale, seedHash) < chance;
function build(seed: string, listeningOnly = false, f: MeetingFlowConfig = flow): { roster: Roster; plan: readonly PlannedStep[] | null } {
	const roster = buildRoster(catalog, f, seed, seedHash);
	if (!roster.ok) throw new Error(roster.error.code);
	const counts = Object.fromEntries([...catalog.core, ...roster.value.visitorProfiles].map((p) => [p.slug, p.actionLines.length])) as Record<CharacterSlug, number>;
	const plan = buildPlan(roster.value, seed, listeningOnly, f, counts, seedHash);
	return { roster: roster.value, plan: plan.ok ? plan.value : null };
}
const planOf = (seed: string): readonly PlannedStep[] => build(seed).plan as readonly PlannedStep[];
const phase = (plan: readonly PlannedStep[], p: MeetingPhase) => plan.filter((s) => s.phase === p);
/** Short readable form of a step: 'share:<speaker>:<interaction>', 'line:<key>', 'gate:<promptKey>', 'action:<slug>', 'if:<condition>', 'topic', 'close'. */
function label(step: PlannedStep): string {
	switch (step.step) {
		case 'character_share': {
			const who = step.speaker.by === 'slug' ? step.speaker.slug : `${step.speaker.by}/${step.speaker.fallback}`;
			return `share:${who}:${step.interaction}`;
		}
		case 'room_line': return step.subjectSlug === null ? `line:${step.lineKey}` : `line:${step.lineKey}:${step.subjectSlug}`;
		case 'user_gate': return `gate:${step.gate}:${step.promptKey}`;
		case 'character_action': return `action:${step.slug}`;
		case 'conditional': return `if:${step.condition}:${label(step.then)}`;
		case 'topic_choice': return 'topic';
		case 'close_meeting': return 'close';
	}
}
const labels = (steps: readonly PlannedStep[]): string[] => steps.map(label);

describe('plan builder', () => {
// STEP 1: Given seed A and listeningOnly false, When the plan is built, Then the opening steps are empty_chair, marcus opening, moment_of_silence, reading_setup, chrystal reading in that order.
	it('STEP 1: the opening is locked', () => {
		expect(labels(planOf(SEED_A).slice(0, 5))).toEqual(['line:empty_chair', `share:${CHAIR}:opening`, 'line:moment_of_silence', 'line:reading_setup', `share:${flow.readerSlug}:reading`]);
	});
// STEP 2: Given any seed, When the plan is built, Then introductions list every seat in seat order with greet_character present exactly where the seeded roll says.
	it('STEP 2: introductions list every seat in seat order with seeded greetings', () => {
		for (const seed of FEW) {
			const { roster, plan } = build(seed);
			const expected = ['line:introductions_header'];
			for (const seat of [...roster.seats].sort((a, b) => a.seatOrder - b.seatOrder)) {
				expected.push(`share:${seat.slug}:introduction`);
				if (below(seed, `greet_character:${seat.slug}`, flow.greetCharacterChancePer100)) expected.push(`line:greet_character:${seat.slug}`);
			}
			expect(labels(phase(plan ?? [], 'introductions')).slice(0, expected.length)).toEqual(expected);
		}
	});
// STEP 3: Given any seed, Then the introduction gate has gate introduction and promptKey introduce, followed by greet_user and a user_is_newcomer conditional newcomer_nod.
	it('STEP 3: the introduction gate is followed by greet_user and the newcomer nod', () => {
		for (const seed of FEW) {
			const all = labels(planOf(seed));
			const at = all.indexOf('gate:introduction:introduce');
			expect(all.slice(at - 1, at + 3)).toEqual(['line:room_settles', 'gate:introduction:introduce', 'line:greet_user', 'if:user_is_newcomer:line:newcomer_nod']);
		}
	});
// STEP 4: Given any seed, Then topic phase is marcus topic_ask, topic_choice, marcus topic_ack.
	it('STEP 4: the topic phase is ask, choice, acknowledgment', () => {
		for (const seed of FEW) expect(labels(phase(planOf(seed), 'topic'))).toEqual([`share:${CHAIR}:topic_ask`, 'topic', `share:${CHAIR}:topic_ack`]);
	});
// STEP 5: Given any seed, Then rounds 1 to 3 match BLUEPRINT 0.4 step for step, each round reading speakers from order[0..roundSeatCount-1] (D22), with crosstalk and action steps only where seeded rolls allow.
	it('STEP 5: rounds follow the blueprint with seeded optional steps', () => {
		for (const seed of SEEDS.slice(0, 200)) {
			const { roster, plan } = build(seed);
			const order = roster.speakingOrder;
			const actions = (actor: string): number => catalog.core.find((p) => p.slug === actor)?.actionLines.length ?? 0;
			const r1 = [`share:${order[0]}:respond_to`];
			const cross1 = below(seed, 'crosstalk:round_1', flow.crosstalkChancePer100);
			if (cross1) r1.push(`share:${order[1]}:crosstalk`);
			const actor1 = (cross1 ? order[1] : order[0]) as string;
			if (below(seed, 'action_line:round_1', flow.actionLineChancePer100) && actions(actor1) > 0) r1.push(`action:${actor1}`);
			r1.push(`share:${order[1]}:respond_to`, 'gate:share:what_comes_up');
			expect(labels(phase(plan ?? [], 'round_1'))).toEqual(r1);
			const r2 = labels(phase(plan ?? [], 'round_2'));
			const cross2 = below(seed, 'crosstalk:round_2', flow.crosstalkChancePer100);
			expect(r2.slice(1, cross2 ? 3 : 2)).toEqual(cross2 ? [`share:${order[3]}:crosstalk`, `share:${order[3]}:respond_to`] : [`share:${order[3]}:respond_to`]);
			expect(r2.slice(-2, -1)).toEqual(['gate:share:how_does_this_land']);
			const r3 = [`share:${order[4]}:respond_to`];
			if (below(seed, 'action_line:round_3', flow.actionLineChancePer100) && actions(order[4] as string) > 0) r3.push(`action:${order[4]}`);
			r3.push(`share:${order[5]}:respond_to`, `share:${CHAIR}:respond_to`, 'gate:share:anything_before_close');
			expect(labels(phase(plan ?? [], 'round_3'))).toEqual(r3);
		}
	});
// STEP 6: Given any seed, Then round 2 starts with a parallel_story_or rule falling back to order[2] and ends with a hard_question_due conditional whose speaker is one of hardQuestionSlugs.
	it('STEP 6: round 2 opens with the parallel story rule and ends with the hard question', () => {
		for (const seed of FEW) {
			const { roster, plan } = build(seed);
			const r2 = phase(plan ?? [], 'round_2');
			expect(label(r2[0] as PlannedStep)).toBe(`share:parallel_story_or/${roster.speakingOrder[2]}:respond_to`);
			const last = r2.at(-1);
			const hard = last?.step === 'conditional' && last.condition === 'hard_question_due' && last.then.step === 'character_share' && last.then.speaker.by === 'slug' ? last.then.speaker.slug : null;
			expect(flow.hardQuestionSlugs).toContain(hard);
			expect(last?.step === 'conditional' && last.then.step === 'character_share' && last.then.interaction).toBe('hard_question');
		}
	});
// STEP 7: Asker (D24): Given any seed, Then the question asker is one of the non-chair seats in speaking order minus the speaker of the next planned step. Given hardQuestionSlugs [] (override), Then buildPlan returns PLAN_INVALID.
	it('STEP 7: the asker is a non-chair seat other than the next speaker; no hard-question seats is invalid', () => {
		for (const seed of SEEDS.slice(0, 200)) {
			const { roster, plan } = build(seed);
			const all = labels(plan ?? []);
			const at = all.findIndex((l) => l.endsWith(':question'));
			const asker = all[at]?.split(':')[1] as string;
			const next = all.slice(at + 1).find((l) => l.includes('share:'))?.split('share:')[1]?.split(':')[0];
			expect(roster.speakingOrder).toContain(asker);
			expect([asker === CHAIR, asker === next]).toEqual([false, false]);
		}
		expect(build(SEED_A, false, { ...flow, hardQuestionSlugs: [] }).plan).toBeNull();
	});
// STEP 8: Given any seed, Then closing is a user_last_turn_meaningful conditional reflect_back, marcus closing, heather goodbye, keep_coming_back, a last_non_chair_speaker farewell, close_meeting.
	it('STEP 8: closing is locked', () => {
		for (const seed of FEW) {
			const { roster, plan } = build(seed);
			const fallback = roster.speakingOrder.find((slug) => slug !== flow.goodbyeSlug);
			expect(labels(phase(plan ?? [], 'closing'))).toEqual([
				`if:user_last_turn_meaningful:share:${CHAIR}:reflect_back`, `share:${CHAIR}:closing`, `share:${flow.goodbyeSlug}:goodbye`,
				'line:keep_coming_back', `share:last_non_chair_speaker/${fallback}:farewell`, 'close'
			]);
		}
	});
// STEP 9: Given the same seed twice, Then the two plans are deeply equal (determinism).
	it('STEP 9: the same seed builds the same plan', () => {
		for (const seed of FEW) expect(build(seed)).toEqual(build(seed));
		expect(planOf(SEEDS[0] as string)).not.toEqual(planOf(SEEDS[1] as string));
	});
// STEP 10: Given 1,000 seeds, Then greet, crosstalk and action frequencies land within tolerance of 50/40/30 per chanceScale 100.
	it('STEP 10: seeded frequencies land near 50/40/30', () => {
		const tally: Record<'greet' | 'cross' | 'action', [number, number]> = { greet: [0, 0], cross: [0, 0], action: [0, 0] };
		for (const seed of SEEDS) {
			const { roster, plan } = build(seed);
			const all = labels(plan ?? []);
			tally.greet[0] += all.filter((l) => l.startsWith('line:greet_character')).length;
			tally.greet[1] += roster.seats.length;
			tally.cross[0] += all.filter((l) => l.endsWith(':crosstalk')).length;
			tally.cross[1] += 2;
			const r1 = labels(phase(plan ?? [], 'round_1'));
			const actor1 = (r1[1]?.endsWith(':crosstalk') ? roster.speakingOrder[1] : roster.speakingOrder[0]) as string;
			const eligible = [actor1, roster.speakingOrder[4] as string].filter((slug) => !slug.startsWith('visitor-')).length;
			tally.action[0] += all.filter((l) => l.startsWith('action:')).length;
			tally.action[1] += eligible;
		}
		const rate = ([hit, all]: number[]): number => (hit as number) / (all as number);
		expect(Math.abs(rate(tally.greet) - flow.greetCharacterChancePer100 / flow.chanceScale)).toBeLessThan(0.03);
		expect(Math.abs(rate(tally.cross) - flow.crosstalkChancePer100 / flow.chanceScale)).toBeLessThan(0.04);
		expect(Math.abs(rate(tally.action) - flow.actionLineChancePer100 / flow.chanceScale)).toBeLessThan(0.04);
	});
// STEP 11: Given listeningOnly true, Then the plan has the same steps (share gates resolve to autoPass at runtime, not removed).
	it('STEP 11: listening-only keeps the same plan', () => {
		for (const seed of FEW) expect(build(seed, true).plan).toEqual(build(seed, false).plan);
	});
// STEP 12: Given the v1 roster (coreSlugs.length + visitorSeatCount seats), Then the speaking order has roundSeatCount (v1 6) unique non-chair slugs and never includes marcus.
	it('STEP 12: the speaking order holds roundSeatCount unique non-chair seats', () => {
		for (const seed of SEEDS.slice(0, 200)) {
			const { roster } = build(seed);
			expect(roster.seats).toHaveLength(flow.coreSlugs.length + flow.visitorSeatCount);
			expect(roster.speakingOrder).toHaveLength(flow.roundSeatCount);
			expect(new Set(roster.speakingOrder).size).toBe(flow.roundSeatCount);
			expect(roster.speakingOrder).not.toContain(CHAIR);
		}
	});
// STEP 13: Given any plan, Then every character_action actionIndex is within its character's actionLines length and every slug is in the roster.
	it('STEP 13: every action index fits and every slug is seated', () => {
		for (const seed of SEEDS.slice(0, 200)) {
			const { roster, plan } = build(seed);
			const seated = roster.seats.map((s) => s.slug);
			for (const raw of plan ?? []) {
				const step = raw.step === 'conditional' ? raw.then : raw;
				if (step.step === 'character_action') {
					expect(seated).toContain(step.slug);
					expect(step.actionIndex).toBeLessThan(catalog.core.find((p) => p.slug === step.slug)?.actionLines.length ?? 0);
				}
				if (step.step === 'character_share') expect(seated).toContain(step.speaker.by === 'slug' ? step.speaker.slug : step.speaker.fallback);
			}
		}
	});
// STEP 14: Seat config (D22): Given visitorSeatCount 0 or 2 with roundSeatCount 6, Then tuning-validator returns CONTENT_INVALID naming the seat rule; given the v1 values (6 and 1), Then it passes.
	it('STEP 14: the seat-count rule rejects 0 or 2 visitors and passes the v1 values', () => {
		expect([flow.roundSeatCount, flow.visitorSeatCount]).toEqual([6, 1]);
		expect(validateTuning(buildTestConfig())).toEqual({ ok: true, value: undefined });
		for (const visitorSeatCount of [0, 2]) {
			const result = validateTuning(buildTestConfig({ core: { flow: { ...flow, visitorSeatCount } } }));
			expect(result.ok ? null : result.error.code).toBe('CONTENT_INVALID');
			expect(result.ok ? '' : result.error.message).toContain('flow.visitor_seats_fill_round');
		}
	});
});
