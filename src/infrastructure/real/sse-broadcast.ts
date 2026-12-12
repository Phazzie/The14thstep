// FILE: src/infrastructure/real/sse-broadcast.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Write room events onto one HTTP request's Server-Sent Events stream.
// IMPLEMENTS: BroadcastStream and BroadcastSeam (src/contracts/seams/broadcast.ts) — one stream per intent request
// ALLOWED IMPORTS: ../../contracts/* (types only), web-standard ReadableStream / TextEncoder / setInterval / clearInterval (no package; timers added 2026-12-11, AUDIT W6)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*
// INPUTS: zero-arg factory createSseBroadcast() — no config. app-wiring sets AppServices.makeBroadcast = createSseBroadcast. (Changed 2026-12-11, AUDIT W6: the factory now takes heartbeatMs from SseAdapterConfig, and app-wiring sets makeBroadcast = () => createSseBroadcast(config.sse.heartbeatMs).)
// OUTPUTS: BroadcastStream { broadcast, stream, opened, writeFinal, close }. The route returns `stream` with Content-Type text/event-stream,
//          writes its closing 'intent_settled' or 'workflow_failed' frame through writeFinal, then calls close().
// STATUS: TRANSLATED
// PARITY: tests/parity/broadcast.parity.test.ts reads `stream` back and compares the event list with recording-broadcast.ts.

import type { RoomEvent } from '../../contracts/snapshot';
import type { Result } from '../../contracts/result';
import type { BroadcastErrorCode } from '../../contracts/errors';
import type { BroadcastStream } from '../../contracts/seams/broadcast';

const encoder = new TextEncoder();
/** SSE comment frames (a line starting with ':'), which every EventSource-style reader ignores. Added 2026-12-11, AUDIT W6. */
const OPEN_COMMENT = encoder.encode(': open\n\n');
const HEARTBEAT_COMMENT = encoder.encode(': heartbeat\n\n');

function channelClosed<T>(message: string): Result<T, BroadcastErrorCode> {
	return { ok: false, error: { code: 'CHANNEL_CLOSED', message, retryAfterMs: null } };
}

