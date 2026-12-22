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

function setup(ignoreFilter = false) {
	const queries: URLSearchParams[] = [];
	const supabase = createClient('https://database.invalid', 'test-only', {
		auth: { persistSession: false, autoRefreshToken: false },
		global: {
			fetch: async (input) => {
				const url = new URL(input instanceof Request ? input.url : input);
				if (url.pathname.endsWith('/characters')) return Response.json(characters);
				if (!url.pathname.endsWith('/callbacks')) throw new Error('Unexpected request');
				queries.push(url.searchParams);
				const rows = ['alice', 'bob'].filter(
					(id) => ignoreFilter || url.searchParams.get('shares.meetings.user_id') === 'eq.' + id
				);
				return Response.json(rows.map(callback));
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
			database: { getActiveCallbacks: database.getActiveCallbacks, getHeavyMemory: async () => ok([]) }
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
		expect(queries).toHaveLength(2);
		for (const query of queries) {
			expect(query.get('select')).toContain('shares!inner(created_at,meetings!inner(user_id))');
			expect(query.get('shares.meetings.user_id')).toBe('eq.alice');
			expect(query.has('shares.meeting_id')).toBe(false);
		}
	});

	it('fails closed on absent ownership or a mixed upstream response', async () => {
		const { database, queries } = setup(true);
		expect(await database.getActiveCallbacks({ userId: ' ', characterId: 'marcus' }))
			.toMatchObject({ ok: false, error: { code: 'INPUT_INVALID' } });
		expect(queries).toHaveLength(0);
		expect(await database.getActiveCallbacks({ userId: 'alice', characterId: 'marcus' }))
			.toMatchObject({ ok: false, error: { code: 'CONTRACT_VIOLATION' } });
	});
});
