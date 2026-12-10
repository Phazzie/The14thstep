// FILE: src/wiring/content/room-copy.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold every scripted line the room says that is not a character share.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: Omit<RoomCopyConfig, 'topicOptions'> (topicOptions comes from topics.data.ts)
// STATUS: AUDITED

// STEP 1: roomLines: one non-empty string per RoomLineKey, carried from the old meeting page copy:
//   - empty_chair
//   - moment_of_silence
//   - reading_setup
//   - introductions_header
//   - greet_character (contains {name})
//   - room_settles
//   - greet_user (contains {name})
//   - newcomer_nod
//   - keep_coming_back
// STEP 2: gatePrompts: one per GatePromptKey:
//   - introduce
//   - what_comes_up
//   - how_does_this_land
//   - anything_before_close
// STEP 3: introductionTemplate: the person's introduction, containing {name} and optionally {clean_time}.
// STEP 4: cleanTimePhrases: a Record keyed by every CleanTimeChoice (first_meeting, under_week, not_clean_now, under_month, under_year, one_to_five_years, over_five_years, prefer_not_to_say), so a missing phrase fails to compile; prefer_not_to_say maps to ''.
// STEP 5: introductionPartSeparator: ' ' (joins the name part and the clean-time part of the introduction).
// STEP 6: closeSummaryFallback: scripted closing reflection used when generation fails; never ''.
// STEP 7: nameToken '{name}' and cleanTimeToken '{clean_time}'; no other brace token appears in this file.
// STEP 8: No therapy-speak, no lesson endings: content-validator.ts checks these lines against the same style rules as generated shares.
