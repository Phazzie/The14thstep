// FILE: src/domain/expansion-prompt.ts
// LAYER: 1 - Domain
// PURPOSE: Build the request that lets one character say more about a share they just gave.
// ALLOWED IMPORTS: ../contracts/prompt.ts, ../contracts/character.ts (CharacterProfile), ../contracts/transcript.ts (TranscriptEntry), ../contracts/config.ts (PromptCopyConfig, AiCallConfig), ./prompt-sections.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: profile: CharacterProfile; parent: TranscriptEntry (kind 'character_share', same speaker; parent.interaction is the Interaction it answered); contextLines: readonly string[] (transcript-context.formatContext with window { maxEntries: limits.contextEntryCount, includeUserLines: true }, crisis-flagged entries dropped); promptCopy: PromptCopyConfig (expansionInstruction, styleGuardrails, editorialChecks, sectionHeadings); aiCalls: AiCallConfig
// OUTPUTS: PromptRequest { purpose: 'expansion', ... }
// STATUS: TRANSLATED

// SIGNATURE: buildExpansionPrompt(profile: CharacterProfile, parent: TranscriptEntry, contextLines: readonly string[], promptCopy: PromptCopyConfig, aiCalls: AiCallConfig): PromptRequest

import type { PromptRequest } from '../contracts/prompt';
import type { CharacterProfile } from '../contracts/character';
import type { TranscriptEntry } from '../contracts/transcript';
import type { AiCallConfig, PromptCopyConfig } from '../contracts/config';
import { renderSections } from './prompt-sections';

export function buildExpansionPrompt(
	profile: CharacterProfile,
	parent: TranscriptEntry,
	contextLines: readonly string[],
	promptCopy: PromptCopyConfig,
	aiCalls: AiCallConfig
): PromptRequest {
	const headings = promptCopy.sectionHeadings;

// STEP 1: system: same character, voice_examples and style sections as character-share-prompt.ts (built from named fields; archetypeLabel never read).
	const character = [
		profile.name, profile.wound, profile.contradiction, profile.lie, profile.voiceNotes,
		profile.discomfortRegister, profile.programRelationship, profile.lostThing, profile.quirk, profile.cleanTimeLabel
	];
	const system = renderSections(
		[
			{ key: 'character', body: character },
			{ key: 'voice_examples', body: profile.voiceExamples },
			{ key: 'style', body: [...promptCopy.styleGuardrails, ...promptCopy.editorialChecks] }
		],
		headings
	);
// STEP 2: user: renderSections([room_so_far: contextLines, parent_share: parent.text, instruction: promptCopy.expansionInstruction]) — go deeper on the same moment, same voice, no new lesson. Intake mindText is never an input here.
	const user = renderSections(
		[
			{ key: 'room_so_far', body: contextLines },
			{ key: 'parent_share', body: [parent.text] },
			{ key: 'instruction', body: promptCopy.expansionInstruction }
		],
		headings
	);
// STEP 3: maxOutputTokens / temperature from aiCalls.perPurpose.expansion.
	const call = aiCalls.perPurpose.expansion;
	return { purpose: 'expansion', system, user, maxOutputTokens: call.maxOutputTokens, temperature: call.temperature };
}
// STEP 4: Banned in every generation prompt, asserted by tests/offline/prompts.test.ts: the profile's archetypeLabel (never read from the profile at all); any fixed sentence count in digits or words ('exactly 3 sentences', 'one-sentence', 'two sentences'); 'include a physical action'; any 'SECTION: none' or empty heading.
// archetypeLabel is never read: every profile field above is copied by name.
// STEP 5: The result goes through style-checker.ts, scoring and quality-gate.ts exactly like a share; the scorer's interaction is parent.interaction, and the expansion entry copies it. A parent with interaction null is not expandable (the caller returns EXPANSION_NOT_ALLOWED). Added or rejected, expand-share.ts puts the parent id in MeetingState.expansionAttemptedEntryIds, so the projector turns canExpand false and a repeat returns EXPANSION_NOT_ALLOWED.
