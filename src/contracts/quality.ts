// FILE: src/contracts/quality.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the verdict data that decides whether a generated share is allowed into the room.
// ALLOWED IMPORTS: none
// FORBIDDEN IMPORTS: every package and every other layer
// INPUTS: none (type definitions only)
// OUTPUTS: QualityScore, StyleViolation, GateVerdict, SkipReason
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

export interface QualityScore {
	authenticity: number; // Integer 0..10 from the scoring model. 10 = sounds like a real person in a real room. The gate requires >= QualityGateConfig.minAuthenticity (6).
	voiceConsistency: number; // Integer 0..10. 10 = unmistakably this character's voice. The gate requires >= minVoiceConsistency (6).
	therapySpeakDetected: boolean; // The scoring model's own judgment. Independent of the local blocklist check.
}

export interface StyleViolation {
	ruleId: string; // Id from StyleConfig, e.g. 'therapy.hold_space'. Stable across releases.
	kind: 'therapy_phrase' | 'ends_with_lesson' | 'names_emotion' | 'empty_text' | 'too_long' | 'prompt_echo';
}

export type SkipReason = 'QUALITY_REJECTED' | 'AI_REFUSED' | 'AI_EMPTY' | 'AI_MALFORMED'; // Why a character was skipped for a beat. Transient AI errors are NOT skip reasons; they leave the beat retryable.

export type GateVerdict =
	| { ship: true; score: QualityScore }
	| { ship: false; reason: 'QUALITY_REJECTED'; score: QualityScore | null; violations: readonly StyleViolation[] }; // score null = rejected locally before scoring.
