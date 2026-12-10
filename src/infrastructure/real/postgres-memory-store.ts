// FILE: src/infrastructure/real/postgres-memory-store.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Store one viewer's memory notes in Postgres.
// IMPLEMENTS: MemoryStoreSeam (src/contracts/seams/memory-store.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-row-codec.ts, ./postgres-error-map.ts, ./uuid-shape.ts, `postgres`
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*
// INPUTS: constructor (config: PostgresAdapterConfig, maxNotesPerViewer: number from LimitsConfig, passed by wiring)
// OUTPUTS: a MemoryStoreSeam object
// STATUS: AUDITED
// PARITY: tests/parity/memory-store.parity.test.ts must pass against this file and in-memory-memory-store.ts unchanged.
// ERROR MAP: every driver error goes through mapDbError(error, table, config.defaultRetryAfterMs) in postgres-error-map.ts; codec failures
//            are CORRUPT_RECORD. Note text never appears in error messages or logs.
// ID RULE: ownerId, meetingId and noteIds are checked with isLowercaseUuidV4 before any query; a malformed id matches nothing, as in the fake.

// SIGNATURE: listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>>
// STEP 1: limit 0 or a malformed ownerId → ok([]) without a query.
// STEP 2: SELECT ... WHERE owner_id = ownerId ORDER BY created_at DESC, id ASC LIMIT limit.
// STEP 3: Decode every row with decodeNoteRow; first failure → CORRUPT_RECORD.

// SIGNATURE: saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[]): Promise<Result<number, StorageErrorCode>>
// STEP 1: If ownerId or meetingId is malformed, any note.ownerId !== ownerId or note.meetingId !== meetingId, or any note fails
//         decodeNoteRow(encodeNoteRow(note)) → CORRUPT_RECORD, no transaction opened.
// STEP 2: BEGIN. INSERT INTO memory_saves (owner_id, meeting_id, saved_count) ON CONFLICT DO NOTHING RETURNING saved_count.
// STEP 3: Zero rows returned = already saved: SELECT saved_count, COMMIT, return ok(that count). Nothing else is written (idempotent).
// STEP 4: INSERT all notes via encodeNoteRow; 23505 on id → rollback, DUPLICATE_ENTRY.
// STEP 5: Enforce the cap in the same transaction: DELETE the owner's notes beyond maxNotesPerViewer ordered by
//         COALESCE(last_used_at, created_at) ASC, created_at ASC, id ASC (oldest-used first). 0 = delete all.
// STEP 6: COMMIT; return ok(notes.length). Any driver error → rollback, mapDbError.

// SIGNATURE: markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>>
// STEP 1: Keep only distinct well-formed noteIds. A malformed ownerId, or nothing left → ok without a query.
// STEP 2: UPDATE memory_notes SET times_used = times_used + 1, last_used_at = at WHERE owner_id = ownerId AND id = ANY(those ids).
// STEP 3: Unknown or foreign ids simply match no row. Return ok.

// SIGNATURE: deleteAllNotes(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>>
// STEP 1: A malformed ownerId → ok(0) without a query.
// STEP 2: DELETE FROM memory_notes WHERE owner_id = ownerId; return ok(row count). memory_saves rows are kept on purpose so a late retried
//         save cannot bring deleted notes back. Idempotent: a second call returns ok(0).
