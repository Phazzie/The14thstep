// FILE: src/presentation/routes/meeting/[meetingId]/snapshot/+server.ts
// LAYER: 4 - Presentation
// PURPOSE: Answer the owner's snapshot request for a room that is already open.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.params.meetingId (untrusted string), event.locals.viewerId, event.locals.actions.loadRoom
// OUTPUTS: GET: 200 JSON RoomSnapshot; 404 JSON { code: 'MEETING_NOT_FOUND' } (malformed id, missing meeting and someone else's meeting alike); 503 JSON { code, retryAfterMs }; 500 with no body. Every answer Cache-Control private, no-store.
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P3). The meeting page resyncs through this endpoint (client/snapshot-fetch.ts) instead of rerunning
//       the page load, so a failed resync keeps the room on screen. Responses are built with the Response constructor (no runtime import
//       of @sveltejs/kit), so tests/offline/snapshot-route.test.ts can call GET with stubbed locals.

import type { RequestHandler } from '@sveltejs/kit';
import type { WorkflowErrorCode } from '../../../../../contracts/errors';
import type { Failure } from '../../../../../contracts/result';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const OK = 200;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const UNAVAILABLE = 503;
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
const PLAIN_HEADERS = { 'cache-control': 'private, no-store' };

// STEP 1: Read viewerId from event.locals only. A query string, header or param naming a viewer is never read.
export const GET: RequestHandler<{ meetingId: string }> = async ({ locals, params }) => {
	const viewerId = locals.viewerId;
// STEP 2: Check the meetingId param is a lowercase UUID v4 shape. Otherwise answer exactly as a missing meeting (STEP 4).
	const meetingId = params.meetingId;
	if (!UUID_V4.test(meetingId)) return notFound();
// STEP 3: Call actions.loadRoom(viewerId, meetingId). An unexpected rejection answers 503 SERVICE_UNAVAILABLE.
	const result = await locals.actions.loadRoom(viewerId, meetingId).catch(() => null);
	if (result === null) return body({ code: 'SERVICE_UNAVAILABLE', retryAfterMs: null }, UNAVAILABLE);
// STEP 4: ok -> 200 with the snapshot as projected (no field added). MEETING_NOT_FOUND -> 404 with the one generic body, byte for byte the same whether the meeting is missing, malformed or owned by someone else (the stranger rule).
	if (result.ok) return body(result.value, OK);
	return refusal(result.error);
};

// STEP 5: BEAT_RETRYABLE or SERVICE_UNAVAILABLE -> 503 with { code, retryAfterMs }. Any other code -> 500 with no body. No body ever carries Failure.message.
function refusal(failure: Failure<WorkflowErrorCode>): Response {
	if (failure.code === 'MEETING_NOT_FOUND') return notFound();
	if (failure.code === 'BEAT_RETRYABLE' || failure.code === 'SERVICE_UNAVAILABLE') {
		return body({ code: failure.code, retryAfterMs: failure.retryAfterMs }, UNAVAILABLE);
	}
	return new Response(null, { status: SERVER_ERROR, headers: PLAIN_HEADERS });
}

/** The same body for a missing meeting, a stranger's meeting and a malformed id (the intent route answers the same way). */
function notFound(): Response {
	return body({ code: 'MEETING_NOT_FOUND' }, NOT_FOUND);
}

// STEP 6: Every answer carries Cache-Control private, no-store, so no shared cache keeps a room.
function body(value: unknown, status: number): Response {
	return new Response(JSON.stringify(value), { status, headers: HEADERS });
}
