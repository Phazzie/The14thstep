// FILE: src/infrastructure/fakes/in-memory-memory-store.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Hold memory notes in process memory under the exact rules of the Postgres memory store.
// IMPLEMENTS: MemoryStoreSeam (src/contracts/seams/memory-store.ts); FakeMemoryStoreControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { maxNotesPerViewer: number (from LimitsConfig, passed by wiring); initialNotes?: MemoryNote[];
//         retryAfterMs: number (milliseconds >= 1; test-wiring passes PostgresAdapterConfig.defaultRetryAfterMs) }
// OUTPUTS: a MemoryStoreSeam object; controls exactly as FakeMemoryStoreControls: failNext(method, code), snapshot(viewerId)
// STATUS: TRANSLATED
// PARITY: tests/parity/memory-store.parity.test.ts runs the same cases against this file and postgres-memory-store.ts.
// STATE (private): notes Map<NoteId, MemoryNote>; savedMeetings Map<`${ownerId}|${meetingId}`, number /* stored count */>;
//                  forgottenAt Map<ViewerId, EpochMs> (the latest deleteAllNotes time per owner; Postgres table memory_forgets, AUDIT W3);
//                  generations Map<ViewerId, number> (deleteAllNotes calls per owner; memory_forgets.generation, AUDIT X4);
//                  pendingFailures Map<method name, StorageErrorCode>.
// COPY RULE: deep-copy (structuredClone) on every write and every read.
// ID RULE: an ownerId, meetingId or noteId that is not a lowercase UUID v4 matches nothing (Postgres checks the shape before any uuid cast).

import type { EpochMs, MeetingId, NoteId, ViewerId } from '../../contracts/ids';
import type { MemoryNote } from '../../contracts/memory';
import type { CoreCharacterSlug } from '../../contracts/character';
import type { Result } from '../../contracts/result';
import type { StorageErrorCode } from '../../contracts/errors';
import type { MemoryStoreSeam } from '../../contracts/seams/memory-store';
import type { FakeMemoryStoreControls } from '../../contracts/test-controls';

export interface InMemoryMemoryStoreOptions {
	maxNotesPerViewer: number;
	initialNotes?: readonly MemoryNote[];
	retryAfterMs: number;
}

// Same pattern as src/infrastructure/real/uuid-shape.ts; fakes may not import it, so they keep their own copy.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CORE_SLUGS = ['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'] as const satisfies readonly CoreCharacterSlug[];
const VISITOR_PREFIX = 'visitor-';
// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern): decodeNoteRow refuses both. (AUDIT Gate 4 G1)
const UNSTORABLE = /[\u0000\p{Cs}]/u;

function isUuid(value: unknown): value is string {
	return typeof value === 'string' && UUID_V4.test(value);
}

function isPositiveInteger(value: unknown): boolean {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** A CoreCharacterSlug, or 'visitor-' followed by at least one more character (postgres-state-codec ENUMS). */
function isCharacterSlug(value: unknown): boolean {
	return typeof value === 'string' && !UNSTORABLE.test(value)
		&& ((CORE_SLUGS as readonly string[]).includes(value) || (value.startsWith(VISITOR_PREFIX) && value.length > VISITOR_PREFIX.length));
}

/** The shape decodeNoteRow enforces in postgres-row-codec.ts. */
function hasNoteShape(note: MemoryNote): boolean {
	return note.schemaVersion === 1 && isUuid(note.id) && (note.kind === 'theme' || note.kind === 'callback')
		&& typeof note.text === 'string' && note.text.length >= 1 && !UNSTORABLE.test(note.text)
		&& typeof note.timesUsed === 'number' && Number.isSafeInteger(note.timesUsed) && note.timesUsed >= 0
		&& isPositiveInteger(note.createdAt) && (note.lastUsedAt === null || isPositiveInteger(note.lastUsedAt))
		&& (note.aboutSlug === null || isCharacterSlug(note.aboutSlug));
}

/** listNotes order: createdAt DESC, id ASC. */
function newestFirst(a: MemoryNote, b: MemoryNote): number {
	if (a.createdAt !== b.createdAt) {
		return b.createdAt - a.createdAt;
	}
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Cap eviction order: COALESCE(lastUsedAt, createdAt) ASC, createdAt ASC, id ASC. */
function oldestUsedFirst(a: MemoryNote, b: MemoryNote): number {
	const usedA = a.lastUsedAt ?? a.createdAt;
	const usedB = b.lastUsedAt ?? b.createdAt;
	if (usedA !== usedB) {
		return usedA - usedB;
	}
	if (a.createdAt !== b.createdAt) {
		return a.createdAt - b.createdAt;
	}
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Deep copy of a note (every field is a primitive). Built field by field, so it never throws and, like the Postgres codec, carries no unknown keys. */
function copyNote(note: MemoryNote): MemoryNote {
	return {
		schemaVersion: note.schemaVersion, id: note.id, ownerId: note.ownerId, meetingId: note.meetingId, kind: note.kind,
		aboutSlug: note.aboutSlug, text: note.text, createdAt: note.createdAt, timesUsed: note.timesUsed, lastUsedAt: note.lastUsedAt,
	};
}

function fail<T>(code: StorageErrorCode, message: string, retryAfterMs: number | null = null): Result<T, StorageErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs } };
}

