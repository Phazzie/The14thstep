// FILE: src/domain/intake-validator.ts
// LAYER: 1 - Domain
// PURPOSE: Turn an untrusted setup form into a stored UserIntake or a list of field issues.
// ALLOWED IMPORTS: ../contracts/intake.ts, ../contracts/config.ts (LimitsConfig, IntakeOptionsConfig, RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: form: RawIntakeForm (every field unknown); limits: LimitsConfig (maxNameChars, maxMindChars); options: IntakeOptionsConfig (cleanTimeOptions, moodOptions); roomCopy: RoomCopyConfig (nameToken, cleanTimeToken)
// OUTPUTS: { ok: true; intake: UserIntake } | { ok: false; issues: readonly IntakeIssue[] } (issues non-empty, one per failing field, in form field order)
// STATUS: AUDITED

// SIGNATURE: validateIntake(form: RawIntakeForm, limits: LimitsConfig, options: IntakeOptionsConfig, roomCopy: RoomCopyConfig): { ok: true; intake: UserIntake } | { ok: false; issues: readonly IntakeIssue[] }

// STEP 1: Start an empty issues list. Never throw; every bad field adds exactly one issue and validation continues so the form can show all problems at once.
// STEP 2: displayName: if not a string -> REQUIRED. Trim and collapse internal runs of whitespace to one space. If '' -> REQUIRED. If longer than limits.maxNameChars -> TOO_LONG (reject, never truncate).
// STEP 3: displayName token guard: the token delimiters are the first and the last character of roomCopy.nameToken and of roomCopy.cleanTimeToken (v1 '{' and '}'); content-validator checks that every configured token uses the same delimiters. A name containing any delimiter -> INVALID_CHARACTERS, so a name can never inject a template or prompt token. No delimiter is written in this file.
// STEP 4: cleanTime: must be a string equal to one options.cleanTimeOptions[].value exactly (case-sensitive) -> else NOT_AN_OPTION (missing also NOT_AN_OPTION, because the form always posts one of the radios).
// STEP 5: mood: same rule against options.moodOptions[].value -> else NOT_AN_OPTION.
// STEP 6: mindText is optional: undefined or null -> ''. Any other non-string -> NOT_AN_OPTION. Trim. If longer than limits.maxMindChars -> TOO_LONG. '' is valid and means the person chose not to say.
// STEP 7: listeningOnly: true only when the value is exactly 'on' or the boolean true; anything else (undefined, '', 'off') is false. Never an issue.
// STEP 8: If issues is non-empty return { ok: false, issues }. Otherwise return { ok: true, intake: { schemaVersion: 1, displayName, cleanTime, mood, mindText, listeningOnly } }.
// STEP 9: Safety classification of mindText is NOT done here; start-meeting.ts calls safety-classifier.ts on the accepted intake and passes the level to meeting-factory.ts. This file only checks shape.
// STEP 10: Privacy: the function never logs or echoes field values; IntakeIssue carries only the field name and code.
