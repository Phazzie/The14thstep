// FILE: src/infrastructure/real/crypto-random.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Produce random values from the platform's cryptographic source.
// IMPLEMENTS: RandomSeam (src/contracts/seams/random.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./uuid-shape.ts, `node:crypto` (randomUUID, randomBytes)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, Math.random
// INPUTS: none
// OUTPUTS: a RandomSeam object
// STATUS: TRANSLATED
// PARITY: tests/parity/small-seams.parity.test.ts checks formats match sequence-random.ts.

import { randomBytes, randomUUID } from 'node:crypto';
import type { MeetingSeed } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { RandomErrorCode } from '../../contracts/errors';
import type { RandomSeam } from '../../contracts/seams/random';
import { isLowercaseUuidV4 } from './uuid-shape';

const SEED_BYTES = 32; // 256 bits, 64 hex characters.
const SEED_HEX = /^[0-9a-f]{64}$/;

function entropyFailure<T>(message: string): Result<T, RandomErrorCode> {
	return { ok: false, error: { code: 'ENTROPY_UNAVAILABLE', message, retryAfterMs: null } };
}

export class CryptoRandom implements RandomSeam {
// SIGNATURE: newId(): Result<string, RandomErrorCode>
	newId(): Result<string, RandomErrorCode> {
// STEP 1: Call randomUUID() in a guarded block; a thrown error → ENTROPY_UNAVAILABLE.
		let raw: string;
		try {
			raw = randomUUID();
		} catch {
			return entropyFailure('randomUUID failed');
		}
// STEP 2: Lowercase it and confirm it with isLowercaseUuidV4; mismatch → ENTROPY_UNAVAILABLE. Return ok.
		const value = raw.toLowerCase();
		if (!isLowercaseUuidV4(value)) {
			return entropyFailure('randomUUID returned a value that is not a UUID v4');
		}
		return { ok: true, value };
	}

// SIGNATURE: newSeed(): Result<MeetingSeed, RandomErrorCode>
	newSeed(): Result<MeetingSeed, RandomErrorCode> {
// STEP 1: randomBytes(32) in a guarded block; error → ENTROPY_UNAVAILABLE.
		let bytes: Buffer;
		try {
			bytes = randomBytes(SEED_BYTES);
		} catch {
			return entropyFailure('randomBytes failed');
		}
// STEP 2: Encode as lowercase hex (64 characters). Return ok.
		const value = bytes.toString('hex').toLowerCase();
		// Extra border check: the same 64-lowercase-hex shape sequence-random.ts validates.
		if (!SEED_HEX.test(value)) {
			return entropyFailure('seed is not 64 lowercase hex');
		}
		return { ok: true, value };
	}
}
