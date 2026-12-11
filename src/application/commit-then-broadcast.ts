// FILE: src/application/commit-then-broadcast.ts
// LAYER: 2 - Application
// PURPOSE: Persist one meeting change before any room event about it is published.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/transcript.ts, ../contracts/snapshot.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/meeting-store.ts, ../contracts/seams/broadcast.ts, ../contracts/seams/telemetry.ts, ../domain/snapshot-projector.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'telemetry' | 'catalog' | 'roomCopy' | 'crisis'> (meetings: commitBeat, loadEntry, loadTranscript (AUDIT W1); telemetry: broadcast_dropped; catalog, roomCopy, crisis: projection only); input: CommitBeatInput whose nextState.version still equals expectedVersion (unstamped); record: MeetingRecord (pre-commit); broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<CommitBeatValue, CommitErrorCode>>; VERSION_CONFLICT, CLAIM_LOST and DUPLICATE_ENTRY are returned raw so the caller can reload, stop or replay; STATE_INVALID for a broken invariant; other storage errors map to BEAT_RETRYABLE or SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Three storage codes come back raw on purpose; callers own the retry policy because only they can rebuild nextState.
// NOTE: Every caller's deps Pick includes the five keys above, so a caller can always pass its own deps down.

// SIGNATURE: commitThenBroadcast(deps, input, record, broadcast) -> Promise<Result<CommitBeatValue, CommitErrorCode>>

import type { WorkflowDeps } from '../contracts/workflows';
import type { MeetingRecord } from '../contracts/meeting';
import type { TranscriptEntry } from '../contracts/transcript';
import type { RoomEvent } from '../contracts/snapshot';
import type { Result } from '../contracts/result';
import type { CommitErrorCode } from '../contracts/errors';
import type { CommitBeatInput, CommitBeatValue } from '../contracts/seams/meeting-store';
import type { BroadcastSeam } from '../contracts/seams/broadcast';
import { projectBeatChange, projectCrisisPanel, projectEntries } from '../domain/snapshot-projector';

export type CommitDeps = Pick<WorkflowDeps, 'meetings' | 'telemetry' | 'catalog' | 'roomCopy' | 'crisis'>;

