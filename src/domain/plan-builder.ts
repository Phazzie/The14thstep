// FILE: src/domain/plan-builder.ts
// LAYER: 1 - Domain
// PURPOSE: Write the full ordered step list for one meeting from the locked beat sequence.
// ALLOWED IMPORTS: ../contracts/beat.ts, ../contracts/character.ts, ../contracts/config.ts (MeetingFlowConfig, SeedHashConfig), ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ./seeded-choice.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: roster: Roster; seed: MeetingSeed; listeningOnly: boolean; flow: MeetingFlowConfig (chairSlug, readerSlug, goodbyeSlug, hardQuestionSlugs, roundSeatCount, chanceScale, greetCharacterChancePer100, crosstalkChancePer100, actionLineChancePer100); actionCounts: Readonly<Record<CharacterSlug, number>> (actionLines.length per seated character); hash: SeedHashConfig
// OUTPUTS: Result<readonly PlannedStep[], 'PLAN_INVALID'>
// STATUS: TRANSLATED
// NOTE: Expected ~170 executable lines; if the round builders pass 200, split them into plan-rounds.ts in this layer.

// SIGNATURE: buildPlan(roster: Roster, seed: MeetingSeed, listeningOnly: boolean, flow: MeetingFlowConfig, actionCounts: Readonly<Record<CharacterSlug, number>>, hash: SeedHashConfig): Result<readonly PlannedStep[], Extract<DomainErrorCode, 'PLAN_INVALID'>>

import type { GatePromptKey, Interaction, MeetingPhase, PlannedStep, RoomLineKey, SeedLabel } from '../contracts/beat';
import type { CharacterSlug, Roster } from '../contracts/character';
import type { MeetingFlowConfig, SeedHashConfig } from '../contracts/config';
import type { MeetingSeed } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';
import { pickIndex, roll } from './seeded-choice';

/** The named seat slots every round template fills: index 0 is seat A, index 1 is seat B. */
const SEAT_SLOTS = [0, 1] as const;

/** The round templates in meeting order (STEP 7). Their count times SEAT_SLOTS.length must equal flow.roundSeatCount. */
const ROUND_TEMPLATES = [buildRoundOne, buildRoundTwo, buildRoundThree] as const;

