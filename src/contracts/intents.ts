// FILE: src/contracts/intents.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define every raw action the user can send the room, each tied to the beat it answers.
// ALLOWED IMPORTS: ./ids.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: UserIntent, IntentType
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { BeatId, EntryId } from './ids';

/**
 * expectedBeatId is the idempotency key: the server acts only if it equals MeetingState.activeBeat.id (or the beat's stored
 * terminal outcome, in which case the stored outcome is returned and nothing runs twice). A double click sends the same id twice.
 */
export type UserIntent =
	| { type: 'advance'; expectedBeatId: BeatId | null } // "Continue the room." null only when activeBeat is null (fresh cursor).
	| { type: 'introduce'; expectedBeatId: BeatId } // Introduction gate. Text is composed server-side from intake; the browser sends none.
	| { type: 'share'; expectedBeatId: BeatId; text: unknown } // Double submits carry the same expectedBeatId, so the second replays. Share gate. text is untrusted; validated at the border and in domain.
	| { type: 'pass'; expectedBeatId: BeatId } // Share gate only. Rejected on the introduction gate (PASS_NOT_ALLOWED).
	| { type: 'choose_topic'; expectedBeatId: BeatId; topic: unknown } // Must equal one configured option exactly.
	| { type: 'ask_for_help' } // Always allowed while the meeting is not finished. Enters crisis support. Idempotent without a key: while crisis is already active it replays and changes nothing, so a double click enters crisis once.
	| { type: 'resume_meeting'; expectedBeatId: BeatId } // From crisis_choice: return to the saved cursor.
	| { type: 'stay_with_support'; expectedBeatId: BeatId } // From crisis_choice: ends the meeting gently with scripted lines (BLUEPRINT 0.4, 7.3). Idempotent: a repeat press replays.
	| { type: 'expand_share'; entryId: EntryId }; // "Tell me more" on one character share. At most one expansion per entry.

export type IntentType = UserIntent['type'];
