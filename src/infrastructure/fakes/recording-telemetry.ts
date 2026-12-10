// FILE: src/infrastructure/fakes/recording-telemetry.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Record telemetry events so tests can prove no user text ever reaches operational logs.
// IMPLEMENTS: TelemetrySeam (src/contracts/seams/telemetry.ts); FakeTelemetryControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { dropAll?: boolean } — true makes every record return TELEMETRY_DROPPED (set once at construction)
// OUTPUTS: a TelemetrySeam object; controls exactly as FakeTelemetryControls: events()
// STATUS: AUDITED
// NOTE: The fake judges nothing. Tests read events() and assert that no field holds text the test typed (names, shares, mind text) and that
//       every field value is a string, number or boolean. A crisis_entered event carries ruleIds as ONE comma-joined string, never an array.

// SIGNATURE: record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>>
// STEP 1: If dropAll is on, return TELEMETRY_DROPPED (callers must ignore it; tests assert the workflow still succeeds).
// STEP 2: Append a deep copy exactly as received, so a malformed field (an array, an object) stays visible to the test. Return ok.

// SIGNATURE: events(): readonly TelemetryEvent[]   (FakeTelemetryControls)
// STEP 1: Return deep copies of the recorded events in order.
