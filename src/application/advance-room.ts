// FILE: src/application/advance-room.ts
// LAYER: 2 - Application
// PURPOSE: Run the active beat, persisting a freshly resolved beat first when none is stored.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/broadcast.ts, ../domain/beat-resolver.ts, ../domain/beat-completion.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts, ./run-character-beat.ts, ./run-scripted-beat.ts, ./pass-user-gate.ts, ./run-crisis-beat.ts, ./close-meeting.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'memory' | 'ai' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'quality' | 'style' | 'crisis' | 'roomCopy' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls' | 'intakeOptions'> (a superset of every helper it calls); record: MeetingRecord (owner-checked, guarded); intent: advance intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: WRONG_BEAT_KIND, STALE_BEAT, STATE_INVALID, BEAT_IN_PROGRESS, BEAT_RETRYABLE, STATE_CHANGED, SERVICE_UNAVAILABLE, plus whatever a delegated workflow returns
// STATUS: TRANSLATED
// NOTE: If this file nears 200 executable lines, move the next-beat rule (STEP 8) into its own application helper (a BLUEPRINT change).

// SIGNATURE: advanceRoom(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { RoomActions, WorkflowDeps, IntentValue } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord, MeetingState } from '../contracts/meeting';
import type { Beat } from '../contracts/beat';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { Failure, Result } from '../contracts/result';
import type { StorageErrorCode, WorkflowErrorCode } from '../contracts/errors';
import type { BroadcastSeam } from '../contracts/seams/broadcast';
import { resolveBeat } from '../domain/beat-resolver';
import { completeBeat } from '../domain/beat-completion';
import { skipBeatId } from '../domain/beat-id';
import { commitThenBroadcast } from './commit-then-broadcast';
import { runCharacterBeat } from './run-character-beat';
import { runScriptedBeat } from './run-scripted-beat';
import { passUserGate } from './pass-user-gate';
import { runCrisisBeat } from './run-crisis-beat';
import { closeMeeting } from './close-meeting';

export type AdvanceDeps = Pick<
	WorkflowDeps,
	| 'meetings' | 'memory' | 'ai' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'quality' | 'style' | 'crisis'
	| 'roomCopy' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls' | 'intakeOptions'
>;
export type AdvanceIntent = RoomActions['handleIntent'] extends (viewerId: never, meetingId: never, intent: infer Intent, broadcast: never) => unknown
	? Extract<Intent, { type: 'advance' }>
	: never;
type EpochMs = MeetingRecord['createdAt'];
type SkipOutcomes = Parameters<typeof commitThenBroadcast>[1]['skipOutcomes'];
type RunBeat = Extract<Beat, { kind: 'character_share' | 'room_line' | 'character_action' }>;
/** What a run beat leaves for the commit: kept unchanged across a VERSION_CONFLICT retry. */
interface BeatRun {
	outcome: BeatOutcome;
	draftEntries: DraftEntry[];
	claimToken: string | null;
	usedNoteIds: string[];
}

export async function advanceRoom(
	deps: AdvanceDeps,
	record: MeetingRecord,
	intent: AdvanceIntent,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
// STEP 1: Read now = deps.clock.now() once (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE). Status 'finished' never reaches here: intent-guard returns MEETING_FINISHED for it.
	const clock = deps.clock.now();
	if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
	const beat = record.state.activeBeat;
// STEP 2: Fresh cursor: if state.activeBeat is null, apply the next-beat rule (STEP 8) to nextState = a copy of state, commit it alone with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [], completeClaim: null, recordOutcomeWithoutClaim: null, skipOutcomes }) so it is persisted before any client sees it, and return ok({ version, replayed: false }). One beat per request: do not also run it. On VERSION_CONFLICT reload once per allowed retry; a reloaded activeBeat that is now non-null means another request persisted it: return ok({ version: reloaded version, replayed: true }).
	// intent-guard already matched intent.expectedBeatId (null here) to the missing active beat.
	if (beat === null) return persistFreshBeat(deps, record, now, broadcast);
// STEP 3: Dispatch on activeBeat.kind. user_gate with autoPass true (listening only) -> return passUserGate(deps, record, 'auto_passed', broadcast) unchanged. user_gate with autoPass false, topic_choice or crisis_choice -> WRONG_BEAT_KIND, because only the person can answer those. crisis_support -> return runCrisisBeat(deps, record, beat, broadcast) unchanged. close_meeting -> return closeMeeting(deps, record, beat, broadcast) unchanged. finished -> STATE_INVALID (intent-guard already refused intents on a finished meeting).
	if (beat.kind === 'user_gate') return beat.autoPass ? passUserGate(deps, record, 'auto_passed', broadcast) : fail('WRONG_BEAT_KIND', null);
	if (beat.kind === 'topic_choice' || beat.kind === 'crisis_choice') return fail('WRONG_BEAT_KIND', null);
	if (beat.kind === 'crisis_support') return runCrisisBeat(deps, record, beat, broadcast);
	if (beat.kind === 'close_meeting') return closeMeeting(deps, record, beat, broadcast);
	if (beat.kind === 'finished') return fail('STATE_INVALID', null);
// STEP 4: character_share -> runCharacterBeat(deps, record, beat, now). It owns the claim, the model calls and the gate. replayed true -> return ok({ version: state.version, replayed: true }) and commit nothing. Its BEAT_IN_PROGRESS, BEAT_RETRYABLE, PLAN_INVALID and SERVICE_UNAVAILABLE pass through unchanged with retryAfterMs. Otherwise keep { outcome, draftEntries, claimToken, usedNoteIds }. A replay reloads the meeting first and returns the reloaded version (the record in hand may predate the commit that stored the outcome); if that reload fails it returns the version in hand. (Changed 2026-12-10, AUDIT Gate 3 A2)
	let run: BeatRun;
	if (beat.kind === 'character_share') {
		const character = await runCharacterBeat(deps, record, beat, now);
		if (!character.ok) return character;
		if (character.value.replayed) return ok(await currentVersion(deps.meetings, record), true);
		run = character.value;
	} else {
// STEP 5: room_line | character_action -> runScriptedBeat(deps, record, beat, now) for { outcome, draftEntries }; these beats never claim.
		const scripted = runScriptedBeat(deps, record, beat, now);
		if (!scripted.ok) return scripted;
		run = { ...scripted.value, claimToken: null, usedNoteIds: [] };
	}
// STEP 6: A conditional step is never an active beat. Its skips are committed only through skipOutcomes in STEP 8 and STEP 2, never as an outcome of the active beat.
	// No conditional is ever the active beat; skips ride along in skipOutcomes (STEP 8 and STEP 2).
	return commitRun(deps, record, beat, run, now, broadcast);
}

