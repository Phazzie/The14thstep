// FILE: src/domain/character-share-prompt.ts
// LAYER: 1 - Domain
// PURPOSE: Build the generation request for one character's share at one beat.
// ALLOWED IMPORTS: ../contracts/prompt.ts, ../contracts/character.ts (CharacterProfile), ../contracts/beat.ts (Interaction), ../contracts/intake.ts (UserIntake), ../contracts/safety.ts (SafetyLevel), ../contracts/memory.ts (MemoryNote), ../contracts/config.ts (PromptCopyConfig, AiCallConfig, RoomCopyConfig, IntakeOptionsConfig), ./prompt-sections.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: profile: CharacterProfile; interaction: Interaction; contextLines: readonly string[] (from transcript-context.ts, crisis-flagged entries already dropped); intake: UserIntake; intakeSafetyLevel: SafetyLevel (MeetingState.intakeSafetyLevel); topic: string | null; notes: readonly MemoryNote[] (already capped to LimitsConfig.maxNotesInPrompt by load-memory-context); heavyAckEntryText: string | null (the heavy share at pendingHeavyAck.entryId; only for 'heavy_ack'); answeredShareText: string | null (the latest meaningful user share; only for 'reflect_back', 'hard_question' and 'question'); promptCopy: PromptCopyConfig; aiCalls: AiCallConfig; roomCopy: RoomCopyConfig (cleanTimePhrases); intakeOptions: IntakeOptionsConfig (moodOptions)
// OUTPUTS: PromptRequest { purpose: 'character_share', system, user, maxOutputTokens, temperature }
// STATUS: TRANSLATED

// SIGNATURE: buildCharacterSharePrompt(input: { profile; interaction; contextLines; intake; intakeSafetyLevel; topic; notes; heavyAckEntryText; answeredShareText }, promptCopy: PromptCopyConfig, aiCalls: AiCallConfig, roomCopy: RoomCopyConfig, intakeOptions: IntakeOptionsConfig): PromptRequest
// SIGNATURE: userContextLines(intake: UserIntake, intakeSafetyLevel: SafetyLevel, roomCopy: RoomCopyConfig, intakeOptions: IntakeOptionsConfig): string[] (added 2026-12-12, AUDIT R13-5)
// SIGNATURE: userContextText(lines: readonly string[]): string (added 2026-12-12, AUDIT R13-5)

import type { PromptRequest } from '../contracts/prompt';
import type { CharacterProfile, CharacterSlug } from '../contracts/character';
import type { Interaction } from '../contracts/beat';
import type { UserIntake } from '../contracts/intake';
import type { SafetyLevel } from '../contracts/safety';
import type { MemoryNote } from '../contracts/memory';
import type { AiCallConfig, IntakeOptionsConfig, PromptCopyConfig, RoomCopyConfig } from '../contracts/config';
import { renderSections } from './prompt-sections';

/** Interactions that answer the person's latest meaningful share. */
const ANSWERING_INTERACTIONS: readonly Interaction[] = ['reflect_back', 'hard_question', 'question'];

