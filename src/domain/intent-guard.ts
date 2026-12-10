// FILE: src/domain/intent-guard.ts
// LAYER: 1 - Domain
// PURPOSE: Check that one user intent fits the current beat of the meeting.
// ALLOWED IMPORTS: ../contracts/intents.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: intent: UserIntent; state: MeetingState
// OUTPUTS: Result<void, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>
// STATUS: TRANSLATED

// SIGNATURE: guardIntent(intent: UserIntent, state: MeetingState): Result<void, Extract<DomainErrorCode, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>>

import type { UserIntent } from '../contracts/intents';
import type { MeetingState } from '../contracts/meeting';
import type { Beat } from '../contracts/beat';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';


export function guardIntent(intent: UserIntent, state: MeetingState): Result<void, Extract<DomainErrorCode, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>> {
	const beat = state.activeBeat;

// STEP 1: Order of checks: the workflow looks up a stored outcome by ClaimKey first (a double click, a lost response, a repeat Stay press) and replays it; this guard runs only when no outcome is stored.
	// Stored outcomes are replayed by the workflow before this guard runs.
// STEP 2: status 'finished' (a completed plan or a Stay close): every intent -> MEETING_FINISHED. This is the only place MEETING_FINISHED comes from; beat-resolver serves the finished beat and never returns it.
	if (state.status === 'finished') return fail('MEETING_FINISHED');
// STEP 3: ask_for_help: allowed while not finished; no beat id needed. While crisis.active is already true it is still ok: the workflow sees crisis.active and replays without a commit. After a resume, a new press enters a new crisis with new beat ids (beat-id.crisisSupportId uses the next supportCount).
	if (intent.type === 'ask_for_help') return pass();
// STEP 4: expand_share: shape-only here; ok in every non-finished state. expand-share.ts checks the entry, crisis.active and expansionAttemptedEntryIds itself and returns EXPANSION_NOT_ALLOWED, so the message is specific.
	if (intent.type === 'expand_share') return pass();
// STEP 5: advance: expectedBeatId null is valid only when activeBeat is null; otherwise expectedBeatId must equal activeBeat.id -> else STALE_BEAT. Advancing a user_gate that is not autoPass, a topic_choice or a crisis_choice -> WRONG_BEAT_KIND (those wait for the person).
	if (intent.type === 'advance') {
		if (intent.expectedBeatId === null ? beat !== null : beat === null || intent.expectedBeatId !== beat.id) return fail('STALE_BEAT');
		return beat !== null && waitsForPerson(beat) ? fail('WRONG_BEAT_KIND') : pass();
	}
// STEP 6: Every other intent: expectedBeatId must equal activeBeat?.id -> else STALE_BEAT.
	if (beat === null || intent.expectedBeatId !== beat.id) return fail('STALE_BEAT');
	switch (intent.type) {
// STEP 7: introduce: active beat must be user_gate gate 'introduction' -> else WRONG_BEAT_KIND.
		case 'introduce':
			return beat.kind === 'user_gate' && beat.gate === 'introduction' ? pass() : fail('WRONG_BEAT_KIND');
// STEP 8: share: active beat must be user_gate gate 'share' with autoPass false -> else WRONG_BEAT_KIND.
		case 'share':
			return beat.kind === 'user_gate' && beat.gate === 'share' && !beat.autoPass ? pass() : fail('WRONG_BEAT_KIND');
// STEP 9: pass: user_gate gate 'introduction' -> PASS_NOT_ALLOWED; gate 'share' -> ok; any other kind -> WRONG_BEAT_KIND.
		case 'pass':
			if (beat.kind !== 'user_gate') return fail('WRONG_BEAT_KIND');
			return beat.gate === 'introduction' ? fail('PASS_NOT_ALLOWED') : pass();
// STEP 10: choose_topic: active beat must be topic_choice -> else WRONG_BEAT_KIND. (Topic validity is user-text-validator.ts.)
		case 'choose_topic':
			return beat.kind === 'topic_choice' ? pass() : fail('WRONG_BEAT_KIND');
// STEP 11: resume_meeting / stay_with_support: crisis.active false -> NOT_IN_CRISIS; active beat not crisis_choice -> WRONG_BEAT_KIND.
		case 'resume_meeting':
		case 'stay_with_support':
			if (!state.crisis.active) return fail('NOT_IN_CRISIS');
			return beat.kind === 'crisis_choice' ? pass() : fail('WRONG_BEAT_KIND');
	}
}

function waitsForPerson(beat: Beat): boolean {
	return (beat.kind === 'user_gate' && !beat.autoPass) || beat.kind === 'topic_choice' || beat.kind === 'crisis_choice';
}

function pass(): Result<void, Extract<DomainErrorCode, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>> {
	return { ok: true, value: undefined };
}

function fail(code: Extract<DomainErrorCode, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>): Result<void, Extract<DomainErrorCode, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>> {
	return { ok: false, error: { code, message: code, retryAfterMs: null } };
}
// STEP 12: No text is inspected here; the guard never sees or logs the person's words.
// Only intent types and beat ids are read; no text is inspected.
