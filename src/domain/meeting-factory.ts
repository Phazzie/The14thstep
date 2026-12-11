// FILE: src/domain/meeting-factory.ts
// LAYER: 1 - Domain
// PURPOSE: Assemble a brand-new meeting record at state version 0.
// ALLOWED IMPORTS: ../contracts/meeting.ts, ../contracts/ids.ts, ../contracts/intake.ts, ../contracts/character.ts (Roster), ../contracts/beat.ts (PlannedStep), ../contracts/safety.ts (CrisisState, SafetyLevel), ../contracts/result.ts, ../contracts/errors.ts, ./crisis-transition.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: meetingId: MeetingId; ownerId: ViewerId; seed: MeetingSeed; now: EpochMs; intake: UserIntake; roster: Roster; plan: readonly PlannedStep[]; intakeSafetyLevel: SafetyLevel (safety-classifier.ts result for intake.mindText, from start-meeting); forgetGeneration: number (the owner's forget generation read by start-meeting, -1 when unknown; added 2026-12-11, AUDIT X4)
// OUTPUTS: Result<MeetingRecord, 'STATE_INVALID'> with state.version 0, also when intake starts in crisis
// STATUS: TRANSLATED

// SIGNATURE: createMeetingRecord(input: { meetingId: MeetingId; ownerId: ViewerId; seed: MeetingSeed; now: EpochMs; intake: UserIntake; roster: Roster; plan: readonly PlannedStep[]; intakeSafetyLevel: SafetyLevel; forgetGeneration: number }): Result<MeetingRecord, Extract<DomainErrorCode, 'STATE_INVALID'>>

import type { MeetingRecord, MeetingState } from '../contracts/meeting';
import type { EpochMs, MeetingId, MeetingSeed, ViewerId } from '../contracts/ids';
import type { UserIntake } from '../contracts/intake';
import type { Roster } from '../contracts/character';
import type { PlannedStep } from '../contracts/beat';
import type { CrisisState, SafetyLevel } from '../contracts/safety';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';
import { enterCrisis } from './crisis-transition';

export function createMeetingRecord(input: {
	meetingId: MeetingId;
	ownerId: ViewerId;
	seed: MeetingSeed;
	now: EpochMs;
	intake: UserIntake;
	roster: Roster;
	plan: readonly PlannedStep[];
	intakeSafetyLevel: SafetyLevel;
	forgetGeneration: number;
}): Result<MeetingRecord, Extract<DomainErrorCode, 'STATE_INVALID'>> {
	const { plan, now, intakeSafetyLevel } = input;

// STEP 1: plan must be non-empty, else STATE_INVALID.
	const first = plan[0];
	if (first === undefined) return invalid();
// STEP 2: crisis = { active: false, trigger: null, resumeCursor: null, resourcesExpanded: false, intakeHandled: false, supportShown: false, supportCount: 0 }.
	const crisis: CrisisState = {
		active: false, trigger: null, resumeCursor: null, resourcesExpanded: false, intakeHandled: false, supportShown: false, supportCount: 0
	};
// STEP 3: state = { schemaVersion: 1, version: 0, status: 'active', phase: plan[0].phase, plan, cursor: 0, activeBeat: null, topic: null, gateOutcomes: [], lastCharacterSpeaker: null, lastNonChairSpeaker: null, hardQuestionAsked: false, pendingHeavyAck: null, crisis, summaryEntryId: null, closeReason: null, intakeSafetyLevel, expansionAttemptedEntryIds: [], lastActivityAt: now }.
	let state: MeetingState = {
		schemaVersion: 1, version: 0, status: 'active', phase: first.phase, plan, cursor: 0, activeBeat: null, topic: null,
		gateOutcomes: [], lastCharacterSpeaker: null, lastNonChairSpeaker: null, hardQuestionAsked: false, pendingHeavyAck: null,
		crisis, summaryEntryId: null, closeReason: null, intakeSafetyLevel, expansionAttemptedEntryIds: [], lastActivityAt: now
	};
// STEP 4: intakeSafetyLevel 'crisis': replace state with crisis-transition.enterCrisis(state, { source: 'intake' }, now). That function never changes version, so the record is still created at version 0 and the first beat the resolver serves is crisis_support. An err from it is returned as STATE_INVALID.
	if (intakeSafetyLevel === 'crisis') {
		const entered = enterCrisis(state, { source: 'intake' }, now);
		if (!entered.ok) return invalid();
		state = entered.value;
	}
// STEP 5: intakeSafetyLevel 'heavy' sets no pendingHeavyAck (there is no share entry to acknowledge); it is stored so that every prompt builder leaves mindText out (only 'normal' lets mindText into a prompt).
	// 'heavy' intake is stored in intakeSafetyLevel only; no pendingHeavyAck is set.
// STEP 6: Return ok({ id: meetingId, ownerId, createdAt: now, seed, intake, roster, state }). (Changed 2026-12-11, AUDIT X4) The record also carries forgetGeneration exactly as given.
	const { forgetGeneration } = input;
	return { ok: true, value: { id: input.meetingId, ownerId: input.ownerId, createdAt: now, forgetGeneration, seed: input.seed, intake: input.intake, roster: input.roster, state } };
}

function invalid(): Result<MeetingRecord, Extract<DomainErrorCode, 'STATE_INVALID'>> {
	return { ok: false, error: { code: 'STATE_INVALID', message: 'STATE_INVALID', retryAfterMs: null } };
}
// STEP 7: activeBeat stays null: the first advance resolves and persists the first beat before anything is broadcast.
// activeBeat stays null; the first advance resolves and persists the first beat.
