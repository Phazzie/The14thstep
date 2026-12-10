// FILE: src/infrastructure/fakes/recording-telemetry.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Record telemetry events so tests can prove no user text ever reaches operational logs.
// IMPLEMENTS: TelemetrySeam (src/contracts/seams/telemetry.ts); FakeTelemetryControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { dropAll?: boolean } — true makes every record return TELEMETRY_DROPPED (set once at construction)
// OUTPUTS: a TelemetrySeam object; controls exactly as FakeTelemetryControls: events()
// STATUS: TRANSLATED
// NOTE: The fake judges nothing. Tests read events() and assert that no field holds text the test typed (names, shares, mind text) and that
//       every field value is a string, number or boolean. A crisis_entered event carries ruleIds as ONE comma-joined string, never an array.

import type { Result } from '../../contracts/result';
import type { TelemetryErrorCode } from '../../contracts/errors';
import type { TelemetryEvent, TelemetrySeam } from '../../contracts/seams/telemetry';
import type { FakeTelemetryControls } from '../../contracts/test-controls';

export interface RecordingTelemetryOptions {
	dropAll?: boolean;
}

/** Deep copy. A value structuredClone cannot copy (e.g. a function smuggled into fields) falls back to a shallow field copy so the test still sees it. */
function copyEvent(event: TelemetryEvent): TelemetryEvent {
	try {
		return structuredClone(event);
	} catch {
		return { name: event.name, at: event.at, meetingId: event.meetingId, fields: { ...event.fields } };
	}
}

export class RecordingTelemetry implements TelemetrySeam, FakeTelemetryControls {
	private readonly dropAll: boolean;
	private readonly log: TelemetryEvent[] = [];

	constructor(options: RecordingTelemetryOptions = {}) {
		this.dropAll = options.dropAll === true;
	}

// SIGNATURE: record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>>
	async record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>> {
// STEP 1: If dropAll is on, return TELEMETRY_DROPPED (callers must ignore it; tests assert the workflow still succeeds).
		if (this.dropAll) {
			return { ok: false, error: { code: 'TELEMETRY_DROPPED', message: 'fake telemetry built with dropAll', retryAfterMs: null } };
		}
// STEP 2: Append a deep copy exactly as received, so a malformed field (an array, an object) stays visible to the test. Return ok.
		this.log.push(copyEvent(event));
		return { ok: true, value: undefined };
	}

// SIGNATURE: events(): readonly TelemetryEvent[]   (FakeTelemetryControls)
	events(): readonly TelemetryEvent[] {
// STEP 1: Return deep copies of the recorded events in order.
		return this.log.map(copyEvent);
	}
}
