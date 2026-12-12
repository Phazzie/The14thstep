// FILE: src/presentation/routes/meeting/[meetingId]/intent/+server.ts
// LAYER: 4 - Presentation
// PURPOSE: Answer one intent request with its event stream.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.params.meetingId, event.request JSON body (untrusted), event.locals.viewerId, event.locals.actions, event.locals.makeBroadcast (() => BroadcastStream, bound by wiring), event.locals.clientTuning.maxIntentBodyBytes;
//         event.locals.requestLimits and event.getClientAddress() (added 2026-12-12, AUDIT R6-1)
//         (Changed 2026-12-12, AUDIT R7-1) event.locals.requestLimits no longer: handle-intent asks the limits after the owner check.
// OUTPUTS: A text/event-stream Response carrying RoomEvent frames plus one final frame (intent_settled or workflow_failed), or a plain status (400, 403, 404, 409, 413, 415, 503) when nothing was published
// STATUS: TRANSLATED

import { json, type RequestHandler } from '@sveltejs/kit';
import type { WorkflowErrorCode } from '../../../../../contracts/errors';
import type { BeatId } from '../../../../../contracts/ids';
import type { UserIntent } from '../../../../../contracts/intents';
import type { Failure, Result } from '../../../../../contracts/result';
import type { BroadcastStream } from '../../../../../contracts/seams/broadcast';
import type { IntentValue } from '../../../../../contracts/workflows';

/** The workflow's result, or null when handleIntent rejected unexpectedly. */
type Settled = Result<IntentValue, WorkflowErrorCode> | null;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOO_LARGE = 'too_large';
const DECODER = new TextDecoder('utf-8', { fatal: true });
const JSON_TYPE = 'application/json';
const EVENT_STREAM = 'text/event-stream';
const NO_STORE = 'no-store';
const MS_PER_SECOND = 1000;
const OK = 200;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const PAYLOAD_TOO_LARGE = 413;
const UNSUPPORTED_MEDIA = 415;
const UNAVAILABLE = 503;

