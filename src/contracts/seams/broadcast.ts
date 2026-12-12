// FILE: src/contracts/seams/broadcast.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the socket that pushes committed room events to the open meeting page.
// ALLOWED IMPORTS: ../snapshot.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: BroadcastStream, BroadcastSeam
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/recording-broadcast.ts, src/infrastructure/real/sse-broadcast.ts
// RULE: Called only by src/application/commit-then-broadcast.ts, only after MeetingStoreSeam.commitBeat returned ok.

import type { RoomEvent } from '../snapshot';
import type { Result } from '../result';
import type { BroadcastErrorCode } from '../errors';

/** One HTTP request's event stream, built by wiring and handed to the intent route through locals.makeBroadcast(). */
export interface BroadcastStream {
	broadcast: BroadcastSeam; // Goes to the workflow. Only commit-then-broadcast calls publish.
	stream: ReadableStream<Uint8Array>; // The SSE response body.
	opened: Promise<void>; // Resolves when the first event is published, so the route knows whether a stream was started. (Changed 2026-12-12, AUDIT R6-2) The real stream also resolves it when its first heartbeat is written, so a slow turn's response is not held back past heartbeatMs.
	writeFinal(event: RoomEvent): void; // The route's own last frame (intent_settled or workflow_failed). Never used by workflows.
	close(): void; // Idempotent.
}

export interface BroadcastSeam {
	/** Deliver one event to the request's open stream. CHANNEL_CLOSED is reported, never retried, and never rolls back storage. */
	publish(event: RoomEvent): Promise<Result<void, BroadcastErrorCode>>;
}
