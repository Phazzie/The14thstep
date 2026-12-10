// FILE: src/domain/condition-evaluator.ts
// LAYER: 1 - Domain
// PURPOSE: Decide whether a conditional plan step applies, using only persisted facts.
// ALLOWED IMPORTS: ../contracts/beat.ts (ConditionKey), ../contracts/meeting.ts (MeetingRecord, GateOutcomeFact), ../contracts/config.ts (MeetingFlowConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: condition: ConditionKey; record: MeetingRecord (intake.cleanTime, intake.listeningOnly, state.gateOutcomes, state.hardQuestionAsked); flow: MeetingFlowConfig (newcomerCleanTimes, hardQuestionMinMeaningfulShares)
// OUTPUTS: boolean
// STATUS: TRANSLATED

// SIGNATURE: evaluateCondition(condition: ConditionKey, record: MeetingRecord, flow: MeetingFlowConfig): boolean

import type { ConditionKey } from '../contracts/beat';
import type { MeetingRecord } from '../contracts/meeting';
import type { MeetingFlowConfig } from '../contracts/config';

export function evaluateCondition(condition: ConditionKey, record: MeetingRecord, flow: MeetingFlowConfig): boolean {
	const outcomes = record.state.gateOutcomes;

// STEP 1: Switch on condition exhaustively; an unknown key is a compile error (never a default branch that returns true).
	switch (condition) {
// STEP 2: user_is_newcomer: true when flow.newcomerCleanTimes includes record.intake.cleanTime. The newcomer set is product policy held in config (v1 first_meeting, under_week, not_clean_now), validated at boot; this file names no clean-time choice.
		case 'user_is_newcomer':
			return flow.newcomerCleanTimes.includes(record.intake.cleanTime);
// STEP 3: user_last_turn_meaningful: take the last element of state.gateOutcomes (ascending by cursor); true only when its outcome is 'spoken' AND meaningful is true. No outcomes -> false. A pass or auto_pass -> false. beat-completion.ts already set meaningful false for the introduction and for any crisis-classified share.
		case 'user_last_turn_meaningful': {
			const last = outcomes[outcomes.length - 1];
			return last !== undefined && last.outcome === 'spoken' && last.meaningful;
		}
// STEP 4: hard_question_due: false when intake.listeningOnly; false when state.hardQuestionAsked; else count gateOutcomes with meaningful true and return count >= flow.hardQuestionMinMeaningfulShares.
		case 'hard_question_due': {
			if (record.intake.listeningOnly || record.state.hardQuestionAsked) return false;
			const meaningfulCount = outcomes.filter((fact) => fact.meaningful).length;
			return meaningfulCount >= flow.hardQuestionMinMeaningfulShares;
		}
		default:
			return unknownCondition(condition);
	}
}

/** Exhaustiveness: a new ConditionKey fails to compile here instead of silently answering true. */
function unknownCondition(condition: never): boolean {
	void condition;
	return false;
}
// STEP 5: Never reads the transcript, the clock, or randomness: the same record always gives the same answer, so a replayed advance resolves the same beat.
// STEP 6: No Result: the inputs are validated state; there is no failure path.
