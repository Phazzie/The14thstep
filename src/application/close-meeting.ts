// FILE: src/application/close-meeting.ts
// LAYER: 2 - Application
// PURPOSE: Finish the meeting at its close_meeting beat.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/transcript-context.ts, ../domain/close-summary-prompt.ts, ../domain/style-checker.ts, ../domain/beat-completion.ts, ../domain/beat-resolver.ts, ./beat-claim-guard.ts, ./save-meeting-memory.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'memory' | 'ai' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'style' | 'roomCopy' | 'crisis' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls' | 'intakeOptions'> (a superset of save-meeting-memory and commit-then-broadcast); record: MeetingRecord; beat: close_meeting Beat; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: BEAT_IN_PROGRESS, BEAT_RETRYABLE, STALE_BEAT, STATE_CHANGED, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: The Stay close (crisis_choice -> stay) never reaches this file: it has no AI summary and no memory extraction (resolve-crisis-choice.ts).

// SIGNATURE: closeMeeting(deps, record, beat, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord } from '../contracts/meeting';
import type { Beat } from '../contracts/beat';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import { formatContext } from '../domain/transcript-context';
import { buildCloseSummaryPrompt } from '../domain/close-summary-prompt';
import { checkStyle } from '../domain/style-checker';
import { completeBeat } from '../domain/beat-completion';
import { resolveBeat } from '../domain/beat-resolver';
import { claimSlowBeat } from './beat-claim-guard';
import { prepareMeetingNotes, storeMeetingNotes } from './save-meeting-memory';
import { commitThenBroadcast } from './commit-then-broadcast';

export type CloseDeps = Pick<
	WorkflowDeps,
	| 'meetings' | 'memory' | 'ai' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'style'
	| 'roomCopy' | 'crisis' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls' | 'intakeOptions'
>;
type CloseBeat = Extract<Beat, { kind: 'close_meeting' }>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;

export async function closeMeeting(
	deps: CloseDeps,
	record: MeetingRecord,
	beat: CloseBeat,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const key: ClaimKey = { meetingId: record.id, beatId: beat.id };
// STEP 1: Read now = deps.clock.now() (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE). Claim with beat-claim-guard.claimSlowBeat(deps, { meetingId: record.id, beatId: beat.id }, now): 'completed' -> ok({ version: state.version, replayed: true }); 'in_progress' -> BEAT_IN_PROGRESS with its retryAfterMs; 'claimed' -> keep the token. A replay reloads the meeting first and returns the reloaded version (the record in hand may predate the commit that stored the outcome); if that reload fails it returns the version in hand. (Changed 2026-12-10, AUDIT Gate 3 A2)
	const clock = deps.clock.now();
	if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
	const claim = await claimSlowBeat(deps, key, now);
	if (!claim.ok) return claim;
	if (claim.value.status === 'completed') return ok(await currentVersion(deps.meetings, record), true);
	if (claim.value.status === 'in_progress') return fail('BEAT_IN_PROGRESS', claim.value.retryAfterMs);
	const token = claim.value.token;
	const release = async (code: WorkflowErrorCode, retryAfterMs: number | null): Promise<Result<never, WorkflowErrorCode>> => {
		await deps.meetings.releaseClaim(key, token);
		return fail(code, retryAfterMs);
	};
// STEP 2: Draw the summary entry id with deps.random.newId() before any model call (ENTROPY_UNAVAILABLE -> release the claim, SERVICE_UNAVAILABLE).
	const summaryId = deps.random.newId();
	if (!summaryId.ok) return release('SERVICE_UNAVAILABLE', null);
// STEP 3: Load the transcript with deps.meetings.loadTranscript(record.id). Storage errors: release the claim, then STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with its retryAfterMs, any other code -> SERVICE_UNAVAILABLE.
	const transcript = await deps.meetings.loadTranscript(record.id);
	if (!transcript.ok) {
		const { code, retryAfterMs } = transcript.error;
		return code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE' ? release('BEAT_RETRYABLE', retryAfterMs) : release('SERVICE_UNAVAILABLE', null);
	}
	const entries = transcript.value;
// STEP 4: Summary context (D19): the whole meeting with no contextEntryCount cap, every crisisFlagged entry dropped, user lines kept, room lines labelled deps.promptCopy.roomSpeakerLabel. contextLines = transcript-context.formatContext(entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: null, includeUserLines: true }, deps.promptCopy.roomSpeakerLabel); it drops crisisFlagged entries itself.
	const contextLines = formatContext(
		entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: null, includeUserLines: true }, deps.promptCopy.roomSpeakerLabel
	);