// STEP 1: Read viewerId from event.locals only. A body field named viewerId, ownerId or userId is ignored, never trusted.
export const POST: RequestHandler<{ meetingId: string }> = async ({ locals, params, request, url, getClientAddress }) => {
	const viewerId = locals.viewerId;
// STEP 2: Require a same-origin request (SvelteKit CSRF check plus an Origin header match) -> otherwise 403; require Content-Type application/json -> otherwise 415. Both before opening a stream.
	// url.origin is the origin adapter-node believes it serves: behind a proxy it needs ORIGIN (or PROTOCOL_HEADER and HOST_HEADER) set,
	// or every intent is refused here. The boot log warns when a production build has neither (src/wiring/environment.ts STEP 8; AUDIT Gate 4 P11).
	if (request.headers.get('origin') !== url.origin) return plain(FORBIDDEN);
	const contentType = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
	if (contentType !== JSON_TYPE) return plain(UNSUPPORTED_MEDIA);
// STEP 3: Check the meetingId param is a lowercase UUID v4 shape. Otherwise respond 404 (same body as a missing meeting).
	const meetingId = params.meetingId;
	if (!UUID_V4.test(meetingId)) return notFound();
// STEP 4: Cap the body size at locals.clientTuning.maxIntentBodyBytes before parsing (Content-Length and the bytes actually read); over the cap -> 413.
	const raw = await readCapped(request, locals.clientTuning.maxIntentBodyBytes);
	if (raw === TOO_LARGE) return plain(PAYLOAD_TOO_LARGE);
// STEP 5: Parse the JSON body and validate its SHAPE at the border into a UserIntent: type is one of the nine IntentType values; expectedBeatId is a string (without U+0000 or a lone surrogate, AUDIT R9-4), or null only for advance; entryId is a lowercase UUID; share.text and choose_topic.topic stay unknown for the domain to validate. Unknown extra keys are dropped. A body that fails the shape -> 400 with a generic body; no stream is opened.
	const intent = raw === null ? null : parseIntent(raw);
	if (intent === null) return plain(BAD_REQUEST);
//         (Changed 2026-12-12, AUDIT R6-1) Then, unless the intent is ask_for_help, stay_with_support or resume_meeting (a person reaching for
//         support is never slowed), ask locals.requestLimits.allowIntent(viewerId, getClientAddress()). Refused -> 503 with Retry-After and
//         JSON { code: 'BEAT_RETRYABLE', retryAfterMs }, the answer the page already waits on and retries, before any stream or workflow.
//         A limiter error lets the request through (fail open). The limit counts this viewer and this address per window (flow-tuning).
//         (Changed 2026-12-12, AUDIT R7-1) The limit moved into handle-intent, after the owner check and only for an advance outside crisis
//         support or an expand_share, so a share's crisis words are always read and a stranger's posts never count. Its refusal comes back
//         as BEAT_RETRYABLE and leaves this route through STEP 8 or STEP 10 like any other. Here only the client address is read (null when
//         adapter-node cannot read it, AUDIT R7-2) and passed to handleIntent.
	const requester = addressOf(getClientAddress);
// STEP 6: Build the per-request stream: const sse = event.locals.makeBroadcast(), the contract BroadcastStream { broadcast, stream, opened, writeFinal, close }. broadcast goes to the workflow, which publishes only through commit-then-broadcast. The route never calls broadcast.publish; its own closing frame goes through writeFinal.
	const sse = locals.makeBroadcast();
	let published = false;
	void sse.opened.then(() => {
		published = true;
	});
// STEP 7: Call actions.handleIntent(viewerId, meetingId, intent, sse.broadcast). Then wait for whichever comes first: sse.opened (the first published event) or the workflow result.
	const settled = locals.actions.handleIntent(viewerId, meetingId, intent, sse.broadcast, requester).then(
		(result): Settled => result,
		(): Settled => null // An unexpected rejection (STEP 12).
	);
	const first = await Promise.race([sse.opened.then((): 'opened' => 'opened'), settled]);
// STEP 8: If the result arrives first and is an error (nothing was published), call sse.close() and answer with a plain HTTP status and no stream, so a refusal never looks like an empty room:
//         MEETING_NOT_FOUND -> 404, with the same generic body for a stranger as for a missing meeting.
//         BEAT_IN_PROGRESS or BEAT_RETRYABLE -> 503 with a Retry-After header from retryAfterMs (rounded up to whole seconds) and JSON { code, retryAfterMs }.
//         SERVICE_UNAVAILABLE -> 503 with JSON { code, retryAfterMs: null }.
//         STALE_BEAT, STATE_CHANGED or any other DomainErrorCode -> 409 with JSON { code }.
//         No body ever carries Failure.message or user text.
	if (first !== 'opened' && !published && (first === null || !first.ok)) {
		sse.close();
		return first === null ? plain(UNAVAILABLE) : refusal(first.error);
	}
// STEP 9: If the result arrives first and is ok (a replay, or a step with nothing to publish), return 200 text/event-stream: sse.writeFinal({ type: 'intent_settled', version, replayed }), then sse.close(), and return sse.stream.
	if (first !== 'opened') {
		finish(sse, first, intent);
		return streamResponse(sse.stream);
	}
//          (Changed 2026-12-12, AUDIT R6-2) sse.opened also resolves at the real stream's first heartbeat, so a turn slower than heartbeatMs
//          takes this path too: a refusal then reaches the page as a workflow_failed frame (MEETING_NOT_FOUND included) instead of a status.
// STEP 10: If an event is published first, return the streaming Response with sse.stream at once (Content-Type text/event-stream, Cache-Control no-store, X-Accel-Buffering no). When the result settles: ok -> writeFinal({ type: 'intent_settled', version, replayed }); error -> writeFinal({ type: 'workflow_failed', code, retryAfterMs, beatId }) with no message and no text. Then close().
	void settled.then((result) => finish(sse, result, intent));
// STEP 11: If the client disconnects (request.signal aborted), stop writing; the workflow keeps running to its commit and the next load rebuilds from storage. Never cancel a commit because the browser left.
	request.signal.addEventListener('abort', () => sse.close(), { once: true }); // Stops writing only; the workflow runs on.
	return streamResponse(sse.stream);
};

/** STEPs 9, 10 and 12: the one closing frame, then close() in a finally path. */
function finish(sse: BroadcastStream, result: Settled, intent: UserIntent): void {
	try {
		if (result === null) sse.writeFinal({ type: 'workflow_failed', code: 'SERVICE_UNAVAILABLE', retryAfterMs: null, beatId: null });
		else if (result.ok) sse.writeFinal({ type: 'intent_settled', version: result.value.version, replayed: result.value.replayed });
		else sse.writeFinal({ type: 'workflow_failed', code: result.error.code, retryAfterMs: result.error.retryAfterMs, beatId: beatIdOf(intent) });
	} finally {
		sse.close();
	}
}

