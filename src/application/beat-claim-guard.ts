// FILE: src/application/beat-claim-guard.ts
// LAYER: 2 - Application
// PURPOSE: Ask storage for the right to run one slow beat.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'random' | 'lease'>; key: ClaimKey; now: EpochMs
// OUTPUTS: Promise<Result<BeatClaimResult, WorkflowErrorCode>>; the BeatClaimResult is storage's answer unchanged; errors: BEAT_RETRYABLE, MEETING_NOT_FOUND, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: claimSlowBeat(deps, key, now) -> Promise<Result<BeatClaimResult, WorkflowErrorCode>>

// STEP 1: Draw the lease token with deps.random.newId() before calling storage (ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE). The token is used only if the claim is granted.
// STEP 2: Call deps.meetings.claimBeat({ ...key, now, leaseMs: deps.lease.leaseMs, newToken }). Storage decides atomically and never reads its own clock.
// STEP 3: Return storage's BeatClaimResult unchanged, retryAfterMs included (0 is valid and means the lease is ending now). The caller acts on it: 'claimed' -> it owns the beat until expiresAt; 'completed' -> it returns the stored outcome and runs nothing; 'in_progress' -> it returns BEAT_IN_PROGRESS with that retryAfterMs.
// STEP 4: Map storage errors: STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; NOT_FOUND -> MEETING_NOT_FOUND; anything else -> SERVICE_UNAVAILABLE.
// STEP 5: An expired lease held by a dead worker is taken over inside claimBeat; that worker's later commit fails CLAIM_LOST and writes nothing.
