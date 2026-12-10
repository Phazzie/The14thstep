// FILE: src/domain/beat-completion.ts
// LAYER: 1 - Domain
// PURPOSE: Compute the next meeting state after one plan beat reaches its terminal outcome.
// ALLOWED IMPORTS: ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/safety.ts (SafetyLevel), ../contracts/character.ts, ../contracts/ids.ts, ../contracts/config.ts (MeetingFlowConfig), ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: state: MeetingState; beat: Beat (the active beat being completed); outcome: BeatOutcome; newEntries: readonly DraftEntry[] (as committed in the same transaction); userSafetyLevel: SafetyLevel | null (classification of a spoken share; null for every other beat, including the introduction); now: EpochMs; flow: MeetingFlowConfig (chairSlug, meaningfulShareMinChars)
// OUTPUTS: Result<MeetingState, 'STATE_INVALID' | 'WRONG_BEAT_KIND'> with activeBeat = null (the caller resolves and sets the next beat before commit). version is copied unchanged.
// STATUS: TRANSLATED

// SIGNATURE: completeBeat(state: MeetingState, beat: Beat, outcome: BeatOutcome, newEntries: readonly DraftEntry[], userSafetyLevel: SafetyLevel | null, now: EpochMs, flow: MeetingFlowConfig): Result<MeetingState, Extract<DomainErrorCode, 'STATE_INVALID' | 'WRONG_BEAT_KIND'>>

import type { GateOutcomeFact, MeetingState } from '../contracts/meeting';
import type { Beat, MeetingPhase } from '../contracts/beat';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { SafetyLevel } from '../contracts/safety';
import type { EpochMs } from '../contracts/ids';
import type { MeetingFlowConfig } from '../contracts/config';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';

export function completeBeat(
	state: MeetingState,
	beat: Beat,
	outcome: BeatOutcome,
	newEntries: readonly DraftEntry[],
	userSafetyLevel: SafetyLevel | null,
	now: EpochMs,
	flow: MeetingFlowConfig
): Result<MeetingState, Extract<DomainErrorCode, 'STATE_INVALID' | 'WRONG_BEAT_KIND'>> {

// STEP 1: Guard the beat: state.activeBeat?.id must equal beat.id and state.cursor must equal beat.cursor, else STATE_INVALID (completing a beat that is not active would skip or repeat a step). Skipped conditionals never reach this function: the caller commits them through CommitBeatInput.skipOutcomes when it persists the resolved beat.
	if (state.activeBeat === null || state.activeBeat.id !== beat.id || state.cursor !== beat.cursor) return fail('STATE_INVALID');
// STEP 2: Guard the outcome kind against the beat kind, else WRONG_BEAT_KIND: entries_added for character_share, room_line, character_action and user_gate; character_skipped for character_share; user_passed for a user_gate with gate 'share'; topic_chosen for topic_choice; meeting_closed for close_meeting. condition_skipped, crisis_resumed and stayed_with_support never come here.
	if (!outcomeFitsBeat(beat, outcome)) return fail('WRONG_BEAT_KIND');
// STEP 3: Crisis beats (crisis_support, crisis_choice) and the finished beat return WRONG_BEAT_KIND. Crisis progress belongs only to crisis-transition.ts; run-crisis-beat.ts never calls this function.
	// outcomeFitsBeat answers false for crisis_support, crisis_choice and finished, so they return WRONG_BEAT_KIND above.
// STEP 4: Copy state; set lastActivityAt = now and activeBeat = null. Never touch version: only src/application/commit-then-broadcast.ts stamps it, once per commit.
	const next: MeetingState = { ...state, lastActivityAt: now, activeBeat: null };
// STEP 5: Heavy ack beat (character_share with interaction 'heavy_ack'): clear pendingHeavyAck whether entries were added or the chair was skipped. Keep cursor = beat.cursor; the planned step at this cursor still has to run.
	const isHeavyAck = beat.kind === 'character_share' && beat.interaction === 'heavy_ack';
	if (isHeavyAck) next.pendingHeavyAck = null;
// STEP 6: Every other beat advances from the completed beat: cursor = beat.cursor + 1 (beat.cursor already equals the resolved step, since the caller moved state.cursor past any skipped conditionals when it persisted the beat).
	if (!isHeavyAck) next.cursor = beat.cursor + 1;
// STEP 7: character_share entries_added: set lastCharacterSpeaker = beat.slug. Set lastNonChairSpeaker = beat.slug only when slug !== flow.chairSlug AND beat.phase !== 'closing', so the farewell rule reads the last non-chair speaker from before the closing phase began. Set hardQuestionAsked = true when interaction is 'hard_question'.
	if (beat.kind === 'character_share' && outcome.kind === 'entries_added') {
		next.lastCharacterSpeaker = beat.slug;
		if (beat.slug !== flow.chairSlug && beat.phase !== 'closing') next.lastNonChairSpeaker = beat.slug;
		if (beat.interaction === 'hard_question') next.hardQuestionAsked = true;
	}
// STEP 8: character_share character_skipped: speaker facts unchanged (a skipped character did not speak). A skipped hard_question still sets hardQuestionAsked = true so it is never served again in this meeting.
	if (beat.kind === 'character_share' && outcome.kind === 'character_skipped' && beat.interaction === 'hard_question') {
		next.hardQuestionAsked = true;
	}
// STEP 9: room_line and character_action entries_added: nothing beyond the cursor move.
	// room_line and character_action: the cursor move above is the whole change.
// STEP 10: user_gate spoken: newEntries must hold exactly one user_share draft whose id is outcome.entryIds[0], else STATE_INVALID. Append GateOutcomeFact { cursor: beat.cursor, outcome: 'spoken', entryId, meaningful }. The gate kind decides meaningful: gate 'introduction' is always false (the line is composed from intake, not spoken by the person); gate 'share' is true only when userSafetyLevel is not 'crisis' AND the trimmed text length >= flow.meaningfulShareMinChars.
	if (beat.kind === 'user_gate' && outcome.kind === 'entries_added') {
		const spoken = spokenGateFact(beat, outcome.entryIds, newEntries, userSafetyLevel, flow);
		if (spoken === null) return fail('STATE_INVALID');
		next.gateOutcomes = [...state.gateOutcomes, spoken];
// STEP 11: Heavy routing lives only here. gate 'share' with userSafetyLevel 'heavy': set pendingHeavyAck = { entryId, cursor: beat.cursor + 1 } so the chair acknowledges before the next planned step. userSafetyLevel 'crisis': leave pendingHeavyAck null; the caller then applies crisis-transition.enterCrisis to the returned state in the same commit. gate 'introduction' with a non-null userSafetyLevel is STATE_INVALID.
		if (beat.gate === 'share' && userSafetyLevel === 'heavy' && spoken.entryId !== null) {
			next.pendingHeavyAck = { entryId: spoken.entryId, cursor: beat.cursor + 1 };
		}
	}
// STEP 12: user_gate user_passed: append { cursor: beat.cursor, outcome: beat.autoPass ? 'auto_passed' : 'passed', entryId: null, meaningful: false }.
	if (beat.kind === 'user_gate' && outcome.kind === 'user_passed') {
		const passed: GateOutcomeFact = { cursor: beat.cursor, outcome: beat.autoPass ? 'auto_passed' : 'passed', entryId: null, meaningful: false };
		next.gateOutcomes = [...state.gateOutcomes, passed];
	}
// STEP 13: topic_choice topic_chosen: set topic = outcome.topic.
	if (outcome.kind === 'topic_chosen') next.topic = outcome.topic;
// STEP 14: close_meeting meeting_closed: set summaryEntryId = outcome.summaryEntryId, status = 'finished', closeReason = 'plan_completed', cursor = plan.length. The caller then stores the 'finished' beat from beat-resolver, which serves it whenever cursor === plan.length.
	if (outcome.kind === 'meeting_closed') {
		next.summaryEntryId = outcome.summaryEntryId;
		next.status = 'finished';
		next.closeReason = 'plan_completed';
		next.cursor = state.plan.length;
	}
// STEP 15: After the cursor move, set phase = plan[cursor].phase, or 'finished' when cursor === plan.length. Never extend, reorder or rewrite plan.
	const finished: MeetingPhase = 'finished';
	next.phase = state.plan[next.cursor]?.phase ?? finished;
// STEP 16: Return ok(next). Pure: the same inputs always produce the same next state, so a VERSION_CONFLICT retry recomputes identically.
	return { ok: true, value: next };
}

