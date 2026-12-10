// FILE: src/wiring/test-wiring.ts
// LAYER: 5 - Composition root
// PURPOSE: Bind the five RoomActions to fresh fakes for one test or harness run.
// ALLOWED IMPORTS: src/contracts/* (test-controls.ts included), src/domain/*, src/application/*, src/infrastructure/fakes/*, src/wiring/config-builder.ts, src/wiring/content-validator.ts, src/wiring/tuning-validator.ts
// FORBIDDEN IMPORTS: src/presentation/* (wiring never imports presentation); src/infrastructure/real/* (offline tests never touch real adapters; parity tests import real adapters directly); src/wiring/app-wiring.ts
// INPUTS: optional overrides { startAt: EpochMs, ids: string[], seeds: MeetingSeed[], viewerId: ViewerId, clockUnavailable, randomUnavailable, identityUnavailable, telemetryDropAll (booleans, fixed at construction), config: partial slice overrides for content tests }
// OUTPUTS: createTestServices(overrides): TestServices (src/contracts/test-controls.ts): the AppServices fields (mode 'test', harness null) plus controls { ai, meetings, memory, clock, broadcast, telemetry }
// STATUS: AUDITED

// STEP 1: Build config with config-builder.ts from the real content data and a fixed test AppEnvironment record (no env read; mode 'test'); apply any config overrides.
// STEP 2: Run content-validator.ts and tuning-validator.ts on the built config so tests run against content that would boot in production. A failure rejects the test setup with the rule ids.
// STEP 3: Construct fresh fakes with their constructor options (no runtime toggles):
//   - in-memory meeting store { retryAfterMs: BuiltConfig.postgres.defaultRetryAfterMs }; in-memory memory store { maxNotesPerViewer: core.limits.maxNotesPerViewer, retryAfterMs: the same value }
//   - fixture AI with every fixture case loaded (every purpose on its .happy case until a test calls useScenario)
//   - fixed clock { startAt, unavailable: clockUnavailable }; sequence random { ids, seeds, unavailable: randomUnavailable }
//   - fixed identity { known: { the test credential: viewerId }, nextIssued, unavailable: identityUnavailable }; recording telemetry { dropAll: telemetryDropAll }
//   - createRecordingBroadcast(), which returns { makeBroadcast, controls }
// STEP 4: Assemble WorkflowDeps exactly as app-wiring does, so the only difference is which plugs are in the sockets.
// STEP 5: Bind RoomActions with the same mapping as app-wiring.
// STEP 6: AppServices.makeBroadcast is the recording broadcast's makeBroadcast: each call returns a contract BroadcastStream, and every stream it makes reports into the one recorder behind its controls.
// STEP 7: Return TestServices: the AppServices fields plus controls typed exactly as the contract: ai (useScenario, failNext, callCount), meetings (failNext, corruptMeeting, snapshot(meetingId)), memory (FakeMemoryStoreControls: failNext, snapshot(viewerId)), clock (advanceBy), broadcast (closeAfter, events, failures), telemetry (events). Tests force failures and read results only through these.
// STEP 8: Each call builds fresh fakes; no state is shared between tests.
