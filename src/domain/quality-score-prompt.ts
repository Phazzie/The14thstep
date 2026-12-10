// FILE: src/domain/quality-score-prompt.ts
// LAYER: 1 - Domain
// PURPOSE: Build the scoring request that judges one candidate share against its character.
// ALLOWED IMPORTS: ../contracts/prompt.ts, ../contracts/character.ts (CharacterProfile), ../contracts/beat.ts (Interaction), ../contracts/config.ts (PromptCopyConfig, AiCallConfig), ./prompt-sections.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: profile: CharacterProfile; interaction: Interaction (the beat's interaction for a share; parent.interaction from the parent TranscriptEntry for an expansion); candidate: string (the generated share, style-checked clean); promptCopy: PromptCopyConfig (scoringRubric, interactionInstructions, sectionHeadings); aiCalls: AiCallConfig
// OUTPUTS: PromptRequest { purpose: 'quality_score', ... }
// STATUS: TRANSLATED

// SIGNATURE: buildQualityScorePrompt(profile: CharacterProfile, interaction: Interaction, candidate: string, promptCopy: PromptCopyConfig, aiCalls: AiCallConfig): PromptRequest

import type { PromptRequest } from '../contracts/prompt';
import type { CharacterProfile } from '../contracts/character';
import type { Interaction } from '../contracts/beat';
import type { AiCallConfig, PromptCopyConfig } from '../contracts/config';
import { renderSections } from './prompt-sections';

export function buildQualityScorePrompt(
	profile: CharacterProfile,
	interaction: Interaction,
	candidate: string,
	promptCopy: PromptCopyConfig,
	aiCalls: AiCallConfig
): PromptRequest {

// STEP 1: system = promptCopy.scoringRubric verbatim. The copy asks for JSON {authenticity, voiceConsistency, therapySpeakDetected} with integer scores in QualityGateConfig.scoreMin..scoreMax and applies the cut-the-last-sentence test; this file writes no range and no rubric text.
	const system = promptCopy.scoringRubric;
// STEP 2: user = renderSections([character: name, voiceNotes and discomfortRegister; voice_examples: the three lines; instruction: promptCopy.interactionInstructions[interaction], so the scorer knows what the share was meant to do; candidate: the candidate text]).
	const user = renderSections(
		[
			{ key: 'character', body: [profile.name, profile.voiceNotes, profile.discomfortRegister] },
			{ key: 'voice_examples', body: profile.voiceExamples },
			{ key: 'instruction', body: promptCopy.interactionInstructions[interaction] },
			{ key: 'candidate', body: [candidate] }
		],
		promptCopy.sectionHeadings
	);
// STEP 3: archetypeLabel is never read. The candidate text is passed verbatim, never trimmed or summarized.
	// The candidate goes in as a one-entry list, so its text is not trimmed or changed.
// STEP 4: maxOutputTokens / temperature from aiCalls.perPurpose.quality_score (low temperature for stable scores lives in config, not here).
	const call = aiCalls.perPurpose.quality_score;
	return { purpose: 'quality_score', system, user, maxOutputTokens: call.maxOutputTokens, temperature: call.temperature };
}
// STEP 5: Parsing the reply is the adapter's job (xai-response-parser.ts returns AI_MALFORMED for anything that is not three valid fields in range).
