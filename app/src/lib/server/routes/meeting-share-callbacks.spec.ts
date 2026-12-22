import { describe, expect, it, vi } from 'vitest';
import { initializeMeetingPhase } from '$lib/core/ritual-orchestration';
import { ok } from '$lib/core/seam';
import { MeetingPhase, type ShareInteractionType } from '$lib/core/types';
import type { CallbackRecord, ShareRecord } from '$lib/seams/database/contract';
import { POST } from '../../../routes/meeting/[id]/share/+server';

// Above the just-used and dormant thresholds, below the usual probability.
vi.mock('$lib/core/random-utils', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/core/random-utils')>()),
	bestEffortRandom: () => 0.2
}));

const cup: CallbackRecord = {
	id: 'cup',
	originShareId: 'origin',
	characterId: 'marcus',
	originalText: 'chipped coffee cup',
	callbackType: 'quirk_habit',
	scope: 'character',
	potentialScore: 7,
	timesReferenced: 2,
	lastReferencedAt: null,
	status: 'active',
	parentCallbackId: null
};

async function runShare(
	phase: MeetingPhase,
	interactionType: ShareInteractionType,
	accept = true,
	lastReferencedAt: string | null = null,
	handoff?: { shares: ShareRecord[]; reply: string }
) {
	const updateCallback = vi.fn(async () => ok(cup));
	const createCallback = vi.fn();
	const getActiveCallbacks = vi.fn(async ({ characterId }: { characterId: string }) =>
		ok(
			characterId !== 'marcus'
				? []
				: [
						{ ...cup, lastReferencedAt },
						{ ...cup, id: 'unused', originalText: 'coffee cup from the diner' },
						{ ...cup, id: 'fallback', originalText: 'quiet tonight' },
						{ ...cup, id: 'retired', status: 'retired' }
					]
		)
	);
	const database = {
		getMeetingShares: async () => ok(handoff?.shares ?? []),
		getMeetingPhase: async () => ok({ ...initializeMeetingPhase(), currentPhase: phase }),
		getMeetingParticipants: async () => ok([]),
		getHeavyMemory: async () => ok([]),
		getActiveCallbacks,
		getMeetingCountAfterDate: async () => ok(1),
		appendShare: async (share: ShareRecord) => ok({ ...share, id: 'saved' }),
		updateMeetingPhase: async () => ok(undefined),
		updateCallback,
		createCallback
	};
	let prompt = '';
	const generateShare = async (input: { characterId: string; prompt: string }) => {
		if (input.characterId === 'meeting-narrative-context') return ok({ shareText: '{}' });
		if (input.characterId === 'quality-validator') {
			return ok({
				shareText: JSON.stringify({
					pass: accept,
					voiceConsistency: 8,
					authenticity: 8,
					therapySpeakDetected: false,
					reasons: []
				})
			});
		}
		prompt = input.prompt;
		return ok({ shareText: handoff?.reply ?? 'Hands off my chipped coffee cup.' });
	};
	const request = new Request('http://localhost/meeting/m1/share', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			topic: 'staying',
			characterId: handoff ? 'heather' : 'marcus',
			sequenceOrder: handoff?.shares.length ?? 0,
			interactionType
		})
	});
	const response = await POST({
		params: { id: 'm1' },
		request,
		locals: { userId: 'user-1', seams: { database, grokAi: { generateShare } } }
	} as never);
	const events = await response.text();
	const persisted = events.match(/event: persisted\ndata: (.*)/);
	expect(persisted, events).toBeTruthy();
	return {
		value: JSON.parse(persisted![1]).value,
		updateCallback,
		createCallback,
		getActiveCallbacks,
		prompt
	};
}

