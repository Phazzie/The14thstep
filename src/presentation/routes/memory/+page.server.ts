// FILE: src/presentation/routes/memory/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Serve the memory page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.locals.viewerId, event.locals.actions
// OUTPUTS: load: { notes: readonly MemoryNoteView[] }; actions.forget: { deletedCount } or error(503)
// STATUS: TRANSLATED

import { error, type Actions, type ServerLoad } from '@sveltejs/kit';
import type { MemoryNoteView } from '../../../contracts/memory';

const SERVER_ERROR = 500;
const UNAVAILABLE = 503;
const UNAVAILABLE_LINE = 'The room is unavailable for a moment. Please try again.';
const GENERIC_ERROR_LINE = 'Something went wrong. Please try again.';
const PRIVATE_NO_STORE = 'private, no-store';

// STEP 1: load: read viewerId from event.locals only; call event.locals.actions.listMemory(viewerId). ok -> return { notes } (MemoryNoteView rows: id, kind, aboutName, text, createdAt). The crisis banner copy comes from +layout.server.ts.
export const load: ServerLoad = async ({ locals, setHeaders }): Promise<{ notes: readonly MemoryNoteView[] }> => {
	const result = await locals.actions.listMemory(locals.viewerId);
	if (result.ok) {
		setHeaders({ 'cache-control': PRIVATE_NO_STORE }); // STEP 5
		return { notes: result.value.notes };
	}
// STEP 2: load errors: BEAT_RETRYABLE or SERVICE_UNAVAILABLE -> error(503) with the standard "unavailable for a moment" message; any other code -> error(500). Never Failure.message.
	const code = result.error.code;
	if (code === 'BEAT_RETRYABLE' || code === 'SERVICE_UNAVAILABLE') error(UNAVAILABLE, UNAVAILABLE_LINE);
	error(SERVER_ERROR, GENERIC_ERROR_LINE);
};

export const actions: Actions = {
	forget: async ({ locals }) => {
// STEP 3: actions.forget: read viewerId from event.locals only; call actions.forgetMemory(viewerId).
		const result = await locals.actions.forgetMemory(locals.viewerId);
// STEP 4: actions.forget: ok -> return { deletedCount }. Error -> error(503) with the standard message; never Failure.message.
		if (!result.ok) error(UNAVAILABLE, UNAVAILABLE_LINE);
		return { deletedCount: result.value.deletedCount };
	}
};
// STEP 5: Set Cache-Control: private, no-store.
// Set by the load (STEP 1). An action answers with its result only and SvelteKit reruns the load afterwards, which sets the
// header again on the page data it returns.