// SIGNATURE: createSseBroadcast(): BroadcastStream   (Changed 2026-12-11, AUDIT W6: createSseBroadcast(heartbeatMs: number): BroadcastStream)
export function createSseBroadcast(heartbeatMs: number): BroadcastStream {
// STEP 1: Create a web-standard ReadableStream; keep its controller; closed = false.
	let closed = false;
	let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
	let heartbeat: ReturnType<typeof setInterval> | null = null;
	// (Changed 2026-12-11, AUDIT W6) On start the stream writes one comment frame at once, so headers and a first byte reach the browser
	// before any commit, and then a heartbeat comment every heartbeatMs, so a proxy never closes the stream during a slow AI turn.
	const stream = new ReadableStream<Uint8Array>({
		start(streamController) {
			controller = streamController;
			enqueue(OPEN_COMMENT);
			heartbeat = setInterval(() => {
				if (closed || !enqueue(HEARTBEAT_COMMENT)) stopHeartbeat();
				else resolveOpened(); // AUDIT R6-2: the route stops holding the response back once a heartbeat is written (STEP 3).
			}, heartbeatMs);
			unrefTimer(heartbeat); // A forgotten stream never keeps the process alive.
		},
// STEP 2: On the stream's cancel callback (the browser went away), set closed = true.
//         (Changed 2026-12-11, AUDIT W6: cancel also clears the heartbeat timer.)
		cancel() {
			closed = true;
			stopHeartbeat();
		},
	});

// STEP 3: Create opened as a Promise and keep its resolver; it resolves on the first successful publish and never rejects.
//         (Changed 2026-12-12, AUDIT R6-2) It also resolves when the first heartbeat is written. The route held the whole response back until
//         opened, so before this no header, open comment or heartbeat left the server during a slow AI turn and a proxy could cut it. Now a
//         turn slower than heartbeatMs gets its stream at once, and a later refusal arrives as a workflow_failed frame, which the page
//         reads exactly like the plain status it replaces.
	let resolveOpened: () => void = () => undefined;
	const opened = new Promise<void>((resolve) => {
		resolveOpened = resolve;
	});

// STEP 4: Return { broadcast: { publish }, stream, opened, writeFinal, close } bound to this stream's state.
	// publish, writeFinal and close are hoisted function declarations bound to this closure, so they can be returned above their bodies.
	return { broadcast: { publish }, stream, opened, writeFinal, close };

	/** AUDIT W6: clear the heartbeat timer once; safe to call again. */
	function stopHeartbeat(): void {
		if (heartbeat !== null) clearInterval(heartbeat);
		heartbeat = null;
	}

	/** Enqueue one frame in a guarded block; false (and closed) when the controller is gone or refuses it. */
	function enqueue(bytes: Uint8Array): boolean {
		if (controller === null) {
			closed = true;
			return false;
		}
		try {
			controller.enqueue(bytes);
			return true;
		} catch {
			closed = true;
			return false;
		}
	}

// SIGNATURE: broadcast.publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>>
	async function publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>> {
// STEP 1: If closed, return CHANNEL_CLOSED. Never retry, never buffer for later, never touch storage.
		if (closed) {
			return channelClosed('channel closed');
		}
// STEP 2: Build the frame; pass its error through.
		const bytes = frame(event);
		if (!bytes.ok) {
			return bytes;
		}
// STEP 3: controller.enqueue(bytes) in a guarded block; an error (stream errored) → set closed, return CHANNEL_CLOSED.
		if (!enqueue(bytes.value)) {
			return channelClosed('channel closed');
		}
// STEP 4: Resolve opened. Return ok. Events carry only what RoomEvent allows; no intake text, prompts or rejected generations pass through here.
		resolveOpened();
		return { ok: true, value: undefined };
	}

// SIGNATURE: writeFinal(event: RoomEvent): void
	function writeFinal(event: RoomEvent): void {
// STEP 1: If closed, do nothing. Otherwise build the frame and enqueue it in a guarded block; any error sets closed. Never throws.
//         It does not resolve opened. Only the route calls it; workflows never see it.
		if (closed) {
			return;
		}
		const bytes = frame(event);
		if (!bytes.ok) {
			closed = true;
			return;
		}
		enqueue(bytes.value);
	}

// SIGNATURE: close(): void
	function close(): void {
// STEP 1: If not closed, close the controller in a guarded block and set closed = true. Idempotent.
//         (Changed 2026-12-11, AUDIT W6: close clears the heartbeat timer first, on every call.)
		stopHeartbeat();
		if (closed) {
			return;
		}
		try {
			controller?.close();
		} catch {
			// The stream was already cancelled or errored; it counts as closed either way.
			closed = true;
		}
		closed = true;
	}
}

/** AUDIT W6: Node timers have unref(); a browser-style numeric id has none and needs nothing. */
function unrefTimer(timer: unknown): void {
	if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') timer.unref();
}

// SIGNATURE: frame(event: RoomEvent): Result<Uint8Array, BroadcastErrorCode>   (private)
function frame(event: RoomEvent): Result<Uint8Array, BroadcastErrorCode> {
// STEP 1: JSON.stringify(event) in a guarded block; failure → CHANNEL_CLOSED with message 'event not serialisable'.
	let json: unknown;
	try {
		json = JSON.stringify(event);
	} catch {
		return channelClosed('event not serialisable');
	}
	if (typeof json !== 'string') {
		return channelClosed('event not serialisable');
	}
// STEP 2: Encode exactly `event: ${event.type}\n` + `data: ${json}\n\n` with TextEncoder (JSON has no raw newlines, so one data line is enough).
	return { ok: true, value: encoder.encode(`event: ${event.type}\n` + `data: ${json}\n\n`) };
}
