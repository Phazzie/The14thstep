// FILE: src/application/resolve-crisis-choice.ts
// LAYER: 2 - Application
// PURPOSE: Apply the person's resume or stay choice after crisis support.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/crisis-transition.ts, ../domain/crisis-copy-renderer.ts, ../domain/beat-resolver.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; intent: resume_meeting | stay_with_support intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: NOT_IN_CRISIS, WRONG_BEAT_KIND, STALE_BEAT, STATE_INVALID, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Stay ends the meeting gently (BLUEPRINT 0.4 and 7.3 default, D10/D11): scripted closing lines, no AI summary, no memory extraction.

// SIGNATURE: resolveCrisisChoice(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord, MeetingState } from '../contracts/meeting';
import type { UserIntent } from '../contracts/intents';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { Failure, Result } from '../contracts/result';
import type { CommitErrorCode, StorageErrorCode, WorkflowErrorCode } from '../contracts/errors';
import { resumeFromCrisis, stayWithSupport } from '../domain/crisis-transition';
import { renderStayClosing } from '../domain/crisis-copy-renderer';
import { resolveBeat } from '../domain/beat-resolver';
import { skipBeatId } from '../domain/beat-id';
import { commitThenBroadcast } from './commit-then-broadcast';

export type ChoiceDeps = Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>;
type ChoiceIntent = Extract<UserIntent, { type: 'resume_meeting' | 'stay_with_support' }>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;
type SkipOutcomes = Parameters<typeof commitThenBroadcast>[1]['skipOutcomes'];
type EpochMs = MeetingRecord['createdAt'];
type BeatKind = NonNullable<MeetingState['activeBeat']>['kind'];
type Settled = { exit: Result<IntentValue, WorkflowErrorCode>; retry: null } | { exit: null; retry: MeetingRecord };
type Planned = { nextState: MeetingState; newEntries: DraftEntry[]; skipOutcomes: SkipOutcomes; outcome: BeatOutcome };

export async function resolveCrisisChoice(
	deps: ChoiceDeps,
	record: MeetingRecord,
	intent: ChoiceIntent,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const expectedId = record.state.activeBeat?.id ?? null;
	let current = record;
	let committedState: MeetingState | null = null;
	let stayEntryId: string | null = null;
	let now: EpochMs = record.state.lastActivityAt;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
		const beat = state.activeBeat;
// STEP 1: Confirm state.crisis.active and activeBeat.kind 'crisis_choice', else NOT_IN_CRISIS or WRONG_BEAT_KIND. beat = activeBeat; its id is the expected beat for the retry rule.
		if (!state.crisis.active) return fail('NOT_IN_CRISIS', null);
		if (beat === null || beat.kind !== 'crisis_choice') return fail('WRONG_BEAT_KIND', null);
		if (beat.id !== expectedId) return fail('STALE_BEAT', null);
		const key: ClaimKey = { meetingId: record.id, beatId: beat.id };
// STEP 2: Read now = deps.clock.now() (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE).
		if (attempt === 0) {
			const clock = deps.clock.now();
			if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
			now = clock.value;
		}
		let planned: Result<Planned, WorkflowErrorCode>;
		if (intent.type === 'resume_meeting') {
// STEP 3: resume_meeting: nextState = crisis-transition.resumeFromCrisis(state, now) (crisis fields exactly as contracts/safety.ts defines them; cursor restored to the saved resumeCursor; version unchanged). Outcome { kind: 'crisis_resumed' }, no entries. Next-beat rule (D7): latestText = the text of the entry named by nextState's last meaningful GateOutcomeFact (deps.meetings.loadEntry; none, or a crisisFlagged entry, -> null); beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses); set nextState.activeBeat = next and nextState.cursor = next.cursor; turn each skippedConditionCursors entry c into skipOutcomes { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } }. The interrupted beat is resolved fresh; its old claim was released by its own worker or expires with its lease.
			const resumed = resumeFromCrisis(state, now);
			if (!resumed.ok) return fail(resumed.error.code, null);
			const next = await withNextBeat(deps, current, resumed.value);
			planned = next.ok ? { ok: true, value: { ...next.value, newEntries: [], outcome: { kind: 'crisis_resumed' } } } : next;
		} else {
// STEP 4: stay_with_support: nextState = crisis-transition.stayWithSupport(state, now): crisis.active false, resumeCursor null, cursor = plan.length, status 'finished', closeReason 'stayed_with_support', version unchanged. Draw one entry id with deps.random.newId() (ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE). text = crisis-copy-renderer.renderStayClosing(record.intake.displayName, deps.crisis) (deps.crisis.stayClosingLines with the person's name, already joined by the renderer) in ONE DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'room' }, kind: 'room_line', text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now }. Outcome { kind: 'stayed_with_support' }. Resolve the next activeBeat with beat-resolver.resolveBeat({ ...record, state: nextState }, null, deps.flow, deps.pauses); because cursor === plan.length it returns the 'finished' beat (anything else is STATE_INVALID); persist it as nextState.activeBeat in this same commit; skipOutcomes []. No AI summary, no memory extraction, no model call.
			if (stayEntryId === null) {
				const id = deps.random.newId();
				if (!id.ok) return fail('SERVICE_UNAVAILABLE', null);
				stayEntryId = id.value;
			}
			planned = planStay(deps, current, state, beat.id, stayEntryId, now);
		}
		if (!planned.ok) return planned;
// STEP 5: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries, skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }). On Stay it publishes entries_committed, crisis_changed, beat_changed and meeting_finished with summaryText null.
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState: planned.value.nextState, newEntries: planned.value.newEntries,
			skipOutcomes: planned.value.skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key, outcome: planned.value.outcome }
		}, current, broadcast);
		if (committed.ok) {
			committedState = committed.value.state;
			break;
		}
