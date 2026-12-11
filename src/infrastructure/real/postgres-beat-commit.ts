// FILE: src/infrastructure/real/postgres-beat-commit.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Run the single all-or-nothing transaction that commits one beat.
// IMPLEMENTS: MeetingStoreSeam.commitBeat (src/contracts/seams/meeting-store.ts), called only by postgres-meeting-store.ts
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-row-codec.ts, ./postgres-state-codec.ts, ./postgres-error-map.ts, ./uuid-shape.ts,
//                  `postgres` (types of the sql client)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*
// INPUTS: the pooled sql client from postgres-meeting-store.ts; CommitBeatInput; retryAfterMs = PostgresAdapterConfig.defaultRetryAfterMs
// OUTPUTS: runBeatCommit(sql, input, retryAfterMs): Promise<Result<CommitBeatValue, StorageErrorCode>>
// STATUS: TRANSLATED
// RULE: Every check that needs stored data happens inside the transaction. Any failure rolls back everything: no entry, no state, no outcome
//       and no skip outcome is half-written. The check order C2..C11 is the same as in-memory-meeting-store.ts (C1 there is its failure
//       injection), so both return the same code for the same bad input.
// SQL RULE: every value reaches Postgres as a bound parameter of the `sql` tagged template (or sql.json for jsonb); no SQL text is built
//           from strings. Row text is never logged; failure messages carry codes and table names only.

import type { JSONValue, Sql } from 'postgres';
import type { MeetingState } from '../../contracts/meeting';
import type { TranscriptEntry } from '../../contracts/transcript';
import type { Failure, Result } from '../../contracts/result';
import type { StorageErrorCode } from '../../contracts/errors';
import type { CommitBeatInput, CommitBeatValue } from '../../contracts/seams/meeting-store';
import { decodeEntryRow, encodeEntryRow, encodeOutcomeJson } from './postgres-row-codec';
import { decodeMeetingState } from './postgres-state-codec';
import { mapDbError } from './postgres-error-map';
import { isLowercaseUuidV4 } from './uuid-shape';

/** Thrown inside the transaction callback so the driver rolls back; carries the storage failure to return. */
class Rollback {
	readonly failure: Failure<StorageErrorCode>;
	constructor(failure: Failure<StorageErrorCode>) {
		this.failure = failure;
	}
}

function rollback(failure: Failure<StorageErrorCode>): never {
	throw new Rollback(failure);
}

function stop(code: StorageErrorCode, message: string): never {
	return rollback({ code, message, retryAfterMs: null });
}

function fail(code: StorageErrorCode, message: string): Result<CommitBeatValue, StorageErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs: null } };
}

/** Contract values are plain JSON data (checked by the codecs before this point); the driver serialises them for jsonb. */
const asJson = (value: unknown): JSONValue => value as JSONValue;

/** sql.begin options: the transaction states its isolation level instead of inheriting a server or role default (AUDIT Gate 4 G4). */
const READ_COMMITTED = 'isolation level read committed';

