// FILE: src/domain/beat-resolver.ts
// LAYER: 1 - Domain
// PURPOSE: Resolve the step at the cursor into the one beat the room shows next.
// ALLOWED IMPORTS: ../contracts/beat.ts, ../contracts/meeting.ts, ../contracts/character.ts, ../contracts/config.ts (MeetingFlowConfig, PauseConfig), ../contracts/result.ts, ../contracts/errors.ts, ./beat-id.ts, ./condition-evaluator.ts, ./speaker-rule-resolver.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: record: MeetingRecord; latestMeaningfulUserText: string | null (caller loads it from the entry of the last GateOutcomeFact with meaningful true; crisis-classified shares are never meaningful); flow: MeetingFlowConfig; pauses: PauseConfig
// OUTPUTS: Result<{ beat: Beat; skippedConditionCursors: readonly number[] }, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>
// STATUS: TRANSLATED
// NOTE: Planned size ~140 executable lines; crisis and heavy-ack branches stay here because they decide which beat id is current.

// SIGNATURE: resolveBeat(record: MeetingRecord, latestMeaningfulUserText: string | null, flow: MeetingFlowConfig, pauses: PauseConfig): Result<{ beat: Beat; skippedConditionCursors: readonly number[] }, Extract<DomainErrorCode, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>>

import type { Beat, BeatKind, MeetingPhase, PlannedStep, RoomLineKey } from '../contracts/beat';
import type { MeetingRecord } from '../contracts/meeting';
import type { CharacterSlug } from '../contracts/character';
import type { MeetingFlowConfig, PauseConfig } from '../contracts/config';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';
import { crisisChoiceId, crisisSupportId, formatBeatId, heavyAckId, ROOM_SUBJECT, roomLineSubject } from './beat-id';
import { evaluateCondition } from './condition-evaluator';
import { resolveSpeaker } from './speaker-rule-resolver';

