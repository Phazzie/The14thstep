// FILE: src/application/list-memory.ts
// LAYER: 2 - Application
// PURPOSE: Return the memory notes one viewer may see on the memory page.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/memory.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'catalog' | 'limits'>; viewerId: ViewerId (from the server hook, never the request)
// OUTPUTS: Promise<Result<ListMemoryValue, WorkflowErrorCode>>; errors: SERVICE_UNAVAILABLE (CORRUPT_RECORD and any other storage code), BEAT_RETRYABLE (STORAGE_TIMEOUT / STORAGE_UNAVAILABLE, retryAfterMs passed through)
// STATUS: AUDITED

// SIGNATURE: listMemory(deps, viewerId) -> Promise<Result<ListMemoryValue, WorkflowErrorCode>>

// STEP 1: If deps.limits.maxNotesPerViewer is 0, memory is off: return ok({ notes: [] }) without calling storage.
// STEP 2: Call deps.memory.listNotes(viewerId, deps.limits.maxNotesPerViewer). Storage filters by owner and returns at most that many, newest first; this workflow never accepts another viewer's id.
// STEP 3: Map storage errors: STORAGE_TIMEOUT or STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the same retryAfterMs; CORRUPT_RECORD or anything else -> SERVICE_UNAVAILABLE.
// STEP 4: Project each MemoryNote to a MemoryNoteView { id, kind, aboutName, text, createdAt }: aboutName = the display name of aboutSlug from deps.catalog (core or visitor pool), or null when aboutSlug is null or no longer in the catalog. ownerId and meetingId are dropped.
// STEP 5: Sort newest createdAt first; ties by id so the order is stable.
// STEP 6: Return ok({ notes }). Read-only: timesUsed and lastUsedAt are NOT changed by viewing.
