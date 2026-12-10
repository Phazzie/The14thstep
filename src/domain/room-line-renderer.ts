// FILE: src/domain/room-line-renderer.ts
// LAYER: 1 - Domain
// PURPOSE: Render one scripted room line with its name tokens filled in.
// ALLOWED IMPORTS: ../contracts/beat.ts (RoomLineKey), ../contracts/config.ts (RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: lineKey: RoomLineKey; subjectName: string | null (the seated character's name for greet_character); displayName: string (for greet_user); roomCopy: RoomCopyConfig (roomLines, nameToken)
// OUTPUTS: string (non-empty)
// STATUS: TRANSLATED

// SIGNATURE: renderRoomLine(lineKey: RoomLineKey, subjectName: string | null, displayName: string, roomCopy: RoomCopyConfig): string

import type { RoomLineKey } from '../contracts/beat';
import type { RoomCopyConfig } from '../contracts/config';

export function renderRoomLine(lineKey: RoomLineKey, subjectName: string | null, displayName: string, roomCopy: RoomCopyConfig): string {

// STEP 1: Read the template roomCopy.roomLines[lineKey]. src/wiring/content-validator.ts guarantees at boot that every key exists and is non-empty, that only greet_character and greet_user contain roomCopy.nameToken, that no line holds any other token, and that the lines pass the style rules.
	const template = roomCopy.roomLines[lineKey];
// STEP 2: greet_character: replace every roomCopy.nameToken with subjectName. greet_user: replace with displayName. Every other key: no replacement. (Changed 2026-12-10, AUDIT Gate 3 T3) greet_character with subjectName null fills the token with an empty name, so a raw token never reaches the room; the caller is expected to treat a missing subject as PLAN_INVALID before rendering.
	// GAP: the string-only signature cannot report a missing greet_character subject; run-scripted-beat STEP 2 should return PLAN_INVALID when beat.subjectSlug is not found instead of passing null.
	if (lineKey === 'greet_character') return fillToken(template, roomCopy.nameToken, subjectName ?? String());
	if (lineKey === 'greet_user') return fillToken(template, roomCopy.nameToken, displayName);
// STEP 3: Replace with a plain global string replace, never a regex built from the name, so a name with symbols cannot break the template. A displayName can never add a token, because intake-validator.ts rejects token delimiters in names.
	return template;
}

/** Plain global replace through split/join: no regex and no '$' replacement patterns, so any name is inserted literally. */
function fillToken(template: string, token: string, value: string): string {
	return token.length === 0 ? template : template.split(token).join(value);
}
// STEP 4: Return the rendered line. Room lines are scripted copy, persisted as room_line entries; a model never writes them.
// The caller persists the rendered line as a room_line entry.
