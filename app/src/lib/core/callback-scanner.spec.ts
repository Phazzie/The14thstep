import { describe, expect, it, vi } from 'vitest';
import { err, ok, SeamErrorCodes } from './seam';
import { scanForCallbacks } from './callback-scanner';
import type { GrokAiPort } from '$lib/seams/grok-ai/contract';

function createGrokMock(shareText: string): GrokAiPort {
	return {
		generateShare: async () => ok({ shareText })
	};
}

describe('scanForCallbacks', () => {
	it('saves only a real line from the specified character in this meeting, once', async () => {
		const createCallback = vi.fn(async () => ok({ id: 'cb-1' }));
		const share = {
			id: 'share-1',
			meetingId: 'meeting-1',
			characterId: 'marcus',
			content: 'Hands off my chipped coffee cup.',
			interactionType: 'standard' as const
		};
		const candidate = {
			originShareId: share.id,
			characterId: share.characterId,
			originalText: 'chipped coffee cup',
			callbackType: 'quirk_habit',
			scope: 'character',
			potentialScore: 8
		};
		const generateShare = vi.fn(async () =>
			ok({
				shareText: JSON.stringify([
					{ ...candidate, originShareId: 'unknown' },
					{ ...candidate, originShareId: 'other-meeting' },
					{ ...candidate, originShareId: 'user' },
					{ ...candidate, characterId: 'heather' },
					{ ...candidate, originalText: 'chipped coffee mug' },
					{ ...candidate, originalText: 'hipped coffee cu' },
					candidate,
					{ ...candidate, scope: 'room' }
				])
			})
		);

		const result = await scanForCallbacks({
			meetingId: share.meetingId,
			shares: [
				share,
				{ ...share, id: 'other-meeting', meetingId: 'meeting-2' },
				{
					...share,
					id: 'user',
					characterId: null,
					content: 'Private thought about a chipped coffee cup.'
				},
				{ ...share, id: 'share-2', characterId: 'heather', content: 'Just washing it.' }
			],
			grokAi: { generateShare },
			database: { createCallback }
		});

		expect(result).toEqual(ok({ detected: 8, saved: 1, skipped: 7, failed: 0 }));
		expect(createCallback).toHaveBeenCalledExactlyOnceWith(candidate);
		expect(generateShare).toHaveBeenCalledWith(
			expect.objectContaining({
				prompt: expect.not.stringMatching(/other-meeting|Private thought/)
			})
		);
	});

	it('leaves crisis and disclosure material out of the joke scan, even for character lines', async () => {
		const generateShare = vi.fn();
		const result = await scanForCallbacks({
			meetingId: 'meeting-1',
			shares: ['I want to die', 'I was sleeping in my car', 'A sensitive line'].map((content, i) => ({
				meetingId: 'meeting-1',
				id: String(i),
				characterId: 'marcus',
				content,
				significanceScore: i === 2 ? 8 : 3,
				interactionType: 'standard'
			})),
			grokAi: { generateShare },
			database: { createCallback: vi.fn() }
		});
		expect(result).toEqual(ok({ detected: 0, saved: 0, skipped: 0, failed: 0 }));
		expect(generateShare).not.toHaveBeenCalled();
	});

	it('does not send user-only meetings to the joke scanner', async () => {
		const generateShare = vi.fn();
		const result = await scanForCallbacks({
			meetingId: 'meeting-1',
			shares: [
				{
					id: 'share-1',
					meetingId: 'meeting-1',
					characterId: null,
					content: 'My private history.',
					interactionType: 'standard'
				}
			],
			grokAi: { generateShare },
			database: { createCallback: vi.fn() }
		});
		expect(result).toEqual(ok({ detected: 0, saved: 0, skipped: 0, failed: 0 }));
		expect(generateShare).not.toHaveBeenCalled();
	});

	it('parses candidate callbacks and persists them', async () => {
		const createCallback = vi.fn(async () => ok({ id: 'cb1' }));
		let capturedPrompt = '';
		const grokAi: GrokAiPort = {
			generateShare: async (input) => {
				capturedPrompt = input.prompt;
				return ok({
					shareText: JSON.stringify([
						{
							originShareId: 'share-1',
							characterId: 'marcus',
							originalText: 'coffee cup line',
							callbackType: 'quirk_habit',
							scope: 'character',
							potentialScore: 8
						}
					])
				});
			}
		};

		const result = await scanForCallbacks({
			meetingId: 'meeting-1',
			shares: [
				{
					id: 'share-1',
					meetingId: 'meeting-1',
					characterId: 'marcus',
					content: 'coffee cup line',
					interactionType: 'standard'
				}
			],
			grokAi,
			database: { createCallback }
		});

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.detected).toBe(1);
			expect(result.value.saved).toBe(1);
		}
		expect(createCallback).toHaveBeenCalledTimes(1);
		expect(capturedPrompt).toContain('Return JSON array only');
		expect(capturedPrompt).toContain('Only include lines that are concrete, quotable');
	});

	it('returns contract violation for malformed JSON', async () => {
		const result = await scanForCallbacks({
			meetingId: 'meeting-1',
			shares: [
				{
					id: 'share-1',
					meetingId: 'meeting-1',
					characterId: 'marcus',
					content: 'line',
					interactionType: 'standard'
				}
			],
			grokAi: createGrokMock('not-json'),
			database: { createCallback: async () => ok({ id: 'x' }) }
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.CONTRACT_VIOLATION);
		}
	});

	it('propagates grok seam errors', async () => {
		const grokAi: GrokAiPort = {
			generateShare: async () => err(SeamErrorCodes.RATE_LIMITED, 'rate limited')
		};
		const result = await scanForCallbacks({
			meetingId: 'meeting-1',
			shares: [
				{
					id: 'share-1',
					meetingId: 'meeting-1',
					characterId: 'marcus',
					content: 'line',
					interactionType: 'standard'
				}
			],
			grokAi,
			database: { createCallback: async () => ok({ id: 'x' }) }
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.RATE_LIMITED);
		}
	});

	it('returns input invalid for empty share set', async () => {
		const result = await scanForCallbacks({
			meetingId: 'meeting-1',
			shares: [],
			grokAi: createGrokMock('[]'),
			database: { createCallback: async () => ok({ id: 'x' }) }
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.INPUT_INVALID);
		}
	});
});