export function resolveBeat(
	record: MeetingRecord,
	latestMeaningfulUserText: string | null,
	flow: MeetingFlowConfig,
	pauses: PauseConfig
): Result<{ beat: Beat; skippedConditionCursors: readonly number[] }, Extract<DomainErrorCode, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>> {
	const state = record.state;
	const plan = state.plan;

// STEP 1: Validate: state.schemaVersion is 1, else STATE_INVALID; 0 <= cursor <= plan.length, else CURSOR_OUT_OF_RANGE. status 'in_crisis' must match crisis.active true, and status 'finished' must match cursor === plan.length; any other pairing is STATE_INVALID.
	if (state.schemaVersion !== 1) return fail('STATE_INVALID');
	if (!Number.isInteger(state.cursor) || state.cursor < 0 || state.cursor > plan.length) return fail('CURSOR_OUT_OF_RANGE');
	if ((state.status === 'in_crisis') !== state.crisis.active) return fail('STATE_INVALID');
	if (state.status === 'finished' && state.cursor !== plan.length) return fail('STATE_INVALID');
// STEP 2: Crisis first: if state.crisis.active, ignore the planned step. resumeCursor must be an integer 0..plan.length - 1 and trigger non-null, else STATE_INVALID. supportShown false -> Beat crisis_support { trigger } with id beat-id.crisisSupportId(resumeCursor, supportCount). supportShown true -> Beat crisis_choice { trigger } with id beat-id.crisisChoiceId(resumeCursor, supportCount). cursor on the beat = resumeCursor; phase = plan[resumeCursor].phase (the interrupted step's phase).
	if (state.crisis.active) {
		const { resumeCursor, trigger, supportShown, supportCount } = state.crisis;
		const interrupted = resumeCursor === null ? undefined : plan[resumeCursor];
		if (resumeCursor === null || !Number.isInteger(resumeCursor) || interrupted === undefined || trigger === null) return fail('STATE_INVALID');
		const base = { cursor: resumeCursor, phase: interrupted.phase };
		const beat: Beat = supportShown
			? { ...base, kind: 'crisis_choice', trigger, id: crisisChoiceId(resumeCursor, supportCount), pauseAfterMs: pauses.afterBeatMs.crisis_choice }
			: { ...base, kind: 'crisis_support', trigger, id: crisisSupportId(resumeCursor, supportCount), pauseAfterMs: pauses.afterBeatMs.crisis_support };
		return ok(beat, []);
	}
// STEP 3: Finished: if cursor === plan.length, return the 'finished' beat with id beat-id.formatBeatId(plan.length, 'finished', 'room') and phase 'finished', whatever the status. The resolver never returns MEETING_FINISHED; only intent-guard.ts does, for intents that arrive after status 'finished'.
	if (state.cursor === plan.length) return ok(finishedBeat(plan.length, pauses), []);
// STEP 4: Heavy acknowledgment interrupt: if state.pendingHeavyAck is set, its cursor must equal state.cursor (else STATE_INVALID). Return character_share { slug: flow.chairSlug, interaction: 'heavy_ack' } at that cursor with id beat-id.heavyAckId(cursor, entryId). The planned step at this cursor waits until the ack completes or is skipped.
	const pending = state.pendingHeavyAck;
	if (pending !== null) {
		const step = plan[state.cursor];
		if (pending.cursor !== state.cursor || step === undefined) return fail('STATE_INVALID');
		return ok({
			kind: 'character_share', slug: flow.chairSlug, interaction: 'heavy_ack', id: heavyAckId(pending.cursor, pending.entryId),
			cursor: pending.cursor, phase: step.phase, pauseAfterMs: pauseFor(pauses, 'character_share')
		}, []);
	}
// STEP 5: Conditional steps: starting at state.cursor, while plan[c] is a 'conditional', evaluate it with condition-evaluator.ts. True -> resolve its `then` step at cursor c. False -> append c to skippedConditionCursors and look at c + 1. If c reaches plan.length, return the finished beat of STEP 3 with the skips so far.
	const skipped: number[] = [];
	let cursor = state.cursor;
	let step = plan[cursor];
	while (step !== undefined && step.step === 'conditional') {
		if (evaluateCondition(step.condition, record, flow)) break;
		skipped.push(cursor);
		cursor += 1;
		step = plan[cursor];
	}
	if (step === undefined) return ok(finishedBeat(plan.length, pauses), skipped);
	const resolved = step.step === 'conditional' ? step.then : step;
// STEP 6: Skips are durable through the caller, never re-evaluated: the caller turns each skipped cursor c into { key: { meetingId, beatId: beat-id.skipBeatId(c, plan[c].condition) }, outcome: { kind: 'condition_skipped' } } in CommitBeatInput.skipOutcomes, and sets nextState.cursor = beat.cursor in the same commit that persists the beat.
	// The caller commits one condition_skipped outcome per skipped cursor and moves state.cursor to beat.cursor.
// STEP 7: Map the step at cursor c to a beat whose cursor is c. room_line -> Beat room_line { lineKey, subjectSlug }. character_action -> Beat character_action { slug, actionIndex }. topic_choice -> Beat topic_choice. close_meeting -> Beat close_meeting. Ids from beat-id.formatBeatId with the subject rules in beat-id.ts STEP 2.
	const beat = mapStep(resolved, cursor, record, latestMeaningfulUserText, flow, pauses);
// STEP 8: character_share -> resolve the speaker with speaker-rule-resolver.ts. nextPlannedSpeaker = the slug of the first character_share step after c (looking through a conditional's `then`) when that step uses a 'slug' rule, else null. Beat { kind: 'character_share', slug, interaction }.
	// character_share speakers are resolved in mapStep through speaker-rule-resolver.ts.
// STEP 9: user_gate -> Beat { gate, promptKey, passAllowed: gate === 'share', autoPass: gate === 'share' && intake.listeningOnly }. The introduction gate never auto-passes and never allows pass.
	// user_gate passAllowed / autoPass are set in mapStep.
// STEP 10: pauseAfterMs: pauses.afterRoomLineMs[lineKey] when the beat is a room_line and the key is present; otherwise pauses.afterBeatMs[beat.kind]. No literal durations here.
	// pauseAfterMs is set per beat kind in mapStep through pauseFor.
	return ok(beat, skipped);
}

