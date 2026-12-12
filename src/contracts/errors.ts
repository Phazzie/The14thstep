// FILE: src/contracts/errors.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: List every failure code a seam, domain rule or workflow may return, so no file invents an error.
// ALLOWED IMPORTS: none
// FORBIDDEN IMPORTS: every package and every other layer
// INPUTS: none (type definitions only)
// OUTPUTS: CommitErrorCode, StorageErrorCode, AiErrorCode, ClockErrorCode, RandomErrorCode, IdentityErrorCode, BroadcastErrorCode, TelemetryErrorCode, DomainErrorCode, WorkflowErrorCode, BootErrorCode
//          (Changed 2026-12-12, AUDIT R6-1) plus LimiterErrorCode.
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

export type StorageErrorCode =
	| 'NOT_FOUND' // No row. Workflows map this AND owner mismatch to MEETING_NOT_FOUND.
	| 'VERSION_CONFLICT' // expectedVersion is stale. Caller reloads and re-resolves; never overwrites.
	| 'CLAIM_LOST' // The lease token is no longer current. The commit wrote nothing.
	| 'DUPLICATE_ENTRY' // (meetingId, beatId, kind) already exists. Commit wrote nothing.
	| 'CORRUPT_RECORD' // A row failed border validation in the codec.
	| 'STORAGE_TIMEOUT' // retryAfterMs set.
	| 'STORAGE_UNAVAILABLE'; // Connection refused or pool exhausted. retryAfterMs set.

export type AiErrorCode =
	| 'AI_TIMEOUT' // Transient. retryAfterMs set. Beat stays retryable.
	| 'AI_RATE_LIMITED' // Transient. retryAfterMs from the provider header or XaiAdapterConfig.defaultRetryAfterMs.
	| 'AI_UNAVAILABLE' // Transient 5xx or network failure.
	| 'AI_AUTH_FAILED' // Bad key. Not retryable. Surfaces as SERVICE_UNAVAILABLE.
	| 'AI_BAD_REQUEST' // HTTP 400/404/422: our prompt or model id is wrong. Not retryable, never a skip reason. Surfaces as SERVICE_UNAVAILABLE.
	| 'AI_REFUSED' // Provider content refusal. Skip reason.
	| 'AI_EMPTY' // 200 with no usable text. Skip reason. Never returned as success with '...'.
	| 'AI_MALFORMED'; // Body failed border parsing (including score JSON). Skip reason.

export type ClockErrorCode = 'CLOCK_UNAVAILABLE';
export type RandomErrorCode = 'ENTROPY_UNAVAILABLE';
export type IdentityErrorCode = 'NO_CREDENTIAL' | 'CREDENTIAL_INVALID' | 'IDENTITY_UNAVAILABLE';
export type BroadcastErrorCode = 'CHANNEL_CLOSED'; // The browser went away. Never undoes a commit; the next load rebuilds from storage.
export type TelemetryErrorCode = 'TELEMETRY_DROPPED'; // Always ignored by callers after being counted.
export type LimiterErrorCode = 'LIMITER_UNAVAILABLE'; // Added 2026-12-12, AUDIT R6-1. Callers let the request through (fail open): a broken limiter never locks a person out.

export type DomainErrorCode =
	| 'INTAKE_INVALID'
	| 'ROSTER_INVALID' // Config cannot seat the roster (missing chair, duplicate slug, too few visitors in pool).
	| 'PLAN_INVALID' // A planned step references a slug outside the roster or an action index out of range.
	| 'CURSOR_OUT_OF_RANGE'
	| 'STATE_INVALID' // schemaVersion or invariants failed.
	| 'STALE_BEAT' // expectedBeatId does not match the active beat.
	| 'WRONG_BEAT_KIND' // The intent does not fit the active beat (e.g. share on a topic beat).
	| 'PASS_NOT_ALLOWED' // Pass on the introduction gate.
	| 'TOPIC_INVALID'
	| 'SHARE_TEXT_INVALID' // Empty after trim or longer than maxShareInputChars.
	| 'EXPANSION_NOT_ALLOWED' // Not a character share, already expanded, or meeting in crisis.
	| 'MEETING_FINISHED'
	| 'NOT_IN_CRISIS';

export type WorkflowErrorCode =
	| DomainErrorCode
	| 'MEETING_NOT_FOUND' // Missing OR owned by someone else. Same code, same 404, so ownership is never leaked.
	| 'BEAT_IN_PROGRESS' // Another request holds the claim. retryAfterMs set.
	| 'BEAT_RETRYABLE' // Transient AI or storage failure. Beat left active and unclaimed. retryAfterMs set.
	| 'STATE_CHANGED' // VERSION_CONFLICT after one reload-and-retry. Client should reload the snapshot.
	| 'SERVICE_UNAVAILABLE'; // Non-retryable infrastructure failure (AI auth, corrupt record).

/** What commit-then-broadcast hands back: the three storage codes each caller retries or maps itself, or an already-mapped workflow code. */
export type CommitErrorCode = Extract<StorageErrorCode, 'VERSION_CONFLICT' | 'CLAIM_LOST' | 'DUPLICATE_ENTRY'> | WorkflowErrorCode;

export type BootErrorCode = 'ENV_MISSING' | 'ENV_INVALID' | 'CONTENT_INVALID'; // Composition root halts the process on any of these.
