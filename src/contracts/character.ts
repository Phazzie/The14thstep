// FILE: src/contracts/character.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define who can sit in the room, so character identity is one slug with no second database id.
// ALLOWED IMPORTS: ./ids.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: CoreCharacterSlug, CharacterSlug, VoiceExamples, CharacterProfile, SeatRole, RosterSeat, Roster
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

export type CoreCharacterSlug = 'marcus' | 'heather' | 'meechie' | 'gemini' | 'gypsy' | 'chrystal';
export type VisitorSlug = `visitor-${string}`; // 'visitor-' + a pool key from visitors.data.ts, e.g. 'visitor-ray'. Unique within one meeting.
export type CharacterSlug = CoreCharacterSlug | VisitorSlug; // The ONLY identity a character has. No UUID exists for a character anywhere.

/** Exactly three real lines this character would say out loud. Never optional, never placeholder text, never fewer than three. */
export type VoiceExamples = readonly [string, string, string];

export interface CharacterProfile {
	schemaVersion: 1; // Bump only with a migration note in BLUEPRINT.md Section 0.
	slug: CharacterSlug;
	tier: 'core' | 'visitor';
	name: string; // Display and prompt name, 1..40 chars, e.g. 'Marcus'.
	wound: string; // 1..300 chars. Sent to prompts.
	contradiction: string; // 1..300 chars. Sent to prompts.
	lie: string; // The story the character tells themself, 1..300 chars. Sent to prompts.
	voiceNotes: string; // How they talk, 1..300 chars. Sent to prompts.
	voiceExamples: VoiceExamples; // Sent to prompts and to the scoring prompt.
	discomfortRegister: string; // What they do when a share gets close, 1..300 chars. Sent to prompts.
	programRelationship: string; // 1..300 chars. Sent to prompts.
	lostThing: string; // 1..300 chars. Sent to prompts.
	quirk: string; // 1..200 chars. Sent to prompts.
	archetypeLabel: string; // Internal editorial label only (e.g. 'The Chair'). NEVER sent to any prompt. Prompt tests assert its absence.
	cleanTimeLabel: string; // Display text, e.g. '12 years' or 'In and out'. 1..40 chars.
	colorToken: string; // '#RRGGBB' uppercase hex. Presentation only.
	avatarInitials: string; // 1..2 visible characters. Presentation only.
	actionLines: readonly string[]; // Scripted nonverbal lines, each 1..160 chars, already in third person. [] = this character never gets an action beat.
}

export type SeatRole = 'chair' | 'reader' | 'member' | 'visitor'; // chair = runs the meeting (Marcus). reader = gives the reading (Chrystal).

export interface RosterSeat {
	slug: CharacterSlug;
	seatOrder: number; // Integer >= 0, unique and strictly ascending within a roster. 0 = the chair's seat.
	role: SeatRole;
}

export interface Roster {
	schemaVersion: 1;
	seats: readonly RosterSeat[]; // Length = MeetingFlowConfig.coreSlugs.length + visitorSeatCount (7 in v1). Fixed for the whole meeting; never re-randomized.
	visitorProfiles: readonly CharacterProfile[]; // Full immutable snapshot of every visitor seated (tier 'visitor'). Length = visitorSeatCount. Core profiles are NOT copied here; they resolve by slug from character data.
	speakingOrder: readonly CharacterSlug[]; // Seeded shuffle of every non-chair seat, computed once at creation. Rounds read speakers by index from this list.
}