async function commitRun(
	deps: AdvanceDeps,
	record: MeetingRecord,
	beat: RunBeat,
	run: BeatRun,
	now: EpochMs,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const key: ClaimKey = { meetingId: record.id, beatId: beat.id };
	const token = run.claimToken;
	const release = async (code: WorkflowErrorCode, retryAfterMs: number | null): Promise<Result<never, WorkflowErrorCode>> => {
		if (token !== null) await deps.meetings.releaseClaim(key, token);
		return fail(code, retryAfterMs);
	};
	let current = record;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
// STEP 7: Compute nextState with beat-completion.completeBeat(state, beat, outcome, draftEntries, null, now, deps.flow). userSafetyLevel is null because no beat run here is a spoken user share. beat-completion advances from activeBeat.cursor and leaves version unchanged.
		const completed = completeBeat(state, beat, run.outcome, run.draftEntries, null, now, deps.flow);
		if (!completed.ok) return release(completed.error.code, null);
// STEP 8: Next-beat rule (D7): latestText = the text of the entry named by nextState's last GateOutcomeFact with meaningful true, loaded with deps.meetings.loadEntry(record.id, entryId); no such fact, or a crisisFlagged entry, -> null. Call beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses); set nextState.activeBeat = beat and nextState.cursor = beat.cursor. For each cursor c in skippedConditionCursors add { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } } to skipOutcomes. Domain errors return unchanged; loadEntry STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with its retryAfterMs, any other code -> SERVICE_UNAVAILABLE.
		const next = await withNextBeat(deps, current, completed.value);
		if (!next.ok) return release(next.error.code, next.error.retryAfterMs);
// STEP 9: Commit with commitThenBroadcast({ meetingId: record.id, expectedVersion: state.version, nextState, newEntries: draftEntries, skipOutcomes, completeClaim: { key: { meetingId: record.id, beatId: beat.id }, token: claimToken, outcome } when claimToken is set, else recordOutcomeWithoutClaim: { key, outcome } }).
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState: next.value.nextState, newEntries: run.draftEntries,
			skipOutcomes: next.value.skipOutcomes,
			completeClaim: token === null ? null : { key, token, outcome: run.outcome },
			recordOutcomeWithoutClaim: token === null ? { key, outcome: run.outcome } : null
		}, current, broadcast);
		if (!committed.ok) {
			const { code, retryAfterMs } = committed.error;
// STEP 10: VERSION_CONFLICT (D8, D9): record telemetry 'version_conflict' { beatKind } and reload with deps.meetings.loadMeeting(record.id). If deps.meetings.loadOutcome({ meetingId, beatId: beat.id }) is stored return ok({ version: reloaded version, replayed: true }). If the reloaded activeBeat?.id !== beat.id return STALE_BEAT (crisis or another tab moved the room; never advance past the expected beat). Otherwise keep the same outcome, draftEntries and claimToken (never re-claim, never call the model again), redo STEPs 7-9 on the reloaded record, at most deps.lease.maxCommitRetries times, then STATE_CHANGED.
			if (code === 'VERSION_CONFLICT') {
				await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: record.id, fields: { beatKind: beat.kind } });
				const reloaded = await reload(deps, key);
				if (!reloaded.ok) return release(reloaded.error.code, reloaded.error.retryAfterMs);
				if (reloaded.value.replayed) return ok(reloaded.value.record.state.version, true);
				if (reloaded.value.record.state.activeBeat?.id !== beat.id) return release('STALE_BEAT', null);
				if (attempt >= deps.lease.maxCommitRetries) return release('STATE_CHANGED', null);
				current = reloaded.value.record;
				continue;
			}
