// FILE: src/infrastructure/real/postgres-meeting-store.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Serve the meeting storage seam from Postgres, delegating the commit transaction to postgres-beat-commit.ts.
// IMPLEMENTS: MeetingStoreSeam (src/contracts/seams/meeting-store.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-row-codec.ts, ./postgres-beat-commit.ts, ./postgres-error-map.ts, ./uuid-shape.ts,
//                  `postgres` (porsager driver)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, any other DB client or ORM
// INPUTS: constructor (config: PostgresAdapterConfig) — connectionString (secret, never logged), statementTimeoutMs, defaultRetryAfterMs
//         (milliseconds >= 1, v1 1000, never 0); connectTimeoutSeconds, idleTimeoutSeconds, maxConnections (pool settings, AUDIT Gate 4 G5)
// OUTPUTS: a MeetingStoreSeam object; close() for graceful shutdown
// STATUS: TRANSLATED
// PARITY: tests/parity/meeting-store.parity.test.ts must pass against this file and in-memory-meeting-store.ts unchanged.
// ERROR MAP: every driver error goes through mapDbError(error, table, config.defaultRetryAfterMs) in postgres-error-map.ts. Codec failures are
//            CORRUPT_RECORD. Messages carry the SQLSTATE and table name only, never row data, SQL text or the connection string.
// ID RULE: every meetingId and entryId is checked with isLowercaseUuidV4 before any query. A malformed id answers exactly as the fake does
//          (NOT_FOUND, or ok(null) / ok for loadOutcome / releaseClaim) and never reaches a uuid cast.
// CLOCK RULE: lease decisions use only the caller's input.now. Never call now() in SQL or Date.now() here.
// SQL RULE: every value is a bound parameter of the `sql` tagged template (sql.json for jsonb); no SQL text is built from strings.

import postgres from 'postgres';
import type { EntryId, LeaseToken, MeetingId } from '../../contracts/ids';
import type { BeatClaimResult, ClaimKey, MeetingRecord } from '../../contracts/meeting';
import type { BeatOutcome, TranscriptEntry } from '../../contracts/transcript';
import type { PostgresAdapterConfig } from '../../contracts/config';
import type { Result } from '../../contracts/result';
import type { StorageErrorCode } from '../../contracts/errors';
import type { ClaimBeatInput, CommitBeatInput, CommitBeatValue, MeetingStoreSeam } from '../../contracts/seams/meeting-store';
import { decodeEntryRow, decodeMeetingRow, decodeOutcomeJson, encodeMeetingRow } from './postgres-row-codec';
import { runBeatCommit } from './postgres-beat-commit';
import { mapDbError } from './postgres-error-map';
import { isLowercaseUuidV4 } from './uuid-shape';

type ClaimAnswer = Result<BeatClaimResult, StorageErrorCode>;

const INTEGER_TEXT = /^(?:0|-?[1-9][0-9]*)$/;
/** sql.begin options: every transaction states its isolation level instead of inheriting a server or role default (AUDIT Gate 4 G4). */
const READ_COMMITTED = 'isolation level read committed';

function fail<T>(code: StorageErrorCode, message: string): Result<T, StorageErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs: null } };
}

/** Contract values are plain JSON data (checked by the codec before this point); the driver serialises them for jsonb. */
const asJson = (value: unknown): postgres.JSONValue => value as postgres.JSONValue;

/** beat_claims.lease_expires_at is int8, which the driver returns as text by default; null when it is not a safe integer. */
function epochOf(value: unknown): number | null {
	const parsed = typeof value === 'bigint' || (typeof value === 'string' && INTEGER_TEXT.test(value)) ? Number(value) : value;
	return typeof parsed === 'number' && Number.isSafeInteger(parsed) ? parsed : null;
}

/** claimBeat STEP 4: a stored outcome answers 'completed' (decoded), or null when the row holds none. */
function completedClaim(row: postgres.Row): ClaimAnswer | null {
	if (row.outcome === null) {
		return null;
	}
	const outcome = decodeOutcomeJson(row.outcome);
	return outcome.ok ? { ok: true, value: { status: 'completed', outcome: outcome.value } } : outcome;
}

/** claimBeat STEP 5: a lease that ends after now answers 'in_progress'; null when there is none or it has expired. */
function liveClaim(row: postgres.Row, now: number): ClaimAnswer | null {
	if (row.lease_expires_at === null) {
		return null;
	}
	const expiresAt = epochOf(row.lease_expires_at);
	if (expiresAt === null) {
		return fail('CORRUPT_RECORD', 'beat_claims.lease_expires_at is malformed');
	}
	return expiresAt > now ? { ok: true, value: { status: 'in_progress', retryAfterMs: expiresAt - now } } : null;
}

