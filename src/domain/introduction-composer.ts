// FILE: src/domain/introduction-composer.ts
// LAYER: 1 - Domain
// PURPOSE: Compose the person's introduction line from the configured template.
// ALLOWED IMPORTS: ../contracts/intake.ts (UserIntake), ../contracts/config.ts (RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: intake: UserIntake (displayName, cleanTime); roomCopy: RoomCopyConfig (introductionTemplate, cleanTimePhrases, introductionPartSeparator, nameToken, cleanTimeToken)
// OUTPUTS: string (non-empty)
// STATUS: TRANSLATED

// SIGNATURE: composeIntroduction(intake: UserIntake, roomCopy: RoomCopyConfig): string

import type { UserIntake } from '../contracts/intake';
import type { RoomCopyConfig } from '../contracts/config';

export function composeIntroduction(intake: UserIntake, roomCopy: RoomCopyConfig): string {

// STEP 1: Look up phrase = roomCopy.cleanTimePhrases[intake.cleanTime] (the record is keyed by CleanTimeChoice, so every choice has one); '' means say nothing about clean time (e.g. prefer_not_to_say).
	const phrase = roomCopy.cleanTimePhrases[intake.cleanTime];
// STEP 2: Split roomCopy.introductionTemplate at its first roomCopy.cleanTimeToken: namePart = the text before it, rest = the text after it. A template without the token is all namePart and rest ''. (Changed 2026-12-10, AUDIT Gate 3 T2) A template without the token says nothing about clean time: the phrase is not used, so no text is ever glued on after the template's final punctuation.
	const template = roomCopy.introductionTemplate;
	const tokenAt = roomCopy.cleanTimeToken.length > 0 ? template.indexOf(roomCopy.cleanTimeToken) : -1;
	const rawNamePart = tokenAt < 0 ? template : template.slice(0, tokenAt);
	// With no token, rest is the empty tail of the template.
	const rawRest = tokenAt < 0 ? template.slice(template.length) : template.slice(tokenAt + roomCopy.cleanTimeToken.length);
// STEP 3: In namePart, replace roomCopy.nameToken with intake.displayName by plain global string replace; then trim its end. (Changed 2026-12-10, AUDIT Gate 3 T2) Replace roomCopy.nameToken the same way in rest too, so a {name} after the clean-time token is never left raw.
	const filled = fillName(rawNamePart, roomCopy.nameToken, intake.displayName);
	const namePart = filled.trimEnd();
	const rest = fillName(rawRest, roomCopy.nameToken, intake.displayName);
// STEP 4: phrase non-empty -> line = namePart + roomCopy.introductionPartSeparator + phrase + rest. phrase '' -> line = namePart + rest, so no stray separator is left behind. (Changed 2026-12-10, AUDIT Gate 3 T2) The phrase counts as non-empty only when the template holds the clean-time token (STEP 2).
	// A template without the clean-time token never takes the phrase (STEP 2 change, T2).
	const line = phrase.length > 0 && tokenAt >= 0 ? namePart + roomCopy.introductionPartSeparator + phrase + rest : namePart + rest;
// STEP 5: Trim and return the line. content-validator checks at boot that the result reads cleanly for every CleanTimeChoice.
	return line.trim();
}

/** Plain global replace through split/join: no regex and no '$' patterns, so the name is inserted literally. */
function fillName(text: string, token: string, name: string): string {
	return token.length > 0 ? text.split(token).join(name) : text;
}
// STEP 6: The browser sends no text for the introduction intent; this server-side line is what the room hears, so the person's name is spoken back exactly as entered.
