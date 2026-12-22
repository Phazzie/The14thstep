import { test, expect, vi } from 'vitest';
import { selectCharacters } from '$lib/core/character-selector';
import { createSeededRandom } from '$lib/core/random-utils';
import { createListeningRoom } from '$lib/server/listening-room';
import { fixtureRenderer } from '../listener/src/fixture';

const seats = selectCharacters({
	random: createSeededRandom('room'),
	nowIso: '2026-09-24T19:00:00Z'
}).map((s, seatOrder) => ({ ...s, seatOrder, sharesCount: 0 }));

test('a dropped acknowledgment and two contenders share one accepted result at every position', async () => {
	const render = vi.fn(fixtureRenderer(seats, 'test'));
	const room = createListeningRoom('test', seats, render);
	for (let cursor = 0; cursor < 26; cursor++) {
		const before = room.snapshot();
		const [left, right] = await Promise.all([room.advance(cursor), room.advance(cursor)]);
		expect(left).toEqual(right);
		expect(left.cursor).toBe(cursor + 1);
		expect(left.entries.slice(0, -1)).toEqual(before.entries);
		expect(await room.advance(cursor)).toEqual(left);
		expect(render).toHaveBeenCalledTimes(cursor + 1);
	}
	const end = room.snapshot();
	expect(end.finished).toBe(true);
	expect(await room.advance(end.cursor)).toEqual(end);
	expect(render).toHaveBeenCalledTimes(26);
	expect(end.entries.at(-4)?.speaker).toBe('Marcus');
	expect(end.entries.at(-3)?.speaker).toBe('Heather');
	expect(end.entries.at(-1)?.text).toContain('coat');
});

test('a failed render unlocks a retry without publishing partial text or skipping ahead', async () => {
	const render = vi
		.fn()
		.mockRejectedValueOnce(new Error('Offline'))
		.mockResolvedValueOnce(' ')
		.mockResolvedValue('Welcome');
	const room = createListeningRoom('test', seats, render);
	await expect(room.advance(0)).rejects.toThrow('Offline');
	await expect(room.advance(0)).rejects.toThrow('accepted text');
	expect(room.snapshot().entries).toEqual([]);
	for (const n of [1, -1, 0.5, NaN, Infinity])
		await expect(room.advance(n)).rejects.toThrow('cursor');
	expect((await room.advance(0)).entries[0]).toMatchObject({ speaker: 'Marcus', text: 'Welcome' });
	expect(render).toHaveBeenCalledTimes(3);
});
