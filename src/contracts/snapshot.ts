// FILE: src/contracts/snapshot.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the read-only room picture the presentation renders, with the events that update it.
// ALLOWED IMPORTS: ./ids.ts, ./character.ts, ./beat.ts, ./transcript.ts, ./errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: SeatView, EntryView, ComposerMode, CrisisPanelView, CrisisChoiceView, RoomSnapshot, RoomEvent
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { BeatId, EntryId, MeetingId } from './ids';
import type { CharacterSlug, SeatRole } from './character';
import type { Beat } from './beat';
import type { EntryKind } from './transcript';
import type { WorkflowErrorCode } from './errors';

export interface SeatView {
	slug: CharacterSlug;
	name: string;
	role: SeatRole;
	colorToken: string; // '#RRGGBB'.
	avatarInitials: string; // 1..2 characters.
	cleanTimeLabel: string;
}

export interface EntryView {
	id: EntryId;
	sequence: number; // Integer >= 1. Render order.
	kind: EntryKind;
	speakerLabel: string; // Character name, the user's display name, or '' for room lines. Built by the projector, not the component.
	speakerSlug: CharacterSlug | null; // null for user and room.
	text: string;
	parentEntryId: EntryId | null;
	canExpand: boolean; // true only for a character_share whose id is NOT in MeetingState.expansionAttemptedEntryIds, while not in crisis. A rejected attempt also turns it false.
}

/** Which control the composer shows. Exactly one at a time. */
export type ComposerMode = 'waiting' | 'introduce' | 'share' | 'topic' | 'crisis_choice' | 'reflection';

export interface CrisisPanelView {
	expanded: boolean; // The banner is ALWAYS rendered and its resourceLines are ALWAYS visible. This only adds the expanded crisis styling and title emphasis. Monotonic per meeting.
	title: string; // From CrisisScriptConfig. Never generated.
	resourceLines: readonly string[]; // 988, 741741, SAMHSA 1-800-662-4357, 911. Never generated. Never hidden behind a click.
}

/** The scripted crisis question and its two buttons. Non-null only when composer = 'crisis_choice'. All copy from CrisisScriptConfig. */
export interface CrisisChoiceView {
	promptText: string;
	resumeLabel: string;
	stayLabel: string;
}

export interface RoomSnapshot {
	schemaVersion: 1;
	meetingId: MeetingId;
	version: number; // MeetingState.version the snapshot was built from. Clients drop events older than this.
	userDisplayName: string;
	listeningOnly: boolean;
	seats: readonly SeatView[]; // Seat order.
	entries: readonly EntryView[]; // Sequence order.
	activeBeat: Beat | null;
	speakingSlug: CharacterSlug | null; // From activeBeat, never from a client timer.
	composer: ComposerMode;
	gatePromptText: string; // From RoomCopyConfig.gatePrompts for the active gate. '' when composer is not introduce/share.
	topicOptions: readonly string[]; // Non-empty only when composer = 'topic'.
	crisisPanel: CrisisPanelView;
	crisisChoice: CrisisChoiceView | null; // Set only when composer = 'crisis_choice'.
	summaryText: string | null; // Set when composer = 'reflection'.
}

/**
 * Sent through BroadcastSeam ONLY after the matching storage commit succeeded.
 * One commit may emit several events that share one version. Clients apply every event with version >= their current version
 * and skip only an exact (type, version) pair they already applied.
 * (Changed 2026-12-11, AUDIT W1) For entry_updated the pair is (type, version, entry.id): a commit that starts or ends crisis, or finishes
 * the meeting, re-projects every earlier character_share whose canExpand flipped, one entry_updated each.
 */
export type RoomEvent =
	| { type: 'entries_committed'; version: number; entries: readonly EntryView[] }
	| { type: 'beat_changed'; version: number; beat: Beat | null; composer: ComposerMode; gatePromptText: string; topicOptions: readonly string[]; crisisChoice: CrisisChoiceView | null }
	| { type: 'entry_updated'; version: number; entry: EntryView } // Re-projects an existing entry (e.g. canExpand turned false after an expansion attempt).
	| { type: 'crisis_changed'; version: number; crisisPanel: CrisisPanelView }
	| { type: 'meeting_finished'; version: number; summaryText: string | null }
	| { type: 'intent_settled'; version: number; replayed: boolean } // The route's closing frame after a successful intent. Written by writeFinal only.
	| { type: 'workflow_failed'; code: WorkflowErrorCode; retryAfterMs: number | null; beatId: BeatId | null }; // Not tied to a commit. Never carries text.
