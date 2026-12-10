// FILE: src/wiring/content/characters.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the six core character profiles as data.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: readonly CharacterProfile[] of length 6, in seat order: marcus, heather, meechie, gemini, gypsy, chrystal
// STATUS: AUDITED

// STEP 1: One CharacterProfile per core slug, schemaVersion 1, tier core:
//   - marcus (chair, opens, asks the topic, closes, crisis responder)
//   - heather (group goodbye)
//   - meechie (hard-question candidate)
//   - gemini
//   - gypsy
//   - chrystal (reader)
// STEP 2: Field contents, each from the owner's existing character data, carried over verbatim (no rewriting, no new lines invented by an agent):
//   - name: display name
//   - wound, contradiction, lie, voiceNotes, discomfortRegister, programRelationship, lostThing, quirk: the owner's character bible text, within the length limits in character.ts
//   - voiceExamples: exactly three real lines this character says out loud, copied verbatim from the old repo's character seed; never placeholders
//   - archetypeLabel: editorial label only; never reaches a prompt
//   - cleanTimeLabel, colorToken (#RRGGBB uppercase), avatarInitials
//   - actionLines: scripted third-person nonverbal lines from the old app's action list for that character, or [] if none
// STEP 3: Gate 3 fills the values by copying from the old repo character seed; any field the old repo lacks is flagged to the owner, never invented.
// STEP 4: content-validator.ts checks this file at boot (seat roles live in seat-assignments.data.ts, not here); changing a character means editing this file and running tests/offline.
