// FILE: src/application/load-memory-context.ts
// LAYER: 2 - Application
// PURPOSE: Load the notes a prompt may use for one viewer.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/memory.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'limits'>; ownerId: ViewerId
// OUTPUTS: Promise<Result<readonly MemoryNote[], WorkflowErrorCode>>; errors: never fails the caller: storage errors return ok([])
// STATUS: AUDITED

// SIGNATURE: loadMemoryContext(deps, ownerId) -> Promise<Result<readonly MemoryNote[], WorkflowErrorCode>>

// STEP 1: If deps.limits.maxNotesInPrompt is 0 or maxNotesPerViewer is 0 (memory off), return ok([]) without calling storage.
// STEP 2: Call deps.memory.listNotes(ownerId, deps.limits.maxNotesInPrompt). Only this owner's notes come back.
// STEP 3: On any storage error return ok([]): a missing memory section degrades the prompt, never the meeting.
// STEP 4: Return the notes newest-first as storage gave them. Marking them used happens after the beat commits, in the caller.
