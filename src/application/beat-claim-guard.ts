// FILE: src/application/beat-claim-guard.ts
// LAYER: 2 - Application
// PURPOSE: Ask storage for the right to run one slow beat.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'random' | 'lease'>; key: ClaimKey; now: EpochMs
// OUTPUTS: Promise<Result<BeatClaimResult, WorkflowErrorCode>>; the BeatClaimResult is storage's answer unchanged; errors: BEAT_RETRYABLE, MEETING_NOT_FOUND, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED

// SIGNATURE: claimSlowBeat(deps, key, now) -> Promise<Result<BeatClaimResult, WorkflowErrorCode>>

import type { WorkflowDeps } from '../contracts/workflows';
import type { BeatClaimResult, ClaimKey } from '../contracts/meeting';
import type { EpochMs } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';

export type ClaimDeps = Pick<WorkflowDeps, 'meetings' | 'random' | 'lease'>;

export async function claimSlowBeat(deps: ClaimDeps, key: ClaimKey, now: EpochMs): Promise<Result<BeatClaimResult, WorkflowErrorCode>> {
// STEP 1: Draw the lease token with deps.random.newId() before calling storage (ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE). The token is used only if the claim is granted.
	const token = deps.random.newId();
	if (!token.ok) return fail('SERVICE_UNAVAILABLE', null);
// STEP 2: Call deps.meetings.claimBeat({ ...key, now, leaseMs: deps.lease.leaseMs, newToken }). Storage decides atomically and never reads its own clock.
	const claimed = await deps.meetings.claimBeat({ ...key, now, leaseMs: deps.lease.leaseMs, newToken: token.value });
// STEP 3: Return storage's BeatClaimResult unchanged, retryAfterMs included (0 is valid and means the lease is ending now). The caller acts on it: 'claimed' -> it owns the beat until expiresAt; 'completed' -> it returns the stored outcome and runs nothing; 'in_progress' -> it returns BEAT_IN_PROGRESS with that retryAfterMs.
	if (claimed.ok) return { ok: true, value: claimed.value };
// STEP 4: Map storage errors: STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; NOT_FOUND -> MEETING_NOT_FOUND; anything else -> SERVICE_UNAVAILABLE.
	const { code, retryAfterMs } = claimed.error;
	if (code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE') return fail('BEAT_RETRYABLE', retryAfterMs);
	if (code === 'NOT_FOUND') return fail('MEETING_NOT_FOUND', null);
	return fail('SERVICE_UNAVAILABLE', null);
}
// STEP 5: An expired lease held by a dead worker is taken over inside claimBeat; that worker's later commit fails CLAIM_LOST and writes nothing.
// A takeover happens inside claimBeat; the old worker's commit then fails CLAIM_LOST and writes nothing.

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