// STEP 11: Other commit results: CLAIM_LOST -> BEAT_IN_PROGRESS with retryAfterMs = deps.lease.inProgressRetryAfterMs (another worker took over an expired lease). (Changed 2026-12-11, AUDIT W2) CLAIM_LOST also means a crisis began after this claim: storage released the lease, so this run's text is dropped and the next advance claims afresh. DUPLICATE_ENTRY -> reload and return ok({ version: reloaded version, replayed: true }). On every failed exit while claimToken is held (STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE) call deps.meetings.releaseClaim(key, claimToken) first and ignore its result, so the beat can be claimed again at once.
			if (code === 'CLAIM_LOST') return fail('BEAT_IN_PROGRESS', deps.lease.inProgressRetryAfterMs);
			if (code === 'DUPLICATE_ENTRY') {
				const reloaded = await reload(deps, key);
				return reloaded.ok ? ok(reloaded.value.record.state.version, true) : release(reloaded.error.code, reloaded.error.retryAfterMs);
			}
			return release(code, retryAfterMs);
		}
// STEP 12: After a successful commit: when usedNoteIds is non-empty call deps.memory.markNotesUsed(record.ownerId, usedNoteIds, now) and ignore its failure; record telemetry 'beat_completed' { beatKind } (TELEMETRY_DROPPED ignored).
		if (run.usedNoteIds.length > 0) await deps.memory.markNotesUsed(record.ownerId, run.usedNoteIds, now);
		await deps.telemetry.record({ name: 'beat_completed', at: now, meetingId: record.id, fields: { beatKind: beat.kind } });
// STEP 13: Return ok({ version: committed.state.version, replayed: false }).
		return ok(committed.value.state.version, false);
	}
}

/** STEP 2: persist the freshly resolved beat alone, so it is stored before any client sees it. */
async function persistFreshBeat(deps: AdvanceDeps, record: MeetingRecord, now: EpochMs, broadcast: BroadcastSeam): Promise<Result<IntentValue, WorkflowErrorCode>> {
	let current = record;
	for (let attempt = 0; ; attempt += 1) {
		const next = await withNextBeat(deps, current, { ...current.state, lastActivityAt: now });
		if (!next.ok) return next;
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: current.state.version, nextState: next.value.nextState, newEntries: [],
			completeClaim: null, recordOutcomeWithoutClaim: null, skipOutcomes: next.value.skipOutcomes
		}, current, broadcast);
		if (committed.ok) return ok(committed.value.state.version, false);
		const { code, retryAfterMs } = committed.error;
		if (code !== 'VERSION_CONFLICT' && code !== 'DUPLICATE_ENTRY') return fail(code === 'CLAIM_LOST' ? 'SERVICE_UNAVAILABLE' : code, retryAfterMs);
		const reloaded = await deps.meetings.loadMeeting(record.id);
		if (!reloaded.ok) return storageFailure(reloaded.error);
		if (reloaded.value.state.activeBeat !== null) return ok(reloaded.value.state.version, true);
		if (attempt >= deps.lease.maxCommitRetries) return fail('STATE_CHANGED', null);
		current = reloaded.value;
	}
}

/** STEP 8, the next-beat rule (D7): resolve the beat at nextState's cursor and turn every skipped conditional into a skip outcome. */
async function withNextBeat(
	deps: AdvanceDeps,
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

/** After VERSION_CONFLICT or DUPLICATE_ENTRY: the reloaded record and whether this beat's outcome is already stored. */
async function reload(deps: AdvanceDeps, key: ClaimKey): Promise<Result<{ record: MeetingRecord; replayed: boolean }, WorkflowErrorCode>> {
	const loaded = await deps.meetings.loadMeeting(key.meetingId);
	if (!loaded.ok) return storageFailure(loaded.error);
	const outcome = await deps.meetings.loadOutcome(key);
	if (!outcome.ok) return storageFailure(outcome.error);
	return { ok: true, value: { record: loaded.value, replayed: outcome.value !== null } };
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

async function currentVersion(meetings: { loadMeeting: (id: MeetingRecord['id']) => Promise<Result<MeetingRecord, string>> }, record: MeetingRecord): Promise<number> {
	const loaded = await meetings.loadMeeting(record.id);
	return loaded.ok ? loaded.value.state.version : record.state.version;
}
