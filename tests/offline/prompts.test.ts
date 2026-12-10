// FILE: tests/offline/prompts.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove every built prompt obeys the prompt rules.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/*-prompt.ts, prompt-sections.ts, transcript-context.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: built config, sample profiles, sample transcripts including crisisFlagged entries
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given every Interaction, When a character share prompt is built, Then no text matches a sentence-count pattern in digits or words, including forms like one-sentence.
// STEP 2: Given every Interaction, Then no prompt contains "include a physical action".
// STEP 3: Given any profile, Then no prompt contains its archetypeLabel.
// STEP 4: Given no memory notes, Then the memory section and its heading are absent; no prompt contains "none" as a section body.
// STEP 5: Given any prompt, Then voiceExamples appear exactly three times as written.
// STEP 6: Crisis text (D12): Given a transcript holding a crisisFlagged user_share and a crisis_script entry, Then neither text appears in any character share, close summary or expansion prompt.
// STEP 7: Intake text (D12): Given intakeSafetyLevel 'heavy' or 'crisis', Then mindText appears in no prompt; given 'normal', Then it may appear in the character share prompt's user_context section only.
// STEP 8: Room labels (D30): Given room_line entries in the context, Then they are labelled with PromptCopyConfig.roomSpeakerLabel, never with the person's display name.
// STEP 9: Heavy and reflect (D18): Given a heavy_ack beat, Then the heavy share's text is under the heavy_share heading; given reflect_back, hard_question or question, Then the latest meaningful user share is in the prompt.
// STEP 10: Scoring and expansion: Given the scoring prompt, Then the candidate sits under the candidate heading and it asks for the three JSON fields only; given the expansion prompt, Then the parent share sits under the parent_share heading.
// STEP 11: Summary context (D19): Given a meeting longer than contextEntryCount, Then the close summary prompt holds the whole meeting minus crisisFlagged entries.
// STEP 12: Memory prompt (D19): Given the memory-extraction prompt, Then it contains no user_share text and no mindText, contains the instruction forbidding quotes, has maxNotesToken and maxNoteCharsToken filled from LimitsConfig, and asks for {"notes":[...]}.
// STEP 13: Given the same inputs twice, Then the prompt text is identical (no clock or randomness).
