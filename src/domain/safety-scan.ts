// FILE: src/domain/safety-scan.ts
// LAYER: 1 - Domain
// PURPOSE: Classify user text of any length within a bounded amount of work.
// ALLOWED IMPORTS: ../contracts/safety.ts (SafetyAssessment), ../contracts/config.ts (SafetyConfig, LimitsConfig), ./safety-classifier.ts (classifySafety)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (raw user text, trimmed but NOT yet length-checked: an over-long share or intake mindText is classified too); safety: SafetyConfig; limits: LimitsConfig (safetyScanWindowChars, safetyScanOverlapChars, safetyScanMaxWindows)
// OUTPUTS: SafetyAssessment { level, matchedRuleIds }
// STATUS: TRANSLATED
// NOTE: Added 2026-12-11 (AUDIT X1). Callers classify BEFORE length validation, so a crisis line in text that is then refused as too long
//       or invalid still starts crisis support. The rejected text itself is never stored.

// SIGNATURE: classifyAnyLength(text: string, safety: SafetyConfig, limits: LimitsConfig): SafetyAssessment
// SIGNATURE: louder(first: SafetyAssessment, second: SafetyAssessment): SafetyAssessment (moved here from start-meeting 2026-12-12, AUDIT R13-4)

import type { SafetyAssessment } from '../contracts/safety';
import type { LimitsConfig, SafetyConfig } from '../contracts/config';
import { classifySafety } from './safety-classifier';

export function classifyAnyLength(text: string, safety: SafetyConfig, limits: LimitsConfig): SafetyAssessment {
// STEP 1: Text no longer than limits.safetyScanWindowChars -> classifySafety(text, safety) unchanged. Boot requires the window to be at least maxShareInputChars and maxMindChars, so every text a validator accepts takes this path and gets exactly the classifier's answer.
	const size = limits.safetyScanWindowChars;
	if (text.length <= size) return classifySafety(text, safety);
// STEP 2: Longer text is cut into windows of safetyScanWindowChars characters, each starting safetyScanWindowChars - safetyScanOverlapChars after the last (the last window ends at the end of the text), so a phrase or word window shorter than the overlap lies whole inside one window. A cut can split a word at a window's edge; the overlap holds that word whole in the neighbouring window, and a fragment read as a word can only add a match (a false positive shows support).
	const step = size - limits.safetyScanOverlapChars;
	const last = text.length - size;
	const needed = Math.ceil(last / step) + 1;
// STEP 3: When more than safetyScanMaxWindows windows are needed, classify only the first (max - floor(max / 2)) windows from the start and the last floor(max / 2) windows from the end (head and tail), so the work per request is bounded however long the text is.
	const limit = limits.safetyScanMaxWindows;
	const tail = needed > limit ? limit >> 1 : 0;
	const head = needed > limit ? limit - tail : needed;
	const starts = new Set<number>();
	for (let i = 0; i < head; i += 1) starts.add(Math.min(i * step, last));
	for (let j = 0; j < tail; j += 1) starts.add(last - j * step);
// STEP 4: Combine: any window crisis -> { level: 'crisis', matchedRuleIds: every crisis rule id, first-seen order, no duplicates }; else any heavy -> heavy the same way; else normal with []. Only rule ids leave this file, never the text.
	const crisis = new Set<string>();
	const heavy = new Set<string>();
	for (const start of starts) {
		const window = classifySafety(text.slice(start, start + size), safety);
		for (const id of window.matchedRuleIds) (window.level === 'crisis' ? crisis : heavy).add(id);
	}
	if (crisis.size > 0) return { level: 'crisis', matchedRuleIds: [...crisis] };
	if (heavy.size > 0) return { level: 'heavy', matchedRuleIds: [...heavy] };
	return { level: 'normal', matchedRuleIds: [] };
}

/**
 * (Added 2026-12-12, AUDIT R16-1) Callers classify the text exactly as it will be stored (direction characters removed). When the text as
 * typed held direction characters, it is read once more as typed, laid out as a browser would have shown it, so the intent behind a
 * reversed or reordered spelling is heard too; otherwise this extra reading is normal and costs nothing.
 */
export function directionReading(typed: unknown, safety: SafetyConfig, limits: LimitsConfig): SafetyAssessment {
// STEP 5 (added 2026-12-12, AUDIT R16-1, R17-7): directionReading: text that is not a string, or holds no Unicode Bidi_Control character,
//         reads normal with no work; any other text as typed is classified by classifyAnyLength (whose classifier reads it in display order).
	if (typeof typed !== 'string' || !/\p{Bidi_Control}/u.test(typed)) return { level: 'normal', matchedRuleIds: [] };
	return classifyAnyLength(typed, safety, limits);
}

/** The louder of two assessments (crisis over heavy over normal); the first wins a tie. Shared by start-meeting and submit-user-share. */
export function louder(first: SafetyAssessment, second: SafetyAssessment): SafetyAssessment {
// STEP 6 (AUDIT R13-2, R17-7): louder: crisis beats heavy beats normal; on a tie the first assessment is returned unchanged.
	if (first.level === 'crisis' || second.level === 'normal') return first;
	if (second.level === 'crisis' || first.level === 'normal') return second;
	return first;
}