export function buildCharacterSharePrompt(
	input: {
		profile: CharacterProfile;
		interaction: Interaction;
		contextLines: readonly string[];
		intake: UserIntake;
		intakeSafetyLevel: SafetyLevel;
		topic: string | null;
		notes: readonly MemoryNote[];
		heavyAckEntryText: string | null;
		answeredShareText: string | null;
	},
	promptCopy: PromptCopyConfig,
	aiCalls: AiCallConfig,
	roomCopy: RoomCopyConfig,
	intakeOptions: IntakeOptionsConfig
): PromptRequest {
	const { profile, interaction, intake } = input;

// STEP 1: Section 'character': name, wound, contradiction, lie, voiceNotes, discomfortRegister, programRelationship, lostThing, quirk, cleanTimeLabel — each as its own line. archetypeLabel is NOT read; the builder copies fields by explicit name, never by spreading the profile.
	const character = [
		profile.name, profile.wound, profile.contradiction, profile.lie, profile.voiceNotes,
		profile.discomfortRegister, profile.programRelationship, profile.lostThing, profile.quirk, profile.cleanTimeLabel
	];
// STEP 2: Section 'voice_examples': the three voiceExamples lines, verbatim.
	const voiceExamples: readonly string[] = profile.voiceExamples;
// STEP 3: Section 'room_so_far': contextLines (empty list -> section omitted).
	const roomSoFar = input.contextLines;
// STEP 4: Section 'user_context': the person's displayName; the spoken clean-time phrase roomCopy.cleanTimePhrases[intake.cleanTime] (line omitted when ''); the mood label = the label of the intakeOptions.moodOptions entry whose value is intake.mood; (Changed 2026-12-12, AUDIT R10-3) the mood line is omitted when intake.mood is intakeOptions.unsaidMood; intake.mindText only when it is non-empty AND intakeSafetyLevel === 'normal' (heavy or crisis intake text never enters a prompt); answeredShareText when interaction is 'reflect_back', 'hard_question' or 'question' and the text is non-null.
//         (Changed 2026-12-12, AUDIT R13-5) The intake lines come from userContextLines, which start-meeting also reads, so the name is
//         safety-checked against the very lines a prompt places it beside.
	const userContext: string[] = userContextLines(intake, input.intakeSafetyLevel, roomCopy, intakeOptions);
	if (ANSWERING_INTERACTIONS.includes(interaction) && input.answeredShareText !== null) userContext.push(input.answeredShareText);
// STEP 5: Section 'heavy_share': heavyAckEntryText, only when interaction is 'heavy_ack', so the chair answers that share directly. Any other interaction, or null text -> omitted.
	const heavyShare: readonly string[] = interaction === 'heavy_ack' && input.heavyAckEntryText !== null ? [input.heavyAckEntryText] : [];
// STEP 6: The caller never passes crisis text in heavyAckEntryText or answeredShareText: a crisis-classified share is never heavy-acked and never meaningful (beat-completion.ts).
	// Crisis text never arrives here: the caller never passes a crisis-classified share.
// STEP 7: Section 'topic': the chosen topic, or omitted while topic is null.
	const topic: readonly string[] = input.topic === null ? [] : [input.topic];
// STEP 8: Section 'memory': each note's text as a callback line; only notes whose aboutSlug is null or equals profile.slug. No notes -> omitted. (Changed 2026-12-10, AUDIT Gate 3 T7) The slug filter is the exported pure helper notesForSpeaker; the caller selects its notes with selectPromptNotes (that filter first, then the maxNotesInPrompt cap) and marks exactly those ids used, so every note it marks is placed here.
	const memory = notesForSpeaker(input.notes, profile.slug).map((note) => note.text);
// STEP 9: Section 'instruction': promptCopy.interactionInstructions[interaction]. Section 'style': promptCopy.styleGuardrails then promptCopy.editorialChecks.
	const instruction = promptCopy.interactionInstructions[interaction];
	const style = [...promptCopy.styleGuardrails, ...promptCopy.editorialChecks];
// STEP 10: system = renderSections([character, voice_examples, style]); user = renderSections([room_so_far, user_context, heavy_share, topic, memory, instruction]). Both must be non-empty; the character and instruction sections always have content when content-validator passed at boot.
	const headings = promptCopy.sectionHeadings;
	const system = renderSections(
		[{ key: 'character', body: character }, { key: 'voice_examples', body: voiceExamples }, { key: 'style', body: style }],
		headings
	);
	const user = renderSections(
		[
			{ key: 'room_so_far', body: roomSoFar },
			{ key: 'user_context', body: userContext },
			{ key: 'heavy_share', body: heavyShare },
			{ key: 'topic', body: topic },
			{ key: 'memory', body: memory },
			{ key: 'instruction', body: instruction }
		],
		headings
	);
// STEP 11: Person-supplied values (displayName, shares, mindText) are placed as plain text and never run through token replacement, so they cannot inject template tokens; intake-validator.ts also rejects token delimiters in displayName.
	// Person-supplied values are placed above as plain array entries; no token replacement runs on them.
// STEP 12: Banned in every generation prompt, asserted by tests/offline/prompts.test.ts: the profile's archetypeLabel (never read from the profile at all); any fixed sentence count in digits or words ('exactly 3 sentences', 'one-sentence', 'two sentences'); 'include a physical action'; any 'SECTION: none' or empty heading.
	// archetypeLabel is never read: every profile field above is copied by name.
// STEP 13: maxOutputTokens and temperature come from aiCalls.perPurpose.character_share. No numbers or copy are written in this file.
	const call = aiCalls.perPurpose.character_share;
// STEP 14: Return the PromptRequest. Pure; cannot fail.
	return { purpose: 'character_share', system, user, maxOutputTokens: call.maxOutputTokens, temperature: call.temperature };
}

/** STEP 8 filter: the notes this speaker may see (room-wide themes and its own callbacks), in the given order. Pure. */
/** STEP 4's intake lines: name, clean-time phrase, mood label (not when unsaid), mindText (only when normal); '' lines are kept. */
export function userContextLines(intake: UserIntake, intakeSafetyLevel: SafetyLevel, roomCopy: RoomCopyConfig, intakeOptions: IntakeOptionsConfig): string[] {
	const lines: string[] = [intake.displayName, roomCopy.cleanTimePhrases[intake.cleanTime]];
	const mood = intakeOptions.moodOptions.find((option) => option.value === intake.mood);
	if (mood !== undefined && intake.mood !== intakeOptions.unsaidMood) lines.push(mood.label);
	if (intake.mindText.length > 0 && intakeSafetyLevel === 'normal') lines.push(intake.mindText);
	return lines;
}

/** The lines as prompt-sections places them: '' lines dropped, the rest one per line. */
export function userContextText(lines: readonly string[]): string {
	return lines.filter((line) => line.trim().length > 0).join('\n');
}

export function notesForSpeaker(notes: readonly MemoryNote[], slug: CharacterSlug): readonly MemoryNote[] {
	return notes.filter((note) => note.aboutSlug === null || note.aboutSlug === slug);
}

/** STEP 8 selection for the caller: filter to the speaker first, then keep the first maxNotesInPrompt (a value below 1 keeps none). Pure. */
export function selectPromptNotes(notes: readonly MemoryNote[], slug: CharacterSlug, maxNotesInPrompt: number): readonly MemoryNote[] {
	return notesForSpeaker(notes, slug).slice(0, Math.max(0, maxNotesInPrompt));
}
