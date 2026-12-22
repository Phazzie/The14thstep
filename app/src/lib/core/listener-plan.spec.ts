import { expect, test } from 'vitest';
import { isNormalMeetingBeat, MeetingPhase as Phase, type CharacterRole } from './types';
import { planListeningMeeting } from './listener-plan';

const ids = [
	'marcus',
	'heather',
	'meechie',
	'gemini',
	'gypsy',
	'chrystal',
	'visitor-a',
	'visitor-b'
];
const roster = Object.freeze(
	ids.map((id, seatOrder) =>
		Object.freeze({
			id,
			seatOrder,
			role: (seatOrder === 0
				? 'chair'
				: seatOrder >= 6
					? 'quiet_presence'
					: 'active_sharer') as CharacterRole
		})
	)
);

test('P-listener-1 the room does its own introductions and picks the topic', () => {
	const plan = planListeningMeeting('room', roster);
	expect(plan.slice(0, 4)).toMatchObject([
		{ kind: 'character_share', characterId: 'marcus', phase: Phase.OPENING },
		{ kind: 'generated_room_moment', moment: 'empty_chair' },
		{ kind: 'room_cue', cue: 'moment_of_silence' },
		{ kind: 'character_share', characterId: 'chrystal', phase: Phase.EMPTY_CHAIR }
	]);
	expect(plan.slice(4, 12)).toMatchObject(
		ids.map((characterId) => ({ phase: Phase.INTRODUCTIONS, characterId }))
	);
	expect(plan.filter((b) => b.phase === Phase.INTRODUCTIONS)).toHaveLength(ids.length);
	expect(plan[12]).toMatchObject({
		phase: Phase.TOPIC_SELECTION,
		characterId: 'marcus',
		interactionType: 'standard'
	});
});

test('P-listener-2 no user gate and no visitor drafted into a round', () => {
	const variations = new Set<string>();
	for (let i = 0; i < 32; i++) {
		const plan = planListeningMeeting('room-' + i, roster);
		expect(plan.some((b) => b.kind === 'user_gate')).toBe(false);
		const voices = plan.filter((b) => b.kind === 'character_share');
		expect(voices.every((b) => ids.includes(b.characterId))).toBe(true);
		const rounds = [Phase.SHARING_ROUND_1, Phase.SHARING_ROUND_2, Phase.SHARING_ROUND_3];
		const cycle = voices.filter((b) => rounds.includes(b.phase));
		expect([...new Set(cycle.map((b) => b.phase))]).toEqual(rounds);
		expect(
			cycle.every(
				(b, j) =>
					b.characterId !== cycle[j - 1]?.characterId && !b.characterId.startsWith('visitor')
			)
		).toBe(true);
		for (const phase of rounds) {
			const round = cycle.filter((b) => b.phase === phase);
			expect(round.map((b) => b.interactionType)).toEqual(['standard', 'crosstalk', 'respond_to']);
			expect(round[2].characterId).toBe(round[0].characterId);
			expect(round[1].characterId).not.toBe(round[0].characterId);
		}
		variations.add(cycle.map((b) => b.characterId).join('/'));
	}
	expect(variations.size).toBeGreaterThan(1);
	for (const size of [9, 10]) {
		const larger = [
			...roster,
			...Array.from({ length: size - 8 }, (_, i) => ({
				id: 'extra-' + i,
				seatOrder: 8 + i,
				role: 'active_sharer' as const
			}))
		];
		const plan = planListeningMeeting('room', larger);
		expect(plan.filter((b) => b.phase === Phase.INTRODUCTIONS)).toHaveLength(size);
		expect(plan.at(-1)?.kind).toBe('finished');
	}
});

test('P-listener-3 each cursor replays the same valid event and goodbye comes before close', () => {
	const plan = planListeningMeeting('room', roster);
	expect(plan).toEqual(planListeningMeeting('room', structuredClone(roster)));
	expect(plan.every((b, i) => isNormalMeetingBeat(b) && b.ordinal === i)).toBe(true);
	expect(new Set(plan.map((b) => b.id)).size).toBe(plan.length);
	expect(plan.slice(-4)).toMatchObject([
		{ phase: Phase.CLOSING, characterId: 'marcus', interactionType: 'standard' },
		{ phase: Phase.CLOSING, characterId: 'heather', interactionType: 'farewell' },
		{ kind: 'close_meeting' },
		{ kind: 'finished', phase: Phase.POST_MEETING }
	]);
	expect(plan.filter((b) => b.kind === 'close_meeting')).toHaveLength(1);
	expect(plan.filter((b) => b.kind === 'finished')).toHaveLength(1);
});

test('P-listener-4 malformed rooms never start', () => {
	expect(planListeningMeeting('room', roster)[0]).toMatchObject({ characterId: 'marcus' });
	expect(() => planListeningMeeting('', roster)).toThrow(
		/Invalid listening roster|Missing meeting identity or required speakers/
	);
	for (const invalid of [
		roster.slice(0, 7),
		roster.map((s) => (s.id === 'marcus' ? { ...s, id: 'other' } : s)),
		roster.map((s) => (s.id === 'chrystal' ? { ...s, id: 'other' } : s)),
		[...roster].reverse(),
		roster.map((s) => (s.id === 'gypsy' ? { ...s, id: 'gemini' } : s)),
		roster.map((s) => (s.id === 'heather' ? { ...s, role: 'chair' as const } : s)),
		roster.map((s) => (s.id === 'heather' ? { ...s, seatOrder: 0 } : s)),
		roster.map((s) => (s.id === 'heather' ? { ...s, role: 'quiet_presence' as const } : s))
	])
		expect(() => planListeningMeeting('room', invalid)).toThrow(
			/Invalid listening roster|Missing meeting identity or required speakers/
		);
});