// STEP 6: Repeat presses: once the commit lands, the crisis_choice beat is no longer active and its outcome is stored, so handle-intent STEP 3 replays a second Stay (or Resume) press without reaching this file. A racing press reaches STEP 7 instead.
		// A repeat press after this commit lands is replayed by handle-intent; only a racing press reaches the reload below.
// STEP 7: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'crisis_choice' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo from STEP 1 on the reloaded record, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY -> reload and return ok replayed.
		const settled = await settleFailure(deps, committed.error, key, beat.kind, now, attempt);
		if (settled.exit !== null) return settled.exit;
		current = settled.retry;
	}
// STEP 8: Telemetry with at = now: 'crisis_resumed' { supportCount } on resume; 'crisis_stayed' { supportCount } on stay. Return ok({ version: committed.state.version, replayed: false }).
	const supportCount = committedState.crisis.supportCount;
	const name = intent.type === 'resume_meeting' ? 'crisis_resumed' : 'crisis_stayed';
	await deps.telemetry.record({ name, at: now, meetingId: record.id, fields: { supportCount } });
	return ok(committedState.version, false);
}

/** Stay: close gently with the scripted lines in one room_line entry; the next beat must be 'finished'. */
function planStay(
	deps: ChoiceDeps,
	record: MeetingRecord,
	state: MeetingState,
	beatId: string,
	entryId: string,
	now: EpochMs
): Result<Planned, WorkflowErrorCode> {
	const stayed = stayWithSupport(state, now);
	if (!stayed.ok) return fail(stayed.error.code, null);
	const entry: DraftEntry = {
		schemaVersion: 1, id: entryId, meetingId: record.id, beatId, speaker: { kind: 'room' }, kind: 'room_line',
		text: renderStayClosing(record.intake.displayName, deps.crisis), crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now
	};
	const resolved = resolveBeat({ ...record, state: stayed.value }, null, deps.flow, deps.pauses);
	if (!resolved.ok) return fail(resolved.error.code, null);
	const finished = resolved.value.beat;
	if (finished.kind !== 'finished') return fail('STATE_INVALID', null);
	const nextState = { ...stayed.value, activeBeat: finished, cursor: finished.cursor, phase: finished.phase };
	return { ok: true, value: { nextState, newEntries: [entry], skipOutcomes: [], outcome: { kind: 'stayed_with_support' } } };
}

