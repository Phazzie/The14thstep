import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { CORE_CHARACTERS } from '$lib/core/characters';
import { runCallbackLifecycleWorkflow } from '$lib/core/callback-lifecycle-workflow';
import { buildPromptContext } from '$lib/core/memory-builder';
import { ok } from '$lib/core/seam';
import { createDatabaseAdapter } from './adapter';

const characters = CORE_CHARACTERS.map(({ name, id }, index) => ({
	id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
	name,
	intro_style: id
}));

function callback(userId: string) {
	return {
		id: 'joke-' + userId,
		origin_share_id: 'share-' + userId,
		character_id: characters.find((row) => row.intro_style === 'marcus')?.id,
		original_text: 'Burnt pennies ' + userId,
		callback_type: 'quirk_habit',
		scope: 'room',
		potential_score: 8,
		times_referenced: 1,
		last_referenced_at: '2026-01-02T00:00:00.000Z',
		status: 'active',
		parent_callback_id: null,
		shares: { meetings: { user_id: userId }, created_at: '2026-01-01T00:00:00.000Z' }
	};
}

function setup(ignoreFilter = false, history = ['alice', 'bob'].map(callback)) {
	const queries: URLSearchParams[] = [];
	const supabase = createClient('https://database.invalid', 'test-only', {
		auth: { persistSession: false, autoRefreshToken: false },
		global: {
			fetch: async (input) => {
				const url = new URL(input instanceof Request ? input.url : input);
				if (url.pathname.endsWith('/characters')) return Response.json(characters);
				if (!url.pathname.endsWith('/callbacks')) throw new Error('Unexpected request');
				queries.push(url.searchParams);
				const statuses = url.searchParams.get('status')?.slice(4, -1).split(',');
				const rows = history
					.filter(
						(row) =>
							ignoreFilter ||
							url.searchParams.get('shares.meetings.user_id') ===
								'eq.' + row.shares.meetings.user_id
					)
					.filter((row) => statuses?.includes(row.status))
					.sort(
						(a, b) =>
							b.potential_score - a.potential_score || b.times_referenced - a.times_referenced
					)
					.slice(0, Number(url.searchParams.get('limit')));
				return Response.json(rows);
			}
		}
	});
	return { database: createDatabaseAdapter({ supabase }), queries };
}

describe('private conversation history', () => {
	it('recalls an earlier room joke and ages only the same owner’s material', async () => {
		const { database, queries } = setup();
		const context = await buildPromptContext({
			userId: 'alice',
			characterId: 'marcus',
			meetingId: 'later-meeting',
			database: {
				getActiveCallbacks: database.getActiveCallbacks,
				getHeavyMemory: async () => ok([])
			}
		});
		expect(context).toMatchObject({ ok: true, value: { callbacks: [{ id: 'joke-alice' }] } });
		const retired: string[] = [];
		const result = await runCallbackLifecycleWorkflow({
			meetingId: 'later-meeting',
			userId: 'alice',
			presentCharacterIds: ['marcus'],
			database: {
				getActiveCallbacks: database.getActiveCallbacks,
				getMeetingCountAfterDate: async () => ok(16),
				updateCallback: async ({ id }) => {
					retired.push(id);
					if (!context.ok) throw new Error('Missing memory');
					return ok({ ...context.value.callbacks[0], status: 'retired' });
				}
			}
		});
		expect(result.ok).toBe(true);
		expect(retired).toEqual(['joke-alice']);
		expect(queries).toHaveLength(4);
		for (const query of queries) {
			expect(query.get('select')).toContain('shares!inner(created_at,meetings!inner(user_id))');
			expect(query.get('shares.meetings.user_id')).toBe('eq.alice');
			expect(query.has('shares.meeting_id')).toBe(false);
		}
	});

	it('keeps new and legendary lines available behind a high-scoring dormant history', async () => {
		const dormant = Array.from({ length: 30 }, (_, i) => ({
			...callback('alice'),
			id: 'dormant-' + i,
			status: i % 2 ? 'stale' : 'retired',
			potential_score: 10,
			times_referenced: 30 - i
		}));
		const { database, queries } = setup(false, [
			...dormant,
			{ ...callback('alice'), id: 'new-joke', potential_score: 4, times_referenced: 0 },
			{ ...callback('alice'), id: 'legend', status: 'legend', potential_score: 3 },
			callback('bob')
		]);
		const result = await buildPromptContext({
			userId: 'alice',
			characterId: 'marcus',
			meetingId: 'later-meeting',
			database: {
				getActiveCallbacks: database.getActiveCallbacks,
				getHeavyMemory: async () => ok([])
			}
		});
		expect(result).toMatchObject({
			ok: true,
			value: { callbacks: [{ id: 'new-joke' }, { id: 'legend' }, { id: 'dormant-0' }] }
		});
		expect(queries).toHaveLength(2);
		expect(
			Object.fromEntries(queries.map((query) => [query.get('status'), query.get('limit')]))
		).toEqual({
			'in.(active,legend)': '24',
			'in.(stale,retired)': '6'
		});
		for (const query of queries) {
			expect(query.get('shares.meetings.user_id')).toBe('eq.alice');
			expect(query.get('or')).toContain('scope.eq.room');
			expect(query.get('order')).toBe('potential_score.desc,times_referenced.desc');
		}
	});

	it('counts a callback retired between the two reads once, using its dormant status', async () => {
		const { database } = setup(false, [
			callback('alice'),
			{ ...callback('alice'), status: 'retired' }
		]);
		expect(
			await database.getActiveCallbacks({ userId: 'alice', characterId: 'marcus' })
		).toMatchObject({ ok: true, value: [{ id: 'joke-alice', status: 'retired' }] });
	});

	it('rejects a foreign dormant row even if the active results belong to the owner', async () => {
		const { database } = setup(true, [
			callback('alice'),
			{ ...callback('bob'), status: 'retired' }
		]);
		expect(
			await database.getActiveCallbacks({ userId: 'alice', characterId: 'marcus' })
		).toMatchObject({ ok: false, error: { code: 'CONTRACT_VIOLATION' } });
	});

	it('fails closed on absent ownership or a mixed upstream response', async () => {
		const { database, queries } = setup(true);
		expect(await database.getActiveCallbacks({ userId: ' ', characterId: 'marcus' })).toMatchObject(
			{ ok: false, error: { code: 'INPUT_INVALID' } }
		);
		expect(queries).toHaveLength(0);
		expect(
			await database.getActiveCallbacks({ userId: 'alice', characterId: 'marcus' })
		).toMatchObject({ ok: false, error: { code: 'CONTRACT_VIOLATION' } });
	});
});
