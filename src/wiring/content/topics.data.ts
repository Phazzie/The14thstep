// FILE: src/wiring/content/topics.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the topic options the person picks from.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: readonly string[] (RoomCopyConfig.topicOptions), 1..12 unique non-empty options
// STATUS: AUDITED

// STEP 1: The ten topic strings from the old app, carried verbatim (including "Staying clean when everything falls apart").
// STEP 2: Order is display order; choose_topic requires an exact match, so editing a string never breaks a stored meeting (the meeting stores the chosen text).
