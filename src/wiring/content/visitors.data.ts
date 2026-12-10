// FILE: src/wiring/content/visitors.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the visitor pool the guest seats are drawn from.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: readonly CharacterProfile[] with tier visitor, slugs visitor-<key>, length >= MeetingFlowConfig.visitorSeatCount (v1 1), checked by tuning-validator.ts
// STATUS: AUDITED

// STEP 1: One CharacterProfile per visitor, same field rules as characters.data.ts, slug visitor-<lowercase key>.
// STEP 2: Values carried over verbatim from the old repo's visitor definitions; three real voiceExamples each; nothing invented.
// STEP 3: If the old repo has fewer complete visitors than visitorSeatCount, Gate 3 stops and asks the owner for profiles rather than writing them.
// STEP 4: A seated visitor's profile is snapshotted into Roster.visitorProfiles at creation, so editing this file never changes a meeting already started.