describe('meeting share callback accounting', () => {
	const line: ShareRecord = {
		id: 'earlier-line',
		meetingId: 'm1',
		characterId: 'marcus',
		isUserShare: false,
		interactionType: 'standard',
		sequenceOrder: 0,
		content: 'Hands off my chipped coffee cup.',
		createdAt: '2026-02-20T01:00:00Z',
		significanceScore: 3
	};

	it('lets Heather pick up a line Marcus just said and earn room scope on reuse', async () => {
		const result = await runShare(MeetingPhase.SHARING_ROUND_1, 'standard', true, null, {
			shares: [line],
			reply: 'The chipped coffee cup again? My sister takes the night shift on Fridays.'
		});
		expect(result.getActiveCallbacks.mock.calls).toEqual([
			[{ userId: 'user-1', characterId: 'heather' }],
			[{ userId: 'user-1', characterId: 'marcus' }]
		]);
		expect(result.prompt).toContain('score 7: chipped coffee cup');
		expect(result.prompt).not.toContain('coffee cup from the diner');
		expect(result.value.callbacksUsed).toEqual([cup]);
		expect(result.updateCallback).toHaveBeenCalledExactlyOnceWith({
			id: 'cup',
			updates: expect.objectContaining({ scope: 'room', timesReferenced: 3 })
		});
		expect(result.createCallback).not.toHaveBeenCalled();
	});

	it.each(['I gave up coffee.', 'I lost that chipped coffee cup in jail.'])(
		'does not promote an ignored or sensitive response: %s',
		async (reply) => {
			const result = await runShare(MeetingPhase.SHARING_ROUND_1, 'standard', true, null, {
				shares: [line],
				reply
			});
			expect(result.prompt).toContain('score 7: chipped coffee cup');
			expect(result.value.callbacksUsed).toEqual([]);
			expect(result.updateCallback).not.toHaveBeenCalled();
			expect(result.createCallback).not.toHaveBeenCalled();
		}
	);

	it('does not look up a handoff from the user', async () => {
		const result = await runShare(MeetingPhase.SHARING_ROUND_1, 'standard', true, null, {
			shares: [{ ...line, characterId: null, isUserShare: true }],
			reply: 'The chipped coffee cup again?'
		});
		expect(result.getActiveCallbacks).toHaveBeenCalledExactlyOnceWith({
			userId: 'user-1',
			characterId: 'heather'
		});
		expect(result.value.callbacksUsed).toEqual([]);
		expect(result.updateCallback).not.toHaveBeenCalled();
	});

	it('suppresses the previous meeting’s line even after many days away', async () => {
		const result = await runShare(
			MeetingPhase.SHARING_ROUND_1,
			'standard',
			true,
			'2024-01-01T00:00:00Z'
		);
		// Marcus also has a cup in his fixed character description.
		expect(result.prompt).not.toContain('score 7: ' + cup.originalText);
		expect(result.value.callbacksUsed).toEqual([]);
		expect(result.updateCallback).not.toHaveBeenCalled();
	});

	it('reports and updates only the line in the accepted share', async () => {
		const result = await runShare(MeetingPhase.SHARING_ROUND_1, 'standard');
		expect(result.prompt).toContain('coffee cup from the diner');
		expect(result.value.callbacksUsed).toEqual([cup]);
		expect(result.updateCallback).toHaveBeenCalledExactlyOnceWith({
			id: 'cup',
			updates: expect.objectContaining({ timesReferenced: 3 })
		});
		expect(result.createCallback).not.toHaveBeenCalled();
	});

	it.each([
		[MeetingPhase.OPENING, 'standard'],
		[MeetingPhase.SHARING_ROUND_1, 'crosstalk'],
		[MeetingPhase.SHARING_ROUND_1, 'hard_question'],
		[MeetingPhase.CLOSING, 'farewell']
	] as const)('ignores incidental quotes in %s / %s', async (phase, interaction) => {
		const result = await runShare(phase, interaction);
		expect(result.prompt).not.toContain('CALLBACK OPPORTUNITIES');
		expect(result.value.callbacksUsed).toEqual([]);
		expect(result.updateCallback).not.toHaveBeenCalled();
		expect(result.createCallback).not.toHaveBeenCalled();
	});

	it('never credits rejected attempts or the fallback text', async () => {
		const result = await runShare(MeetingPhase.SHARING_ROUND_1, 'standard', false);
		expect(result.value.generation.fallbackUsed).toBe(true);
		expect(result.value.callbacksUsed).toEqual([]);
		expect(result.updateCallback).not.toHaveBeenCalled();
		expect(result.createCallback).not.toHaveBeenCalled();
	});
});
