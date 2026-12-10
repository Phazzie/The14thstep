// FILE: src/wiring/content-validator.ts
// LAYER: 5 - Composition root
// PURPOSE: Check the text content in the built config against its contract rules.
// ALLOWED IMPORTS: src/contracts/boot.ts (BuiltConfig), src/contracts/config.ts, src/contracts/character.ts, src/contracts/beat.ts, src/contracts/intake.ts, src/contracts/errors.ts, src/contracts/result.ts
// FORBIDDEN IMPORTS: process.env, $env/*; src/infrastructure/*; src/application/*; src/presentation/*
// INPUTS: BuiltConfig from config-builder.ts (reads core.catalog, core.flow slug fields, core.roomCopy, core.promptCopy, core.crisis, core.safety, core.style, core.intakeOptions)
// OUTPUTS: Result<void, BootErrorCode>; on failure code CONTENT_INVALID and a message listing every rule id that failed (never content text)
// STATUS: AUDITED
// NOTE: Numeric ranges, seat counts and the lease budget are checked by tuning-validator.ts; this file checks text and identity only.

// STEP 1: Characters:
//   - catalog.core has exactly six profiles whose slugs are exactly marcus, heather, meechie, gemini, gypsy, chrystal, no duplicates, tier core
//   - every profile (core and visitor) has schemaVersion 1 and every string field within its length range in character.ts
//   - every voiceExamples is a three-tuple of distinct non-empty lines; none matches a placeholder pattern (TODO, TBD, lorem, "example line", "...", "[", "{", "xxx")
//   - visitor slugs all start with visitor- and are unique
//   - colorToken is uppercase #RRGGBB; avatarInitials 1..2 visible characters; every actionLines entry 1..160 chars
// STEP 2: Seat assignments:
//   - flow.coreSlugs equals catalog.core order; chairSlug, readerSlug, goodbyeSlug and every hardQuestionSlugs entry are core slugs; hardQuestionSlugs is non-empty
//   - every parallelStoryRules slug is core, every keyword lowercase and non-empty, ruleIds unique
// STEP 3: Room copy:
//   - every RoomLineKey present and non-empty; greet_character and greet_user contain nameToken
//   - every GatePromptKey present and non-empty; introductionTemplate contains nameToken
//   - cleanTimePhrases has a string for every CleanTimeChoice; introductionPartSeparator is a string (may be ' ', never containing a token)
//   - topicOptions has 1..12 unique non-empty strings; closeSummaryFallback non-empty
//   - every room line, gate prompt, closeSummaryFallback and the introduction template pass the style rules generated shares pass: no StyleConfig.therapyPhrases hit, no lessonEndingPhrases hit in the last sentence, no namedEmotionWords hit
// STEP 4: Stray tokens (D47): in room copy, crisis copy and prompt copy, every {word} token is a known token for that slice (roomCopy.nameToken and cleanTimeToken; crisis.nameToken; promptCopy.maxNotesToken and maxNoteCharsToken). Any other brace token is a failure, so nothing reaches a renderer unreplaced.
// STEP 5: Prompt copy:
//   - every Interaction key present in interactionInstructions and every PromptSectionKey (including candidate, parent_share, heavy_share) in sectionHeadings, each non-empty
//   - no interaction instruction, guardrail or editorial check contains a sentence count: digits or number words followed by "sentence(s)", or hyphenated forms like "one-sentence" / "two-sentence"
//   - none contains "include a physical action" (case-insensitive), and none mentions any archetypeLabel value
//   - memoryInstruction forbids quoting the user and contains both maxNotesToken and maxNoteCharsToken; roomSpeakerLabel is non-empty
// STEP 6: Crisis:
//   - responderSlug is core; responderLines, resourceLines and stayClosingLines are non-empty lists of non-empty lines
//   - no responderLines or stayClosingLines entry contains '\n' (each support beat stores its lines joined by '\n' and the renderer splits on '\n')
//   - resourceLines together contain "988", "741741", "1-800-662-4357" and "911"
//   - resourceTitle, choicePromptText, resumeLabel and stayLabel are non-empty; resumeLabel differs from stayLabel
// STEP 7: Safety and style:
//   - crisisRules non-empty; every rule phrase lowercase and non-empty; ruleIds unique across safety and style
//   - emptyRuleId and overLengthRuleId non-empty and distinct from every other style ruleId
// STEP 8: Intake options: cleanTimeOptions lists every CleanTimeChoice exactly once and moodOptions every MoodChoice exactly once, each label non-empty.
// STEP 9: Collect every failing rule id, then return CONTENT_INVALID with the list, or ok when none failed.
