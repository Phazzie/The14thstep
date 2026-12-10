// FILE: src/contracts/beat.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the shape of the meeting plan, from its planned steps to the one beat the server exposes.
// ALLOWED IMPORTS: ./ids.ts, ./character.ts, ./safety.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: MeetingPhase, Interaction, RoomLineKey, GatePromptKey, ConditionKey, SpeakerRule, PlannedStep, Beat, SeedLabel
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { BeatId, EntryId } from './ids';
import type { CharacterSlug } from './character';
import type { CrisisTrigger } from './safety';

/** Broad phases, for display and prompt context only. The plan cursor, not the phase, decides what happens next. */
export type MeetingPhase = 'opening' | 'introductions' | 'topic' | 'round_1' | 'round_2' | 'round_3' | 'closing' | 'finished';

/** What kind of share a character gives. Room-owned moments are NOT interactions; they are room_line steps. */
export type Interaction =
	| 'opening' // Chair opens the meeting.
	| 'reading' // Reader reads.
	| 'introduction' // Each seat introduces themself.
	| 'topic_ask' // Chair asks the user for a topic.
	| 'topic_ack' // Chair names the chosen topic to the room.
	| 'respond_to' // A round share that responds to what has been said.
	| 'crosstalk' // Short reaction to the previous speaker.
	| 'question' // A member asks the room something.
	| 'hard_question' // The question that does not let the user hide.
	| 'reflect_back' // Chair reflects the user's last meaningful share.
	| 'heavy_ack' // Chair acknowledges a heavy user share before the room continues.
	| 'closing' // Chair closes, using the user's name.
	| 'goodbye' // Group goodbye line from the goodbye seat.
	| 'farewell'; // One person's private goodbye on the way out.

/** Keys into RoomCopyConfig.roomLines. Scripted text, persisted as transcript entries, never model-written. */
export type RoomLineKey =
	| 'empty_chair'
	| 'moment_of_silence'
	| 'reading_setup'
	| 'introductions_header'
	| 'greet_character' // Template; needs the seat's name.
	| 'room_settles'
	| 'greet_user' // Template; needs the user's display name.
	| 'newcomer_nod'
	| 'keep_coming_back';

/** Keys into RoomCopyConfig.gatePrompts. */
export type GatePromptKey = 'introduce' | 'what_comes_up' | 'how_does_this_land' | 'anything_before_close';

/** Conditions checked when the cursor reaches a conditional step, using only persisted facts. */
export type ConditionKey =
	| 'user_is_newcomer' // intake.cleanTime is one of MeetingFlowConfig.newcomerCleanTimes.
	| 'user_last_turn_meaningful' // The most recent user gate outcome was spoken text of >= meaningfulShareMinChars.
	| 'hard_question_due'; // !listeningOnly AND meaningful spoken shares >= hardQuestionMinMeaningfulShares AND no hard_question entry exists.

/** How a planned character step finds its speaker. Resolved by the beat resolver, never by the browser. */
export type SpeakerRule =
	| { by: 'slug'; slug: CharacterSlug }
	| { by: 'parallel_story_or'; fallback: CharacterSlug } // First MeetingFlowConfig.parallelStoryRules match on the latest meaningful user share, else fallback. A match equal to the next planned speaker uses fallback.
	| { by: 'last_non_chair_speaker'; fallback: CharacterSlug }; // The last non-chair speaker BEFORE the closing phase began (excluding the goodbye speaker), else fallback.

/** One entry of the plan written once at meeting creation. Seeded options are already decided; only ConditionKey and SpeakerRule wait for runtime facts. */
export type PlannedStep =
	| { step: 'room_line'; phase: MeetingPhase; lineKey: RoomLineKey; subjectSlug: CharacterSlug | null } // subjectSlug only for greet_character; else null.
	| { step: 'character_share'; phase: MeetingPhase; speaker: SpeakerRule; interaction: Interaction }
	| { step: 'character_action'; phase: MeetingPhase; slug: CharacterSlug; actionIndex: number } // actionIndex: integer >= 0, < that character's actionLines.length.
	| { step: 'user_gate'; phase: MeetingPhase; gate: 'introduction' | 'share'; promptKey: GatePromptKey }
	| { step: 'topic_choice'; phase: 'topic' }
	| { step: 'conditional'; phase: MeetingPhase; condition: ConditionKey; then: Exclude<PlannedStep, { step: 'conditional' }> }
	| { step: 'close_meeting'; phase: 'closing' };

interface BeatBase {
	id: BeatId;
	cursor: number; // Integer >= 0. The plan index this beat belongs to. Crisis and heavy_ack beats carry the cursor they interrupt.
	phase: MeetingPhase;
	pauseAfterMs: number; // Milliseconds >= 0 the renderer waits after showing this beat before asking for the next. 0 = no pause. Cosmetic only; the server never sleeps.
}

/** The single instruction the server exposes. A beat is persisted in MeetingState.activeBeat BEFORE any client sees it. */
export type Beat =
	| (BeatBase & { kind: 'character_share'; slug: CharacterSlug; interaction: Interaction })
	| (BeatBase & { kind: 'room_line'; lineKey: RoomLineKey; subjectSlug: CharacterSlug | null })
	| (BeatBase & { kind: 'character_action'; slug: CharacterSlug; actionIndex: number })
	| (BeatBase & { kind: 'user_gate'; gate: 'introduction' | 'share'; promptKey: GatePromptKey; passAllowed: boolean; autoPass: boolean }) // passAllowed=false for introduction. autoPass=true when listeningOnly and gate='share'.
	| (BeatBase & { kind: 'topic_choice' })
	| (BeatBase & { kind: 'crisis_support'; trigger: CrisisTrigger }) // Scripted. Never model-written.
	| (BeatBase & { kind: 'crisis_choice'; trigger: CrisisTrigger }) // Waits for the user to resume the meeting or stay with support.
	| (BeatBase & { kind: 'close_meeting' })
	| (BeatBase & { kind: 'finished' });

export type BeatKind = Beat['kind'];

/** Every label passed to seeded-choice. The full list; plan-builder uses no other label. A label plus an index suffix (e.g. 'crosstalk:3') is still this label. */
export type SeedLabel = 'speaking_order' | 'visitors' | 'greet_character' | 'crosstalk' | 'action_line' | 'action_index' | 'hard_question' | 'asker';

/** Refers to the user share that made a heavy acknowledgment due. */
export interface PendingHeavyAck {
	entryId: EntryId;
	cursor: number; // The plan cursor the acknowledgment is inserted before.
}
