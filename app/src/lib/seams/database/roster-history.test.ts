import { describe, expect, it } from 'vitest';
import { createDatabaseMock } from './mock';
import { validateCompletedRosters, validateRosterHistoryInput } from './contract';

const input = { userId: 'a', before: '2026-02-02T12:00:00Z' };
const prior = {
	userId: 'a',
	meetingId: 'previous',
	endedAt: '2026-02-01T12:00:00Z',
	participants: []
};

describe('completed roster contract', () => {
	it('keeps owner and completion cutoff intact in the mock', async () => {
		const db = createDatabaseMock({ fixtures: { completedRosters: [prior] } });
		expect(await db.getCompletedRosters?.(input)).toEqual({ ok: true, value: [prior] });
		expect(await db.getCompletedRosters?.({ ...input, userId: 'b' })).toMatchObject({ ok: false });
	});
	it('rejects malformed, oversized, open or wrong-owner history', () => {
		expect(validateRosterHistoryInput({ ...input, before: 'yesterday' })).toBe(false);
		for (const change of [
			{ userId: 'b' },
			{ meetingId: '' },
			{ endedAt: null },
			{ endedAt: input.before },
			{ breakthroughCharacterIds: [null] },
			{ breakthroughCharacterIds: 'contains text' },
			{ participants: [{}] }
		]) {
			expect(validateCompletedRosters([{ ...prior, ...change }], input)).toBe(false);
		}
		expect(validateCompletedRosters(Array(21).fill(prior), input)).toBe(false);
	});
});
