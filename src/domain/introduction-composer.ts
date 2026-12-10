// FILE: src/domain/introduction-composer.ts
// LAYER: 1 - Domain
// PURPOSE: Compose the person's introduction line from the configured template.
// ALLOWED IMPORTS: ../contracts/intake.ts (UserIntake), ../contracts/config.ts (RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: intake: UserIntake (displayName, cleanTime); roomCopy: RoomCopyConfig (introductionTemplate, cleanTimePhrases, introductionPartSeparator, nameToken, cleanTimeToken)
// OUTPUTS: string (non-empty)
// STATUS: AUDITED

// SIGNATURE: composeIntroduction(intake: UserIntake, roomCopy: RoomCopyConfig): string

// STEP 1: Look up phrase = roomCopy.cleanTimePhrases[intake.cleanTime] (the record is keyed by CleanTimeChoice, so every choice has one); '' means say nothing about clean time (e.g. prefer_not_to_say).
// STEP 2: Split roomCopy.introductionTemplate at its first roomCopy.cleanTimeToken: namePart = the text before it, rest = the text after it. A template without the token is all namePart and rest ''.
// STEP 3: In namePart, replace roomCopy.nameToken with intake.displayName by plain global string replace; then trim its end.
// STEP 4: phrase non-empty -> line = namePart + roomCopy.introductionPartSeparator + phrase + rest. phrase '' -> line = namePart + rest, so no stray separator is left behind.
// STEP 5: Trim and return the line. content-validator checks at boot that the result reads cleanly for every CleanTimeChoice.
// STEP 6: The browser sends no text for the introduction intent; this server-side line is what the room hears, so the person's name is spoken back exactly as entered.
