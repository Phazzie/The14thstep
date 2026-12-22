import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { CORE_CHARACTERS } from '$lib/core/characters';
import { selectCharacters } from '$lib/core/character-selector';
import { returningCharacters } from '$lib/core/returning-characters';
import { scoreSignificance } from '$lib/core/meeting';
import { createDatabaseAdapter } from './adapter';

const before = '2026-03-09T13:10:00Z';
const id = '7b2cb9c0-b1d1-4827-975d-5e96d28a8ef0';
const initial = selectCharacters({ nowIso: before, random: () => 0 })[6];

function setup(owner = 'a', breakthroughs: unknown[] = []) {
	const seats = new Map<string, Record<string, unknown>>();
	const inserts: Record<string, unknown>[] = [];
	const queries: URLSearchParams[] = [];
	const supabase = createClient('https://database.invalid', 'test-only', {
		auth: { persistSession: false, autoRefreshToken: false },
		global: {
			fetch: async (input, init) => {
				const url = new URL(input instanceof Request ? input.url : input);
				const params = url.searchParams;
				if (url.pathname.endsWith('/characters') && init?.method === 'GET') {
					return Response.json(
						CORE_CHARACTERS.map(({ id }, index) => ({
							id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
							core_slug: id
						}))
					);
				}
				if (url.pathname.endsWith('/characters') && init?.method === 'POST') {
					const character = JSON.parse(String(init.body));
					inserts.push(character);
					return Response.json({ id });
				}
				if (url.pathname.endsWith('/meeting_participants')) {
					if (init?.method === 'POST') {
						const [seat] = JSON.parse(String(init.body));
						seats.set(seat.meeting_id, {
							...seat,
							characters: { ...inserts[0], id: seat.character_id }
						});
						return new Response(null, { status: 201 });
					}
					const row = seats.get(params.get('meeting_id')?.slice(3) ?? '');
					return Response.json(row ? [row] : []);
				}
				if (url.pathname.endsWith('/meetings')) {
					queries.push(params);
					return Response.json([
						{
							id: 'one',
							user_id: owner,
							ended_at: '2026-03-08T01:00:00Z',
							breakthroughs,
							meeting_participants: [seats.get('one')]
						}
					]);
				}
				throw new Error('Unexpected resource');
			}
		}
	});
	const db = createDatabaseAdapter({ supabase });
	const first = () =>
		db.saveMeetingParticipants({ meetingId: 'one', participants: [{ ...initial, seatOrder: 6 }] });
	return { first, db, inserts, queries };
}

describe('durable visitor seats', () => {
	it('uses the owner and completion cutoff in one roster query and reuses the UUID without cloning the voice', async () => {
		const { first, db, inserts, queries } = setup();
		const firstResult = await first();
		const expected = {
			id,
			voiceExamples: initial.voiceExamples,
			lie: initial.lie,
			discomfortRegister: initial.discomfortRegister,
			programRelationship: initial.programRelationship,
			lostThing: initial.lostThing,
			cleanTimeStart: initial.cleanTimeStart
		};
		expect(firstResult).toMatchObject({
			ok: true,
			value: [{ ...expected, isVisitor: true, meetingCount: 0 }]
		});
		const history = await db.getCompletedRosters?.({ userId: 'a', before });
		expect(queries).toHaveLength(1);
		expect(queries[0].get('user_id')).toBe('eq.a');
		expect(queries[0].get('ended_at')).toBe('lt.' + before);
		expect(queries[0].get('limit')).toBe('20');
		expect(queries[0].get('select')).toContain('prior_appearances,prior_regular,characters!inner(');
		expect(queries[0].get('select')).toContain(
			'breakthroughs:shares(meeting_id,character_id,is_user_share,significance_score)'
		);
		expect(queries[0].get('breakthroughs.is_user_share')).toBe('eq.false');
		expect(queries[0].get('breakthroughs.significance_score')).toBe('eq.7');
		expect(queries[0].get('select')).not.toMatch(/user_mind|user_mood|topic|content/);
		if (!history?.ok) throw new Error('Missing history');
		const selected = selectCharacters({
			...returningCharacters(history.value),
			nowIso: before,
			random: () => 0
		});
		const next = await db.saveMeetingParticipants({
			meetingId: 'two',
			participants: [{ ...selected[6], seatOrder: 6 }]
		});
		expect(next).toMatchObject({
			ok: true,
			value: [{ ...expected, isVisitor: false, tier: 'pool', meetingCount: 1 }]
		});
		expect(await db.getMeetingParticipants('two')).toEqual(next);
		expect(inserts).toHaveLength(1);
		expect(inserts[0].intro_style).toBeNull();
	});

	it('promotes a character connection on return and reload, preserving the original seat', async () => {
		const score = scoreSignificance({
			content: 'I called my sponsor.',
			isUserShare: false,
			interactionType: 'standard'
		});
		expect(score).toBe(7);
		const moment = {
			meeting_id: 'one',
			character_id: id,
			is_user_share: false,
			significance_score: score
		};
		const { first, db } = setup('a', [moment, moment]);
		await first();
		const history = await db.getCompletedRosters?.({ userId: 'a', before });
		if (!history?.ok) throw new Error('Missing history');
		expect(history.value[0].breakthroughCharacterIds).toEqual([id]);
		const selected = selectCharacters({
			...returningCharacters(history.value),
			nowIso: before,
			random: () => 0
		});
		const next = await db.saveMeetingParticipants({
			meetingId: 'two',
			participants: [{ ...selected[6], seatOrder: 6 }]
		});
		expect(next).toMatchObject({
			ok: true,
			value: [{ id, tier: 'regular', meetingCount: 1, isVisitor: false }]
		});
		expect(await db.getMeetingParticipants('two')).toEqual(next);
		expect(await db.getMeetingParticipants('one')).toMatchObject({
			ok: true,
			value: [{ id, tier: 'visitor', meetingCount: 0 }]
		});
	});

	it('ignores accidental crisis, disclosure, user, and unrelated evidence even when upstream ignores filters', async () => {
		const moment = {
			meeting_id: 'one',
			character_id: id,
			is_user_share: false,
			significance_score: 7
		};
		const { first, db } = setup('a', [
			{ ...moment, significance_score: 10 },
			{ ...moment, significance_score: 8 },
			{ ...moment, is_user_share: true },
			{ ...moment, meeting_id: 'other' },
			{ ...moment, character_id: null },
			{ ...moment, character_id: 'other' }
		]);
		await first();
		const history = await db.getCompletedRosters?.({ userId: 'a', before });
		if (!history?.ok) throw new Error('Missing history');
		expect(history.value[0].breakthroughCharacterIds).toEqual([]);
		expect(returningCharacters(history.value).availableCharacters.at(-1)).toMatchObject({
			id,
			tier: 'pool'
		});
	});

	it('fails closed if the provider sends another owner’s data', async () => {
		const { first, db } = setup('b');
		await first();
		expect(await db.getCompletedRosters?.({ userId: 'a', before })).toMatchObject({
			ok: false,
			error: { code: 'CONTRACT_VIOLATION' }
		});
	});
});
