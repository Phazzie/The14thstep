// FILE: src/presentation/routes/meeting/[meetingId]/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Load the owner's room snapshot.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.params.meetingId (untrusted string), event.locals.viewerId, event.locals.actions, event.locals.clientTuning (ClientTuningConfig)
// OUTPUTS: { snapshot: RoomSnapshot; clientTuning: ClientTuningConfig } or error(404) / error(503) / error(500)
// STATUS: AUDITED

// STEP 1: Read viewerId from event.locals only.
// STEP 2: Check the meetingId param is a lowercase UUID v4 shape at the border. Anything else -> error(404) (same as a missing meeting; never a 400 that confirms the shape matters).
// STEP 3: Call actions.loadRoom(viewerId, meetingId).
// STEP 4: ok -> return { snapshot, clientTuning: locals.clientTuning }. The snapshot is already projected for the browser; do not add fields to it. clientTuning carries the pause, retry and body caps the advance loop and intent client use.
// STEP 5: MEETING_NOT_FOUND -> error(404) with the same generic body whether the meeting is missing or owned by someone else.
// STEP 6: SERVICE_UNAVAILABLE or BEAT_RETRYABLE -> error(503) with the standard "the room is unavailable for a moment" message. Any other code -> error(500). Never include Failure.message.
// STEP 7: Set Cache-Control: private, no-store on the response so a shared cache never keeps a room.
