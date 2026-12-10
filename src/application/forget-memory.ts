// FILE: src/application/forget-memory.ts
// LAYER: 2 - Application
// PURPOSE: Delete every memory note for one viewer.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'clock' | 'telemetry'>; viewerId: ViewerId
// OUTPUTS: Promise<Result<ForgetMemoryValue, WorkflowErrorCode>>; errors: BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: forgetMemory(deps, viewerId) -> Promise<Result<ForgetMemoryValue, WorkflowErrorCode>>

// STEP 1: Call deps.memory.deleteAllNotes(viewerId). The viewer id comes from the identity seam in the server hook, never from the request body, so nobody can delete another person's notes.
// STEP 2: Map STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; any other error -> SERVICE_UNAVAILABLE. Idempotent: a second call deletes 0 and succeeds.
// STEP 3: Record telemetry 'memory_deleted' { deletedCount } with time from deps.clock.now(); a clock or telemetry failure is ignored.
// STEP 4: Return ok({ deletedCount }).
