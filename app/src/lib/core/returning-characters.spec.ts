import { describe, expect, it } from 'vitest';
import { selectCharacters } from './character-selector';
import { returningCharacters } from './returning-characters';
import type { MeetingParticipant } from './types';

const nowIso = '2026-04-12T12:00:00Z';
const guest: MeetingParticipant = {
	...selectCharacters({ nowIso, random: () => 0 })[6],
	id: '7b2cb9c0-b1d1-4827-975d-5e96d28a8ef0',
	seatOrder: 6,
	sharesCount: 0
};

function roster(number: number, participants: MeetingParticipant[] = [guest]) {
	return {
		meetingId: String(number),
		userId: 'owner',
		endedAt: `2026-04-0${number}T11:00:00Z`,
		participants
	};
}

describe('returning characters', () => {
	it('counts quiet appearances once per finished meeting, even with gaps', () => {
		const history = [
			roster(6),
			roster(5),
			roster(4, []),
			roster(3),
			roster(2),
			roster(2, [guest, guest])
		];
		const four = returningCharacters(history);
		expect(four.availableCharacters.at(-1)).toMatchObject({
			id: guest.id,
			meetingCount: 4,
			tier: 'pool',
			lastSeenAt: history[0].endedAt
		});
		const five = returningCharacters([...history, roster(1)]);
		expect(five.availableCharacters.at(-1)).toMatchObject({
			id: guest.id,
			meetingCount: 5,
			tier: 'regular',
			voiceExamples: guest.voiceExamples
		});
		expect(guest).toMatchObject({ tier: 'visitor', meetingCount: 0 });
	});

	it('promotes only the matching attendee after a connection and preserves it if the source leaves the window', () => {
		const recent = roster(2);
		const result = returningCharacters([{ ...recent, breakthroughCharacterIds: [guest.id] }]);
		expect(result.availableCharacters.at(-1)).toMatchObject({
			id: guest.id,
			tier: 'regular',
			meetingCount: 1
		});
		const other = returningCharacters([{ ...recent, breakthroughCharacterIds: ['other'] }]);
		expect(other.availableCharacters.at(-1)).toMatchObject({ tier: 'pool', meetingCount: 1 });
		const promoted = { ...guest, tier: 'regular' as const, isVisitor: false, meetingCount: 1 };
		const next = returningCharacters([roster(3, [promoted])]);
		expect(next.availableCharacters.at(-1)).toMatchObject({ tier: 'regular', meetingCount: 2 });
	});

	it('counts earlier seat snapshots without double-counting overlapping history', () => {
		const fifth = { ...guest, tier: 'pool' as const, isVisitor: false, meetingCount: 4 };
		const fourth = { ...fifth, meetingCount: 3 };
		const next = returningCharacters([roster(5, [fifth]), roster(4, [fourth])]);
		expect(next.availableCharacters.at(-1)).toMatchObject({ tier: 'regular', meetingCount: 5 });
		const visitor = returningCharacters([roster(2, [{ ...guest, meetingCount: 99 }])]);
		expect(visitor.availableCharacters.at(-1)).toMatchObject({ tier: 'pool', meetingCount: 1 });
	});

	it('excludes archived, relapsed, incomplete and temporary profiles', () => {
		const result = returningCharacters([
			roster(1, [
				{ ...guest, tier: 'archived' },
				{ ...guest, status: 'relapsed' },
				{ ...guest, voiceExamples: undefined },
				{ ...guest, id: 'visitor-temp' }
			])
		]);
		expect(result.availableCharacters).toHaveLength(6);
	});

	it('prefers older faces, avoids duplicate names and still creates two fresh visitors', () => {
		const older = { ...guest, id: '63e502b8-3c23-4c7f-83e8-a81b7972e527', name: 'Terrell' };
		const rotation = returningCharacters([roster(3), roster(2, []), roster(1, [older])]);
		const selected = selectCharacters({
			...rotation,
			meetingId: 'room-1',
			nowIso,
			random: () => 0
		});
		expect(selected).toHaveLength(10);
		expect(selected[6]).toMatchObject({ id: older.id, isVisitor: false });
		expect(selected[7]).toMatchObject({ id: guest.id, isVisitor: false });
		expect(selected.filter((p) => p.isVisitor)).toHaveLength(2);
		expect(new Set(selected.map((p) => p.name)).size).toBe(10);
		const next = selectCharacters({ ...rotation, meetingId: 'room-2', nowIso, random: () => 0 });
		expect(next[8].id).not.toBe(selected[8].id);
	});
});
