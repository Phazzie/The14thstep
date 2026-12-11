// FILE: src/contracts/seams/memory-store.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the storage socket for the notes the room keeps about one viewer between meetings.
// ALLOWED IMPORTS: ../ids.ts, ../memory.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: MemoryStoreSeam
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/in-memory-memory-store.ts, src/infrastructure/real/postgres-memory-store.ts

import type { EpochMs, MeetingId, NoteId, ViewerId } from '../ids';
import type { MemoryNote } from '../memory';
import type { Result } from '../result';
import type { StorageErrorCode } from '../errors';

export interface MemoryStoreSeam {
	/** Newest-first, at most `limit` (integer >= 0; 0 returns []). Only this owner's notes. */
	listNotes(ownerId: ViewerId, limit: number): Promise<Result<readonly MemoryNote[], StorageErrorCode>>;
	/**
	 * Insert notes learned in one meeting. Idempotent per (ownerId, meetingId): a second call for the same meeting replaces nothing and returns the stored count.
	 * (Changed 2026-12-11, AUDIT W3) meetingCreatedAt is MeetingRecord.createdAt. When the owner's forgotten-at time (deleteAllNotes) is >= it, the meeting
	 * started before "forget everything": nothing is stored, the meeting is marked saved with count 0, and ok(0) is returned. Serialized per owner with deleteAllNotes.
	 */
	saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[], meetingCreatedAt: EpochMs): Promise<Result<number, StorageErrorCode>>;
	/** Increment timesUsed and set lastUsedAt for these ids owned by ownerId. Unknown ids are ignored. */
	markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>>;
	/**
	 * Delete every note this viewer owns. Returns the count deleted (integer >= 0). Idempotent.
	 * (Changed 2026-12-11, AUDIT W3) at (ClockSeam time) becomes the owner's forgotten-at time (the later of the stored one and at), so a meeting
	 * that started at or before it never stores notes afterwards. Serialized per owner with saveMeetingNotes.
	 */
	deleteAllNotes(ownerId: ViewerId, at: EpochMs): Promise<Result<number, StorageErrorCode>>;
}
