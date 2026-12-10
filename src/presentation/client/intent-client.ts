// FILE: src/presentation/client/intent-client.ts
// LAYER: 4 - Presentation
// PURPOSE: Turn one intent into a validated reply from the intent route.
// ALLOWED IMPORTS: src/contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: meetingId (MeetingId), intent (UserIntent), onEvent (event: RoomEvent) => void; browser fetch
// OUTPUTS: Promise<IntentReply>, where IntentReply is
//          { status: 'settled'; version; replayed }                       (intent_settled frame)
//          | { status: 'failed'; code: WorkflowErrorCode; retryAfterMs }   (workflow_failed frame, or a 404 / 409 / 503 status)
//          | { status: 'rejected'; httpStatus: 400 | 403 | 413 | 415 }     (the route refused the request itself; retrying cannot help)
//          | { status: 'transport_error' }                                 (network loss, any other status, or a stream with no final frame)
// STATUS: AUDITED

// STEP 1: Hold one in-flight promise per intent key: advance and every gate intent use type + expectedBeatId; expand_share uses its entryId; ask_for_help uses its type. A second send with the same key while one is in flight returns the first promise (double-click guard; the buttons are also disabled while in flight).
// STEP 2: POST JSON to /meeting/{meetingId}/intent with credentials 'same-origin' and Content-Type application/json. Send only the UserIntent fields; never a viewer id.
// STEP 3: If the response is not a 200 text/event-stream, map its status explicitly; no status falls through to a resync loop:
//         404 -> failed MEETING_NOT_FOUND (body ignored).
//         409 -> failed with the body's code when it is a known WorkflowErrorCode, else failed STATE_CHANGED.
//         503 -> failed with the body's code when known (BEAT_IN_PROGRESS, BEAT_RETRYABLE or SERVICE_UNAVAILABLE), else SERVICE_UNAVAILABLE; retryAfterMs from the body, else from the Retry-After header in seconds x 1000, else null.
//         400, 403, 413, 415 -> rejected with that httpStatus.
//         any other status -> transport_error.
// STEP 4: Read the stream frame by frame (event: line plus one data: line). Parse each data line as JSON inside a guard.
// STEP 5: Validate each frame at the border against the RoomEvent union: known type discriminator; integer version >= 0 where the type has one; arrays where arrays are required; strings where strings are required; crisisChoice null or an object of three strings; code a known WorkflowErrorCode. A frame that fails is dropped and counted; it never reaches onEvent.
// STEP 6: Pass valid commit events (entries_committed, entry_updated, beat_changed, crisis_changed, meeting_finished) to onEvent in arrival order.
// STEP 7: On an intent_settled frame resolve { status: 'settled', version, replayed }. On a workflow_failed frame resolve { status: 'failed', code, retryAfterMs }. There is no other final frame.
// STEP 8: On network loss, or a stream that ends with neither final frame, resolve transport_error. The caller resyncs from the server; nothing is assumed committed.
