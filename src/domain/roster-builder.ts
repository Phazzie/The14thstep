// FILE: src/domain/roster-builder.ts
// LAYER: 1 - Domain
// PURPOSE: Build the fixed seating for one meeting, including its seeded speaking order.
// ALLOWED IMPORTS: ../contracts/character.ts, ../contracts/config.ts (CharacterCatalog, MeetingFlowConfig, SeedHashConfig), ../contracts/ids.ts (MeetingSeed), ../contracts/result.ts, ../contracts/errors.ts, ./seeded-choice.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: catalog: CharacterCatalog; flow: MeetingFlowConfig (coreSlugs, chairSlug, readerSlug, visitorSeatCount, roundSeatCount); seed: MeetingSeed; hash: SeedHashConfig
// OUTPUTS: Result<Roster, 'ROSTER_INVALID'>
// STATUS: TRANSLATED

// SIGNATURE: buildRoster(catalog: CharacterCatalog, flow: MeetingFlowConfig, seed: MeetingSeed, hash: SeedHashConfig): Result<Roster, Extract<DomainErrorCode, 'ROSTER_INVALID'>>

import type { CharacterProfile, CharacterSlug, Roster, RosterSeat } from '../contracts/character';
import type { CharacterCatalog, MeetingFlowConfig, SeedHashConfig } from '../contracts/config';
import type { MeetingSeed } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';
import { shuffle } from './seeded-choice';

/** The VisitorSlug prefix declared in contracts/character.ts. */
const VISITOR_PREFIX = 'visitor-';

export function buildRoster(
	catalog: CharacterCatalog,
	flow: MeetingFlowConfig,
	seed: MeetingSeed,
	hash: SeedHashConfig
): Result<Roster, Extract<DomainErrorCode, 'ROSTER_INVALID'>> {

// STEP 1: Validate config fit, fail closed with ROSTER_INVALID: every flow.coreSlugs entry has exactly one catalog.core profile; chairSlug and readerSlug are in coreSlugs and differ; coreSlugs has no duplicates; flow.visitorSeatCount === flow.roundSeatCount - (coreSlugs.length - 1) (boot checks the same rule; this repeats it so a bad slice can never seat a room); catalog.visitorPool.length >= flow.visitorSeatCount; every visitor slug starts with 'visitor-' (the VisitorSlug prefix declared in contracts/character.ts) and is unique.
	if (!configFits(catalog, flow)) {
		return { ok: false, error: { code: 'ROSTER_INVALID', message: 'ROSTER_INVALID', retryAfterMs: null } };
	}
// STEP 2: Seat the chair first: { slug: chairSlug, seatOrder: 0, role: 'chair' }.
	const seats: RosterSeat[] = [{ slug: flow.chairSlug, seatOrder: 0, role: 'chair' }];
// STEP 3: Seat the remaining core slugs in flow.coreSlugs order (skipping the chair), seatOrder counting up from 1; role 'reader' for readerSlug, 'member' for the rest.
	for (const slug of flow.coreSlugs) {
		if (slug === flow.chairSlug) continue;
		seats.push({ slug, seatOrder: seats.length, role: slug === flow.readerSlug ? 'reader' : 'member' });
	}
// STEP 4: Pick visitors: shuffle(seed, 'visitors', catalog.visitorPool, hash) and take the first flow.visitorSeatCount.
	const picked = shuffle(seed, 'visitors', catalog.visitorPool, hash).slice(0, flow.visitorSeatCount);
// STEP 5: Seat each visitor after the core seats, continuing seatOrder, role 'visitor'.
	for (const visitor of picked) seats.push({ slug: visitor.slug, seatOrder: seats.length, role: 'visitor' });
// STEP 6: visitorProfiles = full copies of the picked visitor profiles (immutable snapshot, so later edits to visitors.data.ts never change a stored meeting). Core profiles are NOT copied; they resolve by slug from the catalog.
	const visitorProfiles = picked.map(copyProfile);
// STEP 7: speakingOrder = shuffle(seed, 'speaking_order', every non-chair seat slug in seat order, hash). Its length is exactly flow.roundSeatCount (v1 6); across rounds 1 to 3 each slug in it gives exactly one respond_to share (plan-builder.ts).
	const nonChair: CharacterSlug[] = seats.filter((seat) => seat.role !== 'chair').map((seat) => seat.slug);
	const speakingOrder = shuffle(seed, 'speaking_order', nonChair, hash);
// STEP 8: Return ok({ schemaVersion: 1, seats, visitorProfiles, speakingOrder }). Never re-run for an existing meeting; the roster is fixed at creation.
	return { ok: true, value: { schemaVersion: 1, seats, visitorProfiles, speakingOrder } };
}

function configFits(catalog: CharacterCatalog, flow: MeetingFlowConfig): boolean {
	const core = flow.coreSlugs;
	if (new Set(core).size !== core.length) return false;
	if (!core.every((slug) => catalog.core.filter((profile) => profile.slug === slug).length === 1)) return false;
	if (!core.includes(flow.chairSlug) || !core.includes(flow.readerSlug) || flow.chairSlug === flow.readerSlug) return false;
	if (flow.visitorSeatCount !== flow.roundSeatCount - (core.length - 1)) return false;
	if (flow.visitorSeatCount < 0 || catalog.visitorPool.length < flow.visitorSeatCount) return false;
	const visitorSlugs = catalog.visitorPool.map((profile) => profile.slug);
	if (new Set(visitorSlugs).size !== visitorSlugs.length) return false;
	return visitorSlugs.every((slug) => slug.startsWith(VISITOR_PREFIX));
}

function copyProfile(profile: CharacterProfile): CharacterProfile {
	return { ...profile, voiceExamples: [...profile.voiceExamples], actionLines: [...profile.actionLines] };
}
