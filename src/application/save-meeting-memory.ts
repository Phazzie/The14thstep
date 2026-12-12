// FILE: src/application/save-meeting-memory.ts
// LAYER: 2 - Application
// PURPOSE: Save the paraphrased memory notes one finished meeting leaves behind.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/transcript.ts, ../contracts/memory.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/transcript-context.ts, ../domain/memory-extraction-prompt.ts, ../domain/memory-note-filter.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'ai' | 'random' | 'catalog' | 'promptCopy' | 'limits' | 'aiCalls' | 'intakeOptions'>; record: MeetingRecord (the meeting being closed); entries: readonly TranscriptEntry[] (its whole transcript, already loaded by close-meeting); now: EpochMs
// OUTPUTS: Promise<Result<{ notesSaved: number; notesRejected: number }, WorkflowErrorCode>>; never fails the caller: every problem returns ok({ notesSaved: 0, notesRejected }) (both integers >= 0)
// STATUS: TRANSLATED
// NOTE: Called only by close-meeting.ts (D19): prepareMeetingNotes before its final commit, storeMeetingNotes only after that commit succeeds, so a close that never commits (help pressed during close, then Stay) stores nothing. The Stay close never calls it. (Changed 2026-12-10, AUDIT Gate 3 A1)

// SIGNATURE: saveMeetingMemory(deps, record, entries, now) -> Promise<Result<{ notesSaved: number; notesRejected: number }, WorkflowErrorCode>>
// SIGNATURE: prepareMeetingNotes(deps, record, entries, now) -> Promise<Result<{ notes: MemoryNote[]; notesRejected: number }, WorkflowErrorCode>> (STEPs 1-7)
// SIGNATURE: storeMeetingNotes(deps, record, notes) -> Promise<number> (STEP 8: notes stored; 0 on any problem)

import type { WorkflowDeps } from '../contracts/workflows';
import type { MeetingRecord } from '../contracts/meeting';
import type { TranscriptEntry } from '../contracts/transcript';
import type { MemoryNote } from '../contracts/memory';
import type { EpochMs } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import { formatContext } from '../domain/transcript-context';
import { buildMemoryExtractionPrompt } from '../domain/memory-extraction-prompt';
import { filterNotes } from '../domain/memory-note-filter';

export type SaveMemoryDeps = Pick<WorkflowDeps, 'memory' | 'ai' | 'random' | 'catalog' | 'promptCopy' | 'limits' | 'aiCalls' | 'intakeOptions'>;
export interface SavedMemory {
	notesSaved: number;
	notesRejected: number;
}

export interface PreparedNotes {
	notes: MemoryNote[];
	notesRejected: number;
}

export async function saveMeetingMemory(
	deps: SaveMemoryDeps,
	record: MeetingRecord,
	entries: readonly TranscriptEntry[],
	now: EpochMs
): Promise<Result<SavedMemory, WorkflowErrorCode>> {
	const prepared = await prepareMeetingNotes(deps, record, entries, now);
	if (!prepared.ok) return saved(0, 0);
	return saved(await storeMeetingNotes(deps, record, prepared.value.notes), prepared.value.notesRejected);
}

export async function prepareMeetingNotes(
	deps: SaveMemoryDeps,
	record: MeetingRecord,
	entries: readonly TranscriptEntry[],
	now: EpochMs
): Promise<Result<PreparedNotes, WorkflowErrorCode>> {
// STEP 1: Memory off: if deps.limits.maxNotesPerViewer is 0 or deps.limits.maxNotesPerMeeting is 0, return ok({ notesSaved: 0, notesRejected: 0 }) with no model call and no storage call.
	if (deps.limits.maxNotesPerViewer === 0 || deps.limits.maxNotesPerMeeting === 0) return prepared([], 0);
// STEP 2: Character context (D19): character and room lines only, no user lines, every crisisFlagged entry dropped, room lines labelled deps.promptCopy.roomSpeakerLabel. characterLines = transcript-context.formatContext(entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: null, includeUserLines: false }, deps.promptCopy.roomSpeakerLabel); it drops crisisFlagged entries itself. The person's own words never enter this prompt.
	const characterLines = formatContext(
		entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: null, includeUserLines: false }, deps.promptCopy.roomSpeakerLabel
	);