/** VERSION_CONFLICT reloads (stored outcome replays, a moved beat is STALE_BEAT); DUPLICATE_ENTRY replays; anything else exits. */
async function settleFailure(
	deps: ChoiceDeps,
	failure: Failure<CommitErrorCode>,
	key: ClaimKey,
	beatKind: BeatKind,
	now: EpochMs,
	attempt: number
): Promise<Settled> {
	const { code, retryAfterMs } = failure;
	if (code !== 'VERSION_CONFLICT' && code !== 'DUPLICATE_ENTRY') return { exit: fail(code === 'CLAIM_LOST' ? 'SERVICE_UNAVAILABLE' : code, retryAfterMs), retry: null };
	if (code === 'VERSION_CONFLICT') {
		await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: key.meetingId, fields: { beatKind } });
	}
	const loaded = await deps.meetings.loadMeeting(key.meetingId);
	if (!loaded.ok) return { exit: storageFailure(loaded.error), retry: null };
	const stored = await deps.meetings.loadOutcome(key);
	if (!stored.ok) return { exit: storageFailure(stored.error), retry: null };
	if (stored.value !== null || code === 'DUPLICATE_ENTRY') return { exit: ok(loaded.value.state.version, true), retry: null };
	if (loaded.value.state.activeBeat?.id !== key.beatId) return { exit: fail('STALE_BEAT', null), retry: null };
	if (attempt >= deps.lease.maxCommitRetries) return { exit: fail('STATE_CHANGED', null), retry: null };
	return { exit: null, retry: loaded.value };
}

/** The next-beat rule (D7): resolve the beat at nextState's cursor and turn every skipped conditional into a skip outcome. */
async function withNextBeat(
	deps: ChoiceDeps,
	record: MeetingRecord,
	nextState: MeetingState
): Promise<Result<{ nextState: MeetingState; skipOutcomes: SkipOutcomes }, WorkflowErrorCode>> {
	const fact = [...nextState.gateOutcomes].reverse().find((candidate) => candidate.meaningful);
	let latestText: string | null = null;
	if (fact !== undefined && fact.entryId !== null) {
		const entry = await deps.meetings.loadEntry(record.id, fact.entryId);
		if (!entry.ok) return transientOrFatal(entry.error);
		latestText = entry.value.crisisFlagged ? null : entry.value.text;
	}
	const resolved = resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses);
	if (!resolved.ok) return fail(resolved.error.code, null);
	const { beat, skippedConditionCursors } = resolved.value;
	const skipOutcomes: SkipOutcomes[number][] = [];
	for (const cursor of skippedConditionCursors) {
		const step = nextState.plan[cursor];
		if (step === undefined || step.step !== 'conditional') return fail('STATE_INVALID', null);
		skipOutcomes.push({ key: { meetingId: record.id, beatId: skipBeatId(cursor, step.condition) }, outcome: { kind: 'condition_skipped' } });
	}
	return { ok: true, value: { nextState: { ...nextState, activeBeat: beat, cursor: beat.cursor, phase: beat.phase }, skipOutcomes } };
}

function storageFailure(error: Failure<StorageErrorCode>): Result<never, WorkflowErrorCode> {
	return error.code === 'NOT_FOUND' ? fail('MEETING_NOT_FOUND', null) : transientOrFatal(error);
}

function transientOrFatal(error: Failure<StorageErrorCode>): Result<never, WorkflowErrorCode> {
	const transient = error.code === 'STORAGE_TIMEOUT' || error.code === 'STORAGE_UNAVAILABLE';
	return transient ? fail('BEAT_RETRYABLE', error.retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
}

function ok(version: number, replayed: boolean): Result<IntentValue, WorkflowErrorCode> {
	return { ok: true, value: { version, replayed } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