export async function commitThenBroadcast(
	deps: CommitDeps,
	input: CommitBeatInput,
	record: MeetingRecord,
	broadcast: BroadcastSeam
): Promise<Result<CommitBeatValue, CommitErrorCode>> {
	const next = input.nextState;
// STEP 1: Check invariants before calling storage: input.nextState.version === input.expectedVersion (domain functions never change the version, so a caller-bumped version is a fault); input.nextState.activeBeat is non-null (a finished meeting holds the 'finished' beat); 0 <= nextState.cursor <= nextState.plan.length; completeClaim and recordOutcomeWithoutClaim are not both set. A broken invariant is STATE_INVALID (a programming fault, never retried).
	const invariantsHold =
		next.version === input.expectedVersion &&
		next.activeBeat !== null &&
		next.cursor >= 0 &&
		next.cursor <= next.plan.length &&
		!(input.completeClaim !== null && input.recordOutcomeWithoutClaim !== null);
	if (!invariantsHold) return fail('STATE_INVALID', null);
// STEP 2: Stamp the version here and nowhere else: stamped = a copy of input.nextState with version = input.expectedVersion + 1. This is the one place in the app that changes MeetingState.version, exactly once per commit.
	const stamped = { ...next, version: input.expectedVersion + 1 };
// STEP 3: Call deps.meetings.commitBeat({ ...input, nextState: stamped }). This is the only write: entries, state, next active beat, the claim or claimless outcome and every skipOutcomes row land together or not at all.
	const stored = await deps.meetings.commitBeat({ ...input, nextState: stamped });
// STEP 4: On failure publish NOTHING. Return VERSION_CONFLICT, CLAIM_LOST and DUPLICATE_ENTRY raw (the caller reloads, stops, or treats a duplicate as a replay); STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; any other code -> SERVICE_UNAVAILABLE.
	if (!stored.ok) {
		const { code, retryAfterMs } = stored.error;
		if (code === 'VERSION_CONFLICT' || code === 'CLAIM_LOST' || code === 'DUPLICATE_ENTRY') return fail(code, retryAfterMs);
		if (code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE') return fail('BEAT_RETRYABLE', retryAfterMs);
		return fail('SERVICE_UNAVAILABLE', null);
	}
	const committed = stored.value;
// STEP 5: On success build committedRecord = { ...record, state: committed.state } and project only from it, never from the pre-commit state: snapshot-projector.projectEntries for committed.entries (canExpand read from state.expansionAttemptedEntryIds), and snapshot-projector's beat-change projection (beat, composer, gatePromptText, topicOptions, crisisChoice copy from deps.crisis) for committed.state.activeBeat.
	const committedRecord: MeetingRecord = { ...record, state: committed.state };
	const version = committed.state.version;
	const entryViews = projectEntries(committedRecord, committed.entries, deps.catalog);
	const beatChange = projectBeatChange(committedRecord, deps.roomCopy, deps.crisis);
// STEP 6: Expansion re-projection (D29): every id in committed.state.expansionAttemptedEntryIds that is not in record.state.expansionAttemptedEntryIds is a parent whose canExpand just turned false. Load each with deps.meetings.loadEntry(record.id, id) and project it with snapshot-projector.projectEntries. A load failure skips only that entry_updated event; the commit already stands and the next load rebuilds the room.
//         (Changed 2026-12-11, AUDIT W1) When this commit changed crisis.active, or the status became 'finished', every earlier character_share's canExpand may have flipped (false during crisis and after the finish, true again after a resume): load the transcript with deps.meetings.loadTranscript(record.id), project every character_share that this commit did not add under the pre-commit record and under committedRecord, and add one entry_updated for each whose canExpand differs (an id already updated above is not sent twice). A load failure skips only these events.
	const updated: RoomEvent[] = [];
	const attemptedBefore = record.state.expansionAttemptedEntryIds;
	for (const parentId of committed.state.expansionAttemptedEntryIds.filter((id) => !attemptedBefore.includes(id))) {
		const parent = await deps.meetings.loadEntry(record.id, parentId);
		const view = parent.ok ? projectEntries(committedRecord, [parent.value], deps.catalog)[0] : undefined;
		if (view !== undefined) updated.push({ type: 'entry_updated', version, entry: view });
	}
	const crisisFlipped = record.state.crisis.active !== committed.state.crisis.active;
	const finishedNow = committed.state.status === 'finished' && record.state.status !== 'finished';
	if (crisisFlipped || finishedNow) updated.push(...(await expandFlips(deps, record, committedRecord, committed.entries, updated)));
// STEP 7: Publish in this order, every event carrying committed.state.version: entries_committed (when committed.entries is non-empty); one entry_updated per parent from STEP 6; crisis_changed (when crisis.active or crisis.resourcesExpanded differs from record.state.crisis); beat_changed; then meeting_finished (when status became 'finished') with summaryText = the text of the committed 'closing_summary' entry, or null when the meeting closed without one (Stay close). Clients apply all of them because they skip only an exact (type, version) pair already applied. (Changed 2026-12-11, AUDIT W1) One commit may now send several entry_updated events; clients key those by (type, version, entry id).
	const events: RoomEvent[] = [];
	if (entryViews.length > 0) events.push({ type: 'entries_committed', version, entries: entryViews });
	events.push(...updated);
	const before = record.state.crisis;
	const after = committed.state.crisis;
	if (before.active !== after.active || before.resourcesExpanded !== after.resourcesExpanded) {
		events.push({ type: 'crisis_changed', version, crisisPanel: projectCrisisPanel(committedRecord, deps.crisis) });
	}
	events.push({ type: 'beat_changed', version, ...beatChange });
	if (committed.state.status === 'finished' && record.state.status !== 'finished') {
		events.push({ type: 'meeting_finished', version, summaryText: summaryTextOf(committed.entries) });
	}
// STEP 8: If any publish returns CHANNEL_CLOSED, stop publishing, record telemetry 'broadcast_dropped' { eventType } with at = committed.state.lastActivityAt (no clock read; TELEMETRY_DROPPED is ignored), and still return ok. A closed channel never undoes a commit; the next load rebuilds from storage.
	for (const event of events) {
		const published = await broadcast.publish(event);
		if (published.ok) continue;
		await deps.telemetry.record({
			name: 'broadcast_dropped', at: committed.state.lastActivityAt, meetingId: record.id, fields: { eventType: event.type }
		});
		break;
	}
// STEP 9: Return ok(committed). This is the only file in the app that calls BroadcastSeam.publish.
	return { ok: true, value: committed };
}

/** STEP 6 (AUDIT W1): entry_updated for each earlier character_share whose canExpand differs between the pre-commit and the committed state. */
async function expandFlips(
	deps: CommitDeps,
	before: MeetingRecord,
	after: MeetingRecord,
	added: readonly TranscriptEntry[],
	sent: readonly RoomEvent[]
): Promise<RoomEvent[]> {
	const transcript = await deps.meetings.loadTranscript(before.id);
	if (!transcript.ok) return [];
	const skip = new Set([...added.map((entry) => entry.id), ...sent.flatMap((event) => (event.type === 'entry_updated' ? [event.entry.id] : []))]);
	const shares = transcript.value.filter((entry) => entry.kind === 'character_share' && !skip.has(entry.id));
	const was = projectEntries(before, shares, deps.catalog);
	return projectEntries(after, shares, deps.catalog)
		.filter((view, index) => view.canExpand !== was[index]?.canExpand)
		.map((entry) => ({ type: 'entry_updated', version: after.state.version, entry }));
}

/** The text of the committed closing_summary entry, or null when this commit closed the meeting without one (Stay close). */
function summaryTextOf(entries: readonly TranscriptEntry[]): string | null {
	return entries.find((entry) => entry.kind === 'closing_summary')?.text ?? null;
}

function fail(code: CommitErrorCode, retryAfterMs: number | null): Result<never, CommitErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