export class PostgresMeetingStore implements MeetingStoreSeam {
	private readonly sql: postgres.Sql;
	private readonly retryAfterMs: number;

// SIGNATURE: constructor(config: PostgresAdapterConfig)
	constructor(config: PostgresAdapterConfig) {
// STEP 1: Create one pooled `postgres(connectionString, { connection: { statement_timeout: statementTimeoutMs } })` client.
//         The pool also gets connect_timeout = connectTimeoutSeconds, idle_timeout = idleTimeoutSeconds (both in SECONDS, as the driver
//         reads them) and max = maxConnections from PostgresAdapterConfig. (Changed 2026-12-10, AUDIT Gate 4 G5)
		this.sql = postgres(config.connectionString, {
			connection: { statement_timeout: config.statementTimeoutMs },
			connect_timeout: config.connectTimeoutSeconds, idle_timeout: config.idleTimeoutSeconds, max: config.maxConnections,
		});
		this.retryAfterMs = config.defaultRetryAfterMs;
// STEP 2: Never log or echo config.connectionString, even on a connection error.
		// It goes to the driver only and is not kept on this object; every failure message is built by mapDbError (codes and table names).
	}

	/** Run one storage call; a driver failure (or any other throw) becomes the mapped storage error, never a throw across the seam. */
	private async guard<T>(table: string, work: () => Promise<Result<T, StorageErrorCode>>): Promise<Result<T, StorageErrorCode>> {
		try {
			return await work();
		} catch (error) {
			return { ok: false, error: mapDbError(error, table, this.retryAfterMs) };
		}
	}

// SIGNATURE: createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>>
	async createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>> {
// STEP 1: If record.id is not a lowercase UUID v4, return CORRUPT_RECORD.
		if (!isLowercaseUuidV4(record.id)) {
			return fail('CORRUPT_RECORD', 'meetings.id is not a UUID v4');
		}
// STEP 2: If record.state.version !== 0, return CORRUPT_RECORD. Version 0 is valid whatever the status, including a meeting meeting-factory
//         built already in crisis at intake. This method never changes the version.
		if (record.state?.version !== 0) {
			return fail('CORRUPT_RECORD', 'state.version must be 0 at creation');
		}
// STEP 3: Encode with encodeMeetingRow and check decodeMeetingRow(encoded) succeeds; failure → CORRUPT_RECORD, nothing inserted.
		const checked = decodeMeetingRow(encodeMeetingRow(record));
		if (!checked.ok) {
			return checked;
		}
		// The codec reads int8 text from the driver; a record must already hold a number, as the fake requires (nothing is coerced).
		if (checked.value.createdAt !== record.createdAt) {
			return fail('CORRUPT_RECORD', 'meetings.created_at is missing or malformed');
		}
		const row = encodeMeetingRow(checked.value); // Insert the checked copy, so no unknown jsonb key is ever stored.
		const sql = this.sql;
		return this.guard('meetings', async () => {
// STEP 4: INSERT INTO meetings (encoded) RETURNING *; a 23505 on the primary key → DUPLICATE_ENTRY.
			// (Changed 2026-12-11, AUDIT X4) forget_generation (migration 0003) is inserted too.
			const inserted = await sql`INSERT INTO meetings (id, owner_id, created_at, seed, intake, roster, state, version, last_activity_at, forget_generation)
				VALUES (${row.id}, ${row.owner_id}, ${row.created_at}, ${row.seed}, ${sql.json(asJson(row.intake))}::jsonb,
				${sql.json(asJson(row.roster))}::jsonb, ${sql.json(asJson(row.state))}::jsonb, ${row.version}, ${row.last_activity_at},
				${row.forget_generation})
				RETURNING *`;
// STEP 5: Decode the RETURNING row with decodeMeetingRow; return it.
			return decodeMeetingRow(inserted[0]);
		});
	}

// SIGNATURE: loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>>
	async loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>> {
// STEP 1: Malformed meetingId → NOT_FOUND without a query.
		if (!isLowercaseUuidV4(meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
		return this.guard('meetings', async () => {
// STEP 2: SELECT the meetings row by id. No owner filter (the application compares ownerId).
			const row = (await this.sql`SELECT * FROM meetings WHERE id = ${meetingId}`)[0];
// STEP 3: Zero rows → NOT_FOUND. Otherwise decodeMeetingRow; codec failure → CORRUPT_RECORD.
			return row === undefined ? fail('NOT_FOUND', 'no meetings row') : decodeMeetingRow(row);
		});
	}

// SIGNATURE: loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>>
	async loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>> {
// STEP 1: Malformed meetingId → NOT_FOUND without a query.
		if (!isLowercaseUuidV4(meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
		return this.guard('transcript_entries', async () => {
// STEP 2: Confirm the meeting row exists (NOT_FOUND otherwise), matching the fake.
			const meeting = await this.sql`SELECT id FROM meetings WHERE id = ${meetingId}`;
			if (meeting.length === 0) {
				return fail('NOT_FOUND', 'no meetings row');
			}
// STEP 3: SELECT transcript_entries WHERE meeting_id ORDER BY sequence ASC.
			const rows = await this.sql`SELECT * FROM transcript_entries WHERE meeting_id = ${meetingId} ORDER BY sequence ASC`;
// STEP 4: Decode every row; the first failure makes the whole call CORRUPT_RECORD (no partial transcripts).
			const entries: TranscriptEntry[] = [];
			for (const row of rows) {
				const entry = decodeEntryRow(row);
				if (!entry.ok) {
					return entry;
				}
				entries.push(entry.value);
			}
			return { ok: true, value: entries };
		});
	}

// SIGNATURE: loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>>
	async loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>> {
// STEP 1: Malformed meetingId or entryId → NOT_FOUND without a query.
		if (!isLowercaseUuidV4(meetingId) || !isLowercaseUuidV4(entryId)) {
			return fail('NOT_FOUND', 'no transcript_entries row');
		}
		return this.guard('transcript_entries', async () => {
// STEP 2: SELECT by (meeting_id, id). Zero rows → NOT_FOUND (an entry in another meeting is invisible). Decode and return.
			const row = (await this.sql`SELECT * FROM transcript_entries WHERE meeting_id = ${meetingId} AND id = ${entryId}`)[0];
			return row === undefined ? fail('NOT_FOUND', 'no transcript_entries row') : decodeEntryRow(row);
		});
	}

// SIGNATURE: loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>>
	async loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>> {
// STEP 1: Malformed key.meetingId → ok(null) without a query.
		if (!isLowercaseUuidV4(key.meetingId)) {
			return { ok: true, value: null };
		}
		return this.guard<BeatOutcome | null>('beat_claims', async () => {
// STEP 2: SELECT outcome FROM beat_claims WHERE (meeting_id, beat_id). No row or outcome IS NULL → ok(null).
			const row = (await this.sql`SELECT outcome FROM beat_claims WHERE meeting_id = ${key.meetingId} AND beat_id = ${key.beatId}`)[0];
			if (row === undefined || row.outcome === null) {
				return { ok: true, value: null };
			}
// STEP 3: decodeOutcomeJson (all eight BeatOutcome kinds, including condition_skipped and stayed_with_support); failure → CORRUPT_RECORD.
			return decodeOutcomeJson(row.outcome);
		});
	}

// SIGNATURE: claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>>
	async claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>> {
// STEP 1: Malformed input.meetingId → NOT_FOUND without a query.
//         Then an input.newToken that is not a lowercase UUID v4 (as releaseClaim checks its token) → CORRUPT_RECORD, retryAfterMs null,
//         without a query, so it never reaches the uuid lease_token column; in-memory-meeting-store claimBeat STEP 2 answers the same.
//         (Changed 2026-12-10, AUDIT Gate 4 G3)
		if (!isLowercaseUuidV4(input.meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
		if (!isLowercaseUuidV4(input.newToken)) {
			return fail('CORRUPT_RECORD', 'lease token is not a UUID v4');
		}
		const { meetingId, beatId, now } = input;
		return this.guard('beat_claims', () => this.sql.begin(READ_COMMITTED, async (tx): Promise<ClaimAnswer> => {
// STEP 2: In one transaction, confirm the meeting row exists (NOT_FOUND otherwise).
//         The transaction runs at an explicit READ COMMITTED isolation level (sql.begin(READ_COMMITTED, ...)), so the lock-based
//         reasoning in STEPs 3-6 never depends on a server or role default. (Changed 2026-12-10, AUDIT Gate 4 G4)
			// FOR KEY SHARE takes the meeting lock before the claim row, the same order commitBeat uses, so the two never deadlock.
			const meeting = await tx`SELECT id FROM meetings WHERE id = ${meetingId} FOR KEY SHARE`;
			if (meeting.length === 0) {
				return fail('NOT_FOUND', 'no meetings row');
			}
// STEP 3: SELECT the beat_claims row FOR UPDATE.
			const held = (await tx`SELECT lease_expires_at, outcome FROM beat_claims WHERE meeting_id = ${meetingId} AND beat_id = ${beatId} FOR UPDATE`)[0];
// STEP 4: Row with outcome NOT NULL → ok { status:'completed', outcome: decoded }.
			const completed = held === undefined ? null : completedClaim(held);
			if (completed !== null) {
				return completed;
			}
// STEP 5: Row with lease_expires_at > input.now → ok { status:'in_progress', retryAfterMs: lease_expires_at - input.now }.
			const live = held === undefined ? null : liveClaim(held, now);
			if (live !== null) {
				return live;
			}
// STEP 6: Otherwise INSERT ... ON CONFLICT (meeting_id, beat_id) DO UPDATE SET lease_token = input.newToken,
//         lease_expires_at = input.now + input.leaseMs WHERE beat_claims.outcome IS NULL, so an expired lease is taken over atomically.
			// The WHERE also requires the stored lease to be gone or expired: two first claims of a fresh key race past STEP 3 (no row to lock),
			// and the loser must answer from the winner's row instead of overwriting its live lease.
			const expiresAt = now + input.leaseMs;
			const granted = await tx`INSERT INTO beat_claims (meeting_id, beat_id, lease_token, lease_expires_at, outcome)
				VALUES (${meetingId}, ${beatId}, ${input.newToken}, ${expiresAt}, NULL)
				ON CONFLICT (meeting_id, beat_id) DO UPDATE SET lease_token = EXCLUDED.lease_token, lease_expires_at = EXCLUDED.lease_expires_at
				WHERE beat_claims.outcome IS NULL AND (beat_claims.lease_expires_at IS NULL OR beat_claims.lease_expires_at <= ${now})
				RETURNING beat_id`;
			if (granted.length === 0) {
				const winner = (await tx`SELECT lease_expires_at, outcome FROM beat_claims WHERE meeting_id = ${meetingId} AND beat_id = ${beatId}`)[0];
				const answer = winner === undefined ? null : completedClaim(winner) ?? liveClaim(winner, now);
				return answer ?? { ok: true, value: { status: 'in_progress', retryAfterMs: 0 } };
			}
// STEP 7: Commit; return ok { status:'claimed', token: input.newToken, expiresAt }.
			return { ok: true, value: { status: 'claimed', token: input.newToken, expiresAt } };
		}));
	}

// SIGNATURE: releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>>
	async releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>> {
// STEP 1: Malformed key.meetingId or token → ok without a query.
		if (!isLowercaseUuidV4(key.meetingId) || !isLowercaseUuidV4(token)) {
			return { ok: true, value: undefined };
		}
		return this.guard('beat_claims', async () => {
// STEP 2: UPDATE beat_claims SET lease_token = NULL, lease_expires_at = NULL WHERE (meeting_id, beat_id) AND lease_token = token AND outcome IS NULL.
			await this.sql`UPDATE beat_claims SET lease_token = NULL, lease_expires_at = NULL
				WHERE meeting_id = ${key.meetingId} AND beat_id = ${key.beatId} AND lease_token = ${token} AND outcome IS NULL`;
// STEP 3: Zero rows updated is still ok (stale token, already released, or completed). Idempotent.
			return { ok: true, value: undefined };
		});
	}

// SIGNATURE: commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>>
	async commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>> {
// STEP 1: Delegate to runBeatCommit(sql, input, config.defaultRetryAfterMs) in postgres-beat-commit.ts and return its result unchanged.
//         That transaction applies the version rule, completeClaim / recordOutcomeWithoutClaim and every skipOutcomes entry.
		return runBeatCommit(this.sql, input, this.retryAfterMs);
	}

// SIGNATURE: close(): Promise<Result<void, StorageErrorCode>>
	async close(): Promise<Result<void, StorageErrorCode>> {
// STEP 1: End the pool. A driver error maps through mapDbError and is returned to wiring's shutdown handler; nothing is swallowed.
		return this.guard('meetings', async () => {
			await this.sql.end();
			return { ok: true, value: undefined };
		});
	}
}
