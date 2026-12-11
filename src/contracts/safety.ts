// FILE: src/contracts/safety.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the safety data for user text, from its risk level to the one record of crisis progress.
// ALLOWED IMPORTS: ./ids.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: SafetyLevel, SafetyAssessment, CrisisTrigger, CrisisState
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { EntryId } from './ids';

export type SafetyLevel = 'normal' | 'heavy' | 'crisis'; // Triage only. Never a diagnosis. crisis outranks heavy outranks normal.

export interface SafetyAssessment {
	level: SafetyLevel;
	matchedRuleIds: readonly string[]; // Rule ids from SafetyConfig (e.g. 'crisis.kill_myself'). Never the user's words. [] when level = 'normal'.
}

/** What started crisis support. Carries no user prose; text is loaded server-side from the source when needed. */
export type CrisisTrigger =
	| { source: 'intake' } // intake.mindText classified as crisis at meeting creation.
	| { source: 'user_share'; entryId: EntryId } // A persisted user share classified as crisis.
	| { source: 'help_request' }; // The user pressed "I need help now".

/**
 * The ONE definition of crisis progress. Only src/domain/crisis-transition.ts changes these fields; every caller and test uses these meanings.
 * Lifecycle: enterCrisis -> crisis_support shown (markSupportShown) -> crisis_choice -> resume (resumeFromCrisis) or stay (stayWithSupport, which closes the meeting gently).
 */
export interface CrisisState {
	active: boolean; // Set true by enterCrisis. Set false by resumeFromCrisis or stayWithSupport. Nothing else changes it. stayWithSupport also sets MeetingState.cursor = plan.length, status 'finished' and closeReason 'stayed_with_support', so the resolver serves 'finished'.
	trigger: CrisisTrigger | null; // Set by enterCrisis. Kept after resume for telemetry. null when never entered.
	resumeCursor: number | null; // Set by enterCrisis to the cursor of the first planned step NOT yet finished: a share-triggered crisis uses the gate's cursor + 1 (the share finished the gate); a help request uses the interrupted active beat's cursor; intake uses 0. Cleared to null on resume or stay.
	resourcesExpanded: boolean; // Set true by enterCrisis. Monotonic: never returns to false. The banner and its numbers are always rendered regardless.
	intakeHandled: boolean; // Set true ONLY by markSupportShown when trigger.source is 'intake'. Stored intake never retriggers crisis after that.
	supportShown: boolean; // Set true ONLY by markSupportShown. Reset to false ONLY by enterCrisis. While true and active, the resolver serves crisis_choice.
	supportCount: number; // Integer >= 0. Incremented by 1 ONLY by markSupportShown. The crisis_support beat id uses subject supportCount + 1 (the value it will become); the crisis_choice beat id uses supportCount after it was shown, so both share the same number.
}
// In-flight work at crisis entry: the workflow that enters crisis releases any live beat claim it holds before committing, so the interrupted beat can be claimed again after resume.
// (Changed 2026-12-11, AUDIT W2) Storage also releases every live lease of the meeting in any commit made while crisis.active is true before or after it, so a claim taken before the crisis (held by another request) can never commit after it: that worker's commit fails CLAIM_LOST and it must claim afresh.