/** STEP 5 (AUDIT R7-2): the client address, or null when adapter-node cannot read it (it throws when ADDRESS_HEADER's header is missing). */
function addressOf(getClientAddress: () => string): string | null {
	try {
		return getClientAddress();
	} catch {
		return null;
	}
}

function streamResponse(body: ReadableStream<Uint8Array>): Response {
	return new Response(body, { status: OK, headers: { 'content-type': EVENT_STREAM, 'cache-control': NO_STORE, 'x-accel-buffering': 'no' } });
}

/** STEP 8: a refusal before anything was published. No body carries Failure.message or user text. */
function refusal(failure: Failure<WorkflowErrorCode>): Response {
	const code = failure.code;
	if (code === 'MEETING_NOT_FOUND') return notFound();
	if (code === 'BEAT_IN_PROGRESS' || code === 'BEAT_RETRYABLE') {
		const headers: Record<string, string> = failure.retryAfterMs === null ? {} : { 'retry-after': String(Math.ceil(failure.retryAfterMs / MS_PER_SECOND)) };
		return json({ code, retryAfterMs: failure.retryAfterMs }, { status: UNAVAILABLE, headers });
	}
	if (code === 'SERVICE_UNAVAILABLE') return json({ code, retryAfterMs: null }, { status: UNAVAILABLE });
	return json({ code }, { status: CONFLICT });
}

/** The same body for a missing meeting, a stranger's meeting and a malformed id. */
function notFound(): Response {
	return json({ code: 'MEETING_NOT_FOUND' }, { status: NOT_FOUND });
}

function plain(status: number): Response {
	return new Response(null, { status, headers: { 'cache-control': NO_STORE } });
}

function beatIdOf(intent: UserIntent): BeatId | null {
	return 'expectedBeatId' in intent ? intent.expectedBeatId : null;
}

/** STEP 4: Content-Length first, then the bytes actually read. null = no body. */
async function readCapped(request: Request, cap: number): Promise<Uint8Array | typeof TOO_LARGE | null> {
	const declared = Number(request.headers.get('content-length') ?? '0');
	if (Number.isFinite(declared) && declared > cap) return TOO_LARGE;
	const reader = request.body?.getReader();
	if (!reader) return null;
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (let next = await reader.read(); !next.done; next = await reader.read()) {
			total += next.value.byteLength;
			if (total > cap) {
				await reader.cancel().catch(() => undefined);
				return TOO_LARGE;
			}
			chunks.push(next.value);
		}
	} catch {
		return null;
	}
	const bytes = new Uint8Array(total);
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.byteLength;
	}
	return bytes;
}

/** U+0000, or a surrogate without its partner: text Postgres refuses (AUDIT R9-4). */
const UNSTORABLE = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;

/** STEP 5: the JSON body's shape as a UserIntent, unknown keys dropped; null when it does not fit. */
function parseIntent(bytes: Uint8Array): UserIntent | null {
	let body: unknown;
	try {
		body = JSON.parse(DECODER.decode(bytes));
	} catch {
		return null;
	}
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
	const b = body as Record<string, unknown>;
	// (Changed 2026-12-12, AUDIT R9-4) A beat id holding U+0000 or a lone surrogate fits no beat and cannot be looked up in Postgres, so it
	// fails the shape (400) here instead of reaching storage as a 503.
	const beatId = typeof b.expectedBeatId === 'string' && b.expectedBeatId !== '' && !UNSTORABLE.test(b.expectedBeatId) ? b.expectedBeatId : null;
	switch (b.type) {
		case 'advance':
			return b.expectedBeatId === null || beatId !== null ? { type: 'advance', expectedBeatId: beatId } : null;
		case 'introduce': case 'pass': case 'resume_meeting': case 'stay_with_support':
			return beatId === null ? null : { type: b.type, expectedBeatId: beatId };
		case 'share':
			return beatId === null ? null : { type: 'share', expectedBeatId: beatId, text: b.text };
		case 'choose_topic':
			return beatId === null ? null : { type: 'choose_topic', expectedBeatId: beatId, topic: b.topic };
		case 'ask_for_help':
			return { type: 'ask_for_help' };
		case 'expand_share':
			return typeof b.entryId === 'string' && UUID.test(b.entryId) ? { type: 'expand_share', entryId: b.entryId } : null;
		default:
			return null;
	}
}
// STEP 12: Close the stream exactly once, in a finally path (close() is idempotent). If handleIntent rejects unexpectedly, writeFinal workflow_failed SERVICE_UNAVAILABLE when a stream is open, or answer 503 when none is.
// finish() closes in a finally path whichever way the intent ends; close() is idempotent, so the abort listener can also call it.
