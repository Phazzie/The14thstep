// FILE: src/contracts/seams/random.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the only source of randomness, so no core file calls Math.random or crypto.
// ALLOWED IMPORTS: ../ids.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: RandomSeam
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/sequence-random.ts, src/infrastructure/real/crypto-random.ts
// NOTE: Seeded choices INSIDE a meeting never call this seam. They derive from MeetingRecord.seed in src/domain/seeded-choice.ts.

import type { MeetingSeed } from '../ids';
import type { Result } from '../result';
import type { RandomErrorCode } from '../errors';

export interface RandomSeam {
	/** Lowercase UUID v4. Used for meeting, entry, note ids and lease tokens. */
	newId(): Result<string, RandomErrorCode>;
	/** 64 lowercase hex characters (256 bits). Called exactly once per meeting, at creation. */
	newSeed(): Result<MeetingSeed, RandomErrorCode>;
}
