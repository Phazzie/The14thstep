// FILE: src/wiring/app-wiring.ts
// LAYER: 5 - Composition root
// PURPOSE: Bind the five RoomActions to production adapters built once per process.
// ALLOWED IMPORTS: src/contracts/*, src/domain/*, src/application/*, src/infrastructure/real/*, src/wiring/environment.ts, src/wiring/config-builder.ts, src/wiring/content-validator.ts, src/wiring/tuning-validator.ts
// FORBIDDEN IMPORTS: src/presentation/* (wiring never imports presentation); src/infrastructure/fakes/*, src/wiring/test-wiring.ts, src/wiring/dev-wiring.ts, src/wiring/harness-loader.ts (the production bundle never contains fakes)
// INPUTS: none (reads the environment through environment.ts)
// OUTPUTS: bootApp(): Promise<Result<{ services: AppServices; telemetry: TelemetrySeam }, BootErrorCode>>, memoized per process. services is the contract AppServices (src/contracts/boot.ts) with harness null; telemetry is returned beside it for hooks.server.ts to record request_failed.
// STATUS: AUDITED

// STEP 1: Boot order, returning the first failure so the init hook halts startup (nothing serves a request until all pass):
//   - read the environment (environment.ts); ENV_MISSING / ENV_INVALID stops boot
//   - build config (config-builder.ts)
//   - validate it with content-validator.ts, then tuning-validator.ts; CONTENT_INVALID stops boot
// STEP 2: Construct real seams once per process: the Postgres meeting store (postgres-meeting-store.ts with postgres-beat-commit.ts; it uses postgres-row-codec.ts, postgres-state-codec.ts, postgres-error-map.ts and uuid-shape.ts internally) and Postgres memory store from BuiltConfig.postgres, the xAI adapter from BuiltConfig.xai, the system clock, crypto random, the signed-cookie identity from BuiltConfig.cookie with the clock, console telemetry.
// STEP 3: Assemble WorkflowDeps: the six seams (meetings, memory, ai, clock, random, telemetry) plus every slice of BuiltConfig.core, deep-frozen.
// STEP 4: Bind RoomActions so presentation never sees WorkflowDeps; each workflow receives only its own Pick of deps:
//   - startMeeting(viewerId, form) -> application/start-meeting.ts
//   - loadRoom(viewerId, meetingId) -> application/load-room.ts
//   - handleIntent(viewerId, meetingId, intent, broadcast) -> application/handle-intent.ts, passing the per-request broadcast through
//   - listMemory(viewerId) -> application/list-memory.ts
//   - forgetMemory(viewerId) -> application/forget-memory.ts
// STEP 5: makeBroadcast: a zero-argument function that returns a new BroadcastStream { broadcast, stream, opened, writeFinal, close } from the sse-broadcast factory for each call; never share a stream across requests.
// STEP 6: Build AppServices with exactly the contract fields:
//   - mode (from AppEnvironment), actions, identity, makeBroadcast
//   - intakeOptions = core.intakeOptions; collapsedCrisisPanel = { resourceTitle, resourceLines } from core.crisis; clientTuning = BuiltConfig.clientTuning
//   - cookie = { cookieName, maxAgeSeconds, secureCookies } from BuiltConfig.cookie (never signingSecret)
//   - harness = null (only dev-wiring.ts attaches a loader)
// STEP 7: Memoize the boot promise so the process builds once; a second call returns the same result.
// STEP 8: Record telemetry boot_completed with fields { mode } only; no secret or content value in any field.