export function buildPlan(
	roster: Roster,
	seed: MeetingSeed,
	listeningOnly: boolean,
	flow: MeetingFlowConfig,
	actionCounts: Readonly<Record<CharacterSlug, number>>,
	hash: SeedHashConfig
): Result<readonly PlannedStep[], Extract<DomainErrorCode, 'PLAN_INVALID'>> {

// STEP 1: Validate, else PLAN_INVALID: roster.speakingOrder.length === flow.roundSeatCount, and roundSeatCount equals the number of round templates x the named seat slots per template (both counted from the templates below, never typed; v1 3 x 2 = 6), so each non-chair seat is named exactly once across the rounds; chairSlug, readerSlug, goodbyeSlug and every hardQuestionSlugs entry are seated; hardQuestionSlugs is non-empty.
	const order = roster.speakingOrder;
	const seated = new Set<CharacterSlug>(roster.seats.map((seat) => seat.slug));
	if (order.length !== flow.roundSeatCount || flow.roundSeatCount !== ROUND_TEMPLATES.length * SEAT_SLOTS.length) return invalid();
	const named: CharacterSlug[] = [flow.chairSlug, flow.readerSlug, flow.goodbyeSlug, ...flow.hardQuestionSlugs];
	if (flow.hardQuestionSlugs.length === 0 || !named.every((slug) => seated.has(slug))) return invalid();
// STEP 2: Seeded labels: every draw uses a SeedLabel from contracts/beat.ts, optionally suffixed with ':' plus a slug or the round's MeetingPhase value (a contract discriminator, so no digit literal is written): 'greet_character:<slug>', 'crosstalk:<phase>', 'action_line:<phase>', 'action_index:<phase>', 'asker', 'hard_question'. Every roll passes flow.chanceScale as the scale.
	const draws = makeDraws(seed, flow, hash);
// STEP 3: Opening (phase 'opening'), exact order: room_line empty_chair; character_share {by slug chair} 'opening'; room_line moment_of_silence; room_line reading_setup; character_share {by slug reader} 'reading'.
	const chair = flow.chairSlug;
	const plan: PlannedStep[] = [
		room('opening', 'empty_chair'),
		share('opening', chair, 'opening'),
		room('opening', 'moment_of_silence'),
		room('opening', 'reading_setup'),
		share('opening', flow.readerSlug, 'reading')
	];
// STEP 4: Introductions (phase 'introductions'): room_line introductions_header; then for each seat in seatOrder: character_share {slug} 'introduction', followed by room_line greet_character (subjectSlug = that seat) only when roll(seed, 'greet_character:<slug>', flow.chanceScale, hash) < flow.greetCharacterChancePer100.
	plan.push(room('introductions', 'introductions_header'));
	for (const seat of [...roster.seats].sort((x, y) => x.seatOrder - y.seatOrder)) {
		plan.push(share('introductions', seat.slug, 'introduction'));
		if (draws.chance(seedLabel('greet_character', seat.slug), flow.greetCharacterChancePer100)) {
			plan.push(room('introductions', 'greet_character', seat.slug));
		}
	}
// STEP 5: Then room_line room_settles; user_gate { gate: 'introduction', promptKey: 'introduce' } (listening-only people still introduce; no pass); room_line greet_user; conditional { condition: 'user_is_newcomer', then: room_line newcomer_nod }.
	plan.push(
		room('introductions', 'room_settles'),
		gate('introductions', 'introduction', 'introduce'),
		room('introductions', 'greet_user'),
		{ step: 'conditional', phase: 'introductions', condition: 'user_is_newcomer', then: room('introductions', 'newcomer_nod') }
	);
// STEP 6: Topic (phase 'topic'): character_share {chair} 'topic_ask'; topic_choice; character_share {chair} 'topic_ack'.
	plan.push(share('topic', chair, 'topic_ask'), { step: 'topic_choice', phase: 'topic' }, share('topic', chair, 'topic_ack'));
// STEP 7: Round seats: order = roster.speakingOrder. Rounds are iterated as an ordered list of three round templates (round_1, round_2, round_3); each names two seat slots, A and B. Round i (its index in that list) uses A = order[i x slotsPerTemplate] and B = order[i x slotsPerTemplate + 1], so v1 rounds use order[0]/order[1], order[2]/order[3], order[4]/order[5], exactly as BLUEPRINT 0.4's table shows. Across rounds 1 to 3 each non-chair seat gives exactly ONE respond_to share; there is no rotation and no seat repeats in a later round.
	const questioners = pickQuestioners(order, flow, draws);
	if (questioners === null) return invalid();
	const ctx = roundContext(draws, flow, actionCounts, questioners.asker, questioners.hardSlug);
	for (let round = 0; round < ROUND_TEMPLATES.length; round += 1) {
		const seatA = order[round * SEAT_SLOTS.length + SEAT_SLOTS[0]];
		const seatB = order[round * SEAT_SLOTS.length + SEAT_SLOTS[1]];
		const template = ROUND_TEMPLATES[round];
		if (seatA === undefined || seatB === undefined || template === undefined) return invalid();
		plan.push(...template(seatA, seatB, ctx));
	}
// STEP 8: Optional action step (rounds 1 and 3): include when roll(seed, 'action_line:<phase>', flow.chanceScale, hash) < flow.actionLineChancePer100; actor = the speaker of the step just before it; actionIndex = pickIndex(seed, 'action_index:<phase>', actionCounts[actor], hash). Omit the step when actionCounts[actor] is 0, so pickIndex never sees n = 0.
	// See actionStep below: rounds 1 and 3 call it with the speaker of the step just before.
// STEP 9: Round 1 (phase 'round_1'): A 'respond_to'; [B 'crosstalk' when roll(seed, 'crosstalk:round_1', ...) < flow.crosstalkChancePer100]; [action step]; B 'respond_to'; user_gate share 'what_comes_up'.
	// See buildRoundOne below.
// STEP 10: Round 2 (phase 'round_2'): character_share { by: 'parallel_story_or', fallback: A } 'respond_to'; [B 'crosstalk', label 'crosstalk:round_2']; B 'respond_to'; asker 'question'; user_gate share 'how_does_this_land'; conditional { 'hard_question_due', then: character_share {slug = hardSlug} 'hard_question' }.
	// See buildRoundTwo below.
// STEP 11: Hard question and asker: hardSlug = flow.hardQuestionSlugs[pickIndex(seed, 'hard_question', hardQuestionSlugs.length, hash)]. Asker candidates = roster.speakingOrder (the non-chair seats in speaking order) minus hardSlug, the speaker of the next planned character step; n = candidates.length; n = 0 -> PLAN_INVALID; asker = candidates[pickIndex(seed, 'asker', n, hash)].
	// See pickQuestioners below; it runs before the rounds are built (STEP 7).
// STEP 12: Round 3 (phase 'round_3'): A 'respond_to'; [action step]; B 'respond_to'; character_share {chair} 'respond_to'; user_gate share 'anything_before_close'.
	// See buildRoundThree below.
// STEP 13: Closing (phase 'closing'): conditional { 'user_last_turn_meaningful', then: character_share {chair} 'reflect_back' }; character_share {chair} 'closing'; character_share {by slug goodbyeSlug} 'goodbye'; room_line keep_coming_back; character_share { by: 'last_non_chair_speaker', fallback: farewellFallback } 'farewell'; close_meeting.
	const farewellFallback = order.find((slug) => slug !== flow.goodbyeSlug);
	if (farewellFallback === undefined) return invalid();
	plan.push(
		{ step: 'conditional', phase: 'closing', condition: 'user_last_turn_meaningful', then: share('closing', chair, 'reflect_back') },
		share('closing', chair, 'closing'),
		share('closing', flow.goodbyeSlug, 'goodbye'),
		room('closing', 'keep_coming_back'),
		{ step: 'character_share', phase: 'closing', speaker: { by: 'last_non_chair_speaker', fallback: farewellFallback }, interaction: 'farewell' },
		{ step: 'close_meeting', phase: 'closing' }
	);
// STEP 14: farewellFallback = the first slug in roster.speakingOrder that is not flow.goodbyeSlug (never the chair, never the person who just said the group goodbye); none -> PLAN_INVALID. The rule itself reads the last non-chair speaker from before the closing phase (speaker-rule-resolver.ts).
	// farewellFallback above: the first speaking-order slug that is not the goodbye seat (speakingOrder never holds the chair).
// STEP 15: listeningOnly does NOT change the plan: share gates stay so cursors are identical for every meeting shape, and beat-resolver serves them with autoPass true. The hard_question condition reads listeningOnly at runtime.
	// listeningOnly is read at runtime by beat-resolver (autoPass) and condition-evaluator (hard_question_due), never here.
	void listeningOnly;
// STEP 16: No 'finished' step is written: cursor === plan.length means finished, and beat-resolver returns the finished beat.
	// cursor === plan.length is the finished state; no 'finished' step exists.
// STEP 17: Final check: every character_share slug / fallback and every character_action slug is in roster.seats, and every actionIndex < actionCounts[slug]; else PLAN_INVALID. Return ok(plan). The plan is written once and never regenerated, reordered or extended.
	if (!plan.every((step) => stepIsValid(step, seated, actionCounts))) return invalid();
	return { ok: true, value: plan };
}

