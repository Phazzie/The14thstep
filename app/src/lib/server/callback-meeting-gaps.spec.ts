import { describe, expect, it, vi } from 'vitest';
import { err, ok, SeamErrorCodes } from '$lib/core/seam';
import { loadCallbackMeetingGaps } from './callback-meeting-gaps';

const active = (lastReferencedAt: string | null) => ({
	status: 'active' as const,
	lastReferencedAt
});
const first = '2025-03-01T01:00:00.000Z';
const second = '2025-03-01T01:30:00.000Z';
const third = '2025-03-01T02:00:00.000Z';

describe('loadCallbackMeetingGaps', () => {
	it('uses the owner’s meetings and shares one lookup across matching dates', async () => {
		const getMeetingCountAfterDate = vi.fn(async ({ startedAfter }: { startedAfter: string }) =>
			ok(startedAfter === first ? 5 : 1)
		);
		const gaps = await loadCallbackMeetingGaps(
			'owner',
			[active(first), active(first), active(second)],
			{
				getMeetingCountAfterDate
			}
		);
		expect(gaps.get(first)).toBe(5);
		expect(gaps.get(second)).toBe(1);
		expect(getMeetingCountAfterDate).toHaveBeenCalledTimes(2);
		expect(getMeetingCountAfterDate).toHaveBeenCalledWith({ userId: 'owner', startedAfter: first });
	});

	it('skips missing, invalid, future and dormant dates and bounds calls per prompt', async () => {
		const getMeetingCountAfterDate = vi.fn(async () => ok(0));
		const gaps = await loadCallbackMeetingGaps(
			'owner',
			[
				active(null),
				active('invalid'),
				active('2999-01-01'),
				{ status: 'retired', lastReferencedAt: '2024-01-01' },
				{ status: 'stale', lastReferencedAt: '2024-01-02' },
				{ status: 'legend', lastReferencedAt: '2024-01-03' },
				active(first),
				active(second),
				active(third),
				active('2025-03-02')
			],
			{ getMeetingCountAfterDate }
		);
		expect(getMeetingCountAfterDate).toHaveBeenCalledTimes(3);
		expect(gaps).toEqual(
			new Map([
				[first, 0],
				[second, 0],
				[third, 0]
			])
		);
	});

	it('leaves failed counts unknown without losing successful counts', async () => {
		const gaps = await loadCallbackMeetingGaps(
			'owner',
			[active(first), active(second), active(third)],
			{
				getMeetingCountAfterDate: async ({ startedAfter }) => {
					if (startedAfter === first) throw new Error('temporarily offline');
					if (startedAfter === second) return err(SeamErrorCodes.UPSTREAM_ERROR, 'no count');
					return ok(2);
				}
			}
		);
		expect(gaps).toEqual(new Map([[third, 2]]));
	});
});
