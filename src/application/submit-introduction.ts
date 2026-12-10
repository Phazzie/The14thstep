// FILE: src/application/submit-introduction.ts
// LAYER: 2 - Application
// PURPOSE: Record the person's introduction at the introduction gate.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/introduction-composer.ts, ../domain/beat-completion.ts, ../domain/beat-resolver.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; intent: introduce intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: WRONG_BEAT_KIND, STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED

// SIGNATURE: submitIntroduction(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord, MeetingState } from '../contracts/meeting';
import type { UserIntent } from '../contracts/intents';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { Failure, Result } from '../contracts/result';
import type { CommitErrorCode, StorageErrorCode, WorkflowErrorCode } from '../contracts/errors';
import { composeIntroduction } from '../domain/introduction-composer';
import { completeBeat } from '../domain/beat-completion';
import { resolveBeat } from '../domain/beat-resolver';
import { skipBeatId } from '../domain/beat-id';
import { commitThenBroadcast } from './commit-then-broadcast';

export type IntroductionDeps = Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>;
type IntroduceIntent = Extract<UserIntent, { type: 'introduce' }>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;
type SkipOutcomes = Parameters<typeof commitThenBroadcast>[1]['skipOutcomes'];
type EpochMs = MeetingRecord['createdAt'];
type BeatKind = NonNullable<MeetingState['activeBeat']>['kind'];
type Settled = { exit: Result<IntentValue, WorkflowErrorCode>; retry: null } | { exit: null; retry: MeetingRecord };

export async function submitIntroduction(
	deps: IntroductionDeps,
	record: MeetingRecord,
	intent: IntroduceIntent,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const first = record.state.activeBeat;
// STEP 1: Confirm activeBeat is a user_gate with gate 'introduction' (intent-guard already checked expectedBeatId; re-check kind here and return WRONG_BEAT_KIND otherwise).
	// intent-guard matched intent.expectedBeatId; the kind is re-checked here.
	if (first === null || first.kind !== 'user_gate' || first.gate !== 'introduction') return fail('WRONG_BEAT_KIND', null);
	if (first.id !== intent.expectedBeatId) return fail('STALE_BEAT', null);
	const key: ClaimKey = { meetingId: record.id, beatId: first.id };
// STEP 2: Read now = deps.clock.now() and draw the entry id with deps.random.newId() before building anything (CLOCK_UNAVAILABLE | ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
	const clock = deps.clock.now();
	const id = deps.random.newId();
	if (!clock.ok || !id.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
	let current = record;
	let version = record.state.version;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
		const beat = state.activeBeat ?? first;
// STEP 3: Compose the line with introduction-composer.composeIntroduction(record.intake, deps.roomCopy). The browser sends no text; the line comes from stored intake. Listening-only people introduce too.
		const text = composeIntroduction(current.intake, deps.roomCopy);
// STEP 4: Build one DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'user' }, kind: 'user_share', text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now } and outcome { kind: 'entries_added', entryIds: [id] }.
		const draft: DraftEntry = {
			schemaVersion: 1, id: id.value, meetingId: record.id, beatId: first.id, speaker: { kind: 'user' }, kind: 'user_share', text,
			crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now
		};
		const outcome: BeatOutcome = { kind: 'entries_added', entryIds: [id.value] };
// STEP 5: Compute nextState with beat-completion.completeBeat(state, beat, outcome, [draft], null, now, deps.flow). beat-completion decides meaningfulness from the gate kind, so an introduction is never meaningful (D21); version unchanged.
		const completed = completeBeat(state, beat, outcome, [draft], null, now, deps.flow);
		if (!completed.ok) return fail(completed.error.code, null);
// STEP 6: Next-beat rule (D7): latestText = the text of the entry named by nextState's last meaningful GateOutcomeFact (deps.meetings.loadEntry; none, or a crisisFlagged entry, -> null). Call beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses); set nextState.activeBeat = next and nextState.cursor = next.cursor; turn each skippedConditionCursors entry c into skipOutcomes { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } }. loadEntry STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE, any other storage code -> SERVICE_UNAVAILABLE.
		const next = await withNextBeat(deps, current, completed.value);
		if (!next.ok) return next;
// STEP 7: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [draft], skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState: next.value.nextState, newEntries: [draft],
			skipOutcomes: next.value.skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key, outcome }
		}, current, broadcast);
		if (committed.ok) {
			version = committed.value.state.version;
			break;
		}
// STEP 8: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'user_gate' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo STEPs 1-7 on the reloaded record with the same entry id, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY (a racing double submit stored first) -> reload and return ok({ version: reloaded version, replayed: true }).
		const settled = await settleFailure(deps, committed.error, key, first.kind, now, attempt);
		if (settled.exit !== null) return settled.exit;
		current = settled.retry;
	}
// STEP 9: Return ok({ version: committed.state.version, replayed: false }).
	return ok(version, false);
}

/** VERSION_CONFLICT reloads (stored outcome replays, a moved beat is STALE_BEAT); DUPLICATE_ENTRY replays; anything else exits. */
async function settleFailure(
	deps: IntroductionDeps,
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
	deps: IntroductionDeps,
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
