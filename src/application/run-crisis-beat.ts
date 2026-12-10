// FILE: src/application/run-crisis-beat.ts
// LAYER: 2 - Application
// PURPOSE: Commit the scripted crisis support lines.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/crisis-copy-renderer.ts, ../domain/crisis-transition.ts, ../domain/beat-resolver.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; beat: crisis_support Beat; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: NOT_IN_CRISIS, STALE_BEAT, STATE_INVALID, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: beat-completion is not used here (D2): it refuses crisis beats. crisis-transition.markSupportShown is the only state change.

// SIGNATURE: runCrisisBeat(deps, record, beat, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord } from '../contracts/meeting';
import type { Beat } from '../contracts/beat';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import { renderSupportText } from '../domain/crisis-copy-renderer';
import { markSupportShown } from '../domain/crisis-transition';
import { resolveBeat } from '../domain/beat-resolver';
import { commitThenBroadcast } from './commit-then-broadcast';

export type CrisisBeatDeps = Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>;
type CrisisSupportBeat = Extract<Beat, { kind: 'crisis_support' }>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;

export async function runCrisisBeat(
	deps: CrisisBeatDeps,
	record: MeetingRecord,
	beat: CrisisSupportBeat,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const key: ClaimKey = { meetingId: record.id, beatId: beat.id };
	let current = record;
	let version = record.state.version;
// STEP 1: Confirm state.crisis.active is true and state.crisis.supportShown is false, else NOT_IN_CRISIS. beat.id is the expected beat for the retry rule.
	if (!record.state.crisis.active || record.state.crisis.supportShown) return fail('NOT_IN_CRISIS', null);
// STEP 2: Read now = deps.clock.now() and draw ONE entry id with deps.random.newId(), both before building the entry (CLOCK_UNAVAILABLE | ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
	const clock = deps.clock.now();
	const id = deps.random.newId();
	if (!clock.ok || !id.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
// STEP 3: Render with text = crisis-copy-renderer.renderSupportText(record.intake.displayName, deps.crisis), already joined by the renderer. Text comes only from the owner-reviewed script; no model is called anywhere on this path.
	const text = renderSupportText(record.intake.displayName, deps.crisis);
// STEP 4: Build ONE DraftEntry (D3) { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'character', slug: deps.crisis.responderSlug }, kind: 'crisis_script', text (every responder line of this support beat, in script order), crisisFlagged: true, interaction: null, parentEntryId: null, quality: null, createdAt: now }. The presentation splits the text back into lines. Outcome { kind: 'entries_added', entryIds: [id] }.
	const entry: DraftEntry = {
		schemaVersion: 1, id: id.value, meetingId: record.id, beatId: beat.id, speaker: { kind: 'character', slug: deps.crisis.responderSlug },
		kind: 'crisis_script', text, crisisFlagged: true, interaction: null, parentEntryId: null, quality: null, createdAt: now
	};
	const outcome: BeatOutcome = { kind: 'entries_added', entryIds: [id.value] };
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
		if (!state.crisis.active || state.crisis.supportShown) return fail('NOT_IN_CRISIS', null);
// STEP 5: nextState = crisis-transition.markSupportShown(state, now) (D2): supportShown true, supportCount + 1, intakeHandled true when trigger.source is 'intake', exactly as contracts/safety.ts defines them; version unchanged.
		const shown = markSupportShown(state, now);
		if (!shown.ok) return fail(shown.error.code, null);
// STEP 6: Resolve crisis_choice with beat-resolver.resolveBeat({ ...record, state: nextState }, null, deps.flow, deps.pauses) and set nextState.activeBeat = choice and nextState.cursor = choice.cursor. A beat other than crisis_choice, or any skipped cursor, is STATE_INVALID.
		const resolved = resolveBeat({ ...current, state: shown.value }, null, deps.flow, deps.pauses);
		if (!resolved.ok) return fail(resolved.error.code, null);
		const choice = resolved.value.beat;
		if (choice.kind !== 'crisis_choice' || resolved.value.skippedConditionCursors.length !== 0) return fail('STATE_INVALID', null);
		const nextState = { ...shown.value, activeBeat: choice, cursor: choice.cursor, phase: choice.phase };
// STEP 7: Commit once with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [entry], skipOutcomes: [], completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState, newEntries: [entry], skipOutcomes: [],
			completeClaim: null, recordOutcomeWithoutClaim: { key, outcome }
		}, current, broadcast);
		if (committed.ok) {
			version = committed.value.state.version;
			break;
		}
// STEP 8: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'crisis_support' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo STEPs 1-7 on the reloaded record with the same entry id, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY -> reload and return ok replayed.
		const { code, retryAfterMs } = committed.error;
		if (code !== 'VERSION_CONFLICT' && code !== 'DUPLICATE_ENTRY') return fail(code === 'CLAIM_LOST' ? 'SERVICE_UNAVAILABLE' : code, retryAfterMs);
		if (code === 'VERSION_CONFLICT') {
			await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: record.id, fields: { beatKind: beat.kind } });
		}
		const loaded = await deps.meetings.loadMeeting(record.id);
		if (!loaded.ok) return storageFailure(loaded.error.code, loaded.error.retryAfterMs);
		const stored = await deps.meetings.loadOutcome(key);
		if (!stored.ok) return storageFailure(stored.error.code, stored.error.retryAfterMs);
		if (stored.value !== null || code === 'DUPLICATE_ENTRY') return ok(loaded.value.state.version, true);
		if (loaded.value.state.activeBeat?.id !== beat.id) return fail('STALE_BEAT', null);
		if (attempt >= deps.lease.maxCommitRetries) return fail('STATE_CHANGED', null);
		current = loaded.value;
	}
// STEP 9: Return ok({ version: committed.state.version, replayed: false }).
	return ok(version, false);
}

function storageFailure(code: string, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	if (code === 'NOT_FOUND') return fail('MEETING_NOT_FOUND', null);
	const transient = code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE';
	return transient ? fail('BEAT_RETRYABLE', retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
}

function ok(version: number, replayed: boolean): Result<IntentValue, WorkflowErrorCode> {
	return { ok: true, value: { version, replayed } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
