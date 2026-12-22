import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { CORE_CHARACTERS } from '$lib/core/characters';
import { createDatabaseAdapter } from './adapter';

describe('Supabase share projections', () => {
	it('selects the speaker, not the optional target, on all four share paths', async () => {
		const characters = CORE_CHARACTERS.map(({ name, id }, index) => ({
			id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
			name,
			intro_style: id
		}));
		const [speaker, target] = characters;
		const row = {
			id: '6eaf7ef6-d1d8-4b12-bf99-135f2aef0568',
			meeting_id: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
			character_id: speaker.id,
			target_character_id: target.id,
			is_user_share: false,
			content: 'I remember.',
			interaction_type: 'respond_to' as const,
			significance_score: 7,
			sequence_order: 1,
			created_at: '2026-02-15T04:03:14.000Z'
		};
		const projections: string[] = [];
		// Let the installed SDK build the actual requests. Replace only the network transport.
		const supabase = createClient('https://database.invalid', 'test-only', {
			auth: { persistSession: false, autoRefreshToken: false },
			global: {
				fetch: async (input, init) => {
					const url = new URL(input instanceof Request ? input.url : input);
					if (url.pathname.endsWith('/characters')) return Response.json(characters);
					if (url.pathname.endsWith('/meeting_participants')) return Response.json([]);
					if (!url.pathname.endsWith('/shares')) throw new Error('Unexpected table');
					const select = url.searchParams.get('select') ?? '';
					projections.push(select);
					const result = { ...row, characters: speaker };
					return Response.json(init?.method === 'POST' ? result : [result]);
				}
			}
		});
		const database = createDatabaseAdapter({ supabase });
		const written = await database.appendShare({
			meetingId: row.meeting_id,
			characterId: speaker.intro_style,
			isUserShare: false,
			content: row.content,
			interactionType: row.interaction_type,
			significanceScore: row.significance_score,
			sequenceOrder: row.sequence_order
		});
		const byId = await database.getShareById(row.id);
		const transcript = await database.getMeetingShares(row.meeting_id);
		const memory = await database.getHeavyMemory('fab8bc65-1f5e-4ef1-8606-ab51921f9a07');

		expect(projections).toHaveLength(4);
		for (const select of projections) {
			expect(select).toContain('characters!shares_character_id_fkey(id,name,intro_style)');
		}
		const expected = { id: row.id, characterId: speaker.intro_style };
		for (const result of [written, byId])
			expect(result).toMatchObject({ ok: true, value: expected });
		for (const result of [transcript, memory]) {
			expect(result).toMatchObject({ ok: true, value: [expected] });
		}
	});
});
