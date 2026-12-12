// FILE: src/contracts/seams/request-limits.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the socket that decides whether one person or address may start more work right now.
// ALLOWED IMPORTS: ../ids.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: RequestLimits, LimitDecision
// STATUS: AUDITED (contract types; added 2026-12-12, AUDIT R6-1)
// IMPLEMENTATIONS: src/infrastructure/real/in-memory-request-limits.ts (used by app-wiring and test-wiring alike; it has no outside dependency)
// NOTE: Added because anyone could start unlimited meetings and drive unlimited AI calls (AUDIT R6-1). The limits are per process; a
//       deployment with several app processes needs a shared store later (BLUEPRINT 7.3 #12).

import type { ViewerId } from '../ids';
import type { Result } from '../result';
import type { LimiterErrorCode } from '../errors';

/** allowed false carries how long to wait before the window that refused the request ends. */
export type LimitDecision = { allowed: true } | { allowed: false; retryAfterMs: number };

export interface RequestLimits {
	/** Counts one meeting start for this viewer AND this client address; refused when either limit is spent. A refused call counts nothing. */
	allowMeetingStart(viewerId: ViewerId, address: string): Result<LimitDecision, LimiterErrorCode>;
	/** Counts one intent for this viewer AND this client address. The route never calls it for ask_for_help, stay_with_support or resume_meeting. */
	allowIntent(viewerId: ViewerId, address: string): Result<LimitDecision, LimiterErrorCode>;
}
