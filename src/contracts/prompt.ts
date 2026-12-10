// FILE: src/contracts/prompt.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the vendor-neutral prompt shape that passes from domain builders to the AI seam.
// ALLOWED IMPORTS: none
// FORBIDDEN IMPORTS: every package and every other layer
// INPUTS: none (type definitions only)
// OUTPUTS: PromptPurpose, PromptRequest
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

export type PromptPurpose = 'character_share' | 'quality_score' | 'close_summary' | 'memory_extraction' | 'expansion';

export interface PromptRequest {
	purpose: PromptPurpose; // Lets the adapter pick its output parser and lets telemetry count calls. Never sent to the model as text.
	system: string; // Non-empty. Assembled only by src/domain/*-prompt.ts. Contains no empty 'SECTION: none' blocks, no archetype label, no fixed sentence count.
	user: string; // Non-empty.
	maxOutputTokens: number; // Integer >= 1. From AiCallConfig per purpose.
	temperature: number; // 0..2 inclusive. From AiCallConfig per purpose.
}