// STEP 3: Theme hints (not the person's words): the chosen topic when state.topic is set, plus the label of intake.mood from deps.intakeOptions.moodOptions (Changed 2026-12-12, AUDIT R10-3: never the unsaidMood). seatedSlugs = the slug of every seat in record.roster.seats, in seat order. mindText is never read here.
	const userThemeHints: string[] = [];
	if (record.state.topic !== null) userThemeHints.push(record.state.topic);
	const mood = deps.intakeOptions.moodOptions.find((option) => option.value === record.intake.mood);
	if (mood !== undefined && record.intake.mood !== deps.intakeOptions.unsaidMood) userThemeHints.push(mood.label);
	const seatedSlugs = [...record.roster.seats].sort((a, b) => a.seatOrder - b.seatOrder).map((seat) => seat.slug);
// STEP 4: Build with memory-extraction-prompt.buildMemoryExtractionPrompt({ characterLines, userThemeHints, seatedSlugs }, deps.promptCopy, deps.aiCalls, deps.limits). The prompt asks for the JSON shape {"notes":[...]} that the AI adapter's parser requires; both sides use that one shape.
	const request = buildMemoryExtractionPrompt({ characterLines, userThemeHints, seatedSlugs }, deps.promptCopy, deps.aiCalls, deps.limits);
// STEP 5: Call deps.ai.extractNotes(request). Any AI error -> return ok({ notesSaved: 0, notesRejected: 0 }); the close goes on.
	const extracted = await deps.ai.extractNotes(request);
	if (!extracted.ok) return prepared([], 0);
	const drafts = extracted.value;
// STEP 6: Filter with memory-note-filter.filterNotes(drafts, userTexts, record.intake, seatedSlugs, deps.limits), where userTexts = the text of every 'user_share' entry in entries (crisis-flagged ones included, so the filter is never weaker). notesRejected = drafts.length - accepted.length. Rejected text is never logged or stored.
	const userTexts = entries.filter((entry) => entry.kind === 'user_share').map((entry) => entry.text);
	const accepted = filterNotes(drafts, userTexts, record.intake, seatedSlugs, deps.limits);
	const notesRejected = drafts.length - accepted.length;
// STEP 7: Draw one note id per accepted note with deps.random.newId() (ENTROPY_UNAVAILABLE -> return ok({ notesSaved: 0, notesRejected })). Build each MemoryNote { schemaVersion: 1, id, ownerId: record.ownerId, meetingId: record.id, kind, aboutSlug, text, createdAt: now, timesUsed: 0, lastUsedAt: null }.
	const notes: MemoryNote[] = [];
	for (const draft of accepted) {
		const id = deps.random.newId();
		if (!id.ok) return prepared([], notesRejected);
		notes.push({
			schemaVersion: 1, id: id.value, ownerId: record.ownerId, meetingId: record.id, kind: draft.kind, aboutSlug: draft.aboutSlug,
			text: draft.text, createdAt: now, timesUsed: 0, lastUsedAt: null
		});
	}
	return prepared(notes, notesRejected);
}

export async function storeMeetingNotes(deps: SaveMemoryDeps, record: MeetingRecord, notes: readonly MemoryNote[]): Promise<number> {
// STEP 8: When no note was accepted return ok({ notesSaved: 0, notesRejected }) without a storage call. Otherwise call deps.memory.saveMeetingNotes(record.ownerId, record.id, notes); it is idempotent per (ownerId, meetingId), so a retried close returns the stored count. Any storage error -> notesSaved 0. This step is storeMeetingNotes, run by close-meeting only after its final commit succeeds. (Changed 2026-12-10, AUDIT Gate 3 A1)
	if (notes.length === 0) return 0;
//         (Changed 2026-12-11, AUDIT W3) Pass record.createdAt as meetingCreatedAt: storage stores nothing and answers 0 when the person pressed "forget everything" after this meeting started.
//         (Changed 2026-12-11, AUDIT X4) Pass record.forgetGeneration instead of record.createdAt: storage compares forget generations, not clock times.
	const stored = await deps.memory.saveMeetingNotes(record.ownerId, record.id, [...notes], record.forgetGeneration);
// STEP 9: Return ok({ notesSaved, notesRejected }).
	return stored.ok ? stored.value : 0;
}

function prepared(notes: MemoryNote[], notesRejected: number): Result<PreparedNotes, WorkflowErrorCode> {
	return { ok: true, value: { notes, notesRejected } };
}

function saved(notesSaved: number, notesRejected: number): Result<SavedMemory, WorkflowErrorCode> {
	return { ok: true, value: { notesSaved, notesRejected } };
}
