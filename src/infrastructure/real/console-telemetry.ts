// FILE: src/infrastructure/real/console-telemetry.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Write telemetry events as one structured JSON line each to the server log.
// IMPLEMENTS: TelemetrySeam (src/contracts/seams/telemetry.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), global console
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, vendor logging SDKs
// INPUTS: none
// OUTPUTS: a TelemetrySeam object
// STATUS: AUDITED

// SIGNATURE: record(event: TelemetryEvent): Promise<Result<void, TelemetryErrorCode>>
// STEP 1: Keep only fields whose values are string | number | boolean; drop others (the type already forbids them; this is the border guard).
// STEP 2: Cap each string field at a fixed length (codes, slugs and rule ids are short; a long string is a sign of leaked user text) and
//         replace an over-long value with '[dropped]'.
// STEP 3: console.info(JSON.stringify({ name, at, meetingId, fields })) in a guarded block; any error → TELEMETRY_DROPPED.
// STEP 4: Return ok. Never log secrets, prompts, model output, intake answers or user shares.
