// FILE: src/contracts/meeting.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the one persisted meeting record the server owns, including its fixed plan with its cursor.
// ALLOWED IMPORTS: ./ids.ts, ./character.ts, ./intake.ts, ./beat.ts, ./safety.ts, ./transcript.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: MeetingStatus, GateOutcomeFact, MeetingState, MeetingRecord, BeatClaimResult
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { BeatId, EntryId, EpochMs, LeaseToken, MeetingId, MeetingSeed, ViewerId } from './ids';
import type { CharacterSlug, Roster } from './character';
import type { UserIntake } from './intake';
import type { Beat, MeetingPhase, PendingHeavyAck, PlannedStep } from './beat';
import type { CrisisState, SafetyLevel } from './safety';
import type { BeatOutcome } from './transcript';

export type MeetingStatus = 'active' | 'in_crisis' | 'finished'; // Abandonment is an OPEN decision (BLUEPRINT Section 7); not modeled in v1.

/** Compact facts the beat resolver needs, so domain never reads the whole transcript to decide what comes next. */
export interface GateOutcomeFact {
	cursor: number; // Plan cursor of the gate. Integer >= 0.
	outcome: 'spoken' | 'passed' | 'auto_passed';
	entryId: EntryId | null; // The user_share entry when spoken; null otherwise.
	meaningful: boolean; // spoken AND text length >= MeetingFlowConfig.meaningfulShareMinChars. false for passes.
}

export interface MeetingState {
	schemaVersion: 1; // Bump with a migration in src/infrastructure/real/postgres-row-codec.ts and a note in BLUEPRINT Section 0.
	version: number; // Integer >= 0. 0 at creation (also when intake starts in crisis). Domain functions NEVER change it. Only src/application/commit-then-broadcast.ts stamps nextState.version = expectedVersion + 1, exactly once per commit. Storage rejects any other value (CORRUPT_RECORD) and a stale expectedVersion (VERSION_CONFLICT).
	status: MeetingStatus;
	phase: MeetingPhase; // Mirrors the phase of the step at `cursor`. Display and prompt context only.
	plan: readonly PlannedStep[]; // Written once by src/domain/plan-builder.ts at creation. Never regenerated, reordered or extended.
	cursor: number; // Integer 0..plan.length. Index of the next unfinished planned step. When a resolved beat is persisted after skipping false conditionals, cursor is set to that beat's cursor in the same commit. plan.length = nothing left; the resolver then returns the finished beat whatever the status.
	activeBeat: Beat | null; // The persisted beat currently exposed. null = not yet resolved for this cursor; the next advance resolves and persists it first.
	topic: string | null; // Exactly one of RoomCopyConfig.topicOptions once chosen. null before the topic gate.
	gateOutcomes: readonly GateOutcomeFact[]; // One per completed user gate, ascending by cursor.
	lastCharacterSpeaker: CharacterSlug | null; // Most recent character with a character_share entry. null before any.
	lastNonChairSpeaker: CharacterSlug | null; // Same, excluding the chair. NOT updated during the closing phase, so the farewell rule never picks the goodbye speaker.
	hardQuestionAsked: boolean;
	pendingHeavyAck: PendingHeavyAck | null; // Set when a user share classifies 'heavy'; cleared when the acknowledgment beat completes or is skipped.
	crisis: CrisisState;
	summaryEntryId: EntryId | null; // Set by the close workflow. null until the meeting finishes, and always null after a stay close.
	closeReason: 'plan_completed' | 'stayed_with_support' | null; // null until finished. 'stayed_with_support' = the person chose Stay at crisis_choice; the meeting closes gently with scripted copy, no AI summary and no memory extraction (BLUEPRINT 7.3 default).
	intakeSafetyLevel: SafetyLevel; // Classification of intake.mindText at creation. Any value other than 'normal' keeps mindText out of every prompt.
	expansionAttemptedEntryIds: readonly EntryId[]; // Parent entries whose expansion was tried (added OR rejected). The projector sets canExpand false for these. Ascending by first attempt, no duplicates.
	lastActivityAt: EpochMs; // ClockSeam time of the most recent commit.
}

export interface MeetingRecord {
	id: MeetingId;
	ownerId: ViewerId; // The only viewer allowed to load or act on this meeting. Every workflow compares it before doing anything.
	createdAt: EpochMs;
	forgetGeneration: number; // Integer >= -1. The owner's forget generation (MemoryStoreSeam.forgetGeneration) read when the meeting was created; notes are stored at close only while it still matches, so a "forget everything" after creation wins whatever the app clocks say. -1 = it could not be read: this meeting never stores notes. Never changes. (Added 2026-12-11, AUDIT X4)
	seed: MeetingSeed;
	intake: UserIntake; // Stored server-side only. Never sent to the browser except displayName and listeningOnly via RoomSnapshot.
	roster: Roster;
	state: MeetingState;
}

/** Result of asking storage for exclusive right to do slow work (model calls) for one beat. */
export type BeatClaimResult =
	| { status: 'claimed'; token: LeaseToken; expiresAt: EpochMs } // Caller now owns the beat until expiresAt.
	| { status: 'completed'; outcome: BeatOutcome } // Someone already finished it. Return this outcome; do no work.
	| { status: 'in_progress'; retryAfterMs: number }; // Another live worker holds it. Milliseconds >= 0 until its lease ends.

/** Key of a claim. Every beatId here is built by src/domain/beat-id.ts: plan beats, crisis beats, skip ids and expansion ids (beat-id.expansionClaimId). */
export interface ClaimKey {
	meetingId: MeetingId;
	beatId: BeatId;
}
