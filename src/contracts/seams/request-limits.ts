// FILE: src/contracts/seams/request-limits.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the socket that decides whether one person or address may start more work right now.
// ALLOWED IMPORTS: ../ids.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: RequestLimits, LimitDecision, RequesterAddress (added 2026-12-12, AUDIT R7-2)
// STATUS: AUDITED (contract types; added 2026-12-12, AUDIT R6-1)
// IMPLEMENTATIONS: src/infrastructure/real/in-memory-request-limits.ts (used by app-wiring and test-wiring alike; it has no outside dependency)
// NOTE: (Changed 2026-12-12, AUDIT R7-1) The application layer asks this seam (WorkflowDeps.requestLimits), after the owner check, so
//       the presentation routes no longer call it.
// NOTE: Added because anyone could start unlimited meetings and drive unlimited AI calls (AUDIT R6-1). The limits are per process; a
//       deployment with several app processes needs a shared store later (BLUEPRINT 7.3 #12).

import type { ViewerId } from '../ids';
import type { Result } from '../result';
import type { LimiterErrorCode } from '../errors';

/** allowed false carries how long to wait before the window that refused the request ends. */
export type LimitDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

/**
 * (Added 2026-12-12, AUDIT R7-2) The client address a request came from, as adapter-node reports it, or null when it could not be read
 * (adapter-node throws when ADDRESS_HEADER is set but the request lacks that header). null counts only the viewer's limit, never refuses
 * because of the address, so a missing header can never cost a person in crisis their meeting.
 */
export type RequesterAddress = string | null;

export interface RequestLimits {
	/** Counts one meeting start for this viewer AND this client address; refused when either limit is spent. A refused call counts nothing.
	 *  (Changed 2026-12-12, AUDIT R7-1/R7-3) Called by start-meeting only for a valid, non-crisis form, just before the meeting is created.
	 *  (Changed 2026-12-12, AUDIT R8-1) Also called by handle-intent when the person resumes a meeting that started in crisis support. */
	allowMeetingStart(viewerId: ViewerId, address: RequesterAddress): Result<LimitDecision, LimiterErrorCode>;
	/** Counts one intent for this viewer AND this client address.
	 *  (Changed 2026-12-12, AUDIT R7-1) Called by handle-intent only for an owner's advance outside crisis support, or an expand_share: the
	 *  two intents that can call the AI. Never for a share (its words are always read), help, Stay, Resume or a stranger's request. */
	allowIntent(viewerId: ViewerId, address: RequesterAddress): Result<LimitDecision, LimiterErrorCode>;
}
