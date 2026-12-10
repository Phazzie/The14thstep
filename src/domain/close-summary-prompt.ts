// FILE: src/domain/close-summary-prompt.ts
// LAYER: 1 - Domain
// PURPOSE: Build the request for the closing reflection the person reads after the meeting.
// ALLOWED IMPORTS: ../contracts/prompt.ts, ../contracts/config.ts (PromptCopyConfig, AiCallConfig), ./prompt-sections.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: contextLines: readonly string[] (transcript-context.formatContext with window { maxEntries: null, includeUserLines: true }: the whole meeting, crisis-flagged entries dropped); topic: string | null; displayName: string; promptCopy: PromptCopyConfig (summaryInstruction, styleGuardrails, sectionHeadings); aiCalls: AiCallConfig
// OUTPUTS: PromptRequest { purpose: 'close_summary', ... }
// STATUS: TRANSLATED

// SIGNATURE: buildCloseSummaryPrompt(contextLines: readonly string[], topic: string | null, displayName: string, promptCopy: PromptCopyConfig, aiCalls: AiCallConfig): PromptRequest

import type { PromptRequest } from '../contracts/prompt';
import type { AiCallConfig, PromptCopyConfig } from '../contracts/config';
import { renderSections } from './prompt-sections';

export function buildCloseSummaryPrompt(
	contextLines: readonly string[],
	topic: string | null,
	displayName: string,
	promptCopy: PromptCopyConfig,
	aiCalls: AiCallConfig
): PromptRequest {

// STEP 1: system = renderSections([instruction: promptCopy.summaryInstruction, style: promptCopy.styleGuardrails]).
	const system = renderSections(
		[{ key: 'instruction', body: promptCopy.summaryInstruction }, { key: 'style', body: promptCopy.styleGuardrails }],
		promptCopy.sectionHeadings
	);
// STEP 2: user = renderSections([topic, room_so_far: contextLines, user_context: displayName]). Empty sections omitted. Intake mindText is never an input here, and crisis text never reaches contextLines.
	const user = renderSections(
		[
			{ key: 'topic', body: topic === null ? [] : [topic] },
			{ key: 'room_so_far', body: contextLines },
			{ key: 'user_context', body: [displayName] }
		],
		promptCopy.sectionHeadings
	);
// STEP 3: The summary is addressed to the person in plain language; no lesson, no therapy-speak, no diagnosis — enforced by the same style-checker.ts on the result before it ships.
// STEP 4: maxOutputTokens / temperature from aiCalls.perPurpose.close_summary.
	const call = aiCalls.perPurpose.close_summary;
	return { purpose: 'close_summary', system, user, maxOutputTokens: call.maxOutputTokens, temperature: call.temperature };
}
// STEP 5: If the model fails or the text fails the style check, close-meeting.ts uses RoomCopyConfig.closeSummaryFallback; it stores either text as one 'closing_summary' entry. This builder knows nothing about fallbacks or storage.
// STEP 6: Never called after a Stay close: that close is scripted and has no AI summary.