function mapStep(
	step: Exclude<PlannedStep, { step: 'conditional' }>,
	cursor: number,
	record: MeetingRecord,
	latestText: string | null,
	flow: MeetingFlowConfig,
	pauses: PauseConfig
): Beat {
// STEP 11: phase on a plan beat = that planned step's phase.
	const base = { cursor, phase: step.phase };
	switch (step.step) {
		case 'room_line':
			return {
				...base, kind: 'room_line', lineKey: step.lineKey, subjectSlug: step.subjectSlug, pauseAfterMs: pauseFor(pauses, 'room_line', step.lineKey),
				id: formatBeatId(cursor, 'room_line', roomLineSubject(step.lineKey, step.subjectSlug))
			};
		case 'character_action':
			return {
				...base, kind: 'character_action', slug: step.slug, actionIndex: step.actionIndex, pauseAfterMs: pauseFor(pauses, 'character_action'),
				id: formatBeatId(cursor, 'character_action', step.slug)
			};
		case 'topic_choice':
			return { ...base, kind: 'topic_choice', pauseAfterMs: pauseFor(pauses, 'topic_choice'), id: formatBeatId(cursor, 'topic_choice', ROOM_SUBJECT) };
		case 'close_meeting':
			return { ...base, kind: 'close_meeting', pauseAfterMs: pauseFor(pauses, 'close_meeting'), id: formatBeatId(cursor, 'close_meeting', ROOM_SUBJECT) };
		case 'user_gate': {
			const isShare = step.gate === 'share';
			return {
				...base, kind: 'user_gate', gate: step.gate, promptKey: step.promptKey, passAllowed: isShare,
				autoPass: isShare && record.intake.listeningOnly, pauseAfterMs: pauseFor(pauses, 'user_gate'), id: formatBeatId(cursor, 'user_gate', step.gate)
			};
		}
		case 'character_share': {
			const next = nextPlannedSpeaker(record.state.plan, cursor);
			const slug = resolveSpeaker(step.speaker, record.state, record.roster, latestText, next, flow);
			return {
				...base, kind: 'character_share', slug, interaction: step.interaction, pauseAfterMs: pauseFor(pauses, 'character_share'),
				id: formatBeatId(cursor, 'character_share', slug)
			};
		}
	}
}

function nextPlannedSpeaker(plan: readonly PlannedStep[], cursor: number): CharacterSlug | null {
	for (const planned of plan.slice(cursor + 1)) {
		const step = planned.step === 'conditional' ? planned.then : planned;
		if (step.step !== 'character_share') continue;
		return step.speaker.by === 'slug' ? step.speaker.slug : null;
	}
	return null;
}

function pauseFor(pauses: PauseConfig, kind: BeatKind, lineKey: RoomLineKey | null = null): number {
	const override = lineKey === null ? undefined : pauses.afterRoomLineMs[lineKey];
	return override ?? pauses.afterBeatMs[kind];
}

function finishedBeat(planLength: number, pauses: PauseConfig): Beat {
	const phase: MeetingPhase = 'finished';
	return { kind: 'finished', id: formatBeatId(planLength, 'finished', ROOM_SUBJECT), cursor: planLength, phase, pauseAfterMs: pauses.afterBeatMs.finished };
}

function ok(beat: Beat, skippedConditionCursors: readonly number[]): Result<{ beat: Beat; skippedConditionCursors: readonly number[] }, never> {
	return { ok: true, value: { beat, skippedConditionCursors } };
}

function fail(code: Extract<DomainErrorCode, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>): Result<never, Extract<DomainErrorCode, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>> {
	return { ok: false, error: { code, message: code, retryAfterMs: null } };
}
// STEP 12: Determinism and idempotency: the result depends only on the stored record and the stored latest user text, so two requests for the same cursor build the same BeatId. The browser never decides a speaker or order.
// Everything above reads only the stored record and the stored latest user text.
// STEP 13: This function never mutates the record; the caller persists the returned beat in state.activeBeat before any broadcast.
// The record is never mutated; every beat is a new object.
