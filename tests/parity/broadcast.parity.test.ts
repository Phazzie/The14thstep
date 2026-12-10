// FILE: tests/parity/broadcast.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the SSE broadcast emits the same event sequence as the recording broadcast.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: the two zero-argument factories (sse-broadcast and recording-broadcast), each returning the contract BroadcastStream
// OUTPUTS: pass/fail per case
// STATUS: AUDITED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.

// STEP 1: Given each factory, Then it returns { broadcast, stream, opened, writeFinal, close } and a second call returns a new, independent stream.
// STEP 2: Given three published events, Then the recording list and the parsed SSE stream hold the same events in order, and opened resolved at the first publish.
// STEP 3: Given writeFinal({ type: 'intent_settled', version, replayed }), Then it is the last frame on both sides; workflows never call writeFinal (only the route does).
// STEP 4: Given close() called twice, Then the second is a no-op; given publish after close, Then CHANNEL_CLOSED on both sides and nothing throws.
// STEP 5: Given closeAfter(1) on the fake and a cancelled reader on the real side, Then the second publish returns CHANNEL_CLOSED on both and failures() records it on the fake.
// STEP 6: Given each RoomEvent kind (entries_committed, beat_changed, entry_updated, crisis_changed, meeting_finished, intent_settled, workflow_failed), Then the SSE frame is one event: line plus one data: JSON line that round-trips to the same value.
