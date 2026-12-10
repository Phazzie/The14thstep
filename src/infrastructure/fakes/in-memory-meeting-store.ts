// FILE: src/infrastructure/fakes/in-memory-meeting-store.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Hold every meeting record in process memory under the exact rules of the Postgres store.
// IMPLEMENTS: MeetingStoreSeam (src/contracts/seams/meeting-store.ts); FakeStoreControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { initialRecords?: MeetingRecord[]; initialEntries?: TranscriptEntry[]; retryAfterMs: number }.
//         retryAfterMs (milliseconds >= 1) goes on injected STORAGE_TIMEOUT / STORAGE_UNAVAILABLE failures; test-wiring passes
//         PostgresAdapterConfig.defaultRetryAfterMs, so fake and real carry the same value (never 0).
// OUTPUTS: a MeetingStoreSeam object; controls exactly as FakeStoreControls: failNext(method, code), corruptMeeting(meetingId), snapshot(meetingId)
// STATUS: AUDITED
// PARITY: tests/parity/meeting-store.parity.test.ts runs the same cases against this file and postgres-meeting-store.ts.
//         Every rule here matches the Postgres adapter exactly, including the order of the commit checks (C1..C11 below).
// STATE (private): records Map<MeetingId, MeetingRecord>; entries Map<MeetingId, TranscriptEntry[]>;
//                  claims Map<`${meetingId}|${beatId}`, { token: LeaseToken; expiresAt: EpochMs }>;
//                  outcomes Map<`${meetingId}|${beatId}`, BeatOutcome>; entryKeys Set<`${meetingId}|${beatId}|${kind}`>;
//                  pendingFailures Map<method name, StorageErrorCode>; corrupted Set<MeetingId>.
// COPY RULE: every value going in and every value coming out is deep-copied (structuredClone), so callers can never mutate stored state.
// ID RULE: a meetingId or entryId that is not a lowercase UUID v4 is NOT_FOUND (Postgres checks the shape before any uuid cast).
//          The fake keeps its own copy of the UUID v4 pattern because it may import nothing outside contracts.

// SIGNATURE: failNext(method: string, code: StorageErrorCode): void   (FakeStoreControls)
// STEP 1: Store code under the method name. The next call to that method returns { ok:false, error:{ code, message: 'injected', retryAfterMs } }
//         without changing state, then the entry is removed. retryAfterMs = the constructor retryAfterMs for STORAGE_TIMEOUT and
//         STORAGE_UNAVAILABLE, null for every other code. An unknown method name is stored and never consumed.

// SIGNATURE: corruptMeeting(meetingId: MeetingId): void   (FakeStoreControls)
// STEP 1: Add meetingId to corrupted. The next loadMeeting of that id returns CORRUPT_RECORD (as the row codec would), then the mark is removed.

// SIGNATURE: snapshot(meetingId: MeetingId): MeetingRecord | null   (FakeStoreControls)
// STEP 1: Return a deep copy of records[meetingId], or null when absent. Read only; never consumes an injected failure or a corrupt mark.

// SIGNATURE: createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>>
// STEP 1: If an injected failure is pending for createMeeting, consume it and return it.
// STEP 2: If record.id is not a lowercase UUID v4, return CORRUPT_RECORD (the Postgres codec rejects the same record before INSERT).
// STEP 3: If record.state.version is not exactly 0, return CORRUPT_RECORD. Version 0 is valid whatever the status, including a meeting
//         that meeting-factory built already in crisis at intake (status 'in_crisis', crisis.active true). createMeeting never bumps it.
// STEP 4: If record.state.schemaVersion is not 1, return CORRUPT_RECORD.
// STEP 5: If records already has record.id, return DUPLICATE_ENTRY and change nothing.
// STEP 6: Store a deep copy of record; set entries[record.id] = [].
// STEP 7: Return ok with a deep copy of the stored record.

// SIGNATURE: loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>>
// STEP 1: Consume any injected failure for loadMeeting.
// STEP 2: A meetingId that is not a lowercase UUID v4 = NOT_FOUND.
// STEP 3: Look up records[meetingId]; absent = NOT_FOUND. No owner filter here; the application layer compares ownerId.
// STEP 4: If meetingId is in corrupted, remove it and return CORRUPT_RECORD.
// STEP 5: Return ok with a deep copy.

// SIGNATURE: loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>>
// STEP 1: Consume any injected failure for loadTranscript.
// STEP 2: A malformed meetingId, or one records does not hold, = NOT_FOUND (Postgres checks the meetings row first).
// STEP 3: Return ok with a deep copy of entries[meetingId] sorted ascending by sequence ([] for a new meeting).

// SIGNATURE: loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>>
// STEP 1: Consume any injected failure for loadEntry.
// STEP 2: A malformed meetingId or entryId = NOT_FOUND.
// STEP 3: Find the entry with id === entryId inside entries[meetingId] only. Absent, or present under another meeting = NOT_FOUND.
// STEP 4: Return ok with a deep copy.