// STEP 5: Build with close-summary-prompt.buildCloseSummaryPrompt(contextLines, state.topic, record.intake.displayName, deps.promptCopy, deps.aiCalls) and call deps.ai.generateText. Accept the text only when style-checker.checkStyle(text, deps.style) returns []. Any AI error (transient, skip kind, AI_AUTH_FAILED or AI_BAD_REQUEST) or any style violation -> text = deps.roomCopy.closeSummaryFallback and remember the error code for telemetry. The meeting always finishes; a failed summary never makes this beat retryable.
	const request = buildCloseSummaryPrompt(contextLines, record.state.topic, record.intake.displayName, deps.promptCopy, deps.aiCalls);
	const generated = await deps.ai.generateText(request);
	let text = deps.roomCopy.closeSummaryFallback;
	let summaryErrorCode = String();
	if (!generated.ok) summaryErrorCode = generated.error.code;
	else if (checkStyle(generated.value.text, deps.style).length !== 0) summaryErrorCode = 'QUALITY_REJECTED';
	else text = generated.value.text;
// STEP 6: Memory: notesResult = saveMeetingMemory(deps, record, entries, now) BEFORE the final commit. It never fails the close (it returns notesSaved 0 on any problem), it skips extraction when deps.limits.maxNotesPerViewer is 0, and saveMeetingNotes is idempotent per meeting, so a retried close never doubles notes. Storage moved after the commit: run save-meeting-memory.prepareMeetingNotes here, and call storeMeetingNotes only once the STEP 9 commit succeeds, so a close that never commits (help pressed mid-close, then Stay) leaves no notes. outcome.notesSaved is the accepted count (saving is idempotent per meeting). (Changed 2026-12-10, AUDIT Gate 3 A1)
	const memory = await prepareMeetingNotes(deps, record, entries, now);
	const notesToSave = memory.ok ? memory.value.notes : [];
	const notesRejected = memory.ok ? memory.value.notesRejected : 0;
	// AUDIT W8: notesAccepted goes into the committed outcome (written before storage); notesSaved is what storage reports afterwards.
	const notesAccepted = notesToSave.length;
	let notesSaved = 0;
// STEP 7: Build the summary DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'room' }, kind: 'closing_summary', text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now } and outcome { kind: 'meeting_closed', summaryEntryId: id, notesSaved }.
	const draft: DraftEntry = {
		schemaVersion: 1, id: summaryId.value, meetingId: record.id, beatId: beat.id, speaker: { kind: 'room' }, kind: 'closing_summary',
		text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now
	};
//         (Changed 2026-12-11, AUDIT W8) The outcome is written by the STEP 9 commit, before any note is stored (A1 order), so its notesSaved can only be the accepted count; the count saveMeetingNotes returns after the commit (0 when storage refused, or when the person pressed "forget everything" after this meeting started) is the one reported in STEP 11 telemetry. Storing first would bring back the Stay-after-help leak A1 fixed.
	const outcome: BeatOutcome = { kind: 'meeting_closed', summaryEntryId: summaryId.value, notesSaved: notesAccepted };
	let current = record;
	let version = record.state.version;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
