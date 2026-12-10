// FILE: src/contracts/seams/telemetry.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the socket for operational counters, which never carry anything a person typed.
// ALLOWED IMPORTS: ../ids.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: TelemetrySeam, TelemetryEvent, TelemetryEventName
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/recording-telemetry.ts, src/infrastructure/real/console-telemetry.ts

import type { EpochMs, MeetingId } from '../ids';
import type { Result } from '../result';
import type { TelemetryErrorCode } from '../errors';

export type TelemetryEventName =
	| 'boot_completed'
	| 'request_failed' // fields: route id and error code only.
	| 'meeting_started'
	| 'intake_rejected' // fields: issue codes and counts only.
	| 'beat_completed'
	| 'character_skipped'
	| 'beat_retryable'
	| 'crisis_entered' // fields: source, ruleCount, ruleIds (joined with ',' into ONE string; arrays are not allowed).
	| 'crisis_resumed'
	| 'crisis_stayed'
	| 'meeting_closed'
	| 'version_conflict'
	| 'broadcast_dropped'
	| 'memory_deleted';

export interface TelemetryEvent {
	name: TelemetryEventName;
	at: EpochMs;
	meetingId: MeetingId | null;
	fields: Readonly<Record<string, string | number | boolean>>; // Codes, counts, slugs, rule ids only. NEVER user text, intake answers, prompts or model output.
}

export interface TelemetrySeam {
	/** Fire and forget. Callers ignore TELEMETRY_DROPPED. */
	record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>>;
}
