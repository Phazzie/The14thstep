// FILE: src/domain/seeded-choice.ts
// LAYER: 1 - Domain
// PURPOSE: Derive a stable, replayable pick from the stored meeting seed.
// ALLOWED IMPORTS: ../contracts/ids.ts (MeetingSeed), ../contracts/beat.ts (SeedLabel), ../contracts/config.ts (SeedHashConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: seed: MeetingSeed; label: string (a SeedLabel from contracts/beat.ts, optionally followed by ':' and a suffix the caller builds, e.g. 'crosstalk:round_1'); n or scale: number (integer >= 1, from the caller; roll's scale is MeetingFlowConfig.chanceScale); hash: SeedHashConfig
// OUTPUTS: pickIndex -> number (integer 0..n-1); roll -> number (integer 0..scale-1); shuffle -> readonly T[] (new array, same members)
// STATUS: TRANSLATED

// SIGNATURE: pickIndex(seed: MeetingSeed, label: string, n: number, hash: SeedHashConfig): number; roll(seed: MeetingSeed, label: string, scale: number, hash: SeedHashConfig): number; shuffle<T>(seed: MeetingSeed, label: string, items: readonly T[], hash: SeedHashConfig): readonly T[]

import type { MeetingSeed } from '../contracts/ids';
import type { SeedHashConfig } from '../contracts/config';

// STEP 1: Build the hash input as seed + ':' + label, so two labels never share a stream. ':' is a format separator, not tunable copy.
function hashInput(seed: MeetingSeed, label: string): string {
	return `${seed}:${label}`;
}
// STEP 2: hashString: start from hash.offsetBasis; for each UTF-16 code unit, XOR it into the running value, multiply by hash.prime with 32-bit integer multiply, force unsigned 32-bit (>>> 0). This is FNV-1a 32-bit; every constant comes from SeedHashConfig, so the file holds only 0 and 1.
function hashString(input: string, hash: SeedHashConfig): number {
	let value = hash.offsetBasis >>> 0;
	for (let i = 0; i < input.length; i += 1) {
		value = (value ^ input.charCodeAt(i)) >>> 0;
		value = Math.imul(value, hash.prime) >>> 0;
	}
	return value;
}
// STEP 3: pickIndex: precondition n is an integer >= 1. Callers guarantee it: plan-builder returns PLAN_INVALID for an empty candidate list (asker, hardQuestionSlugs) and omits an action step whose character has no action lines. Return hashString(seed, label) modulo n.
export function pickIndex(seed: MeetingSeed, label: string, n: number, hash: SeedHashConfig): number {
	return hashString(hashInput(seed, label), hash) % n;
}
// STEP 4: roll: return pickIndex(seed, label, scale, hash). Callers pass flow.chanceScale, so no literal 100 lives in domain. A step is included when roll < chancePer100 (chance 0 = never, chance = scale = always).
export function roll(seed: MeetingSeed, label: string, scale: number, hash: SeedHashConfig): number {
	return pickIndex(seed, label, scale, hash);
}
// STEP 5: shuffle: copy items; for i from the last index down to 1: j = pickIndex(seed, `${label}:${i}`, i + 1, hash); swap copy[i] and copy[j] (Fisher-Yates). Return the copy; never mutate the input.
export function shuffle<T>(seed: MeetingSeed, label: string, items: readonly T[], hash: SeedHashConfig): readonly T[] {
	const copy = items.slice();
	for (let i = copy.length - 1; i >= 1; i -= 1) {
		const j = pickIndex(seed, `${label}:${i}`, i + 1, hash);
		const atI = copy[i] as T;
		copy[i] = copy[j] as T;
		copy[j] = atI;
	}
	return copy;
}
// STEP 6: Determinism: the same (seed, label, n) returns the same result on every machine and every replay. Nothing else is read. Every label starts with a member of the SeedLabel union in contracts/beat.ts (the full list); labels are permanent once meetings exist, because renaming one silently changes stored meetings.
// STEP 7: No Result type: inputs are validated contract values; this file cannot fail.