// SIGNATURE: loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>>
// STEP 1: Consume any injected failure for loadOutcome.
// STEP 2: A malformed key.meetingId returns ok(null), as Postgres does without a query.
// STEP 3: Return ok with a deep copy of outcomes[key] (skip outcomes included), or ok(null) when the beat never completed.

// SIGNATURE: claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>>
// STEP 1: Consume any injected failure for claimBeat.
// STEP 2: A malformed input.meetingId, or one records does not hold, = NOT_FOUND.
// STEP 3: If outcomes has the key, return ok { status:'completed', outcome } and grant nothing.
// STEP 4: If claims has the key AND claim.expiresAt > input.now, return ok { status:'in_progress', retryAfterMs: claim.expiresAt - input.now }.
//         Time comes ONLY from input.now. The fake never reads a clock for lease decisions.
// STEP 5: Otherwise (no claim, or an expired one: expiresAt <= input.now) write { token: input.newToken, expiresAt: input.now + input.leaseMs }.
//         Taking over an expired lease replaces the old token, so the old worker's commit later fails CLAIM_LOST. A worker that keeps
//         its own token across a VERSION_CONFLICT reload and commits again with it is unaffected; only a takeover changes the token.
// STEP 6: Return ok { status:'claimed', token: input.newToken, expiresAt }.

// SIGNATURE: releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>>
// STEP 1: Consume any injected failure for releaseClaim.
// STEP 2: If claims[key] exists AND its token === token exactly, delete it.
// STEP 3: In every other case (malformed id, no claim, different token, outcome already stored) change nothing. Return ok. Idempotent by design.

// SIGNATURE: commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>>
// NOTE: All checks run before any write, in this exact order (postgres-beat-commit.ts uses the same C-numbers). If any check fails,
//       nothing changes (the fake's version of one transaction).
// STEP 1 (C1): Consume any injected failure for commitBeat.
// STEP 2 (C2): A malformed input.meetingId = NOT_FOUND.
// STEP 3 (C3): If both completeClaim and recordOutcomeWithoutClaim are non-null, return CORRUPT_RECORD (mutually exclusive by contract).
// STEP 4 (C4): Version rule: if input.nextState.version !== input.expectedVersion + 1, return CORRUPT_RECORD.
// STEP 5 (C5): Key rule: every newEntries[i].meetingId, completeClaim.key.meetingId, recordOutcomeWithoutClaim.key.meetingId and
//              skipOutcomes[i].key.meetingId must equal input.meetingId; every skipOutcomes[i].outcome.kind must be 'condition_skipped';
//              no skip key may equal the outcome key. Any breach = CORRUPT_RECORD.
// STEP 6 (C6): Shape rule (the subset of the Postgres codecs the parity suite exercises): nextState.schemaVersion must be 1 and
//              nextState.cursor an integer 0..nextState.plan.length; each draft needs schemaVersion 1, a known EntryKind, text.length >= 1,
//              parentEntryId non-null exactly when kind = 'expansion', interaction a known Interaction exactly when kind is
//              'character_share' or 'expansion' (null for every other kind), crisisFlagged true for every 'crisis_script' entry, and
//              crisisFlagged false for every kind other than 'user_share' and 'crisis_script'. Any breach = CORRUPT_RECORD.
// STEP 7 (C7): Load records[input.meetingId]; absent = NOT_FOUND.
// STEP 8 (C8): Version compare-and-set: if stored state.version !== input.expectedVersion, return VERSION_CONFLICT.
// STEP 9 (C9): If completeClaim is set: claims[completeClaim.key] must exist with token === completeClaim.token exactly; otherwise CLAIM_LOST.
//              Expiry is NOT re-checked here; only token equality decides, matching Postgres (a takeover is what changes the token).
// STEP 10 (C10): Pick the outcome key (completeClaim.key or recordOutcomeWithoutClaim.key). If outcomes already has it, return DUPLICATE_ENTRY.
//                A repeated Stay press therefore never writes twice; the application replays the stored stayed_with_support outcome.
// STEP 11 (C11): For each draft in newEntries: if entryKeys has `${meetingId}|${beatId}|${kind}` (or the batch repeats one), return DUPLICATE_ENTRY.
//                A crisis support beat writes ONE crisis_script entry whose text holds every responder line joined by '\n', so a
//                multi-line script never collides with itself; the uniqueness key stays (meetingId, beatId, kind).
// STEP 12: Assign dense sequences: next = (highest existing sequence or 0) + 1, then +1 per draft in array order.
// STEP 13: Write (all at once): append entries (crisisFlagged and interaction stored exactly as given), add entryKeys, replace record.state with a deep copy
//          of nextState, store the outcome, and delete the claim when completeClaim was used.
// STEP 14: In the same write, store { kind:'condition_skipped' } for every skipOutcomes[i] whose key is in neither outcomes nor claims.
//          A key already present, or repeated within the list, is a no-op, never DUPLICATE_ENTRY (contract rule; Postgres uses ON CONFLICT DO NOTHING).
// STEP 15: Return ok { state: deep copy of stored state, entries: deep copies of the new entries in order }.
