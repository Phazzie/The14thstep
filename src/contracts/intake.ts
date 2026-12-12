// FILE: src/contracts/intake.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the setup answers exactly as the server stores them.
// ALLOWED IMPORTS: none
// FORBIDDEN IMPORTS: every package and every other layer
// INPUTS: none (type definitions only)
// OUTPUTS: CleanTimeChoice, MoodChoice, RawIntakeForm, UserIntake, IntakeIssue
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

/** Clean time is a fixed choice (the old app used free text and string-matched it). Newcomer = first_meeting | under_week | not_clean_now. */
export type CleanTimeChoice =
	| 'first_meeting'
	| 'under_week'
	| 'not_clean_now'
	| 'under_month'
	| 'under_year'
	| 'one_to_five_years'
	| 'over_five_years'
	| 'prefer_not_to_say';

export type MoodChoice = 'anxious' | 'hopeful' | 'angry' | 'numb' | 'grateful' | 'burned_out' | 'restless' | 'ashamed' | 'prefer_not_to_say'; // (Changed 2026-12-12, AUDIT R10-3) prefer_not_to_say added: a mood the person chose not to name.

/** Exactly what the setup form posts. Every field is untrusted until src/domain/intake-validator.ts accepts it. */
export interface RawIntakeForm {
	displayName: unknown;
	cleanTime: unknown;
	mood: unknown;
	mindText: unknown;
	listeningOnly: unknown; // Form checkbox: 'on' | undefined in practice.
}

export interface UserIntake {
	schemaVersion: 1;
	displayName: string; // Trimmed, 1..LimitsConfig.maxNameChars characters. Spoken back by the room. Never placed in a URL.
	cleanTime: CleanTimeChoice;
	mood: MoodChoice;
	mindText: string; // Trimmed, 0..LimitsConfig.maxMindChars. '' = the user chose not to say. Stored server-side only; never in a URL; never copied into memory notes.
	listeningOnly: boolean; // true = the user still introduces themself, but every later share gate auto-passes.
}

export interface IntakeIssue {
	field: keyof RawIntakeForm;
	code: 'REQUIRED' | 'TOO_LONG' | 'NOT_AN_OPTION' | 'INVALID_CHARACTERS'; // INVALID_CHARACTERS: the name holds a template token delimiter ('{' or '}').
}
