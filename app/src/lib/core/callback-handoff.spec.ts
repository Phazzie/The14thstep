import { describe, expect, it } from 'vitest';
import type { CallbackRecord, ShareRecord } from '$lib/seams/database/contract';
import { handoffSource, witnessedCallback } from './callback-handoff';

const source: ShareRecord = {
	id: 'line',
	characterId: 'marcus',
	meetingId: 'current',
	isUserShare: false,
	content: 'Hands off my chipped coffee cup.',
	interactionType: 'standard',
	sequenceOrder: 3,
	significanceScore: 3,
	createdAt: '2026-02-20T02:00:00Z'
};
const cup: CallbackRecord = {
	id: 'cup',
	originShareId: 'old-meeting-source',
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
const turn = {
	meetingId: 'current',
	characterId: 'heather',
	presentCharacterIds: ['heather', 'marcus'],
	sequenceOrder: 4,
	shares: [source]
};

describe('passing a character joke to another speaker', () => {
	it('gives a single recent speaker a bounded chance to be heard', () => {
		expect(handoffSource(turn, 0.24)).toEqual(source);
		expect(handoffSource(turn, 0.25)).toBeUndefined();
		expect(
			handoffSource({ ...turn, shares: [source, { ...source, isUserShare: true }] }, 0)
		).toBeUndefined();
	});

	it.each([
		{ meetingId: 'other' },
		{ sequenceOrder: 4 },
		{ sequenceOrder: 5 },
		{ characterId: 'heather' },
		{ characterId: 'absent' },
		{ characterId: null },
		{ isUserShare: true },
		{ interactionType: 'hard_question' as const },
		{ significanceScore: 7 },
		{ content: 'I still have that cup from jail.' },
		{ content: 'I want to die.' }
	])('skips an ineligible source %j', (overrides) => {
		expect(handoffSource({ ...turn, shares: [{ ...source, ...overrides }] }, 0)).toBeUndefined();
	});

	it('uses the actual words witnessed here, even when the callback came from an earlier meeting', () => {
		expect(witnessedCallback(source, [cup], [source])).toEqual(cup);
	});

	it.each([
		{ characterId: 'other' },
		{ scope: 'room' as const },
		{ status: 'retired' as const },
		{ status: 'stale' as const },
		{ callbackType: 'self_deprecation' as const },
		{ originalText: 'chipped old cup' },
		{ originalText: 'cup' }
	])('never offers unverified material %j', (overrides) => {
		expect(witnessedCallback(source, [{ ...cup, ...overrides }], [source])).toBeUndefined();
	});

	it('never passes on a line the user shared, even if a character echoes it later', () => {
		const user = {
			...source,
			isUserShare: true,
			characterId: null,
			content: 'My CHIPPED coffee cup.'
		};
		expect(witnessedCallback(source, [cup], [user, source])).toBeUndefined();
	});
});
