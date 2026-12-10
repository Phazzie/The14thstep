// FILE: src/infrastructure/fakes/sequence-random.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Hand out random values from a known list so every test run is identical.
// IMPLEMENTS: RandomSeam (src/contracts/seams/random.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, Math.random, crypto, every package
// INPUTS: constructor options { ids?: string[]; seeds?: MeetingSeed[]; unavailable?: boolean }. When a list is omitted the fake counts upward
//         (ids '00000000-0000-4000-8000-000000000001', ...0002; seeds '0'.repeat(63)+'1', ...), which are still valid formats.
//         unavailable true makes every call return ENTROPY_UNAVAILABLE (set once at construction; test-controls defines no random control).
// OUTPUTS: a RandomSeam object
// STATUS: TRANSLATED
// PARITY: tests/parity/small-seams.parity.test.ts checks fake and real ids are lowercase UUID v4 and seeds are 64 lowercase hex.

import type { MeetingSeed } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { RandomErrorCode } from '../../contracts/errors';
import type { RandomSeam } from '../../contracts/seams/random';

export interface SequenceRandomOptions {
	ids?: readonly string[];
	seeds?: readonly MeetingSeed[];
	unavailable?: boolean;
}

// Same pattern as src/infrastructure/real/uuid-shape.ts; fakes may not import it, so they keep their own copy.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SEED_HEX = /^[0-9a-f]{64}$/;
const COUNTED_ID_PREFIX = '00000000-0000-4000-8000-';
const COUNTED_ID_DIGITS = 12;
const SEED_DIGITS = 64;
const HEX_RADIX = 16;

function entropyFailure<T>(message: string): Result<T, RandomErrorCode> {
	return { ok: false, error: { code: 'ENTROPY_UNAVAILABLE', message, retryAfterMs: null } };
}

export class SequenceRandom implements RandomSeam {
	private readonly ids: readonly string[];
	private readonly seeds: readonly MeetingSeed[];
	private readonly unavailable: boolean;
	private idIndex = 0;
	private seedIndex = 0;
	// Counted values start at 1 and advance only when a counted value is handed out, independent of the listed values.
	private countedIds = 0;
	private countedSeeds = 0;

	constructor(options: SequenceRandomOptions = {}) {
		this.ids = [...(options.ids ?? [])];
		this.seeds = [...(options.seeds ?? [])];
		this.unavailable = options.unavailable === true;
	}

// SIGNATURE: newId(): Result<string, RandomErrorCode>
	newId(): Result<string, RandomErrorCode> {
// STEP 1: If unavailable, return ENTROPY_UNAVAILABLE.
		if (this.unavailable) {
			return entropyFailure('fake random built unavailable');
		}
// STEP 2: Take the next listed id, or the next counted id when the list is used up or omitted.
		let value = this.ids[this.idIndex];
		if (value === undefined) {
			this.countedIds += 1;
			value = COUNTED_ID_PREFIX + this.countedIds.toString(HEX_RADIX).padStart(COUNTED_ID_DIGITS, '0');
		} else {
			this.idIndex += 1;
		}
// STEP 3: Validate the value is a lowercase UUID v4 before returning; a bad listed value is a test-setup error reported as ENTROPY_UNAVAILABLE
//         with message 'fixture id is not a UUID v4'.
		if (!UUID_V4.test(value)) {
			return entropyFailure('fixture id is not a UUID v4');
		}
		return { ok: true, value };
	}

// SIGNATURE: newSeed(): Result<MeetingSeed, RandomErrorCode>
	newSeed(): Result<MeetingSeed, RandomErrorCode> {
// STEP 1: If unavailable, return ENTROPY_UNAVAILABLE.
		if (this.unavailable) {
			return entropyFailure('fake random built unavailable');
		}
// STEP 2: Take the next listed seed, or the next counted seed. Validate 64 lowercase hex the same way.
		let value = this.seeds[this.seedIndex];
		if (value === undefined) {
			this.countedSeeds += 1;
			value = this.countedSeeds.toString(HEX_RADIX).padStart(SEED_DIGITS, '0');
		} else {
			this.seedIndex += 1;
		}
		if (!SEED_HEX.test(value)) {
			return entropyFailure('fixture seed is not 64 lowercase hex');
		}
		return { ok: true, value };
	}
}
