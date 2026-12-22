import { CORE_CHARACTERS, validateCharacterNarrativeFields } from './characters';
import type { CharacterProfile } from './types';
import type { CompletedRoster } from '$lib/seams/database/contract';
import { validateUuid } from '$lib/seams/uuid/contract';

function canReturn(profile: CharacterProfile): boolean {
	return (
		validateUuid(profile.id) &&
		profile.status === 'active' &&
		profile.tier !== 'core' &&
		profile.tier !== 'archived' &&
		validateCharacterNarrativeFields(profile).ok
	);
}

function isRegular(character: CharacterProfile, seat: CharacterProfile, roster: CompletedRoster) {
	return (
		character.meetingCount >= 5 ||
		(seat.tier === 'regular' && seat.meetingCount > 0) ||
		roster.breakthroughCharacterIds?.includes(seat.id)
	);
}

function uniqueReturningSeats(roster: CompletedRoster) {
	const seen = new Set<string>();
	return roster.participants.filter((seat) => {
		if (seen.has(seat.id) || !canReturn(seat)) return false;
		seen.add(seat.id);
		return true;
	});
}

// Treat pool membership as belonging to this user's history. Never reclassify a
// shared character row or count duplicate seats as evidence of another visit.
export function returningCharacters(history: readonly CompletedRoster[]) {
	const seenMeetings = new Set<string>();
	const candidates = new Map<string, CharacterProfile>();
	const recent = new Set<string>();
	const appearances = new Map<string, number>();
	for (const roster of history) {
		if (seenMeetings.has(roster.meetingId)) continue;
		seenMeetings.add(roster.meetingId);
		for (const participant of uniqueReturningSeats(roster)) {
			const { id } = participant;
			if (seenMeetings.size <= 2) recent.add(id);
			const character = candidates.get(id) ?? {
				...participant,
				meetingCount: 0,
				lastSeenAt: roster.endedAt,
				tier: 'pool'
			};
			// History is newest first. This seat's snapshot covers earlier rooms,
			// while the observed count includes this room and more recent ones.
			const observed = (appearances.get(id) ?? 0) + 1;
			appearances.set(id, observed);
			const prior = participant.isVisitor ? 0 : participant.meetingCount;
			character.meetingCount = Math.max(character.meetingCount, prior + observed);
			if (isRegular(character, participant, roster)) character.tier = 'regular';
			candidates.set(id, character);
		}
	}
	const profiles = [...candidates.values()];
	const pool = profiles.filter((p) => p.tier === 'pool').slice(0, 30);
	const regular = profiles.filter((p) => p.tier === 'regular').slice(0, 15);
	return {
		availableCharacters: [...CORE_CHARACTERS, ...regular, ...pool],
		recentMeetingCharacterIds: [...recent],
		targetSize: 10
	};
}
