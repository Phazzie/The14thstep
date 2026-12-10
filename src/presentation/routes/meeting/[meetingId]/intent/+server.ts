// FILE: src/presentation/routes/meeting/[meetingId]/intent/+server.ts
// LAYER: 4 - Presentation
// PURPOSE: Answer one intent request with its event stream.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.params.meetingId, event.request JSON body (untrusted), event.locals.viewerId, event.locals.actions, event.locals.makeBroadcast (() => BroadcastStream, bound by wiring), event.locals.clientTuning.maxIntentBodyBytes
// OUTPUTS: A text/event-stream Response carrying RoomEvent frames plus one final frame (intent_settled or workflow_failed), or a plain status (400, 403, 404, 409, 413, 415, 503) when nothing was published
// STATUS: AUDITED

// STEP 1: Read viewerId from event.locals only. A body field named viewerId, ownerId or userId is ignored, never trusted.
// STEP 2: Require a same-origin request (SvelteKit CSRF check plus an Origin header match) -> otherwise 403; require Content-Type application/json -> otherwise 415. Both before opening a stream.
// STEP 3: Check the meetingId param is a lowercase UUID v4 shape. Otherwise respond 404 (same body as a missing meeting).
// STEP 4: Cap the body size at locals.clientTuning.maxIntentBodyBytes before parsing (Content-Length and the bytes actually read); over the cap -> 413.
// STEP 5: Parse the JSON body and validate its SHAPE at the border into a UserIntent: type is one of the nine IntentType values; expectedBeatId is a string, or null only for advance; entryId is a lowercase UUID; share.text and choose_topic.topic stay unknown for the domain to validate. Unknown extra keys are dropped. A body that fails the shape -> 400 with a generic body; no stream is opened.
// STEP 6: Build the per-request stream: const sse = event.locals.makeBroadcast(), the contract BroadcastStream { broadcast, stream, opened, writeFinal, close }. broadcast goes to the workflow, which publishes only through commit-then-broadcast. The route never calls broadcast.publish; its own closing frame goes through writeFinal.
// STEP 7: Call actions.handleIntent(viewerId, meetingId, intent, sse.broadcast). Then wait for whichever comes first: sse.opened (the first published event) or the workflow result.
// STEP 8: If the result arrives first and is an error (nothing was published), call sse.close() and answer with a plain HTTP status and no stream, so a refusal never looks like an empty room:
//         MEETING_NOT_FOUND -> 404, with the same generic body for a stranger as for a missing meeting.
//         BEAT_IN_PROGRESS or BEAT_RETRYABLE -> 503 with a Retry-After header from retryAfterMs (rounded up to whole seconds) and JSON { code, retryAfterMs }.
//         SERVICE_UNAVAILABLE -> 503 with JSON { code, retryAfterMs: null }.
//         STALE_BEAT, STATE_CHANGED or any other DomainErrorCode -> 409 with JSON { code }.
//         No body ever carries Failure.message or user text.
// STEP 9: If the result arrives first and is ok (a replay, or a step with nothing to publish), return 200 text/event-stream: sse.writeFinal({ type: 'intent_settled', version, replayed }), then sse.close(), and return sse.stream.
// STEP 10: If an event is published first, return the streaming Response with sse.stream at once (Content-Type text/event-stream, Cache-Control no-store, X-Accel-Buffering no). When the result settles: ok -> writeFinal({ type: 'intent_settled', version, replayed }); error -> writeFinal({ type: 'workflow_failed', code, retryAfterMs, beatId }) with no message and no text. Then close().
// STEP 11: If the client disconnects (request.signal aborted), stop writing; the workflow keeps running to its commit and the next load rebuilds from storage. Never cancel a commit because the browser left.
// STEP 12: Close the stream exactly once, in a finally path (close() is idempotent). If handleIntent rejects unexpectedly, writeFinal workflow_failed SERVICE_UNAVAILABLE when a stream is open, or answer 503 when none is.
