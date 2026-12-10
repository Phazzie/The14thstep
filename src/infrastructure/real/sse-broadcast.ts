// FILE: src/infrastructure/real/sse-broadcast.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Write room events onto one HTTP request's Server-Sent Events stream.
// IMPLEMENTS: BroadcastStream and BroadcastSeam (src/contracts/seams/broadcast.ts) — one stream per intent request
// ALLOWED IMPORTS: ../../contracts/* (types only), web-standard ReadableStream / TextEncoder (no package)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*
// INPUTS: zero-arg factory createSseBroadcast() — no config. app-wiring sets AppServices.makeBroadcast = createSseBroadcast.
// OUTPUTS: BroadcastStream { broadcast, stream, opened, writeFinal, close }. The route returns `stream` with Content-Type text/event-stream,
//          writes its closing 'intent_settled' or 'workflow_failed' frame through writeFinal, then calls close().
// STATUS: AUDITED
// PARITY: tests/parity/broadcast.parity.test.ts reads `stream` back and compares the event list with recording-broadcast.ts.

// SIGNATURE: createSseBroadcast(): BroadcastStream
// STEP 1: Create a web-standard ReadableStream; keep its controller; closed = false.
// STEP 2: On the stream's cancel callback (the browser went away), set closed = true.
// STEP 3: Create opened as a Promise and keep its resolver; it resolves on the first successful publish and never rejects.
// STEP 4: Return { broadcast: { publish }, stream, opened, writeFinal, close } bound to this stream's state.

// SIGNATURE: frame(event: RoomEvent): Result<Uint8Array, BroadcastErrorCode>   (private)
// STEP 1: JSON.stringify(event) in a guarded block; failure → CHANNEL_CLOSED with message 'event not serialisable'.
// STEP 2: Encode exactly `event: ${event.type}\n` + `data: ${json}\n\n` with TextEncoder (JSON has no raw newlines, so one data line is enough).

// SIGNATURE: broadcast.publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>>
// STEP 1: If closed, return CHANNEL_CLOSED. Never retry, never buffer for later, never touch storage.
// STEP 2: Build the frame; pass its error through.
// STEP 3: controller.enqueue(bytes) in a guarded block; an error (stream errored) → set closed, return CHANNEL_CLOSED.
// STEP 4: Resolve opened. Return ok. Events carry only what RoomEvent allows; no intake text, prompts or rejected generations pass through here.

// SIGNATURE: writeFinal(event: RoomEvent): void
// STEP 1: If closed, do nothing. Otherwise build the frame and enqueue it in a guarded block; any error sets closed. Never throws.
//         It does not resolve opened. Only the route calls it; workflows never see it.

// SIGNATURE: close(): void
// STEP 1: If not closed, close the controller in a guarded block and set closed = true. Idempotent.
