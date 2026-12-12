// FILE: src/domain/intake-validator.ts
// LAYER: 1 - Domain
// PURPOSE: Turn an untrusted setup form into a stored UserIntake or a list of field issues.
// ALLOWED IMPORTS: ../contracts/intake.ts, ../contracts/config.ts (LimitsConfig, IntakeOptionsConfig, RoomCopyConfig), ./user-text-validator.ts (withoutDirectionCharacters; AUDIT R15-2)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: form: RawIntakeForm (every field unknown); limits: LimitsConfig (maxNameChars, maxMindChars); options: IntakeOptionsConfig (cleanTimeOptions, moodOptions); roomCopy: RoomCopyConfig (nameToken, cleanTimeToken)
// OUTPUTS: { ok: true; intake: UserIntake } | { ok: false; issues: readonly IntakeIssue[] } (issues non-empty, one per failing field, in form field order)
// STATUS: TRANSLATED

// SIGNATURE: validateIntake(form: RawIntakeForm, limits: LimitsConfig, options: IntakeOptionsConfig, roomCopy: RoomCopyConfig): { ok: true; intake: UserIntake } | { ok: false; issues: readonly IntakeIssue[] }
// SIGNATURE: collapseName(raw: string): string (added 2026-12-12, AUDIT R11-1: the trimmed, single-spaced name that is measured, stored and classified; direction characters removed, AUDIT R16-1)
// SIGNATURE: trimMindText(raw: string): string (added 2026-12-12, AUDIT R16-1: the mind text as it is measured, stored and classified)

import type { CleanTimeChoice, IntakeIssue, MoodChoice, RawIntakeForm, UserIntake } from '../contracts/intake';
import type { IntakeOptionsConfig, LimitsConfig, RoomCopyConfig } from '../contracts/config';
import { withoutDirectionCharacters } from './user-text-validator';

// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern): Postgres stores neither.
const UNSTORABLE = /[\u0000\p{Cs}]/u;
// A browser posts every textarea line break as CRLF; the page's counter counts it as one character, so the server does too. (AUDIT Y5)
const LINE_BREAK = /\r\n?/gu;

export function validateIntake(
	form: RawIntakeForm,
	limits: LimitsConfig,
	options: IntakeOptionsConfig,
	roomCopy: RoomCopyConfig
): { ok: true; intake: UserIntake } | { ok: false; issues: readonly IntakeIssue[] } {

// STEP 1: Start an empty issues list. Never throw; every bad field adds exactly one issue and validation continues so the form can show all problems at once.
	const issues: IntakeIssue[] = [];
// STEP 2: displayName: if not a string -> REQUIRED. Trim and collapse internal runs of whitespace to one space. If '' -> REQUIRED. If longer than limits.maxNameChars -> TOO_LONG (reject, never truncate).
	const displayName = readDisplayName(form.displayName, limits, roomCopy, issues);
// STEP 3: displayName token guard: the token delimiters are the first and the last character of roomCopy.nameToken and of roomCopy.cleanTimeToken (v1 '{' and '}'); content-validator checks that every configured token uses the same delimiters. A name containing any delimiter -> INVALID_CHARACTERS, so a name can never inject a template or prompt token. No delimiter is written in this file.
//         A name holding U+0000 or a lone surrogate -> INVALID_CHARACTERS too, because Postgres cannot store either in the intake jsonb. (Changed 2026-12-10, AUDIT Gate 4 G1)
	// Implemented in hasTokenDelimiter below; readDisplayName applies it after the REQUIRED and TOO_LONG checks.
// STEP 4: cleanTime: must be a string equal to one options.cleanTimeOptions[].value exactly (case-sensitive) -> else NOT_AN_OPTION (missing also NOT_AN_OPTION, because the form always posts one of the radios).
	const cleanTime: CleanTimeChoice | null = matchOption(form.cleanTime, options.cleanTimeOptions);
	if (cleanTime === null) issues.push({ field: 'cleanTime', code: 'NOT_AN_OPTION' });
// STEP 5: mood: same rule against options.moodOptions[].value -> else NOT_AN_OPTION.
	const mood: MoodChoice | null = matchOption(form.mood, options.moodOptions);
	if (mood === null) issues.push({ field: 'mood', code: 'NOT_AN_OPTION' });
// STEP 6: mindText is optional: undefined or null -> ''. Any other non-string -> NOT_AN_OPTION. Trim. If longer than limits.maxMindChars -> TOO_LONG. '' is valid and means the person chose not to say.
//         mindText holding U+0000 or a lone surrogate -> INVALID_CHARACTERS (checked after TOO_LONG), for the same reason as STEP 3. (Changed 2026-12-10, AUDIT Gate 4 G1)
//         Before trimming, every line break (CRLF or a lone CR) becomes LF, so the length matches the page's counter and the stored text
//         matches what the person saw. (Changed 2026-12-11, AUDIT Y5)
	const mindText = readMindText(form.mindText, limits, issues);
// STEP 7: listeningOnly: true only when the value is exactly 'on' or the boolean true; anything else (undefined, '', 'off') is false. Never an issue.
	const listeningOnly = form.listeningOnly === 'on' || form.listeningOnly === true;
// STEP 8: If issues is non-empty return { ok: false, issues }. Otherwise return { ok: true, intake: { schemaVersion: 1, displayName, cleanTime, mood, mindText, listeningOnly } }.
	if (issues.length > 0 || displayName === null || cleanTime === null || mood === null || mindText === null) {
		return { ok: false, issues };
	}
	return { ok: true, intake: { schemaVersion: 1, displayName, cleanTime, mood, mindText, listeningOnly } };
}

