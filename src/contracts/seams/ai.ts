// FILE: src/contracts/seams/ai.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the vendor-neutral socket through which every model call passes.
// ALLOWED IMPORTS: ../prompt.ts, ../quality.ts, ../memory.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package (no xAI, OpenAI or Anthropic types); every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: AiSeam, GeneratedText
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/fixture-ai.ts, src/infrastructure/real/xai-ai.ts (Grok in v1; provisional)
// RULES: Never returns '...' or placeholder text as success. Never invents fallback text on failure. The caller decides what a failure means.

import type { PromptRequest } from '../prompt';
import type { QualityScore } from '../quality';
import type { DraftNote } from '../memory';
import type { Result } from '../result';
import type { AiErrorCode } from '../errors';

export interface GeneratedText {
	text: string; // Trimmed, non-empty. Raw model prose; not yet style-checked or scored.
}

export interface AiSeam {
	/** purpose must be 'character_share' | 'close_summary' | 'expansion'. */
	generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>>;
	/** purpose must be 'quality_score'. Returns integers 0..10; anything else is AI_MALFORMED. */
	scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>>;
	/** purpose must be 'memory_extraction'. Returns 0..n drafts; [] is a valid success. */
	extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>>;
}
