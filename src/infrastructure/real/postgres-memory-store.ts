// FILE: src/infrastructure/real/postgres-memory-store.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Store one viewer's memory notes in Postgres.
// IMPLEMENTS: MemoryStoreSeam (src/contracts/seams/memory-store.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-row-codec.ts, ./postgres-error-map.ts, ./uuid-shape.ts, `postgres`
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*
// INPUTS: constructor (config: PostgresAdapterConfig, maxNotesPerViewer: number from LimitsConfig, passed by wiring)
// OUTPUTS: a MemoryStoreSeam object
// STATUS: TRANSLATED
// PARITY: tests/parity/memory-store.parity.test.ts must pass against this file and in-memory-memory-store.ts unchanged.
// ERROR MAP: every driver error goes through mapDbError(error, table, config.defaultRetryAfterMs) in postgres-error-map.ts; codec failures
//            are CORRUPT_RECORD. Note text never appears in error messages or logs.
// ID RULE: ownerId, meetingId and noteIds are checked with isLowercaseUuidV4 before any query; a malformed id matches nothing, as in the fake.
// SQL RULE: every value is a bound parameter of the `sql` tagged template (sql(list) for IN lists); no SQL text is built from strings.
// POOL: this store opens its own pool from the same config (the seam has no close(); the pool ends with the process).
//       Its connect_timeout, idle_timeout (seconds) and max come from PostgresAdapterConfig. (Changed 2026-12-10, AUDIT Gate 4 G5)

import postgres from 'postgres';
import type { EpochMs, MeetingId, NoteId, ViewerId } from '../../contracts/ids';
import type { MemoryNote } from '../../contracts/memory';
import type { PostgresAdapterConfig } from '../../contracts/config';
import type { Result } from '../../contracts/result';
import type { StorageErrorCode } from '../../contracts/errors';
import type { MemoryStoreSeam } from '../../contracts/seams/memory-store';
import { decodeNoteRow, encodeNoteRow } from './postgres-row-codec';
import { mapDbError } from './postgres-error-map';
import { isLowercaseUuidV4 } from './uuid-shape';

/** sql.begin options: the transaction states its isolation level instead of inheriting a server or role default (AUDIT Gate 4 G4). */
const READ_COMMITTED = 'isolation level read committed';

function corrupt<T>(message: string): Result<T, StorageErrorCode> {
	return { ok: false, error: { code: 'CORRUPT_RECORD', message, retryAfterMs: null } };
}

/** saveMeetingNotes STEP 1: the checked copies of every note (decodeNoteRow(encodeNoteRow(note))), or null when any note is unusable. */
function checkedNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[]): MemoryNote[] | null {
	const checked: MemoryNote[] = [];
	try {
		for (const note of notes) {
			const decoded = decodeNoteRow(encodeNoteRow(note));
			// Epochs must already be numbers: the codec also reads int8 text from the driver, but nothing given to a write is coerced (fake parity).
			const sameEpochs = decoded.ok && decoded.value.createdAt === note.createdAt && decoded.value.lastUsedAt === note.lastUsedAt;
			if (!decoded.ok || !sameEpochs || decoded.value.ownerId !== ownerId || decoded.value.meetingId !== meetingId) {
				return null;
			}
			checked.push(decoded.value);
		}
	} catch {
		return null; // A note that cannot even be read (null, a getter that throws) fails the row shape like any other malformed note.
	}
	return checked;
}