function makeDraws(seed: MeetingSeed, flow: MeetingFlowConfig, hash: SeedHashConfig) {
	return {
		chance: (label: string, chancePer100: number): boolean => roll(seed, label, flow.chanceScale, hash) < chancePer100,
		pick: (label: string, n: number): number => pickIndex(seed, label, n, hash)
	};
}

function seedLabel(base: SeedLabel, suffix: string): string {
	return `${base}:${suffix}`;
}

function invalid(): Result<readonly PlannedStep[], Extract<DomainErrorCode, 'PLAN_INVALID'>> {
	return { ok: false, error: { code: 'PLAN_INVALID', message: 'PLAN_INVALID', retryAfterMs: null } };
}

function room(phase: MeetingPhase, lineKey: RoomLineKey, subjectSlug: CharacterSlug | null = null): Exclude<PlannedStep, { step: 'conditional' }> {
	return { step: 'room_line', phase, lineKey, subjectSlug };
}

function share(phase: MeetingPhase, slug: CharacterSlug, interaction: Interaction): Exclude<PlannedStep, { step: 'conditional' }> {
	return { step: 'character_share', phase, speaker: { by: 'slug', slug }, interaction };
}

function gate(phase: MeetingPhase, kind: 'introduction' | 'share', promptKey: GatePromptKey): PlannedStep {
	return { step: 'user_gate', phase, gate: kind, promptKey };
}

