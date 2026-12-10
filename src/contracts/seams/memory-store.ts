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
	/** Insert notes learned in one meeting. Idempotent per (ownerId, meetingId): a second call for the same meeting replaces nothing and returns the stored count. */
	saveMeetingNotes(ownerId: ViewerId, meetingId: MeetingId, notes: readonly MemoryNote[]): Promise<Result<number, StorageErrorCode>>;
	/** Increment timesUsed and set lastUsedAt for these ids owned by ownerId. Unknown ids are ignored. */
	markNotesUsed(ownerId: ViewerId, noteIds: readonly NoteId[], at: EpochMs): Promise<Result<void, StorageErrorCode>>;
	/** Delete every note this viewer owns. Returns the count deleted (integer >= 0). Idempotent. */
	deleteAllNotes(ownerId: ViewerId): Promise<Result<number, StorageErrorCode>>;
}
