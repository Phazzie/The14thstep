// FILE: src/infrastructure/real/postgres-meeting-store.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Serve the meeting storage seam from Postgres, delegating the commit transaction to postgres-beat-commit.ts.
// IMPLEMENTS: MeetingStoreSeam (src/contracts/seams/meeting-store.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-row-codec.ts, ./postgres-beat-commit.ts, ./postgres-error-map.ts, ./uuid-shape.ts,
//                  `postgres` (porsager driver)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, any other DB client or ORM
// INPUTS: constructor (config: PostgresAdapterConfig) — connectionString (secret, never logged), statementTimeoutMs, defaultRetryAfterMs
//         (milliseconds >= 1, v1 1000, never 0)
// OUTPUTS: a MeetingStoreSeam object; close() for graceful shutdown
// STATUS: AUDITED
// PARITY: tests/parity/meeting-store.parity.test.ts must pass against this file and in-memory-meeting-store.ts unchanged.
// ERROR MAP: every driver error goes through mapDbError(error, table, config.defaultRetryAfterMs) in postgres-error-map.ts. Codec failures are
//            CORRUPT_RECORD. Messages carry the SQLSTATE and table name only, never row data, SQL text or the connection string.
// ID RULE: every meetingId and entryId is checked with isLowercaseUuidV4 before any query. A malformed id answers exactly as the fake does
//          (NOT_FOUND, or ok(null) / ok for loadOutcome / releaseClaim) and never reaches a uuid cast.
// CLOCK RULE: lease decisions use only the caller's input.now. Never call now() in SQL or Date.now() here.

// SIGNATURE: constructor(config: PostgresAdapterConfig)
// STEP 1: Create one pooled `postgres(connectionString, { connection: { statement_timeout: statementTimeoutMs } })` client.
// STEP 2: Never log or echo config.connectionString, even on a connection error.

// SIGNATURE: createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>>
// STEP 1: If record.id is not a lowercase UUID v4, return CORRUPT_RECORD.
// STEP 2: If record.state.version !== 0, return CORRUPT_RECORD. Version 0 is valid whatever the status, including a meeting meeting-factory
//         built already in crisis at intake. This method never changes the version.
// STEP 3: Encode with encodeMeetingRow and check decodeMeetingRow(encoded) succeeds; failure → CORRUPT_RECORD, nothing inserted.
// STEP 4: INSERT INTO meetings (encoded) RETURNING *; a 23505 on the primary key → DUPLICATE_ENTRY.
// STEP 5: Decode the RETURNING row with decodeMeetingRow; return it.

// SIGNATURE: loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>>
// STEP 1: Malformed meetingId → NOT_FOUND without a query.
// STEP 2: SELECT the meetings row by id. No owner filter (the application compares ownerId).
// STEP 3: Zero rows → NOT_FOUND. Otherwise decodeMeetingRow; codec failure → CORRUPT_RECORD.

// SIGNATURE: loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>>
// STEP 1: Malformed meetingId → NOT_FOUND without a query.
// STEP 2: Confirm the meeting row exists (NOT_FOUND otherwise), matching the fake.
// STEP 3: SELECT transcript_entries WHERE meeting_id ORDER BY sequence ASC.
// STEP 4: Decode every row; the first failure makes the whole call CORRUPT_RECORD (no partial transcripts).

// SIGNATURE: loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>>
// STEP 1: Malformed meetingId or entryId → NOT_FOUND without a query.
// STEP 2: SELECT by (meeting_id, id). Zero rows → NOT_FOUND (an entry in another meeting is invisible). Decode and return.

// SIGNATURE: loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>>
// STEP 1: Malformed key.meetingId → ok(null) without a query.
// STEP 2: SELECT outcome FROM beat_claims WHERE (meeting_id, beat_id). No row or outcome IS NULL → ok(null).
// STEP 3: decodeOutcomeJson (all eight BeatOutcome kinds, including condition_skipped and stayed_with_support); failure → CORRUPT_RECORD.

// SIGNATURE: claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>>
// STEP 1: Malformed input.meetingId → NOT_FOUND without a query.
// STEP 2: In one transaction, confirm the meeting row exists (NOT_FOUND otherwise).
// STEP 3: SELECT the beat_claims row FOR UPDATE.
// STEP 4: Row with outcome NOT NULL → ok { status:'completed', outcome: decoded }.
// STEP 5: Row with lease_expires_at > input.now → ok { status:'in_progress', retryAfterMs: lease_expires_at - input.now }.
// STEP 6: Otherwise INSERT ... ON CONFLICT (meeting_id, beat_id) DO UPDATE SET lease_token = input.newToken,
//         lease_expires_at = input.now + input.leaseMs WHERE beat_claims.outcome IS NULL, so an expired lease is taken over atomically.
// STEP 7: Commit; return ok { status:'claimed', token: input.newToken, expiresAt }.

// SIGNATURE: releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>>
// STEP 1: Malformed key.meetingId or token → ok without a query.
// STEP 2: UPDATE beat_claims SET lease_token = NULL, lease_expires_at = NULL WHERE (meeting_id, beat_id) AND lease_token = token AND outcome IS NULL.
// STEP 3: Zero rows updated is still ok (stale token, already released, or completed). Idempotent.

// SIGNATURE: commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>>
// STEP 1: Delegate to runBeatCommit(sql, input, config.defaultRetryAfterMs) in postgres-beat-commit.ts and return its result unchanged.
//         That transaction applies the version rule, completeClaim / recordOutcomeWithoutClaim and every skipOutcomes entry.

// SIGNATURE: close(): Promise<Result<void, StorageErrorCode>>
// STEP 1: End the pool. A driver error maps through mapDbError and is returned to wiring's shutdown handler; nothing is swallowed.
