// FILE: src/infrastructure/real/uuid-shape.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Decide whether a value is a lowercase UUID v4 string.
// IMPLEMENTS: no seam; a border check used by postgres-row-codec.ts, postgres-state-codec.ts, postgres-meeting-store.ts,
//             postgres-beat-commit.ts, postgres-memory-store.ts, crypto-random.ts and signed-cookie-identity.ts
// ALLOWED IMPORTS: none (pure check)
// FORBIDDEN IMPORTS: src/*, every package
// INPUTS: value: unknown
// OUTPUTS: isLowercaseUuidV4(value): boolean
// STATUS: TRANSLATED
// NOTE: The Postgres adapters call this before any id reaches a uuid cast, so a malformed id never becomes a driver error (finding 35).
//       The fakes keep their own copy of the same pattern because fakes may import nothing outside contracts; parity tests compare both.

const UUID_LENGTH = 36;
// Same pattern as the fakes' private copy (sequence-random.ts); parity tests compare both.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// SIGNATURE: isLowercaseUuidV4(value: unknown): boolean
export function isLowercaseUuidV4(value: unknown): boolean {
// STEP 1: Return false unless value is a string of exactly 36 characters.
	if (typeof value !== 'string' || value.length !== UUID_LENGTH) {
		return false;
	}
// STEP 2: Return whether it matches 8-4-4-4-12 lowercase hex with '4' as the version digit and one of 8, 9, a, b as the variant digit.
	return UUID_V4.test(value);
}
