// FILE: src/domain/quality-gate.ts
// LAYER: 1 - Domain
// PURPOSE: Decide whether a scored, style-checked share may enter the room.
// ALLOWED IMPORTS: ../contracts/quality.ts, ../contracts/config.ts (QualityGateConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: score: QualityScore | null (null = rejected before scoring); violations: readonly StyleViolation[]; quality: QualityGateConfig (minAuthenticity, minVoiceConsistency, rejectWhenModelFlagsTherapySpeak, scoreMin, scoreMax)
// OUTPUTS: GateVerdict
// STATUS: TRANSLATED

// SIGNATURE: judgeShare(score: QualityScore | null, violations: readonly StyleViolation[], quality: QualityGateConfig): GateVerdict

import type { GateVerdict, QualityScore, StyleViolation } from '../contracts/quality';
import type { QualityGateConfig } from '../contracts/config';

export function judgeShare(score: QualityScore | null, violations: readonly StyleViolation[], quality: QualityGateConfig): GateVerdict {

// STEP 1: If violations is non-empty -> { ship: false, reason: 'QUALITY_REJECTED', score, violations }. Local style failures always win.
	if (violations.length > 0) return { ship: false, reason: 'QUALITY_REJECTED', score, violations };
// STEP 2: If score is null -> reject with score null (the caller only passes null when it skipped scoring because of violations; null with no violations is still a reject, fail closed).
	if (score === null) return { ship: false, reason: 'QUALITY_REJECTED', score: null, violations };
// STEP 3: Validate the score: authenticity and voiceConsistency are integers within quality.scoreMin..quality.scoreMax inclusive; anything else is a reject (the adapter should already have returned AI_MALFORMED). No score range is written in this file.
	if (!inRange(score.authenticity, quality) || !inRange(score.voiceConsistency, quality)) {
		return { ship: false, reason: 'QUALITY_REJECTED', score, violations };
	}
// STEP 4: authenticity < quality.minAuthenticity -> reject. voiceConsistency < quality.minVoiceConsistency -> reject. Both bars are 6, locked by the owner on 2026-10-23; the gate never lowers them to fill silence.
	if (score.authenticity < quality.minAuthenticity || score.voiceConsistency < quality.minVoiceConsistency) {
		return { ship: false, reason: 'QUALITY_REJECTED', score, violations };
	}
// STEP 5: score.therapySpeakDetected && quality.rejectWhenModelFlagsTherapySpeak -> reject.
	if (score.therapySpeakDetected && quality.rejectWhenModelFlagsTherapySpeak) {
		return { ship: false, reason: 'QUALITY_REJECTED', score, violations };
	}
// STEP 6: Otherwise -> { ship: true, score }.
	return { ship: true, score };
}

function inRange(value: number, quality: QualityGateConfig): boolean {
	return Number.isInteger(value) && value >= quality.scoreMin && value <= quality.scoreMax;
}
// STEP 7: The caller (run-character-beat) retries up to QualityGateConfig.maxCandidatesPerBeat candidates; after the last reject it commits character_skipped QUALITY_REJECTED. Rejected text is never stored, shown, or logged.
