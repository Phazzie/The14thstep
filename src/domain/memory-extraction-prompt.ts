// FILE: src/domain/memory-extraction-prompt.ts
// LAYER: 1 - Domain
// PURPOSE: Build the request that drafts paraphrased memory notes from a finished meeting.
// ALLOWED IMPORTS: ../contracts/prompt.ts, ../contracts/character.ts (CharacterSlug), ../contracts/config.ts (PromptCopyConfig, AiCallConfig, LimitsConfig), ./prompt-sections.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: characterLines: readonly string[] (transcript-context.formatContext with window { maxEntries: null, includeUserLines: false }: character and room entries only, crisis-flagged entries dropped); userThemeHints: readonly string[] (NOT user words: the topic and the mood label only); seatedSlugs: readonly CharacterSlug[]; promptCopy: PromptCopyConfig (memoryInstruction, maxNotesToken, maxNoteCharsToken, sectionHeadings); aiCalls: AiCallConfig; limits: LimitsConfig (maxNotesPerMeeting, maxNoteChars)
// OUTPUTS: PromptRequest { purpose: 'memory_extraction', ... }
// STATUS: TRANSLATED

// SIGNATURE: buildMemoryExtractionPrompt(input: { characterLines: readonly string[]; userThemeHints: readonly string[]; seatedSlugs: readonly CharacterSlug[] }, promptCopy: PromptCopyConfig, aiCalls: AiCallConfig, limits: LimitsConfig): PromptRequest

import type { PromptRequest } from '../contracts/prompt';
import type { CharacterSlug } from '../contracts/character';
import type { AiCallConfig, LimitsConfig, PromptCopyConfig } from '../contracts/config';
import { renderSections } from './prompt-sections';

export function buildMemoryExtractionPrompt(
	input: { characterLines: readonly string[]; userThemeHints: readonly string[]; seatedSlugs: readonly CharacterSlug[] },
	promptCopy: PromptCopyConfig,
	aiCalls: AiCallConfig,
	limits: LimitsConfig
): PromptRequest {

// STEP 1: Privacy first: the person's own shares, their introduction and intake mindText are NOT placed in this prompt at all. The model can only paraphrase what characters said and the meeting's theme, so it cannot quote the person.
	// Only character and room lines, theme hints and slugs are inputs; the person's words are not.
// STEP 2: system = promptCopy.memoryInstruction with every promptCopy.maxNotesToken replaced by String(limits.maxNotesPerMeeting) and every promptCopy.maxNoteCharsToken replaced by String(limits.maxNoteChars), by plain global string replace. The copy forbids quoting anyone and asks for exactly the JSON shape {"notes":[{"kind","aboutSlug","text"}]}, the same shape xai-response-parser.ts requires.
	const withNotes = fillToken(promptCopy.memoryInstruction, promptCopy.maxNotesToken, String(limits.maxNotesPerMeeting));
	const system = fillToken(withNotes, promptCopy.maxNoteCharsToken, String(limits.maxNoteChars));
// STEP 3: user = renderSections([room_so_far: characterLines, topic: userThemeHints, character: seatedSlugs, one per line, as the only allowed aboutSlug values]).
	const user = renderSections(
		[
			{ key: 'room_so_far', body: input.characterLines },
			{ key: 'topic', body: input.userThemeHints },
			{ key: 'character', body: input.seatedSlugs }
		],
		promptCopy.sectionHeadings
	);
// STEP 4: maxOutputTokens / temperature from aiCalls.perPurpose.memory_extraction.
	const call = aiCalls.perPurpose.memory_extraction;
	return { purpose: 'memory_extraction', system, user, maxOutputTokens: call.maxOutputTokens, temperature: call.temperature };
}

/** Plain global replace through split/join (no regex, no '$' patterns). */
function fillToken(text: string, token: string, value: string): string {
	return token.length === 0 ? text : text.split(token).join(value);
}
// STEP 5: The reply is still untrusted: memory-note-filter.ts checks every draft before anything is saved. The caller (save-meeting-memory.ts) never builds this prompt when LimitsConfig.maxNotesPerViewer is 0, and never after a Stay close.
