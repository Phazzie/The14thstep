// FILE: src/contracts/ids.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Name every identifier shape, timestamps included, so no file invents its own.
// ALLOWED IMPORTS: none
// FORBIDDEN IMPORTS: every package and every other layer
// INPUTS: none (type definitions only)
// OUTPUTS: MeetingId, ViewerId, EntryId, NoteId, BeatId, LeaseToken, MeetingSeed, EpochMs
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

export type MeetingId = string; // Lowercase UUID v4 from RandomSeam.newId. Never a slug, never user-supplied without validation.
export type ViewerId = string; // Opaque id of the person using the app, from IdentitySeam. Lowercase UUID v4. Never a display name.
export type EntryId = string; // Lowercase UUID v4 for one transcript entry.
export type NoteId = string; // Lowercase UUID v4 for one memory note.
export type LeaseToken = string; // Lowercase UUID v4 proving which worker holds a beat claim. Compared by exact equality only.
export type MeetingSeed = string; // 64 lowercase hex characters from RandomSeam.newSeed. Fixed at meeting creation; every seeded choice in the meeting derives from it. Never ''.
export type EpochMs = number; // Integer milliseconds since 1970-01-01T00:00:00Z from ClockSeam. Always > 0. Never produced by Date.now() outside src/infrastructure/real/system-clock.ts.

/**
 * Stable id for one planned moment in one meeting: `${cursor}:${kind}:${subject}`.
 * cursor = integer index into MeetingState.plan (>= 0). kind = Beat['kind']. subject = slug, line key, gate, or 'room'.
 * Crisis beats use `${cursor}:crisis_support:${n}` and `${cursor}:crisis_choice:${n}` with n from CrisisState.supportCount (see safety.ts).
 * Heavy acknowledgment uses `${cursor}:heavy_ack:${entryId}`. A skipped conditional uses `${cursor}:skip:${conditionKey}`. An expansion uses `expand:${parentEntryId}`.
 * Two requests about the same moment always carry the same BeatId. Every BeatId is built only by src/domain/beat-id.ts; other files call its functions and never format one.
 */
export type BeatId = string;
