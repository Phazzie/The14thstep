// FILE: src/infrastructure/fakes/recording-broadcast.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Record every room event sent through per-request streams so tests can assert what the browser would have received.
// IMPLEMENTS: BroadcastStream and BroadcastSeam (src/contracts/seams/broadcast.ts); FakeBroadcastControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), web-standard ReadableStream / TextEncoder (globals, no package)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: factory createRecordingBroadcast() — no options
// OUTPUTS: { makeBroadcast: () => BroadcastStream; controls: FakeBroadcastControls }. test-wiring sets AppServices.makeBroadcast = makeBroadcast
//          (a zero-arg factory, same shape as the real one) and controls.broadcast = controls. One shared log spans every stream it makes.
// STATUS: AUDITED
// PARITY: tests/parity/broadcast.parity.test.ts runs one intent through this fake and through sse-broadcast.ts (read back from the stream)
//         and asserts the same ordered event list, final frame included.
// STATE (private): log RoomEvent[] (published events and final frames, in order); failures BroadcastErrorCode[];
//                  armedCloseAfter number | null (applies to the next stream made only).

// SIGNATURE: controls.closeAfter(count: number): void   (FakeBroadcastControls)
// STEP 1: Set armedCloseAfter = count (integer >= 0). The NEXT stream made by makeBroadcast takes it; that stream acts closed after `count`
//         successful publishes of its own. Streams made later are unarmed unless closeAfter is called again.

// SIGNATURE: controls.events(): readonly RoomEvent[]   (FakeBroadcastControls)
// STEP 1: Return deep copies of log in order: every successful publish and every writeFinal frame, across all streams.

// SIGNATURE: controls.failures(): readonly BroadcastErrorCode[]   (FakeBroadcastControls)
// STEP 1: Return a copy of failures in order: one CHANNEL_CLOSED per refused publish.

// SIGNATURE: makeBroadcast(): BroadcastStream
// STEP 1: Create per-stream state: closed = false, published = 0, limit = armedCloseAfter; then set armedCloseAfter = null.
// STEP 2: Create a web-standard ReadableStream and keep its controller; its cancel callback sets closed = true (the browser went away).
// STEP 3: Create opened as a Promise and keep its resolver; it resolves on the first successful publish and never rejects.
// STEP 4: Return { broadcast: { publish }, stream, opened, writeFinal, close } with the functions below bound to this stream's state.

// SIGNATURE: broadcast.publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>>
// STEP 1: If closed, or limit is set and published >= limit, push CHANNEL_CLOSED to failures and return it. Never throws, never retries,
//         never touches storage (a closed channel never undoes a commit).
// STEP 2: JSON.stringify(event) in a guarded block, as sse-broadcast does; failure = push CHANNEL_CLOSED to failures and return it with
//         message 'event not serialisable', so the defect surfaces in tests.
// STEP 3: Append a deep copy to log; enqueue the same SSE frame sse-broadcast writes (`event: ${event.type}\n` + `data: ${json}\n\n`) so a
//         route-level test reads the stream the same way; published += 1; resolve opened. Return ok.

// SIGNATURE: writeFinal(event: RoomEvent): void
// STEP 1: If closed, do nothing. Otherwise append a deep copy to log and enqueue its frame as in publish STEP 3. It does not count toward
//         limit and does not resolve opened. Only the route calls it, with an 'intent_settled' or 'workflow_failed' event.

// SIGNATURE: close(): void
// STEP 1: If not closed, close the controller in a guarded block and set closed = true. Idempotent.
