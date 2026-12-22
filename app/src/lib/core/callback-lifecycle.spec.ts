import { describe, expect, it } from 'vitest';
import {
	applyReferenceLifecycle,
	CALLBACK_RETIRE_MEETING_GAP,
	CALLBACK_STALE_THRESHOLD,
	referencedCallbacks,
	shouldRetireForInactivity
} from './callback-lifecycle';
import type { CallbackRecord } from '$lib/seams/database/contract';

function makeCallback(overrides: Partial<CallbackRecord> = {}): CallbackRecord {
	return {
		id: 'cb-1',
		originShareId: 'share-1',
		characterId: 'marcus',
		originalText: 'trust the process in the hallway',
		callbackType: 'catchphrase',
		scope: 'character',
		potentialScore: 6,
		timesReferenced: 2,
		lastReferencedAt: '2026-02-01T00:00:00.000Z',
		status: 'active',
		parentCallbackId: null,
		...overrides
	};
}

describe('referencedCallbacks', () => {
	it('credits a complete phrase once despite punctuation, casing, or repeated suggestions', () => {
		const used = makeCallback({ originalText: 'María’s chipped coffee cup' });
		const unused = makeCallback({ id: 'cb-2', originalText: 'coffee stained shoes' });
		expect(
			referencedCallbacks(
				[unused, used, { ...used, id: 'cb-3' }],
				"That's MARÍA'S chipped, coffee cup. María’s chipped coffee cup!"
			)
		).toEqual([used]);
	});

	it.each([
		['chipped coffee cup', 'We chipped in. Had coffee, then washed every cup.'],
		['chipped coffee cup', 'My chipped coffee cupboard.'],
		['coffee', 'Somebody should buy coffee.'],
		['!!!', '!!!'],
		['chipped coffee cup', '']
	])('ignores incidental matches for %s in "%s"', (originalText, text) => {
		expect(referencedCallbacks([makeCallback({ originalText })], text)).toEqual([]);
	});

	it('requires the same evidence for a rare retired callback as an active one', () => {
		const retired = makeCallback({ status: 'retired' });
		expect(referencedCallbacks([retired], 'I walked down the hallway.')).toEqual([]);
		expect(referencedCallbacks([retired], retired.originalText)).toEqual([retired]);
	});
});

describe('callback lifecycle', () => {
	it('increments references and timestamps', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ timesReferenced: 5 }),
			referencingCharacterId: 'marcus',
			generatedShareText: 'trust the process in the hallway together',
			significanceScore: 5,
			nowIso: '2026-02-18T12:30:00.000Z'
		});

		expect(result.timesReferenced).toBe(6);
		expect(result.lastReferencedAt).toBe('2026-02-18T12:30:00.000Z');
	});

	it('widens character callback scope to room when another character reuses it', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ scope: 'character', characterId: 'marcus' }),
			referencingCharacterId: 'heather',
			generatedShareText: 'trust the process in the hallway every Tuesday',
			significanceScore: 5
		});

		expect(result.scope).toBe('room');
	});

	it('creates evolution candidate when overlap and novelty thresholds are met', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ originalText: 'trust the process in the hallway' }),
			referencingCharacterId: 'marcus',
			generatedShareText:
				'trust the process in the hallway became our kitchen prayer after midnight coffee',
			significanceScore: 8
		});

		expect(result.evolutionCandidate).not.toBeNull();
		expect(result.evolutionCandidate?.parentCallbackId).toBe('cb-1');
		expect(result.evolutionCandidate?.originalText).toContain('kitchen');
	});

	it('can revive the coffee cup through a connection without saving the entire speech', () => {
		const callback = makeCallback({ status: 'retired', originalText: 'chipped coffee cup' });
		const result = applyReferenceLifecycle({
			callback,
			referencingCharacterId: 'marcus',
			generatedShareText:
				'I stayed for that chipped coffee cup. We were the two things still here.',
			significanceScore: 7,
			nowIso: '2026-02-01T00:00:00Z'
		});
		expect(result.status).toBe('legend');
		expect(result.evolutionCandidate).toBeNull();
	});

	it('does not turn sensitive shares into new variants', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ originalText: 'chipped coffee cup' }),
			referencingCharacterId: 'marcus',
			generatedShareText: 'That chipped coffee cup was my only dish after I got out of prison.',
			significanceScore: 8
		});
		expect(result.evolutionCandidate).toBeNull();
	});

	it('moves active callbacks to stale at threshold when no evolution occurs', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ status: 'active', timesReferenced: CALLBACK_STALE_THRESHOLD - 1 }),
			referencingCharacterId: 'marcus',
			generatedShareText: 'trust process hallway',
			significanceScore: 5
		});

		expect(result.status).toBe('stale');
		expect(result.evolutionCandidate).toBeNull();
	});

	it('moves stale callbacks back to active when evolution occurs', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ status: 'stale' }),
			referencingCharacterId: 'marcus',
			generatedShareText:
				'trust the process in the hallway turned into a rooftop ritual after sober sunrise',
			significanceScore: 7
		});

		expect(result.status).toBe('active');
		expect(result.evolutionCandidate).not.toBeNull();
	});

	it('revives retired callbacks into legend on high-significance reuse', () => {
		const result = applyReferenceLifecycle({
			callback: makeCallback({ status: 'retired' }),
			referencingCharacterId: 'marcus',
			generatedShareText: 'trust the process in the hallway came back tonight',
			significanceScore: 9
		});

		expect(result.status).toBe('legend');
	});

	it.each([
		'trust the process in the hallway came back tonight',
		'trust the process in the hallway became our kitchen prayer after midnight coffee'
	])(
		'does not revive or fork a retired callback on low-significance reuse',
		(generatedShareText) => {
			const result = applyReferenceLifecycle({
				callback: makeCallback({ status: 'retired', timesReferenced: CALLBACK_STALE_THRESHOLD }),
				referencingCharacterId: 'marcus',
				generatedShareText,
				significanceScore: 6
			});

			expect(result.status).toBe('retired');
			expect(result.evolutionCandidate).toBeNull();
		}
	);

	it('retires active/stale callbacks after inactivity gap', () => {
		expect(
			shouldRetireForInactivity({
				callback: makeCallback({ status: 'active' }),
				meetingsSinceLastReferenced: CALLBACK_RETIRE_MEETING_GAP
			})
		).toBe(true);
		expect(
			shouldRetireForInactivity({
				callback: makeCallback({ status: 'stale' }),
				meetingsSinceLastReferenced: CALLBACK_RETIRE_MEETING_GAP + 1
			})
		).toBe(true);
	});

	it('does not retire legend/retired callbacks by inactivity', () => {
		expect(
			shouldRetireForInactivity({
				callback: makeCallback({ status: 'legend' }),
				meetingsSinceLastReferenced: CALLBACK_RETIRE_MEETING_GAP + 30
			})
		).toBe(false);
		expect(
			shouldRetireForInactivity({
				callback: makeCallback({ status: 'retired' }),
				meetingsSinceLastReferenced: CALLBACK_RETIRE_MEETING_GAP + 30
			})
		).toBe(false);
	});
});
