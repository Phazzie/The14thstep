// FILE: src/contracts/seams/meeting-store.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the storage socket for meeting records, with atomic compare-and-set commits.
// ALLOWED IMPORTS: ../ids.ts, ../meeting.ts, ../transcript.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package (no Postgres, Supabase or SQL types); every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: MeetingStoreSeam, CommitBeatInput, CommitBeatValue, ClaimBeatInput
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/in-memory-meeting-store.ts, src/infrastructure/real/postgres-meeting-store.ts
// PARITY: tests/parity/meeting-store.parity.test.ts runs against both.

import type { EntryId, EpochMs, LeaseToken, MeetingId } from '../ids';
import type { BeatClaimResult, ClaimKey, MeetingRecord, MeetingState } from '../meeting';
import type { BeatOutcome, DraftEntry, TranscriptEntry } from '../transcript';
import type { Result } from '../result';
import type { StorageErrorCode } from '../errors';

export interface ClaimBeatInput extends ClaimKey {
	now: EpochMs; // From ClockSeam. Storage never reads its own clock for lease decisions.
	leaseMs: number; // Milliseconds >= 1000, from LeaseConfig.
	newToken: LeaseToken; // From RandomSeam. Used only if the claim is granted.
}

export interface CommitBeatInput {
	meetingId: MeetingId;
	expectedVersion: number; // Must equal the stored state.version or the whole commit fails with VERSION_CONFLICT and writes nothing.
	nextState: MeetingState; // nextState.version must equal expectedVersion + 1, stamped only by commit-then-broadcast. Any other value = CORRUPT_RECORD.
	newEntries: readonly DraftEntry[]; // 0..n. Storage assigns dense sequences in array order inside the same transaction.
	completeClaim: { key: ClaimKey; token: LeaseToken; outcome: BeatOutcome } | null; // When set, the commit fails with CLAIM_LOST unless token is current; on success the outcome is stored so retries return it.
	recordOutcomeWithoutClaim: { key: ClaimKey; outcome: BeatOutcome } | null; // Terminal outcome for fast beats that never claim (room lines, passes, topic). Mutually exclusive with completeClaim.
	skipOutcomes: readonly { key: ClaimKey; outcome: { kind: 'condition_skipped' } }[]; // 0..n. One per false conditional the resolver passed over, ids from beat-id.skipBeatId. Written in the same transaction; an id already stored is a no-op, not DUPLICATE_ENTRY.
}

export interface CommitBeatValue {
	state: MeetingState; // As stored.
	entries: readonly TranscriptEntry[]; // The new entries with their assigned sequences, in order.
}

export interface MeetingStoreSeam {
	/** Insert a brand-new meeting at state.version 0. Fails DUPLICATE_ENTRY if the id exists. */
	createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>>;
	/** Load by id with NO owner filter; the application layer compares ownerId. NOT_FOUND when absent. */
	loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>>;
	/** All entries for a meeting in sequence order. [] for a new meeting. */
	loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>>;
	/** Load one entry by id within a meeting. NOT_FOUND when absent or in another meeting. */
	loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>>;
	/** Stored terminal outcome for a beat, or null when the beat never completed. */
	loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>>;
	/** Atomically: return a stored outcome, or report a live lease, or grant a new lease (also taking over an expired one). */
	claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>>;
	/** Release a lease without an outcome (transient failure), so the next request may claim at once. Idempotent; a stale token is a no-op success. */
	releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>>;
	/**
	 * One transaction: version check, claim token check, entry inserts, state write, outcome write. All or nothing.
	 * (Changed 2026-12-11, AUDIT W2) When the stored state or nextState has crisis.active true, the same transaction also releases every live
	 * lease of the meeting (as releaseClaim does), so a worker that claimed a beat before a crisis gets CLAIM_LOST and never commits after it.
	 */
	commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>>;
}