// STEP 8: Compute nextState with beat-completion.completeBeat(state, beat, outcome, [draft], null, now, deps.flow): it sets status 'finished', closeReason 'plan_completed', summaryEntryId and cursor = plan.length itself; version unchanged. Resolve the 'finished' beat with beat-resolver.resolveBeat({ ...record, state: nextState }, null, deps.flow, deps.pauses), which returns it whenever cursor === plan.length whatever the status (D6); set nextState.activeBeat = beat and nextState.cursor = beat.cursor. A non-'finished' result is STATE_INVALID.
		const completed = completeBeat(state, beat, outcome, [draft], null, now, deps.flow);
		if (!completed.ok) return release(completed.error.code, null);
		const resolved = resolveBeat({ ...current, state: completed.value }, null, deps.flow, deps.pauses);
		if (!resolved.ok) return release(resolved.error.code, null);
		const finished = resolved.value.beat;
		if (finished.kind !== 'finished') return release('STATE_INVALID', null);
		const nextState = { ...completed.value, activeBeat: finished, cursor: finished.cursor, phase: finished.phase };
// STEP 9: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [draft], skipOutcomes: [], recordOutcomeWithoutClaim: null, completeClaim: { key, token, outcome } }). It publishes meeting_finished with the summary text.
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState, newEntries: [draft], skipOutcomes: [],
			recordOutcomeWithoutClaim: null, completeClaim: { key, token, outcome }
		}, current, broadcast);
		if (committed.ok) {
			version = committed.value.state.version;
			notesSaved = await storeMeetingNotes(deps, record, notesToSave);
			break;
		}
// STEP 10: VERSION_CONFLICT (D8, D9): record telemetry 'version_conflict' { beatKind: 'close_meeting' } and reload; a stored outcome for beat.id -> ok replayed; reloaded activeBeat?.id !== beat.id (for example a help request moved the room into crisis) -> STALE_BEAT; otherwise keep the summary text, notesSaved and token, redo STEPs 8-9 on the reloaded record, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. CLAIM_LOST -> BEAT_IN_PROGRESS with deps.lease.inProgressRetryAfterMs. DUPLICATE_ENTRY -> reload, ok replayed. Every failed exit while the token is held calls deps.meetings.releaseClaim(key, token) first and ignores its result.
		const { code, retryAfterMs } = committed.error;
		if (code === 'CLAIM_LOST') return fail('BEAT_IN_PROGRESS', deps.lease.inProgressRetryAfterMs);
		if (code !== 'VERSION_CONFLICT' && code !== 'DUPLICATE_ENTRY') return release(code, retryAfterMs);
		if (code === 'VERSION_CONFLICT') {
			await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: record.id, fields: { beatKind: beat.kind } });
		}
		const loaded = await deps.meetings.loadMeeting(record.id);
		if (!loaded.ok) return release(storageCode(loaded.error.code), loaded.error.retryAfterMs);
		const stored = await deps.meetings.loadOutcome(key);
		if (!stored.ok) return release(storageCode(stored.error.code), stored.error.retryAfterMs);
		if (stored.value !== null || code === 'DUPLICATE_ENTRY') return ok(loaded.value.state.version, true);
		if (loaded.value.state.activeBeat?.id !== beat.id) return release('STALE_BEAT', null);
		if (attempt >= deps.lease.maxCommitRetries) return release('STATE_CHANGED', null);
		current = loaded.value;
	}
// STEP 11: Telemetry 'meeting_closed' { closeReason: 'plan_completed', notesSaved, notesRejected, summaryFallback, summaryErrorCode ('' when none) } with at = now. Return ok({ version: committed.state.version, replayed: false }). (Changed 2026-12-11, AUDIT W8) notesSaved here is the stored count from storeMeetingNotes, never the prepared count.
	await deps.telemetry.record({
		name: 'meeting_closed', at: now, meetingId: record.id,
		fields: { closeReason: 'plan_completed', notesSaved, notesRejected, summaryFallback: summaryErrorCode !== String(), summaryErrorCode }
	});
	return ok(version, false);
}

function storageCode(code: string): WorkflowErrorCode {
	if (code === 'NOT_FOUND') return 'MEETING_NOT_FOUND';
	return code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE' ? 'BEAT_RETRYABLE' : 'SERVICE_UNAVAILABLE';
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