function outcomeFitsBeat(beat: Beat, outcome: BeatOutcome): boolean {
	switch (beat.kind) {
		case 'character_share':
			return outcome.kind === 'entries_added' || outcome.kind === 'character_skipped';
		case 'room_line':
		case 'character_action':
			return outcome.kind === 'entries_added';
		case 'user_gate':
			return outcome.kind === 'entries_added' || (outcome.kind === 'user_passed' && beat.gate === 'share');
		case 'topic_choice':
			return outcome.kind === 'topic_chosen';
		case 'close_meeting':
			return outcome.kind === 'meeting_closed';
		default:
			return false;
	}
}

/** The fact for a spoken gate, or null when the entries or the safety level do not fit the gate (STATE_INVALID). */
function spokenGateFact(
	beat: Extract<Beat, { kind: 'user_gate' }>,
	entryIds: readonly string[],
	newEntries: readonly DraftEntry[],
	userSafetyLevel: SafetyLevel | null,
	flow: MeetingFlowConfig
): GateOutcomeFact | null {
	const shares = newEntries.filter((entry) => entry.kind === 'user_share');
	const share = shares[0];
	if (shares.length !== 1 || share === undefined || share.id !== entryIds[0]) return null;
	// The introduction is composed from intake and never classified; a spoken share must arrive classified.
	if (beat.gate === 'introduction' ? userSafetyLevel !== null : userSafetyLevel === null) return null;
	const meaningful =
		beat.gate === 'share' && userSafetyLevel !== 'crisis' && share.text.trim().length >= flow.meaningfulShareMinChars;
	return { cursor: beat.cursor, outcome: 'spoken', entryId: share.id, meaningful };
}

function fail(code: Extract<DomainErrorCode, 'STATE_INVALID' | 'WRONG_BEAT_KIND'>): Result<MeetingState, Extract<DomainErrorCode, 'STATE_INVALID' | 'WRONG_BEAT_KIND'>> {
	return { ok: false, error: { code, message: code, retryAfterMs: null } };
}
