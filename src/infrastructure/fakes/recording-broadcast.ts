// FILE: src/infrastructure/fakes/recording-broadcast.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Record every room event sent through per-request streams so tests can assert what the browser would have received.
// IMPLEMENTS: BroadcastStream and BroadcastSeam (src/contracts/seams/broadcast.ts); FakeBroadcastControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), web-standard ReadableStream / TextEncoder (globals, no package)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: factory createRecordingBroadcast() — no options
// OUTPUTS: { makeBroadcast: () => BroadcastStream; controls: FakeBroadcastControls }. test-wiring sets AppServices.makeBroadcast = makeBroadcast
//          (a zero-arg factory, same shape as the real one) and controls.broadcast = controls. One shared log spans every stream it makes.
// STATUS: TRANSLATED
// PARITY: tests/parity/broadcast.parity.test.ts runs one intent through this fake and through sse-broadcast.ts (read back from the stream)
//         and asserts the same ordered event list, final frame included.
// STATE (private): log RoomEvent[] (published events and final frames, in order); failures BroadcastErrorCode[];
//                  armedCloseAfter number | null (applies to the next stream made only).

import type { RoomEvent } from '../../contracts/snapshot';
import type { Result } from '../../contracts/result';
import type { BroadcastErrorCode } from '../../contracts/errors';
import type { BroadcastStream } from '../../contracts/seams/broadcast';
import type { FakeBroadcastControls } from '../../contracts/test-controls';

export interface RecordingBroadcast {
	makeBroadcast: () => BroadcastStream;
	controls: FakeBroadcastControls;
}

/** JSON text of the event, or null when it cannot be serialised (same guard as sse-broadcast's frame()). */
function serialise(event: RoomEvent): string | null {
	try {
		const json: unknown = JSON.stringify(event);
		return typeof json === 'string' ? json : null;
	} catch {
		return null;
	}
}

export function createRecordingBroadcast(): RecordingBroadcast {
	const log: RoomEvent[] = [];
	const failures: BroadcastErrorCode[] = [];
	let armedCloseAfter: number | null = null;
	const encoder = new TextEncoder();

	const refuse = (message: string): Result<void, BroadcastErrorCode> => {
		failures.push('CHANNEL_CLOSED');
		return { ok: false, error: { code: 'CHANNEL_CLOSED', message, retryAfterMs: null } };
	};

	const controls: FakeBroadcastControls = {
// SIGNATURE: controls.closeAfter(count: number): void   (FakeBroadcastControls)
		closeAfter(count: number): void {
// STEP 1: Set armedCloseAfter = count (integer >= 0). The NEXT stream made by makeBroadcast takes it; that stream acts closed after `count`
//         successful publishes of its own. Streams made later are unarmed unless closeAfter is called again.
			// A negative or fractional count is a test-setup mistake and arms nothing.
			if (Number.isSafeInteger(count) && count >= 0) {
				armedCloseAfter = count;
			}
		},

// SIGNATURE: controls.events(): readonly RoomEvent[]   (FakeBroadcastControls)
		events(): readonly RoomEvent[] {
// STEP 1: Return deep copies of log in order: every successful publish and every writeFinal frame, across all streams.
			return log.map((event) => structuredClone(event));
		},

// SIGNATURE: controls.failures(): readonly BroadcastErrorCode[]   (FakeBroadcastControls)
		failures(): readonly BroadcastErrorCode[] {
// STEP 1: Return a copy of failures in order: one CHANNEL_CLOSED per refused publish.
			return [...failures];
		},
	};

// SIGNATURE: makeBroadcast(): BroadcastStream
	function makeBroadcast(): BroadcastStream {
// STEP 1: Create per-stream state: closed = false, published = 0, limit = armedCloseAfter; then set armedCloseAfter = null.
		let closed = false;
		let published = 0;
		const limit = armedCloseAfter;
		armedCloseAfter = null;
		// "Acts closed" once the armed limit is reached: publishes are refused and, like a cancelled real stream, final frames are dropped.
		const actsClosed = (): boolean => closed || (limit !== null && published >= limit);

// STEP 2: Create a web-standard ReadableStream and keep its controller; its cancel callback sets closed = true (the browser went away).
		let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
		const stream = new ReadableStream<Uint8Array>({
			start(streamController) {
				controller = streamController;
			},
			cancel() {
				closed = true;
			},
		});

// STEP 3: Create opened as a Promise and keep its resolver; it resolves on the first successful publish and never rejects.
		let resolveOpened: () => void = () => undefined;
		const opened = new Promise<void>((resolve) => {
			resolveOpened = resolve;
		});

		/** Enqueue one SSE frame in a guarded block, as sse-broadcast does; a failure marks the stream closed. */
		const enqueue = (eventType: string, json: string): boolean => {
			try {
				controller?.enqueue(encoder.encode(`event: ${eventType}\n` + `data: ${json}\n\n`));
				return controller !== null;
			} catch {
				closed = true;
				return false;
			}
		};

// STEP 4: Return { broadcast: { publish }, stream, opened, writeFinal, close } with the functions below bound to this stream's state.
		// publish, writeFinal and close are hoisted function declarations, so they can be returned here above their bodies.
		return { broadcast: { publish }, stream, opened, writeFinal, close };

// SIGNATURE: broadcast.publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>>
		async function publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>> {
// STEP 1: If closed, or limit is set and published >= limit, push CHANNEL_CLOSED to failures and return it. Never throws, never retries,
//         never touches storage (a closed channel never undoes a commit).
			if (actsClosed()) {
				return refuse('channel closed');
			}
// STEP 2: JSON.stringify(event) in a guarded block, as sse-broadcast does; failure = push CHANNEL_CLOSED to failures and return it with
//         message 'event not serialisable', so the defect surfaces in tests.
			const json = serialise(event);
			if (json === null) {
				return refuse('event not serialisable');
			}
// STEP 3: Append a deep copy to log; enqueue the same SSE frame sse-broadcast writes (`event: ${event.type}\n` + `data: ${json}\n\n`) so a
//         route-level test reads the stream the same way; published += 1; resolve opened. Return ok.
			// The frame is enqueued first so the log never holds an event the stream refused; the copy is parsed back from the
			// frame's JSON, so the log holds exactly what a reader of the real SSE stream would decode.
			if (!enqueue(event.type, json)) {
				return refuse('channel closed');
			}
			log.push(JSON.parse(json) as RoomEvent);
			published += 1;
			resolveOpened();
			return { ok: true, value: undefined };
		}

// SIGNATURE: writeFinal(event: RoomEvent): void
		function writeFinal(event: RoomEvent): void {
// STEP 1: If closed, do nothing. Otherwise append a deep copy to log and enqueue its frame as in publish STEP 3. It does not count toward
//         limit and does not resolve opened. Only the route calls it, with an 'intent_settled' or 'workflow_failed' event.
			if (actsClosed()) {
				return;
			}
			const json = serialise(event);
			if (json !== null && enqueue(event.type, json)) {
				log.push(JSON.parse(json) as RoomEvent);
			}
		}

// SIGNATURE: close(): void
		function close(): void {
// STEP 1: If not closed, close the controller in a guarded block and set closed = true. Idempotent.
			if (closed) {
				return;
			}
			try {
				controller?.close();
			} catch {
				// The stream was already cancelled or errored; it is closed either way.
				closed = true;
			}
			closed = true;
		}
	}

	return { makeBroadcast, controls };
}
