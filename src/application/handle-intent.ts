// FILE: src/application/handle-intent.ts
// LAYER: 2 - Application
// PURPOSE: Route one owner-checked intent to its workflow.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/intents.ts, ../contracts/meeting.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/broadcast.ts, ../contracts/seams/request-limits.ts (AUDIT R7-1), ../domain/intent-guard.ts, ./advance-room.ts, ./submit-introduction.ts, ./submit-user-share.ts, ./pass-user-gate.ts, ./choose-topic.ts, ./enter-crisis.ts, ./resolve-crisis-choice.ts, ./expand-share.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: WorkflowDeps (passed on to the routed workflow, each of which narrows it with its own Pick); viewerId: ViewerId; meetingId: MeetingId; intent: UserIntent; broadcast: BroadcastSeam (per request); requester: RequesterAddress (added 2026-12-12, AUDIT R7-1: the client address for deps.requestLimits)
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: MEETING_NOT_FOUND, STALE_BEAT, WRONG_BEAT_KIND, PASS_NOT_ALLOWED, MEETING_FINISHED, NOT_IN_CRISIS, EXPANSION_NOT_ALLOWED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE, plus whatever the routed workflow returns
// STATUS: TRANSLATED
// NOTE: Every routed workflow receives the record loaded in STEP 1; each re-loads only after a VERSION_CONFLICT.

// SIGNATURE: handleIntent(deps, viewerId, meetingId, intent, broadcast, requester) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { UserIntent } from '../contracts/intents';
import type { MeetingRecord } from '../contracts/meeting';
import type { MeetingId, ViewerId } from '../contracts/ids';
import type { Failure, Result } from '../contracts/result';
import type { StorageErrorCode, WorkflowErrorCode } from '../contracts/errors';
import type { BroadcastSeam } from '../contracts/seams/broadcast';
import type { RequesterAddress } from '../contracts/seams/request-limits';
import { guardIntent } from '../domain/intent-guard';
import { advanceRoom } from './advance-room';
import { submitIntroduction } from './submit-introduction';
import { replayShare, submitUserShare } from './submit-user-share';
import { passUserGate } from './pass-user-gate';
import { chooseTopic } from './choose-topic';
import { enterCrisis } from './enter-crisis';
import { resolveCrisisChoice } from './resolve-crisis-choice';
import { expandShare } from './expand-share';

type StorageFailure = Failure<StorageErrorCode>;