// SIGNATURE: runBeatCommit(sql, input: CommitBeatInput, retryAfterMs: number): Promise<Result<CommitBeatValue, StorageErrorCode>>
export async function runBeatCommit(sql: Sql, input: CommitBeatInput, retryAfterMs: number): Promise<Result<CommitBeatValue, StorageErrorCode>> {
	let state: MeetingState;
	const drafts: TranscriptEntry[] = [];
	try {
// STEP 1 (C2): If input.meetingId is not a lowercase UUID v4 (uuid-shape), return NOT_FOUND without a query.
		if (!isLowercaseUuidV4(input.meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
// STEP 2 (C3): If completeClaim and recordOutcomeWithoutClaim are both non-null, return CORRUPT_RECORD.
		if (input.completeClaim !== null && input.recordOutcomeWithoutClaim !== null) {
			return fail('CORRUPT_RECORD', 'completeClaim and recordOutcomeWithoutClaim are mutually exclusive');
		}
// STEP 3 (C4): Version rule: if input.nextState.version !== input.expectedVersion + 1, return CORRUPT_RECORD.
		if (input.nextState.version !== input.expectedVersion + 1) {
			return fail('CORRUPT_RECORD', 'nextState.version must be expectedVersion + 1');
		}
// STEP 4 (C5): Key rule: every newEntries[i].meetingId, completeClaim.key.meetingId, recordOutcomeWithoutClaim.key.meetingId and
//              skipOutcomes[i].key.meetingId must equal input.meetingId; every skipOutcomes[i].outcome.kind must be 'condition_skipped';
//              no skip key may equal the outcome key. Any breach = CORRUPT_RECORD.
		const outcomeKey = input.completeClaim?.key ?? input.recordOutcomeWithoutClaim?.key ?? null;
		const keysOk = input.newEntries.every((draft) => draft.meetingId === input.meetingId)
			&& (outcomeKey === null || outcomeKey.meetingId === input.meetingId)
			&& input.skipOutcomes.every((skip) => skip.key.meetingId === input.meetingId && skip.outcome.kind === 'condition_skipped'
				&& (outcomeKey === null || skip.key.beatId !== outcomeKey.beatId));
		if (!keysOk) {
			return fail('CORRUPT_RECORD', 'a key does not belong to this commit');
		}
// STEP 5 (C6): Shape rule: decodeMeetingState(nextState) must succeed, and each draft (with a placeholder sequence of 1) must survive
//              decodeEntryRow(encodeEntryRow(draft)), which also checks crisisFlagged and interaction against kind. Any failure = CORRUPT_RECORD, before
//              BEGIN, so a corrupt state is never stored.
		const decoded = decodeMeetingState(input.nextState);
		if (!decoded.ok) {
			return decoded;
		}
		for (const draft of input.newEntries) {
			const entry = decodeEntryRow(encodeEntryRow({ ...draft, sequence: 1 }));
			if (!entry.ok) {
				return entry;
			}
			// The codec reads int8 text from the driver; a draft must already hold a number, as the fake requires (nothing is coerced).
			if (entry.value.createdAt !== draft.createdAt) {
				return fail('CORRUPT_RECORD', 'transcript_entries.created_at is missing or malformed');
			}
			drafts.push(entry.value);
		}
		state = decoded.value;
	} catch {
		// A value too broken to read (e.g. newEntries not an array) fails closed before BEGIN, as the fake's guarded() does.
		return fail('CORRUPT_RECORD', 'commit input is not readable');
	}
	const { meetingId, completeClaim, recordOutcomeWithoutClaim } = input;
	const outcomeKey = completeClaim?.key ?? recordOutcomeWithoutClaim?.key ?? null;
	let table = 'meetings';
	try {
		const entries = await sql.begin(READ_COMMITTED, async (tx) => {
// STEP 6 (C7): BEGIN. SELECT version FROM meetings WHERE id FOR UPDATE. No row → rollback, NOT_FOUND.
//              (Changed 2026-12-11, AUDIT W2) The same SELECT also reads whether the stored state is in crisis, for STEP 12's lease release.
//              BEGIN states READ COMMITTED explicitly (sql.begin(READ_COMMITTED, ...)), so the lock-and-recheck reasoning of STEPs 6-11 never
//              depends on a server or role default. (Changed 2026-12-10, AUDIT Gate 4 G4)
			const locked = (await tx`SELECT version, (state #>> '{crisis,active}') = 'true' AS in_crisis FROM meetings WHERE id = ${meetingId} FOR UPDATE`)[0];
			if (locked === undefined) stop('NOT_FOUND', 'no meetings row');
// STEP 7 (C8): Version compare-and-set: stored version !== expectedVersion → rollback, VERSION_CONFLICT.
			if (locked.version !== input.expectedVersion) stop('VERSION_CONFLICT', 'stored version differs from expectedVersion');
// STEP 8 (C9): When completeClaim is set: SELECT lease_token FROM beat_claims WHERE (meeting_id, beat_id) FOR UPDATE; no row, or
//              lease_token !== completeClaim.token (exact string equality; NULL counts as different) → rollback, CLAIM_LOST.
//              Expiry is not re-checked; only a takeover changes the token, so a worker retrying with its kept token still commits.
			table = 'beat_claims';
			const claim = outcomeKey === null ? undefined
				: (await tx`SELECT lease_token, outcome FROM beat_claims WHERE meeting_id = ${meetingId} AND beat_id = ${outcomeKey.beatId} FOR UPDATE`)[0];
			if (completeClaim !== null && (claim === undefined || claim.lease_token !== completeClaim.token)) stop('CLAIM_LOST', 'lease token is not current');
// STEP 9 (C10): Outcome uniqueness: if the beat_claims row for the outcome key already has outcome NOT NULL → rollback, DUPLICATE_ENTRY.
			// recordOutcomeWithoutClaim also collides with any existing row (its STEP 12 insert would return zero rows); checked here so the
			// code matches the fake's C10 before any entry is inserted.
			if (claim !== undefined && (claim.outcome !== null || recordOutcomeWithoutClaim !== null)) stop('DUPLICATE_ENTRY', 'beat outcome already stored');
// STEP 10 (C11): Dense sequences: SELECT COALESCE(MAX(sequence), 0) FROM transcript_entries WHERE meeting_id (the meeting row lock serialises
//                this); assign max+1, max+2, ... in array order. INSERT each entry via encodeEntryRow (crisis_flagged and interaction included) RETURNING *.
//                A 23505 on (meeting_id, beat_id, kind) or (meeting_id, sequence) → rollback, DUPLICATE_ENTRY. One crisis support beat
//                inserts ONE crisis_script row holding every responder line joined by '\n', so a multi-line script never trips the key.
			table = 'transcript_entries';
			const highest: unknown = (await tx`SELECT COALESCE(MAX(sequence), 0) AS highest FROM transcript_entries WHERE meeting_id = ${meetingId}`)[0]?.highest;
			if (typeof highest !== 'number') stop('CORRUPT_RECORD', 'transcript_entries.sequence is unreadable');
			const insertedRows: unknown[] = [];
			for (const [index, draft] of drafts.entries()) {
				// One statement per entry, in array order, so the parent_entry_id foreign key sees only earlier rows (as the fake does).
				const row = encodeEntryRow({ ...draft, sequence: highest + 1 + index });
				const quality = row.quality === null ? null : tx.json(asJson(row.quality));
				const inserted = await tx`INSERT INTO transcript_entries (id, meeting_id, beat_id, sequence, speaker, kind, interaction, text, crisis_flagged,
					parent_entry_id, quality, created_at, schema_version)
					VALUES (${row.id}, ${row.meeting_id}, ${row.beat_id}, ${row.sequence}, ${tx.json(asJson(row.speaker))}::jsonb, ${row.kind}, ${row.interaction},
					${row.text}, ${row.crisis_flagged}, ${row.parent_entry_id}, ${quality}::jsonb, ${row.created_at}, ${row.schema_version})
					RETURNING *`;
				insertedRows.push(inserted[0]);
			}
// STEP 11: UPDATE meetings SET state = encode(nextState), version = nextState.version, last_activity_at = nextState.lastActivityAt
//          WHERE id AND version = expectedVersion (zero rows here is impossible under the lock, but is still mapped to VERSION_CONFLICT).
			table = 'meetings';
			const updated = await tx`UPDATE meetings SET state = ${tx.json(asJson(state))}::jsonb, version = ${state.version},
				last_activity_at = ${state.lastActivityAt} WHERE id = ${meetingId} AND version = ${input.expectedVersion} RETURNING version`;
			if (updated.length === 0) stop('VERSION_CONFLICT', 'stored version differs from expectedVersion');
// STEP 12: Write the outcome: completeClaim → UPDATE beat_claims SET outcome = encodeOutcomeJson(outcome), lease_token = NULL,
//          lease_expires_at = NULL; recordOutcomeWithoutClaim → INSERT beat_claims (meeting_id, beat_id, outcome) ON CONFLICT DO NOTHING,
//          zero rows → rollback, DUPLICATE_ENTRY. Neither set → no outcome row (allowed for state-only commits such as persisting a freshly
//          resolved activeBeat).
			table = 'beat_claims';
			if (completeClaim !== null) {
				await tx`UPDATE beat_claims SET outcome = ${tx.json(asJson(encodeOutcomeJson(completeClaim.outcome)))}::jsonb, lease_token = NULL,
					lease_expires_at = NULL WHERE meeting_id = ${meetingId} AND beat_id = ${completeClaim.key.beatId}`;
			}
			if (recordOutcomeWithoutClaim !== null) {
				const recorded = await tx`INSERT INTO beat_claims (meeting_id, beat_id, lease_token, lease_expires_at, outcome)
					VALUES (${meetingId}, ${recordOutcomeWithoutClaim.key.beatId}, NULL, NULL, ${tx.json(asJson(encodeOutcomeJson(recordOutcomeWithoutClaim.outcome)))}::jsonb)
					ON CONFLICT (meeting_id, beat_id) DO NOTHING RETURNING beat_id`;
				if (recorded.length === 0) stop('DUPLICATE_ENTRY', 'beat outcome already stored');
			}
//          (Changed 2026-12-11, AUDIT W2) When the stored state (read in STEP 6 as in_crisis) or nextState has crisis.active true, also
//          UPDATE beat_claims SET lease_token = NULL, lease_expires_at = NULL WHERE meeting_id AND lease_token IS NOT NULL: every live lease
//          is released (the row kept, as releaseClaim does), so a worker that claimed before the crisis gets CLAIM_LOST and never commits
//          after it. The in-memory fake does the same.
			if (locked.in_crisis === true || state.crisis.active) {
				await tx`UPDATE beat_claims SET lease_token = NULL, lease_expires_at = NULL WHERE meeting_id = ${meetingId} AND lease_token IS NOT NULL`;
			}
// STEP 13: Write the skip outcomes: for each distinct skipOutcomes[i].key, INSERT beat_claims (meeting_id, beat_id, outcome
//          {kind:'condition_skipped'}) ON CONFLICT (meeting_id, beat_id) DO NOTHING. A row already present is a no-op, never DUPLICATE_ENTRY.
			for (const beatId of new Set(input.skipOutcomes.map((skip) => skip.key.beatId))) {
				await tx`INSERT INTO beat_claims (meeting_id, beat_id, lease_token, lease_expires_at, outcome)
					VALUES (${meetingId}, ${beatId}, NULL, NULL, ${tx.json(asJson(encodeOutcomeJson({ kind: 'condition_skipped' })))}::jsonb)
					ON CONFLICT (meeting_id, beat_id) DO NOTHING`;
			}
// STEP 14: Decode the RETURNING entry rows with decodeEntryRow while still inside the transaction; a failure → rollback, CORRUPT_RECORD.
			table = 'transcript_entries';
			const stored: TranscriptEntry[] = [];
			for (const row of insertedRows) {
				const entry = decodeEntryRow(row);
				if (!entry.ok) rollback(entry.error);
				stored.push(entry.value);
			}
			return stored;
		});
// STEP 15: COMMIT. Return ok { state: nextState as checked in STEP 5, entries in sequence order }.
		// sql.begin issued COMMIT when the callback resolved; it rolled back if anything in it threw.
		return { ok: true, value: { state, entries } };
	} catch (error) {
// STEP 16: Any driver error at any step → rollback, then return mapDbError(error, table, retryAfterMs) (postgres-error-map.ts).
		return { ok: false, error: error instanceof Rollback ? error.failure : mapDbError(error, table, retryAfterMs) };
	}
}
