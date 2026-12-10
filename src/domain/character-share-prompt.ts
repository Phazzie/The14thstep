// FILE: src/domain/character-share-prompt.ts
// LAYER: 1 - Domain
// PURPOSE: Build the generation request for one character's share at one beat.
// ALLOWED IMPORTS: ../contracts/prompt.ts, ../contracts/character.ts (CharacterProfile), ../contracts/beat.ts (Interaction), ../contracts/intake.ts (UserIntake), ../contracts/safety.ts (SafetyLevel), ../contracts/memory.ts (MemoryNote), ../contracts/config.ts (PromptCopyConfig, AiCallConfig, RoomCopyConfig, IntakeOptionsConfig), ./prompt-sections.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: profile: CharacterProfile; interaction: Interaction; contextLines: readonly string[] (from transcript-context.ts, crisis-flagged entries already dropped); intake: UserIntake; intakeSafetyLevel: SafetyLevel (MeetingState.intakeSafetyLevel); topic: string | null; notes: readonly MemoryNote[] (already capped to LimitsConfig.maxNotesInPrompt by load-memory-context); heavyAckEntryText: string | null (the heavy share at pendingHeavyAck.entryId; only for 'heavy_ack'); answeredShareText: string | null (the latest meaningful user share; only for 'reflect_back', 'hard_question' and 'question'); promptCopy: PromptCopyConfig; aiCalls: AiCallConfig; roomCopy: RoomCopyConfig (cleanTimePhrases); intakeOptions: IntakeOptionsConfig (moodOptions)
// OUTPUTS: PromptRequest { purpose: 'character_share', system, user, maxOutputTokens, temperature }
// STATUS: AUDITED

// SIGNATURE: buildCharacterSharePrompt(input: { profile; interaction; contextLines; intake; intakeSafetyLevel; topic; notes; heavyAckEntryText; answeredShareText }, promptCopy: PromptCopyConfig, aiCalls: AiCallConfig, roomCopy: RoomCopyConfig, intakeOptions: IntakeOptionsConfig): PromptRequest

// STEP 1: Section 'character': name, wound, contradiction, lie, voiceNotes, discomfortRegister, programRelationship, lostThing, quirk, cleanTimeLabel — each as its own line. archetypeLabel is NOT read; the builder copies fields by explicit name, never by spreading the profile.
// STEP 2: Section 'voice_examples': the three voiceExamples lines, verbatim.
// STEP 3: Section 'room_so_far': contextLines (empty list -> section omitted).
// STEP 4: Section 'user_context': the person's displayName; the spoken clean-time phrase roomCopy.cleanTimePhrases[intake.cleanTime] (line omitted when ''); the mood label = the label of the intakeOptions.moodOptions entry whose value is intake.mood; intake.mindText only when it is non-empty AND intakeSafetyLevel === 'normal' (heavy or crisis intake text never enters a prompt); answeredShareText when interaction is 'reflect_back', 'hard_question' or 'question' and the text is non-null.
// STEP 5: Section 'heavy_share': heavyAckEntryText, only when interaction is 'heavy_ack', so the chair answers that share directly. Any other interaction, or null text -> omitted.
// STEP 6: The caller never passes crisis text in heavyAckEntryText or answeredShareText: a crisis-classified share is never heavy-acked and never meaningful (beat-completion.ts).
// STEP 7: Section 'topic': the chosen topic, or omitted while topic is null.
// STEP 8: Section 'memory': each note's text as a callback line; only notes whose aboutSlug is null or equals profile.slug. No notes -> omitted.
// STEP 9: Section 'instruction': promptCopy.interactionInstructions[interaction]. Section 'style': promptCopy.styleGuardrails then promptCopy.editorialChecks.
// STEP 10: system = renderSections([character, voice_examples, style]); user = renderSections([room_so_far, user_context, heavy_share, topic, memory, instruction]). Both must be non-empty; the character and instruction sections always have content when content-validator passed at boot.
// STEP 11: Person-supplied values (displayName, shares, mindText) are placed as plain text and never run through token replacement, so they cannot inject template tokens; intake-validator.ts also rejects token delimiters in displayName.
// STEP 12: Banned in every generation prompt, asserted by tests/offline/prompts.test.ts: the profile's archetypeLabel (never read from the profile at all); any fixed sentence count in digits or words ('exactly 3 sentences', 'one-sentence', 'two sentences'); 'include a physical action'; any 'SECTION: none' or empty heading.
// STEP 13: maxOutputTokens and temperature come from aiCalls.perPurpose.character_share. No numbers or copy are written in this file.
// STEP 14: Return the PromptRequest. Pure; cannot fail.
