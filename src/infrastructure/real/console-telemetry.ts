// FILE: src/infrastructure/real/console-telemetry.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Write telemetry events as one structured JSON line each to the server log.
// IMPLEMENTS: TelemetrySeam (src/contracts/seams/telemetry.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), global console
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, vendor logging SDKs
// INPUTS: none
// OUTPUTS: a TelemetrySeam object
// STATUS: TRANSLATED

import type { Result } from '../../contracts/result';
import type { TelemetryErrorCode } from '../../contracts/errors';
import type { TelemetryEvent, TelemetrySeam } from '../../contracts/seams/telemetry';

// Codes, slugs, route ids and comma-joined rule ids fit easily; anything longer is treated as leaked user text.
const MAX_FIELD_CHARS = 200;
const DROPPED = '[dropped]';

type FieldValue = string | number | boolean;

export class ConsoleTelemetry implements TelemetrySeam {
// SIGNATURE: record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>>
	async record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>> {
		// One guarded block around STEPs 1-3, so a hostile fields object (a throwing getter) is dropped too, never thrown.
		try {
// STEP 1: Keep only fields whose values are string | number | boolean; drop others (the type already forbids them; this is the border guard).
			const fields: Record<string, FieldValue> = {};
			for (const [key, value] of Object.entries(event.fields as Readonly<Record<string, unknown>>)) {
				if (typeof value === 'string') {
// STEP 2: Cap each string field at a fixed length (codes, slugs and rule ids are short; a long string is a sign of leaked user text) and
//         replace an over-long value with '[dropped]'.
					fields[key] = value.length > MAX_FIELD_CHARS ? DROPPED : value;
				} else if (typeof value === 'number' || typeof value === 'boolean') {
					fields[key] = value;
				}
			}
// STEP 3: console.info(JSON.stringify({ name, at, meetingId, fields })) in a guarded block; any error → TELEMETRY_DROPPED.
			console.info(JSON.stringify({ name: event.name, at: event.at, meetingId: event.meetingId, fields }));
		} catch {
			return { ok: false, error: { code: 'TELEMETRY_DROPPED', message: 'telemetry line could not be written', retryAfterMs: null } };
		}
// STEP 4: Return ok. Never log secrets, prompts, model output, intake answers or user shares.
		return { ok: true, value: undefined };
	}
}
