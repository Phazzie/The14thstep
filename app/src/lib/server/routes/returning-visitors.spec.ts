import { describe, expect, it, vi } from 'vitest';
import { selectCharacters } from '$lib/core/character-selector';
import { ok } from '$lib/core/seam';
import type { MeetingParticipant } from '$lib/core/types';
import { load } from '../../../routes/meeting/[id]/+page.server';

const nowIso = '2026-03-12T16:00:00Z';
const visitor = {
	...selectCharacters({ nowIso, random: () => 0 })[6],
	id: '7b2cb9c0-b1d1-4827-975d-5e96d28a8ef0',
	seatOrder: 6,
	sharesCount: 0
};
const prior = {
	userId: 'owner',
	meetingId: 'old',
	endedAt: '2026-03-11T16:00:00Z',
	participants: [visitor]
};

function setup(history = [prior]) {
	let saved: MeetingParticipant[] = [];
	const database = {
		getMeetingShares: async () => ok([]),
		getMeetingPhase: async () => ok(null),
		getMeetingParticipants: async () => ok(saved),
		getCompletedRosters: vi.fn(async () => ok(history)),
		saveMeetingParticipants: vi.fn(
			async ({ participants }: { participants: MeetingParticipant[] }) => {
				saved = [...participants];
				return ok(saved);
			}
		)
	};
	const open = (userId = 'owner') =>
		load({
			params: { id: 'new' },
			locals: {
				userId,
				meetingContext: { id: 'new', userId: 'owner', startedAt: nowIso },
				seams: { database }
			},
			url: new URL('https://app.invalid/meeting/new?userId=other')
		} as never);
	return { database, open };
}

describe('meeting page visitor rotation', () => {
	it('uses only verified owner history, preserves fresh seats and never re-rolls a saved roster', async () => {
		const { open, database } = setup();
		const first = await open();
		const again = await open();
		expect(database.getCompletedRosters).toHaveBeenCalledExactlyOnceWith({
			userId: 'owner',
			before: nowIso
		});
		expect(database.saveMeetingParticipants).toHaveBeenCalledTimes(1);
		const { participants } = database.saveMeetingParticipants.mock.calls[0][0];
		expect(participants).toHaveLength(9);
		expect(participants[6]).toMatchObject({
			id: visitor.id,
			isVisitor: false,
			meetingCount: 1,
			voiceExamples: visitor.voiceExamples
		});
		expect(participants.filter((p) => p.isVisitor)).toHaveLength(2);
		expect(first).toMatchObject({
			characters: expect.arrayContaining([expect.objectContaining({ id: visitor.id })])
		});
		expect(again).toMatchObject({
			characters: expect.arrayContaining([expect.objectContaining({ id: visitor.id })])
		});
		expect(JSON.stringify(first)).not.toContain('voiceExamples');
	});

	it('discards mixed owner, future and current meeting history', async () => {
		for (const change of [{ userId: 'different' }, { endedAt: nowIso }, { meetingId: 'new' }]) {
			const { open, database } = setup([{ ...prior, ...change }]);
			await open();
			expect(database.saveMeetingParticipants.mock.calls[0][0].participants).toHaveLength(8);
		}
		const { open, database } = setup();
		await open('different');
		expect(database.getCompletedRosters).not.toHaveBeenCalled();
	});
});
