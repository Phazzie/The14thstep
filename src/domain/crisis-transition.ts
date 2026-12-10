// FILE: src/domain/crisis-transition.ts
// LAYER: 1 - Domain
// PURPOSE: Apply one crisis lifecycle transition to meeting state.
// ALLOWED IMPORTS: ../contracts/meeting.ts, ../contracts/safety.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: state: MeetingState; trigger: CrisisTrigger (enterCrisis only); now: EpochMs
// OUTPUTS: each function -> Result<MeetingState, 'MEETING_FINISHED' | 'NOT_IN_CRISIS' | 'STATE_INVALID'>; version is copied unchanged
// STATUS: TRANSLATED
// NOTE: The four functions are the four edges of one lifecycle (contracts/safety.ts): enterCrisis -> markSupportShown -> resumeFromCrisis or stayWithSupport. This file is the only writer of CrisisState fields.

// SIGNATURE: enterCrisis(state: MeetingState, trigger: CrisisTrigger, now: EpochMs): Result<MeetingState, DomainErrorCode>; markSupportShown(state: MeetingState, now: EpochMs): Result<MeetingState, DomainErrorCode>; resumeFromCrisis(state: MeetingState, now: EpochMs): Result<MeetingState, DomainErrorCode>; stayWithSupport(state: MeetingState, now: EpochMs): Result<MeetingState, DomainErrorCode>

import type { MeetingState } from '../contracts/meeting';
import type { CrisisTrigger } from '../contracts/safety';
import type { EpochMs } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';

