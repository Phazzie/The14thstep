// FILE: src/infrastructure/fakes/in-memory-memory-store.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Hold memory notes in process memory under the exact rules of the Postgres memory store.
// IMPLEMENTS: MemoryStoreSeam (src/contracts/seams/memory-store.ts); FakeMemoryStoreControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { maxNotesPerViewer: number (from LimitsConfig, passed by wiring); initialNotes?: MemoryNote[];
//         retryAfterMs: number (milliseconds >= 1; test-wiring passes PostgresAdapterConfig.defaultRetryAfterMs) }
// OUTPUTS: a MemoryStoreSeam object; controls exactly as FakeMemoryStoreControls: failNext(method, code), snapshot(viewerId)
// STATUS: AUDITED
// PARITY: tests/parity/memory-store.parity.test.ts runs the same cases against this file and postgres-memory-store.ts.
// STATE (private): notes Map<NoteId, MemoryNote>; savedMeetings Map<`${ownerId}|${meetingId}`, number /* stored count */>;
//                  pendingFailures Map<method name, StorageErrorCode>.
// COPY RULE: deep-copy (structuredClone) on every write and every read.
// ID RULE: an ownerId, meetingId or noteId that is not a lowercase UUID v4 matches nothing (Postgres checks the shape before any uuid cast).

// SIGNATURE: failNext(method: string, code: StorageErrorCode): void   (FakeMemoryStoreControls)
// STEP 1: Store code under the method name (a MemoryStoreSeam method); the next call to that method returns
//         { ok:false, error:{ code, message: 'injected', retryAfterMs } } without changing state, then the entry is removed.
//         retryAfterMs = the constructor value for STORAGE_TIMEOUT / STORAGE_UNAVAILABLE, null otherwise.

// SIGNATURE: snapshot(viewerId: ViewerId): readonly MemoryNote[]   (FakeMemoryStoreControls)
// STEP 1: Return deep copies of every note whose ownerId === viewerId, sorted as listNotes sorts them, with no limit.
//         Read only; never consumes an injected failure. An unknown or malformed viewerId returns [].

// SIGNATURE: listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>>
// STEP 1: Consume any injected failure for listNotes.
// STEP 2: If limit is 0 or ownerId is malformed, return ok([]).
// STEP 3: Filter notes to note.ownerId === ownerId only.
// STEP 4: Sort newest-first by createdAt, ties broken by id ascending (Postgres uses the same ORDER BY).
// STEP 5: Return ok with deep copies of the first `limit`.

// SIGNATURE: saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[]): Promise<Result<number, StorageErrorCode>>
// STEP 1: Consume any injected failure for saveMeetingNotes.
// STEP 2: If ownerId or meetingId is malformed, or any note.ownerId !== ownerId or note.meetingId !== meetingId, or any note fails the shape
//         decodeNoteRow enforces (schemaVersion 1, id UUID v4, kind theme|callback, text.length >= 1, timesUsed integer >= 0),
//         return CORRUPT_RECORD and write nothing.
// STEP 3: Idempotency: if savedMeetings has `${ownerId}|${meetingId}`, return ok(that stored count) and write nothing.
// STEP 4: If any note.id already exists, return DUPLICATE_ENTRY and write nothing.
// STEP 5: Insert deep copies of all notes; record savedMeetings[...] = notes.length (an empty list is still recorded, so a retry stays a no-op).
// STEP 6: Enforce the per-viewer cap: while this owner has more than maxNotesPerViewer notes, delete the one with the
//         oldest COALESCE(lastUsedAt, createdAt), ties by oldest createdAt then id ascending. maxNotesPerViewer 0 = delete them all.
// STEP 7: Return ok(notes.length).

// SIGNATURE: markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>>
// STEP 1: Consume any injected failure for markNotesUsed.
// STEP 2: For each distinct well-formed id in noteIds whose note exists AND belongs to ownerId: timesUsed += 1, lastUsedAt = at.
// STEP 3: Ignore malformed ids, unknown ids and ids owned by someone else. Return ok.

// SIGNATURE: deleteAllNotes(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>>
// STEP 1: Consume any injected failure for deleteAllNotes.
// STEP 2: A malformed ownerId returns ok(0).
// STEP 3: Delete every note with ownerId; count them.
// STEP 4: Keep savedMeetings entries (so an old meeting's retried save does not resurrect deleted notes; Postgres keeps memory_saves rows too).
// STEP 5: Return ok(count). A second call returns ok(0).
