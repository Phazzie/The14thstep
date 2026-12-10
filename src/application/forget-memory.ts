// FILE: src/application/forget-memory.ts
// LAYER: 2 - Application
// PURPOSE: Delete every memory note for one viewer.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'clock' | 'telemetry'>; viewerId: ViewerId
// OUTPUTS: Promise<Result<ForgetMemoryValue, WorkflowErrorCode>>; errors: BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED

// SIGNATURE: forgetMemory(deps, viewerId) -> Promise<Result<ForgetMemoryValue, WorkflowErrorCode>>

import type { ForgetMemoryValue, WorkflowDeps } from '../contracts/workflows';
import type { ViewerId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';

export type ForgetMemoryDeps = Pick<WorkflowDeps, 'memory' | 'clock' | 'telemetry'>;

export async function forgetMemory(deps: ForgetMemoryDeps, viewerId: ViewerId): Promise<Result<ForgetMemoryValue, WorkflowErrorCode>> {
// STEP 1: Call deps.memory.deleteAllNotes(viewerId). The viewer id comes from the identity seam in the server hook, never from the request body, so nobody can delete another person's notes.
	const deleted = await deps.memory.deleteAllNotes(viewerId);
// STEP 2: Map STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; any other error -> SERVICE_UNAVAILABLE. Idempotent: a second call deletes 0 and succeeds.
	if (!deleted.ok) {
		const { code, retryAfterMs } = deleted.error;
		const transient = code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE';
		const mapped: WorkflowErrorCode = transient ? 'BEAT_RETRYABLE' : 'SERVICE_UNAVAILABLE';
		return { ok: false, error: { code: mapped, message: code, retryAfterMs: transient ? retryAfterMs : null } };
	}
	const deletedCount = deleted.value;
// STEP 3: Record telemetry 'memory_deleted' { deletedCount } with time from deps.clock.now(); a clock or telemetry failure is ignored.
	const now = deps.clock.now();
	if (now.ok) await deps.telemetry.record({ name: 'memory_deleted', at: now.value, meetingId: null, fields: { deletedCount } });
// STEP 4: Return ok({ deletedCount }).
	return { ok: true, value: { deletedCount } };
}