// STEP 1: No function here changes state.version. Only src/application/commit-then-broadcast.ts stamps it, once per commit; meeting-factory.ts applies enterCrisis at version 0 and the record is created at version 0.
// version is copied by every spread below and never assigned.
// STEP 2: enterCrisis guards: status 'finished' -> MEETING_FINISHED. trigger.source 'intake' when crisis.intakeHandled is true -> STATE_INVALID (stored intake never retriggers support). crisis.active already true -> return ok(state) unchanged; the caller sees crisis.active and commits nothing, so a second help press never stacks a second support beat.
export function enterCrisis(state: MeetingState, trigger: CrisisTrigger, now: EpochMs): Result<MeetingState, DomainErrorCode> {
	if (state.status === 'finished') return fail('MEETING_FINISHED');
	if (trigger.source === 'intake' && state.crisis.intakeHandled) return fail('STATE_INVALID');
	if (state.crisis.active) return { ok: true, value: state };
// STEP 3: enterCrisis resume point: resumeCursor = state.cursor, which by caller order is the first planned step not yet finished. share trigger: the input is the state completeBeat returned for the gate, so cursor is already the gate's cursor + 1. help trigger: activeBeat must be null or have activeBeat.cursor === state.cursor, else STATE_INVALID. intake trigger: cursor is 0 at creation.
	const active = state.activeBeat;
	if (trigger.source === 'help_request' && active !== null && active.cursor !== state.cursor) return fail('STATE_INVALID');
	const resumeCursor = state.cursor;
// STEP 4: enterCrisis otherwise: status 'in_crisis'; crisis = { active: true, trigger, resumeCursor, resourcesExpanded: true, intakeHandled unchanged, supportShown: false, supportCount unchanged }; activeBeat = null so beat-resolver serves crisis_support next; pendingHeavyAck = null (crisis outranks heavy); lastActivityAt = now.
	return {
		ok: true,
		value: {
			...state,
			status: 'in_crisis',
			crisis: { ...state.crisis, active: true, trigger, resumeCursor, resourcesExpanded: true, supportShown: false },
			activeBeat: null,
			pendingHeavyAck: null,
			lastActivityAt: now
		}
	};
}
// STEP 5: enterCrisis knows nothing about beat claims. The workflow that enters crisis releases any live claim it holds before committing, so the interrupted beat can be claimed again after resume (contracts/safety.ts note).
// Claim release belongs to the workflow that enters crisis.
// STEP 6: markSupportShown (run-crisis-beat commits the one crisis_script entry in the same commit): requires crisis.active else NOT_IN_CRISIS; supportShown already true -> STATE_INVALID. Set supportShown = true, supportCount = supportCount + 1, intakeHandled = true when trigger.source is 'intake'; activeBeat = null so the resolver serves crisis_choice; lastActivityAt = now. Status stays 'in_crisis'.
export function markSupportShown(state: MeetingState, now: EpochMs): Result<MeetingState, DomainErrorCode> {
	const crisis = state.crisis;
	if (!crisis.active) return fail('NOT_IN_CRISIS');
	if (crisis.supportShown) return fail('STATE_INVALID');
	const intakeHandled = crisis.intakeHandled || crisis.trigger?.source === 'intake';
	return {
		ok: true,
		value: { ...state, crisis: { ...crisis, supportShown: true, supportCount: crisis.supportCount + 1, intakeHandled }, activeBeat: null, lastActivityAt: now }
	};
}
// STEP 7: resumeFromCrisis: requires crisis.active else NOT_IN_CRISIS; supportShown false -> STATE_INVALID (the choice comes only after support). Set crisis.active = false, resumeCursor = null; trigger, supportShown, supportCount, intakeHandled kept; resourcesExpanded stays true (monotonic). status = 'active', cursor = the saved resumeCursor, phase = plan[cursor].phase, activeBeat = null so the interrupted step is re-resolved fresh; lastActivityAt = now.
export function resumeFromCrisis(state: MeetingState, now: EpochMs): Result<MeetingState, DomainErrorCode> {
	const crisis = state.crisis;
	if (!crisis.active) return fail('NOT_IN_CRISIS');
	const cursor = crisis.resumeCursor;
	const step = cursor === null ? undefined : state.plan[cursor];
	if (!crisis.supportShown || cursor === null || step === undefined) return fail('STATE_INVALID');
	return {
		ok: true,
		value: {
			...state,
			status: 'active',
			cursor,
			phase: step.phase,
			crisis: { ...crisis, active: false, resumeCursor: null, resourcesExpanded: true },
			activeBeat: null,
			lastActivityAt: now
		}
	};
}
// STEP 8: stayWithSupport (ends the meeting gently, BLUEPRINT 7.3 default): requires crisis.active else NOT_IN_CRISIS; supportShown false -> STATE_INVALID. Set crisis.active = false, resumeCursor = null, resourcesExpanded stays true; status = 'finished', closeReason = 'stayed_with_support', summaryEntryId = null, cursor = plan.length, phase = 'finished' (so beat-resolver serves the finished beat), activeBeat = null; lastActivityAt = now.
export function stayWithSupport(state: MeetingState, now: EpochMs): Result<MeetingState, DomainErrorCode> {
	const crisis = state.crisis;
	if (!crisis.active) return fail('NOT_IN_CRISIS');
	if (!crisis.supportShown) return fail('STATE_INVALID');
	return {
		ok: true,
		value: {
			...state,
			status: 'finished',
			closeReason: 'stayed_with_support',
			summaryEntryId: null,
			cursor: state.plan.length,
			phase: 'finished',
			crisis: { ...crisis, active: false, resumeCursor: null, resourcesExpanded: true },
			activeBeat: null,
			lastActivityAt: now
		}
	};
}
// STEP 9: The stay commit's scripted closing entry (crisis-copy-renderer.renderStayClosing), its stayed_with_support outcome and its crisis_stayed telemetry belong to resolve-crisis-choice.ts. No AI summary and no memory extraction follow a stay.
// The stay commit's entry, outcome and telemetry belong to resolve-crisis-choice.ts.
// STEP 10: Never touches plan, gateOutcomes or topic. The crisis copy itself is not generated here or anywhere: it comes from CrisisScriptConfig through crisis-copy-renderer.ts.
// plan, gateOutcomes and topic are copied unchanged by every spread above.
// STEP 11: Every function returns a new object; the input state is never mutated.
function fail(code: DomainErrorCode): Result<MeetingState, DomainErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs: null } };
}