function readDisplayName(raw: unknown, limits: LimitsConfig, roomCopy: RoomCopyConfig, issues: IntakeIssue[]): string | null {
	if (typeof raw !== 'string') return addIssue(issues, 'displayName', 'REQUIRED');
	const name = collapseName(raw);
	// (Changed 2026-12-12, AUDIT R12-5) A name made only of characters that show nothing (zero-width, fillers, lone marks) is missing too.
	if (name.length === 0 || !VISIBLE.test(name)) return addIssue(issues, 'displayName', 'REQUIRED');
	if (name.length > limits.maxNameChars) return addIssue(issues, 'displayName', 'TOO_LONG');
	if (hasTokenDelimiter(name, roomCopy) || UNSTORABLE.test(name)) return addIssue(issues, 'displayName', 'INVALID_CHARACTERS');
	return name;
}

/** (Added 2026-12-12, AUDIT R11-1) The name as it is measured and stored: trimmed, every whitespace run one space. start-meeting
 *  classifies this same form, so padding can never push crisis words past the scanned window. */
/** At least one character that shows: not whitespace, a format character, a combining mark, a Hangul filler or the blank braille cell.
 *  (Changed 2026-12-12, AUDIT R13-3) Nor any default-ignorable code point, assigned or not (U+2065, U+FFF0, U+E0080). */
const VISIBLE = /[^\s\p{Cf}\p{M}\p{Z}\p{Default_Ignorable_Code_Point}\u115F\u1160\u3164\uFFA0\u2800]/u;

// (Changed 2026-12-12, AUDIT R15-2, R16-1) Direction characters are removed first, so the stored name shows as it reads and start-meeting
// classifies exactly the name that is stored.
export function collapseName(raw: string): string {
	return withoutDirectionCharacters(raw).trim().replace(/\s+/gu, ' ');
}

/** (Added 2026-12-12, AUDIT R16-1) Mind text as it is measured and stored: line breaks to LF, direction characters removed, ends trimmed.
 *  start-meeting classifies this same form. */
export function trimMindText(raw: string): string {
	return withoutDirectionCharacters(raw.replace(LINE_BREAK, '\n')).trim();
}

function hasTokenDelimiter(name: string, roomCopy: RoomCopyConfig): boolean {
	const delimiters: string[] = [];
	for (const token of [roomCopy.nameToken, roomCopy.cleanTimeToken]) {
		if (token.length === 0) continue;
		delimiters.push(token.charAt(0), token.charAt(token.length - 1));
	}
	return delimiters.some((delimiter) => name.includes(delimiter));
}

function matchOption<T extends string>(raw: unknown, choices: readonly { value: T }[]): T | null {
	if (typeof raw !== 'string') return null;
	const found = choices.find((choice) => choice.value === raw);
	return found === undefined ? null : found.value;
}

function readMindText(raw: unknown, limits: LimitsConfig, issues: IntakeIssue[]): string | null {
	if (raw === undefined || raw === null) return String(); // '' (the person chose not to say), written without a string literal.
	if (typeof raw !== 'string') return addIssue(issues, 'mindText', 'NOT_AN_OPTION');
	const text = trimMindText(raw); // (Changed 2026-12-12, AUDIT R15-2, R16-1)
	if (text.length > limits.maxMindChars) return addIssue(issues, 'mindText', 'TOO_LONG');
	if (UNSTORABLE.test(text)) return addIssue(issues, 'mindText', 'INVALID_CHARACTERS');
	return text;
}

function addIssue(issues: IntakeIssue[], field: IntakeIssue['field'], code: IntakeIssue['code']): null {
	issues.push({ field, code });
	return null;
}
// STEP 9: Safety classification of mindText is NOT done here; start-meeting.ts calls safety-classifier.ts on the accepted intake and passes the level to meeting-factory.ts. This file only checks shape.
//         (Changed 2026-12-11, AUDIT V6) start-meeting.ts now classifies the RAW mindText and name through safety-scan.ts BEFORE this validator runs (AUDIT X1, Y7, Z1), so refused text is heard too.
// Classification happens in start-meeting.ts through safety-classifier.ts.
// STEP 10: Privacy: the function never logs or echoes field values; IntakeIssue carries only the field name and code.
// No field value is logged or copied into an issue.
