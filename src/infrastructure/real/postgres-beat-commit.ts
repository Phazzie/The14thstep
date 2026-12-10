// FILE: src/infrastructure/real/postgres-beat-commit.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Run the single all-or-nothing transaction that commits one beat.
// IMPLEMENTS: MeetingStoreSeam.commitBeat (src/contracts/seams/meeting-store.ts), called only by postgres-meeting-store.ts
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-row-codec.ts, ./postgres-state-codec.ts, ./postgres-error-map.ts, ./uuid-shape.ts,
//                  `postgres` (types of the sql client)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*
// INPUTS: the pooled sql client from postgres-meeting-store.ts; CommitBeatInput; retryAfterMs = PostgresAdapterConfig.defaultRetryAfterMs
// OUTPUTS: runBeatCommit(sql, input, retryAfterMs): Promise<Result<CommitBeatValue, StorageErrorCode>>
// STATUS: AUDITED
// RULE: Every check that needs stored data happens inside the transaction. Any failure rolls back everything: no entry, no state, no outcome
//       and no skip outcome is half-written. The check order C2..C11 is the same as in-memory-meeting-store.ts (C1 there is its failure
//       injection), so both return the same code for the same bad input.

// SIGNATURE: runBeatCommit(sql, input: CommitBeatInput, retryAfterMs: number): Promise<Result<CommitBeatValue, StorageErrorCode>>
// STEP 1 (C2): If input.meetingId is not a lowercase UUID v4 (uuid-shape), return NOT_FOUND without a query.
// STEP 2 (C3): If completeClaim and recordOutcomeWithoutClaim are both non-null, return CORRUPT_RECORD.
// STEP 3 (C4): Version rule: if input.nextState.version !== input.expectedVersion + 1, return CORRUPT_RECORD.
// STEP 4 (C5): Key rule: every newEntries[i].meetingId, completeClaim.key.meetingId, recordOutcomeWithoutClaim.key.meetingId and
//              skipOutcomes[i].key.meetingId must equal input.meetingId; every skipOutcomes[i].outcome.kind must be 'condition_skipped';
//              no skip key may equal the outcome key. Any breach = CORRUPT_RECORD.
// STEP 5 (C6): Shape rule: decodeMeetingState(nextState) must succeed, and each draft (with a placeholder sequence of 1) must survive
//              decodeEntryRow(encodeEntryRow(draft)), which also checks crisisFlagged and interaction against kind. Any failure = CORRUPT_RECORD, before
//              BEGIN, so a corrupt state is never stored.
// STEP 6 (C7): BEGIN. SELECT version FROM meetings WHERE id FOR UPDATE. No row → rollback, NOT_FOUND.
// STEP 7 (C8): Version compare-and-set: stored version !== expectedVersion → rollback, VERSION_CONFLICT.
// STEP 8 (C9): When completeClaim is set: SELECT lease_token FROM beat_claims WHERE (meeting_id, beat_id) FOR UPDATE; no row, or
//              lease_token !== completeClaim.token (exact string equality; NULL counts as different) → rollback, CLAIM_LOST.
//              Expiry is not re-checked; only a takeover changes the token, so a worker retrying with its kept token still commits.
// STEP 9 (C10): Outcome uniqueness: if the beat_claims row for the outcome key already has outcome NOT NULL → rollback, DUPLICATE_ENTRY.
// STEP 10 (C11): Dense sequences: SELECT COALESCE(MAX(sequence), 0) FROM transcript_entries WHERE meeting_id (the meeting row lock serialises
//                this); assign max+1, max+2, ... in array order. INSERT each entry via encodeEntryRow (crisis_flagged and interaction included) RETURNING *.
//                A 23505 on (meeting_id, beat_id, kind) or (meeting_id, sequence) → rollback, DUPLICATE_ENTRY. One crisis support beat
//                inserts ONE crisis_script row holding every responder line joined by '\n', so a multi-line script never trips the key.
// STEP 11: UPDATE meetings SET state = encode(nextState), version = nextState.version, last_activity_at = nextState.lastActivityAt
//          WHERE id AND version = expectedVersion (zero rows here is impossible under the lock, but is still mapped to VERSION_CONFLICT).
// STEP 12: Write the outcome: completeClaim → UPDATE beat_claims SET outcome = encodeOutcomeJson(outcome), lease_token = NULL,
//          lease_expires_at = NULL; recordOutcomeWithoutClaim → INSERT beat_claims (meeting_id, beat_id, outcome) ON CONFLICT DO NOTHING,
//          zero rows → rollback, DUPLICATE_ENTRY. Neither set → no outcome row (allowed for state-only commits such as persisting a freshly
//          resolved activeBeat).
// STEP 13: Write the skip outcomes: for each distinct skipOutcomes[i].key, INSERT beat_claims (meeting_id, beat_id, outcome
//          {kind:'condition_skipped'}) ON CONFLICT (meeting_id, beat_id) DO NOTHING. A row already present is a no-op, never DUPLICATE_ENTRY.
// STEP 14: Decode the RETURNING entry rows with decodeEntryRow while still inside the transaction; a failure → rollback, CORRUPT_RECORD.
// STEP 15: COMMIT. Return ok { state: nextState as checked in STEP 5, entries in sequence order }.
// STEP 16: Any driver error at any step → rollback, then return mapDbError(error, table, retryAfterMs) (postgres-error-map.ts).