/** An EpochMs the codecs would accept: a safe integer > 0 (AUDIT W3). */
function isEpoch(value: unknown): value is EpochMs {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** A forget generation as stored (int4 arrives as a number): an integer >= 0, anything else is a corrupt row (AUDIT X4). */
function generationOf(value: unknown): Result<number, StorageErrorCode> {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? { ok: true, value } : corrupt('memory_forgets.generation is malformed');
}

/** The saved count for one (owner, meeting); int4 arrives as a number, anything else is a corrupt row. */
function savedCount(value: unknown): Result<number, StorageErrorCode> {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? { ok: true, value } : corrupt('memory_saves.saved_count is malformed');
}

export class PostgresMemoryStore implements MemoryStoreSeam {
	private readonly sql: postgres.Sql;
	private readonly retryAfterMs: number;
	private readonly maxNotesPerViewer: number;

	constructor(config: PostgresAdapterConfig, maxNotesPerViewer: number) {
		// connectionString goes to the driver only; it is never stored on this object, echoed or logged.
		// Pool settings from PostgresAdapterConfig: connect_timeout and idle_timeout are SECONDS in the driver, max is the pool size (AUDIT Gate 4 G5).
		this.sql = postgres(config.connectionString, {
			connection: { statement_timeout: config.statementTimeoutMs },
			connect_timeout: config.connectTimeoutSeconds, idle_timeout: config.idleTimeoutSeconds, max: config.maxConnections,
		});
		this.retryAfterMs = config.defaultRetryAfterMs;
		this.maxNotesPerViewer = maxNotesPerViewer;
	}

	/** Run one storage call; a driver failure (or any other throw) becomes the mapped storage error, never a throw across the seam. */
	private async guard<T>(table: string, work: () => Promise<Result<T, StorageErrorCode>>): Promise<Result<T, StorageErrorCode>> {
		try {
			return await work();
		} catch (error) {
			return { ok: false, error: mapDbError(error, table, this.retryAfterMs) };
		}
	}

// SIGNATURE: listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>>
	async listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>> {
// STEP 1: limit 0 or a malformed ownerId → ok([]) without a query.
		// A negative or fractional limit breaks the contract (integer >= 0) and is answered like 0, exactly as the fake does.
		if (!Number.isSafeInteger(limit) || limit <= 0 || !isLowercaseUuidV4(ownerId)) {
			return { ok: true, value: [] };
		}
		return this.guard('memory_notes', async () => {
// STEP 2: SELECT ... WHERE owner_id = ownerId ORDER BY created_at DESC, id ASC LIMIT limit.
			const rows = await this.sql`SELECT * FROM memory_notes WHERE owner_id = ${ownerId} ORDER BY created_at DESC, id ASC LIMIT ${limit}`;
// STEP 3: Decode every row with decodeNoteRow; first failure → CORRUPT_RECORD.
			const notes: MemoryNote[] = [];
			for (const row of rows) {
				const note = decodeNoteRow(row);
				if (!note.ok) {
					return note;
				}
				notes.push(note.value);
			}
			return { ok: true, value: notes };
		});
	}

// (Added 2026-12-11, AUDIT X4) forgetGeneration(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>>
	async forgetGeneration(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>> {
		// A malformed ownerId matches nothing: ok(0) without a query, as in the fake. No row = never forgot = 0.
		if (!isLowercaseUuidV4(ownerId)) {
			return { ok: true, value: 0 };
		}
		return this.guard('memory_forgets', async () => {
			const row = (await this.sql`SELECT generation FROM memory_forgets WHERE owner_id = ${ownerId}`)[0];
			return row === undefined ? { ok: true, value: 0 } : generationOf(row.generation);
		});
	}

// SIGNATURE: saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[], meetingCreatedAt: EpochMs): Promise<Result<number, StorageErrorCode>>
	async saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[], meetingForgetGeneration: number): Promise<Result<number, StorageErrorCode>> {
// STEP 1: If ownerId or meetingId is malformed, any note.ownerId !== ownerId or note.meetingId !== meetingId, or any note fails
//         decodeNoteRow(encodeNoteRow(note)) → CORRUPT_RECORD, no transaction opened.
		//         (Changed 2026-12-11, AUDIT W3) meetingCreatedAt must be an integer > 0 too, or CORRUPT_RECORD.
		//         (Changed 2026-12-11, AUDIT X4) The fourth argument is now meetingForgetGeneration, an integer >= -1, or CORRUPT_RECORD.
		const generationOk = Number.isSafeInteger(meetingForgetGeneration) && meetingForgetGeneration >= -1;
		if (!isLowercaseUuidV4(ownerId) || !isLowercaseUuidV4(meetingId) || !generationOk) {
			return corrupt('ownerId or meetingId is not a UUID v4');
		}
		const checked = checkedNotes(ownerId, meetingId, notes);
		if (checked === null) {
			return corrupt('a note failed the memory_notes row shape');
		}
		const max = this.maxNotesPerViewer;
		return this.guard('memory_notes', () => this.sql.begin(READ_COMMITTED, async (tx): Promise<Result<number, StorageErrorCode>> => {
// STEP 2: BEGIN. INSERT INTO memory_saves (owner_id, meeting_id, saved_count) ON CONFLICT DO NOTHING RETURNING saved_count.
//         BEGIN states READ COMMITTED explicitly (AUDIT Gate 4 G4). Before the INSERT, take pg_advisory_xact_lock(hashtext(owner_id::text)), so
//         two saves for one owner run one after the other: the second's STEP 5 cap then sees the first's committed notes, and the owner never
//         ends above maxNotesPerViewer. The lock is released at COMMIT or ROLLBACK. (Changed 2026-12-10, AUDIT Gate 4 G2)
			// The id is cast to text in SQL, so the lock key is the same stable hash whatever parameter type the driver sends.
			await tx`SELECT pg_advisory_xact_lock(hashtext(${ownerId}::text))`;
			// (Changed 2026-12-11, AUDIT W3) Under the same lock, read memory_forgets: a meeting created at or before the owner's forgotten_at
			// started before "forget everything", so its save row records 0 and no note is written (STEP 3 then answers 0 on a retry too).
			// (Changed 2026-12-11, AUDIT X4) The test is now the owner's generation (0 with no row) !== meetingForgetGeneration, read under the lock.
			const current = (await tx`SELECT generation FROM memory_forgets WHERE owner_id = ${ownerId}`)[0];
			const generation = current === undefined ? { ok: true as const, value: 0 } : generationOf(current.generation);
			if (!generation.ok) {
				return generation;
			}
			const forgotten = generation.value !== meetingForgetGeneration;
			const marked = await tx`INSERT INTO memory_saves (owner_id, meeting_id, saved_count) VALUES (${ownerId}, ${meetingId}, ${forgotten ? 0 : checked.length})
				ON CONFLICT (owner_id, meeting_id) DO NOTHING RETURNING saved_count`;
// STEP 3: Zero rows returned = already saved: SELECT saved_count, COMMIT, return ok(that count). Nothing else is written (idempotent).
			if (marked.length === 0) {
				const stored = (await tx`SELECT saved_count FROM memory_saves WHERE owner_id = ${ownerId} AND meeting_id = ${meetingId}`)[0];
				return stored === undefined ? corrupt('memory_saves row is missing') : savedCount(stored.saved_count);
			}
			if (forgotten) {
				return { ok: true, value: 0 };
			}
// STEP 4: INSERT all notes via encodeNoteRow; 23505 on id → rollback, DUPLICATE_ENTRY.
			// The thrown driver error rolls the transaction back (memory_saves row included); guard maps 23505 to DUPLICATE_ENTRY.
			for (const note of checked) {
				const row = encodeNoteRow(note);
				await tx`INSERT INTO memory_notes (id, owner_id, meeting_id, kind, about_slug, text, created_at, times_used, last_used_at, schema_version)
					VALUES (${row.id}, ${row.owner_id}, ${row.meeting_id}, ${row.kind}, ${row.about_slug}, ${row.text}, ${row.created_at},
					${row.times_used}, ${row.last_used_at}, ${row.schema_version})`;
			}
// STEP 5: Enforce the cap in the same transaction: DELETE the owner's notes beyond maxNotesPerViewer ordered by
//         COALESCE(last_used_at, created_at) ASC, created_at ASC, id ASC (oldest-used first). 0 = delete all.
			// Keep the newest `max` in the reverse order; every row ranked after them is the oldest-used excess. A negative cap deletes all, as in the fake.
			await tx`DELETE FROM memory_notes WHERE id IN (
				SELECT id FROM (
					SELECT id, row_number() OVER (ORDER BY COALESCE(last_used_at, created_at) DESC, created_at DESC, id DESC) AS keep_rank
					FROM memory_notes WHERE owner_id = ${ownerId}
				) ranked WHERE keep_rank > ${max}
			)`;
// STEP 6: COMMIT; return ok(notes.length). Any driver error → rollback, mapDbError.
			return { ok: true, value: checked.length };
		}));
	}

// SIGNATURE: markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>>
	async markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>> {
// STEP 1: Keep only distinct well-formed noteIds. A malformed ownerId, or nothing left → ok without a query.
		const ids = [...new Set(noteIds)].filter((noteId) => isLowercaseUuidV4(noteId));
		if (!isLowercaseUuidV4(ownerId) || ids.length === 0) {
			return { ok: true, value: undefined };
		}
		return this.guard('memory_notes', async () => {
// STEP 2: UPDATE memory_notes SET times_used = times_used + 1, last_used_at = at WHERE owner_id = ownerId AND id = ANY(those ids).
			// Written as `id IN ${sql(ids)}` (the driver's list helper binds one parameter per id), which is equivalent to = ANY(those ids).
			await this.sql`UPDATE memory_notes SET times_used = times_used + 1, last_used_at = ${at}
				WHERE owner_id = ${ownerId} AND id IN ${this.sql(ids)}`;
// STEP 3: Unknown or foreign ids simply match no row. Return ok.
			return { ok: true, value: undefined };
		});
	}

// SIGNATURE: deleteAllNotes(ownerId: ViewerId, at: EpochMs): Promise<Result<number, StorageErrorCode>>
	async deleteAllNotes(ownerId: ViewerId, at: EpochMs): Promise<Result<number, StorageErrorCode>> {
// STEP 1: A malformed ownerId → ok(0) without a query.
		if (!isLowercaseUuidV4(ownerId)) {
			return { ok: true, value: 0 };
		}
		// (Changed 2026-12-11, AUDIT W3) An at that is not an integer > 0 is CORRUPT_RECORD without a query, as in the fake.
		if (!isEpoch(at)) {
			return corrupt('forgotten_at is not an epoch');
		}
		return this.guard('memory_notes', () => this.sql.begin(READ_COMMITTED, async (tx): Promise<Result<number, StorageErrorCode>> => {
// STEP 2: DELETE FROM memory_notes WHERE owner_id = ownerId; return ok(row count). memory_saves rows are kept on purpose so a late retried
//         save cannot bring deleted notes back. Idempotent: a second call returns ok(0).
//         (Changed 2026-12-11, AUDIT W3) One transaction under the same pg_advisory_xact_lock(hashtext(owner_id::text)) as saveMeetingNotes, so a
//         save running in another tab finishes before or starts after it. It also upserts memory_forgets (owner_id, forgotten_at = the later of
//         the stored value and at), so a meeting that started before this delete stores no notes when it closes later.
			await tx`SELECT pg_advisory_xact_lock(hashtext(${ownerId}::text))`;
			const deleted = await tx`DELETE FROM memory_notes WHERE owner_id = ${ownerId} RETURNING id`;
			// (Changed 2026-12-11, AUDIT X4) The upsert also adds 1 to generation (a new row starts at 1), which is what saves compare.
			await tx`INSERT INTO memory_forgets (owner_id, forgotten_at, generation) VALUES (${ownerId}, ${at}, 1)
				ON CONFLICT (owner_id) DO UPDATE SET forgotten_at = GREATEST(memory_forgets.forgotten_at, EXCLUDED.forgotten_at),
				generation = memory_forgets.generation + 1`;
			return { ok: true, value: deleted.length };
		}));
	}
}
