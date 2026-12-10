// FILE: src/presentation/routes/memory/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Serve the memory page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.locals.viewerId, event.locals.actions
// OUTPUTS: load: { notes: readonly MemoryNoteView[] }; actions.forget: { deletedCount } or error(503)
// STATUS: AUDITED

// STEP 1: load: read viewerId from event.locals only; call event.locals.actions.listMemory(viewerId). ok -> return { notes } (MemoryNoteView rows: id, kind, aboutName, text, createdAt). The crisis banner copy comes from +layout.server.ts.
// STEP 2: load errors: BEAT_RETRYABLE or SERVICE_UNAVAILABLE -> error(503) with the standard "unavailable for a moment" message; any other code -> error(500). Never Failure.message.
// STEP 3: actions.forget: read viewerId from event.locals only; call actions.forgetMemory(viewerId).
// STEP 4: actions.forget: ok -> return { deletedCount }. Error -> error(503) with the standard message; never Failure.message.
// STEP 5: Set Cache-Control: private, no-store.