export class InMemoryMemoryStore implements MemoryStoreSeam, FakeMemoryStoreControls {
	private readonly notes = new Map<NoteId, MemoryNote>();
	private readonly savedMeetings = new Map<string, number>();
	private readonly forgottenAt = new Map<ViewerId, EpochMs>();
	private readonly generations = new Map<ViewerId, number>();
	private readonly pendingFailures = new Map<string, StorageErrorCode>();
	private readonly maxNotesPerViewer: number;
	private readonly retryAfterMs: number;

	constructor(options: InMemoryMemoryStoreOptions) {
		this.maxNotesPerViewer = options.maxNotesPerViewer;
		this.retryAfterMs = options.retryAfterMs;
		for (const note of options.initialNotes ?? []) {
			this.notes.set(note.id, copyNote(note));
		}
	}

	/** Consume the injected failure for one method, if any. */
	private injected<T>(method: string): Result<T, StorageErrorCode> | null {
		const code = this.pendingFailures.get(method);
		if (code === undefined) {
			return null;
		}
		this.pendingFailures.delete(method);
		const transient = code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE';
		return fail(code, 'injected', transient ? this.retryAfterMs : null);
	}

	private notesOf(ownerId: ViewerId): MemoryNote[] {
		return [...this.notes.values()].filter((note) => note.ownerId === ownerId);
	}

// SIGNATURE: failNext(method: string, code: StorageErrorCode): void   (FakeMemoryStoreControls)
	failNext(method: string, code: StorageErrorCode): void {
// STEP 1: Store code under the method name (a MemoryStoreSeam method); the next call to that method returns
//         { ok:false, error:{ code, message: 'injected', retryAfterMs } } without changing state, then the entry is removed.
//         retryAfterMs = the constructor value for STORAGE_TIMEOUT / STORAGE_UNAVAILABLE, null otherwise.
		this.pendingFailures.set(method, code);
	}

// SIGNATURE: snapshot(viewerId: ViewerId): readonly MemoryNote[]   (FakeMemoryStoreControls)
	snapshot(viewerId: ViewerId): readonly MemoryNote[] {
// STEP 1: Return deep copies of every note whose ownerId === viewerId, sorted as listNotes sorts them, with no limit.
//         Read only; never consumes an injected failure. An unknown or malformed viewerId returns [].
		if (!isUuid(viewerId)) {
			return [];
		}
		return this.notesOf(viewerId).sort(newestFirst).map(copyNote);
	}

// SIGNATURE: listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>>
	async listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>> {
// STEP 1: Consume any injected failure for listNotes.
		const injected = this.injected<readonly MemoryNote[]>('listNotes');
		if (injected !== null) {
			return injected;
		}
// STEP 2: If limit is 0 or ownerId is malformed, return ok([]).
		// A negative or fractional limit breaks the contract (integer >= 0); it is answered like 0 rather than slicing from the end.
		if (!Number.isSafeInteger(limit) || limit <= 0 || !isUuid(ownerId)) {
			return { ok: true, value: [] };
		}
// STEP 3: Filter notes to note.ownerId === ownerId only.
		const owned = this.notesOf(ownerId);
// STEP 4: Sort newest-first by createdAt, ties broken by id ascending (Postgres uses the same ORDER BY).
		owned.sort(newestFirst);
// STEP 5: Return ok with deep copies of the first `limit`.
		return { ok: true, value: owned.slice(0, limit).map(copyNote) };
	}

// (Added 2026-12-11, AUDIT X4) forgetGeneration(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>>
	async forgetGeneration(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>> {
		// An injected failure first; then the owner's deleteAllNotes count (0 = never, and for a malformed ownerId, which matches nothing).
		const injected = this.injected<number>('forgetGeneration');
		if (injected !== null) {
			return injected;
		}
		return { ok: true, value: isUuid(ownerId) ? this.generations.get(ownerId) ?? 0 : 0 };
	}

// SIGNATURE: saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[], meetingCreatedAt: EpochMs): Promise<Result<number, StorageErrorCode>>
	async saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[], meetingForgetGeneration: number): Promise<Result<number, StorageErrorCode>> {
// STEP 1: Consume any injected failure for saveMeetingNotes.
		const injected = this.injected<number>('saveMeetingNotes');
		if (injected !== null) {
			return injected;
		}
// STEP 2: If ownerId or meetingId is malformed, or any note.ownerId !== ownerId or note.meetingId !== meetingId, or any note fails the shape
//         decodeNoteRow enforces (schemaVersion 1, id UUID v4, kind theme|callback, text.length >= 1, timesUsed integer >= 0),
//         return CORRUPT_RECORD and write nothing.
//         The shape is all of decodeNoteRow STEP 1: also createdAt > 0, lastUsedAt > 0 or null, and aboutSlug null or a CharacterSlug,
//         where a bare 'visitor-' is not one. (Changed 2026-12-10, AUDIT Gate 3 F3)
//         text or aboutSlug holding U+0000 or a lone surrogate also fails the shape, as decodeNoteRow refuses it. (Changed 2026-12-10, AUDIT Gate 4 G1)
		// decodeNoteRow also requires createdAt > 0, lastUsedAt > 0 or null and aboutSlug a CharacterSlug or null; hasNoteShape checks those too.
		//         (Changed 2026-12-11, AUDIT W3) meetingCreatedAt must be an integer > 0 too, or CORRUPT_RECORD.
		//         (Changed 2026-12-11, AUDIT X4) The fourth argument is now meetingForgetGeneration, which must be an integer >= -1, or CORRUPT_RECORD.
		if (!isUuid(ownerId) || !isUuid(meetingId) || !Number.isSafeInteger(meetingForgetGeneration) || meetingForgetGeneration < -1) {
			return fail('CORRUPT_RECORD', 'ownerId or meetingId is not a UUID v4');
		}
		if (notes.some((note) => typeof note !== 'object' || note === null || note.ownerId !== ownerId || note.meetingId !== meetingId || !hasNoteShape(note))) {
			return fail('CORRUPT_RECORD', 'a note failed the memory_notes row shape');
		}
// STEP 3: Idempotency: if savedMeetings has `${ownerId}|${meetingId}`, return ok(that stored count) and write nothing.
		const saveKey = `${ownerId}|${meetingId}`;
		const storedCount = this.savedMeetings.get(saveKey);
		if (storedCount !== undefined) {
			return { ok: true, value: storedCount };
		}
//         (Changed 2026-12-11, AUDIT W3) Forgotten meeting: when forgottenAt[ownerId] >= meetingCreatedAt, the meeting started before the
//         owner's last "forget everything": record savedMeetings[...] = 0, store nothing, return ok(0). Postgres checks memory_forgets the same way.
//         (Changed 2026-12-11, AUDIT X4) The test is now generations[ownerId] (0 when absent) !== meetingForgetGeneration: any "forget everything"
//         after the meeting started (or an unknown generation, -1) stores nothing, whatever the clocks said.
		if ((this.generations.get(ownerId) ?? 0) !== meetingForgetGeneration) {
			this.savedMeetings.set(saveKey, 0);
			return { ok: true, value: 0 };
		}
// STEP 4: If any note.id already exists, return DUPLICATE_ENTRY and write nothing.
		// Ids repeated inside the batch collide on the primary key in Postgres too.
		const batchIds = new Set(notes.map((note) => note.id));
		if (batchIds.size !== notes.length || notes.some((note) => this.notes.has(note.id))) {
			return fail('DUPLICATE_ENTRY', 'memory_notes id already exists');
		}
// STEP 5: Insert deep copies of all notes; record savedMeetings[...] = notes.length (an empty list is still recorded, so a retry stays a no-op).
		for (const note of notes) {
			this.notes.set(note.id, copyNote(note));
		}
		this.savedMeetings.set(saveKey, notes.length);
// STEP 6: Enforce the per-viewer cap: while this owner has more than maxNotesPerViewer notes, delete the one with the
//         oldest COALESCE(lastUsedAt, createdAt), ties by oldest createdAt then id ascending. maxNotesPerViewer 0 = delete them all.
		const owned = this.notesOf(ownerId).sort(oldestUsedFirst);
		const excess = owned.length - Math.max(this.maxNotesPerViewer, 0);
		for (const note of owned.slice(0, Math.max(excess, 0))) {
			this.notes.delete(note.id);
		}
// STEP 7: Return ok(notes.length).
		return { ok: true, value: notes.length };
	}

// SIGNATURE: markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>>
	async markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>> {
// STEP 1: Consume any injected failure for markNotesUsed.
		const injected = this.injected<void>('markNotesUsed');
		if (injected !== null) {
			return injected;
		}
// STEP 2: For each distinct well-formed id in noteIds whose note exists AND belongs to ownerId: timesUsed += 1, lastUsedAt = at.
		if (isUuid(ownerId)) {
			for (const noteId of new Set(noteIds)) {
				const note = isUuid(noteId) ? this.notes.get(noteId) : undefined;
				if (note !== undefined && note.ownerId === ownerId) {
					this.notes.set(noteId, { ...note, timesUsed: note.timesUsed + 1, lastUsedAt: at });
				}
			}
		}
// STEP 3: Ignore malformed ids, unknown ids and ids owned by someone else. Return ok.
		return { ok: true, value: undefined };
	}

// SIGNATURE: deleteAllNotes(ownerId: ViewerId, at: EpochMs): Promise<Result<number, StorageErrorCode>>
	async deleteAllNotes(ownerId: ViewerId, at: EpochMs): Promise<Result<number, StorageErrorCode>> {
// STEP 1: Consume any injected failure for deleteAllNotes.
		const injected = this.injected<number>('deleteAllNotes');
		if (injected !== null) {
			return injected;
		}
// STEP 2: A malformed ownerId returns ok(0).
		if (!isUuid(ownerId)) {
			return { ok: true, value: 0 };
		}
//         (Changed 2026-12-11, AUDIT W3) An at that is not an integer > 0 returns CORRUPT_RECORD and deletes nothing.
		if (!isPositiveInteger(at)) {
			return fail('CORRUPT_RECORD', 'forgotten_at is not an epoch');
		}
// STEP 3: Delete every note with ownerId; count them.
		const owned = this.notesOf(ownerId);
		for (const note of owned) {
			this.notes.delete(note.id);
		}
// STEP 4: Keep savedMeetings entries (so an old meeting's retried save does not resurrect deleted notes; Postgres keeps memory_saves rows too).
//         (Changed 2026-12-11, AUDIT W3) Set forgottenAt[ownerId] to the later of its stored value and at, so a meeting that started before
//         this delete and closes after it stores nothing (saveMeetingNotes). The fake runs each call to completion, so the two never interleave.
		this.forgottenAt.set(ownerId, Math.max(this.forgottenAt.get(ownerId) ?? at, at));
//         (Changed 2026-12-11, AUDIT X4) Also add 1 to generations[ownerId], even when nothing was deleted.
		this.generations.set(ownerId, (this.generations.get(ownerId) ?? 0) + 1);
// STEP 5: Return ok(count). A second call returns ok(0).
		return { ok: true, value: owned.length };
	}
}
