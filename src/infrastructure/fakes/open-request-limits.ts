// FILE: src/infrastructure/fakes/open-request-limits.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Let every request through in offline tests, so meeting tests never depend on how fast they run.
// IMPLEMENTS: RequestLimits (src/contracts/seams/request-limits.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: none
// OUTPUTS: a RequestLimits object
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R6-1). The real counting limiter is tested on its own in tests/parity/request-limits.test.ts, and the
//       routes' refusals with a stub in tests/offline/request-limits-route.test.ts.

import type { ViewerId } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { LimiterErrorCode } from '../../contracts/errors';
import type { LimitDecision, RequestLimits, RequesterAddress } from '../../contracts/seams/request-limits';

const ALLOWED: Result<LimitDecision, LimiterErrorCode> = { ok: true, value: { allowed: true } };

export class OpenRequestLimits implements RequestLimits {
// STEP 1: allowMeetingStart always answers allowed.
	allowMeetingStart(_viewerId: ViewerId, _address: RequesterAddress): Result<LimitDecision, LimiterErrorCode> {
		return ALLOWED;
	}
// STEP 2: allowIntent always answers allowed.
	allowIntent(_viewerId: ViewerId, _address: RequesterAddress): Result<LimitDecision, LimiterErrorCode> {
		return ALLOWED;
	}
}