export async function handleIntent(
	deps: WorkflowDeps,
	viewerId: ViewerId,
	meetingId: MeetingId,
	intent: UserIntent,
	broadcast: BroadcastSeam,
	requester: RequesterAddress
): Promise<Result<IntentValue, WorkflowErrorCode>> {
// STEP 1: Load the record with deps.meetings.loadMeeting(meetingId). Storage errors map as: NOT_FOUND -> MEETING_NOT_FOUND; STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; CORRUPT_RECORD and any other code -> SERVICE_UNAVAILABLE.
	const loaded = await deps.meetings.loadMeeting(meetingId);
	if (!loaded.ok) return storageFailure(loaded.error);
	const record = loaded.value;
// STEP 2: Owner check: record.ownerId !== viewerId -> MEETING_NOT_FOUND, same as missing. Nothing else runs for a stranger, not even the intent guard.
	if (record.ownerId !== viewerId) return fail('MEETING_NOT_FOUND', null);
//         (Added 2026-12-12, AUDIT R9-1) A share is never refused, but it is counted here, after the owner check: allowIntent(viewerId,
//         requester) refused -> its words are read in limits.safetyScanLimitedWindows scan windows only (v1 1, which holds more than any
//         accepted share), so a flood of over-long shares cannot hold the server busy reading them; allowed or LIMITER_UNAVAILABLE -> every window.
	const scanWindows = intent.type === 'share' ? shareScanWindows(deps, viewerId, requester) : deps.limits.safetyScanMaxWindows;
// STEP 3: Replay check before the guard: when the intent carries an expectedBeatId that is NOT the active beat's id, ask deps.meetings.loadOutcome({ meetingId, beatId: expectedBeatId }). A stored outcome means a double click, a second tab or a lost response: return ok({ version: record.state.version, replayed: true }) and run nothing. This is how a repeat Stay press replays its stored stayed_with_support outcome after the meeting finished. Storage errors map as in STEP 1.
	const expectedBeatId = intent.type === 'ask_for_help' || intent.type === 'expand_share' ? null : intent.expectedBeatId;
	if (expectedBeatId !== null && expectedBeatId !== record.state.activeBeat?.id) {
		const stored = await deps.meetings.loadOutcome({ meetingId: record.id, beatId: expectedBeatId });
		if (!stored.ok) return storageFailure(stored.error);
//         (Changed 2026-12-11, AUDIT W9) A share intent is classified before this replay answer: submit-user-share.replayShare enters crisis when the late share's own text is a crisis disclosure (once per gate), and otherwise replays as before.
		if (stored.value !== null && intent.type === 'share') return replayShare(deps, record, intent, broadcast, scanWindows);
		if (stored.value !== null) return { ok: true, value: { version: record.state.version, replayed: true } };
	}
// STEP 4: Guard with intent-guard.guardIntent(intent, record.state). STALE_BEAT, WRONG_BEAT_KIND, PASS_NOT_ALLOWED, MEETING_FINISHED (the only place it is returned, for intents arriving after status 'finished'), NOT_IN_CRISIS and EXPANSION_NOT_ALLOWED are returned unchanged.
	const guarded = guardIntent(intent, record.state);
	if (!guarded.ok) return fail(guarded.error.code, null);
//         (Added 2026-12-12, AUDIT R7-1) Request limit, only here: after the owner check, the replay answer and the guard, so a stranger, a
//         missing meeting, a replay or a stale intent never counts. Only the two intents that can call the AI are counted: an advance while
//         crisis is not active, and expand_share. A share is never limited (its words are always read for crisis; AUDIT R9-1 only shortens how far an over-long one is read), and neither are help,
//         Stay, Resume, introduce, pass, choose_topic or any advance while crisis support is showing. Ask
//         deps.requestLimits.allowIntent(viewerId, requester): refused -> BEAT_RETRYABLE with its retryAfterMs (the page waits and retries);
//         LIMITER_UNAVAILABLE -> go on (fail open).
	if (intent.type === 'expand_share' || (intent.type === 'advance' && !record.state.crisis.active)) {
		const decision = deps.requestLimits.allowIntent(viewerId, requester);
		if (decision.ok && !decision.value.allowed) return fail('BEAT_RETRYABLE', decision.value.retryAfterMs);
	}
//         (Added 2026-12-12, AUDIT R8-1) A crisis intake is never limited at setup, so the meeting start is counted when the person leaves
//         that intake crisis: resume_meeting while crisis.trigger is { source: 'intake' } asks deps.requestLimits.allowMeetingStart(viewerId,
//         requester). Refused -> BEAT_RETRYABLE: the support and the crisis choice stay on screen (Stay is never limited), and only the
//         return to the AI-run room waits. A later crisis (help or a share) has another trigger and is never counted this way.
	if (intent.type === 'resume_meeting' && record.state.crisis.trigger?.source === 'intake') {
		const decision = deps.requestLimits.allowMeetingStart(viewerId, requester);
		if (decision.ok && !decision.value.allowed) return fail('BEAT_RETRYABLE', decision.value.retryAfterMs);
	}
// STEP 5: Route by intent.type: advance -> advanceRoom; introduce -> submitIntroduction; share -> submitUserShare; pass -> passUserGate with mode 'passed'; choose_topic -> chooseTopic; ask_for_help -> enterCrisis with trigger { source: 'help_request' } (it carries no key; enter-crisis replays while crisis is already active); resume_meeting | stay_with_support -> resolveCrisisChoice; expand_share -> expandShare. Hand each the already-loaded record so it does not reload.
	const routed = await route(deps, record, intent, broadcast, scanWindows);
// STEP 6: On any error from the routed workflow, publish nothing here. commit-then-broadcast owns publishing; the route surfaces a failure as a workflow_failed event built from the returned Failure (code, retryAfterMs, beatId) with no text.
	// Publishing belongs to commit-then-broadcast; a failure travels back as the Result and the route builds workflow_failed.
// STEP 7: Return the routed workflow's Result unchanged. This file never commits and never reads the clock.
	return routed;
}

function route(deps: WorkflowDeps, record: MeetingRecord, intent: UserIntent, broadcast: BroadcastSeam, scanWindows: number): Promise<Result<IntentValue, WorkflowErrorCode>> {
	switch (intent.type) {
		case 'advance':
			return advanceRoom(deps, record, intent, broadcast);
		case 'introduce':
			return submitIntroduction(deps, record, intent, broadcast);
		case 'share':
			return submitUserShare(deps, record, intent, broadcast, scanWindows);
		case 'pass':
			return passUserGate(deps, record, 'passed', broadcast);
		case 'choose_topic':
			return chooseTopic(deps, record, intent, broadcast);
		case 'ask_for_help':
			return enterCrisis(deps, record, { source: 'help_request' }, broadcast);
		case 'resume_meeting':
		case 'stay_with_support':
			return resolveCrisisChoice(deps, record, intent, broadcast);
		case 'expand_share':
			return expandShare(deps, record, intent, broadcast);
	}
}

/** AUDIT R9-1: how many scan windows of a share are read: one when the sender is over the request limit, otherwise every window. */
function shareScanWindows(deps: WorkflowDeps, viewerId: ViewerId, requester: RequesterAddress): number {
	const decision = deps.requestLimits.allowIntent(viewerId, requester);
	return decision.ok && !decision.value.allowed ? deps.limits.safetyScanLimitedWindows : deps.limits.safetyScanMaxWindows;
}

function storageFailure(error: StorageFailure): Result<never, WorkflowErrorCode> {
	if (error.code === 'NOT_FOUND') return fail('MEETING_NOT_FOUND', null);
	const transient = error.code === 'STORAGE_TIMEOUT' || error.code === 'STORAGE_UNAVAILABLE';
	return transient ? fail('BEAT_RETRYABLE', error.retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
