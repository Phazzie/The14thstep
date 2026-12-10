// FILE: src/domain/room-line-renderer.ts
// LAYER: 1 - Domain
// PURPOSE: Render one scripted room line with its name tokens filled in.
// ALLOWED IMPORTS: ../contracts/beat.ts (RoomLineKey), ../contracts/config.ts (RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: lineKey: RoomLineKey; subjectName: string | null (the seated character's name for greet_character); displayName: string (for greet_user); roomCopy: RoomCopyConfig (roomLines, nameToken)
// OUTPUTS: string (non-empty)
// STATUS: AUDITED

// SIGNATURE: renderRoomLine(lineKey: RoomLineKey, subjectName: string | null, displayName: string, roomCopy: RoomCopyConfig): string

// STEP 1: Read the template roomCopy.roomLines[lineKey]. src/wiring/content-validator.ts guarantees at boot that every key exists and is non-empty, that only greet_character and greet_user contain roomCopy.nameToken, that no line holds any other token, and that the lines pass the style rules.
// STEP 2: greet_character: replace every roomCopy.nameToken with subjectName. greet_user: replace with displayName. Every other key: no replacement.
// STEP 3: Replace with a plain global string replace, never a regex built from the name, so a name with symbols cannot break the template. A displayName can never add a token, because intake-validator.ts rejects token delimiters in names.
// STEP 4: Return the rendered line. Room lines are scripted copy, persisted as room_line entries; a model never writes them.