function actionStep(phase: MeetingPhase, actor: CharacterSlug, ctx: ReturnType<typeof roundContext>): PlannedStep[] {
	const count = ctx.actionCounts[actor] ?? 0;
	if (count < 1 || !ctx.draws.chance(seedLabel('action_line', phase), ctx.flow.actionLineChancePer100)) return [];
	return [{ step: 'character_action', phase, slug: actor, actionIndex: ctx.draws.pick(seedLabel('action_index', phase), count) }];
}

/** The shared inputs every round builder reads. */
function roundContext(draws: ReturnType<typeof makeDraws>, flow: MeetingFlowConfig, actionCounts: Readonly<Record<CharacterSlug, number>>, asker: CharacterSlug, hardSlug: CharacterSlug) {
	return { draws, flow, actionCounts, asker, hardSlug };
}

function crosstalk(phase: MeetingPhase, seatB: CharacterSlug, ctx: ReturnType<typeof roundContext>): PlannedStep[] {
	return ctx.draws.chance(seedLabel('crosstalk', phase), ctx.flow.crosstalkChancePer100) ? [share(phase, seatB, 'crosstalk')] : [];
}

function buildRoundOne(seatA: CharacterSlug, seatB: CharacterSlug, ctx: ReturnType<typeof roundContext>): PlannedStep[] {
	const phase: MeetingPhase = 'round_1';
	const cross = crosstalk(phase, seatB, ctx);
	const actor = cross.length > 0 ? seatB : seatA;
	return [share(phase, seatA, 'respond_to'), ...cross, ...actionStep(phase, actor, ctx), share(phase, seatB, 'respond_to'), gate(phase, 'share', 'what_comes_up')];
}

function buildRoundTwo(seatA: CharacterSlug, seatB: CharacterSlug, ctx: ReturnType<typeof roundContext>): PlannedStep[] {
	const phase: MeetingPhase = 'round_2';
	return [
		{ step: 'character_share', phase, speaker: { by: 'parallel_story_or', fallback: seatA }, interaction: 'respond_to' },
		...crosstalk(phase, seatB, ctx),
		share(phase, seatB, 'respond_to'),
		share(phase, ctx.asker, 'question'),
		gate(phase, 'share', 'how_does_this_land'),
		{ step: 'conditional', phase, condition: 'hard_question_due', then: share(phase, ctx.hardSlug, 'hard_question') }
	];
}

function buildRoundThree(seatA: CharacterSlug, seatB: CharacterSlug, ctx: ReturnType<typeof roundContext>): PlannedStep[] {
	const phase: MeetingPhase = 'round_3';
	return [
		share(phase, seatA, 'respond_to'),
		...actionStep(phase, seatA, ctx),
		share(phase, seatB, 'respond_to'),
		share(phase, ctx.flow.chairSlug, 'respond_to'),
		gate(phase, 'share', 'anything_before_close')
	];
}

function pickQuestioners(order: readonly CharacterSlug[], flow: MeetingFlowConfig, draws: ReturnType<typeof makeDraws>): { asker: CharacterSlug; hardSlug: CharacterSlug } | null {
	const hardSlug = flow.hardQuestionSlugs[draws.pick('hard_question', flow.hardQuestionSlugs.length)];
	if (hardSlug === undefined) return null;
	const candidates = order.filter((slug) => slug !== hardSlug);
	if (candidates.length === 0) return null;
	const asker = candidates[draws.pick('asker', candidates.length)];
	return asker === undefined ? null : { asker, hardSlug };
}

function stepIsValid(step: PlannedStep, seated: ReadonlySet<CharacterSlug>, actionCounts: Readonly<Record<CharacterSlug, number>>): boolean {
	switch (step.step) {
		case 'conditional':
			return stepIsValid(step.then, seated, actionCounts);
		case 'character_share':
			return seated.has(step.speaker.by === 'slug' ? step.speaker.slug : step.speaker.fallback);
		case 'character_action':
			return seated.has(step.slug) && Number.isInteger(step.actionIndex) && step.actionIndex >= 0 && step.actionIndex < (actionCounts[step.slug] ?? 0);
		case 'room_line':
			return step.subjectSlug === null || seated.has(step.subjectSlug);
		default:
			return true;
	}
}
// STEP 18: Every chance threshold and the chance scale come from MeetingFlowConfig; no number other than 0 and 1 is written here.
