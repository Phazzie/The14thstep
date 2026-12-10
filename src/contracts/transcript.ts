// FILE: src/contracts/transcript.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define one line of the meeting transcript, with the terminal outcome a beat leaves behind.
// ALLOWED IMPORTS: ./ids.ts, ./character.ts, ./quality.ts, ./beat.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: Speaker, EntryKind, TranscriptEntry, DraftEntry, BeatOutcome
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { BeatId, EntryId, EpochMs, MeetingId } from './ids';
import type { CharacterSlug } from './character';
import type { QualityScore, SkipReason } from './quality';
import type { Interaction } from './beat';

export type Speaker = { kind: 'character'; slug: CharacterSlug } | { kind: 'user' } | { kind: 'room' }; // 'room' = scripted room lines. Close and memory prompts label it 'Room', never the user.

export type EntryKind = 'character_share' | 'user_share' | 'room_line' | 'action' | 'crisis_script' | 'expansion' | 'closing_summary'; // closing_summary: model-written (or fallback) close summary, speaker 'room'. Never stored as room_line.

export interface TranscriptEntry {
	schemaVersion: 1;
	id: EntryId;
	meetingId: MeetingId;
	beatId: BeatId; // (meetingId, beatId, kind) is unique in storage, so a beat writes at most ONE entry of each kind. An expansion uses beat-id.expansionClaimId(parentEntryId).
	sequence: number; // Integer >= 1, dense and ascending per meeting, assigned by storage inside the commit transaction.
	speaker: Speaker;
	kind: EntryKind;
	text: string; // 1..StyleConfig.maxShareChars characters for generated text; 1..LimitsConfig.maxShareInputChars for user text. Never ''. For 'crisis_script', ALL responder lines of one support beat joined by '\n' in one entry; the renderer splits on '\n'.
	crisisFlagged: boolean; // true for a user_share classified 'crisis' and for every crisis_script entry. transcript-context drops flagged entries from every prompt.
	parentEntryId: EntryId | null; // Set only for kind 'expansion'. null otherwise.
	interaction: Interaction | null; // The Interaction a character_share answered; an expansion copies its parent's, so the scorer can judge it. null for every other kind.
	quality: QualityScore | null; // Set only for generated entries that passed the gate. null for scripted and user entries.
	createdAt: EpochMs;
}

/** An entry before storage assigns its sequence. Built by application workflows; storage fills `sequence`. */
export type DraftEntry = Omit<TranscriptEntry, 'sequence'>;

/** The durable, terminal result of a beat. Stored with the beat claim so a retry after a lost response returns it unchanged. */
export type BeatOutcome =
	| { kind: 'entries_added'; entryIds: readonly EntryId[] } // 1..n entries, in display order.
	| { kind: 'character_skipped'; slug: CharacterSlug; reason: SkipReason } // No transcript entry. The cursor still advances.
	| { kind: 'user_passed' } // No transcript entry.
	| { kind: 'topic_chosen'; topic: string } // topic is one of RoomCopyConfig.topicOptions exactly.
	| { kind: 'condition_skipped' } // A conditional step whose condition was false. No entry.
	| { kind: 'crisis_resumed' }
	| { kind: 'stayed_with_support' } // Terminal outcome of the crisis_choice beat when the person chose Stay; that same commit closes the meeting gently. A repeat press replays it.
	| { kind: 'meeting_closed'; summaryEntryId: EntryId | null; notesSaved: number }; // notesSaved: integer >= 0.
