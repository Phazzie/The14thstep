// FILE: src/presentation/routes/meeting/[meetingId]/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Load the owner's room snapshot.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.params.meetingId (untrusted string), event.locals.viewerId, event.locals.actions, event.locals.clientTuning (ClientTuningConfig), event.locals.inputLimits (added 2026-12-11, AUDIT X1)
// OUTPUTS: { snapshot: RoomSnapshot; clientTuning: ClientTuningConfig; crisisPanel: CrisisPanelView } or error(404) / error(503) / error(500)
//          (crisisPanel added 2026-12-10, AUDIT Gate 4 P7: the root layout renders it on the server, so a room loaded mid-crisis shows the expanded banner before any script runs)
//          (inputLimits: InputLimitsCopyConfig added 2026-12-11, AUDIT X1: the share box's length counter)
// STATUS: TRANSLATED

import { error, type ServerLoad } from '@sveltejs/kit';
import type { ClientTuningConfig, InputLimitsCopyConfig } from '../../../../contracts/config';
import type { CrisisPanelView, RoomSnapshot } from '../../../../contracts/snapshot';

interface MeetingPageData {
	snapshot: RoomSnapshot;
	clientTuning: ClientTuningConfig;
	crisisPanel: CrisisPanelView; // The snapshot's own panel, repeated at the top level for the root layout's server render (P7).
	inputLimits: InputLimitsCopyConfig; // AUDIT X1: the share counter's limit and copy.
}

/** invalidate() key for this load. Since AUDIT Gate 4 P3 the page resyncs through ./snapshot/+server.ts instead; the key stays harmless. */
const ROOM_SNAPSHOT_DEPENDENCY = 'room:snapshot';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const UNAVAILABLE = 503;
const NOT_FOUND_LINE = 'Not found';
const UNAVAILABLE_LINE = 'The room is unavailable for a moment. Please try again.';
const GENERIC_ERROR_LINE = 'Something went wrong. Please try again.';
const PRIVATE_NO_STORE = 'private, no-store';

// STEP 1: Read viewerId from event.locals only.
export const load: ServerLoad<{ meetingId: string }> = async ({ locals, params, setHeaders, depends }): Promise<MeetingPageData> => {
	const viewerId = locals.viewerId;
// STEP 2: Check the meetingId param is a lowercase UUID v4 shape at the border. Anything else -> error(404) (same as a missing meeting; never a 400 that confirms the shape matters).
	const meetingId = params.meetingId;
	if (!UUID_V4.test(meetingId)) error(NOT_FOUND, NOT_FOUND_LINE);
// STEP 3: Call actions.loadRoom(viewerId, meetingId).
	depends(ROOM_SNAPSHOT_DEPENDENCY); // The page's snapshot store resyncs through invalidate() of this key.
	const result = await locals.actions.loadRoom(viewerId, meetingId);
// STEP 4: ok -> return { snapshot, clientTuning: locals.clientTuning }. The snapshot is already projected for the browser; do not add fields to it. clientTuning carries the pause, retry and body caps the advance loop and intent client use. Also return crisisPanel: snapshot.crisisPanel beside them (the snapshot itself is unchanged), which the root layout reads from the page data so the server render shows the live panel. (Changed 2026-12-10, AUDIT Gate 4 P7)
	if (result.ok) {
		setHeaders({ 'cache-control': PRIVATE_NO_STORE });
		// (Changed 2026-12-11, AUDIT X1) Also inputLimits from locals, for the share box's counter.
		return { snapshot: result.value, clientTuning: locals.clientTuning, crisisPanel: result.value.crisisPanel, inputLimits: locals.inputLimits };
	}
// STEP 5: MEETING_NOT_FOUND -> error(404) with the same generic body whether the meeting is missing or owned by someone else.
	const code = result.error.code;
	if (code === 'MEETING_NOT_FOUND') error(NOT_FOUND, NOT_FOUND_LINE);
// STEP 6: SERVICE_UNAVAILABLE or BEAT_RETRYABLE -> error(503) with the standard "the room is unavailable for a moment" message. Any other code -> error(500). Never include Failure.message.
	if (code === 'SERVICE_UNAVAILABLE' || code === 'BEAT_RETRYABLE') error(UNAVAILABLE, UNAVAILABLE_LINE);
	error(SERVER_ERROR, GENERIC_ERROR_LINE);
};
// STEP 7: Set Cache-Control: private, no-store on the response so a shared cache never keeps a room.
// Set in STEP 4 on the one response that carries a room. SvelteKit allows each header once per response, and an error page
// carries no room to cache.
