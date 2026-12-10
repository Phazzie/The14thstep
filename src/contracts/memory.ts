// FILE: src/contracts/memory.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define what the room is allowed to remember about a person between meetings.
// ALLOWED IMPORTS: ./ids.ts, ./character.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: MemoryNoteView, MemoryNoteKind, DraftNote, MemoryNote
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { EpochMs, MeetingId, NoteId, ViewerId } from './ids';
import type { CharacterSlug } from './character';

export type MemoryNoteKind = 'theme' | 'callback'; // theme = what the room talked about. callback = a detail a character might bring back next week.

/** What the extraction model proposes. Untrusted until src/domain/memory-note-filter.ts accepts it. */
export interface DraftNote {
	kind: MemoryNoteKind;
	aboutSlug: CharacterSlug | null; // The character the callback belongs to. null = room-wide theme.
	text: string; // Model paraphrase, 1..LimitsConfig.maxNoteChars.
}

/** What the memory page may show: the note's own paraphrased text and who it is about, never ownerId or meeting ids. */
export interface MemoryNoteView {
	id: NoteId;
	kind: MemoryNoteKind;
	aboutName: string | null; // Character display name, or null for a theme.
	text: string;
	createdAt: EpochMs;
}

export interface MemoryNote {
	schemaVersion: 1;
	id: NoteId;
	ownerId: ViewerId;
	meetingId: MeetingId; // The meeting it was learned in.
	kind: MemoryNoteKind;
	aboutSlug: CharacterSlug | null;
	text: string; // 1..maxNoteChars. Never contains a run of >= LimitsConfig.verbatimRunWords consecutive words copied from any user share. Never contains intake mindText.
	createdAt: EpochMs;
	timesUsed: number; // Integer >= 0. Incremented when a note is placed in a prompt.
	lastUsedAt: EpochMs | null; // null = never used.
}
