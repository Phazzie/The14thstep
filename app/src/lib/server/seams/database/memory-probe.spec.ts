import { describe, expect, it, vi } from 'vitest';
import { probeMemory } from '../../../../../probes/supabaseMemoryProbe.mjs';

const owner = 'c6283ea9-01cc-4bde-bac5-8f43ee6b84b2';
const config = {
	SUPABASE_URL: 'https://database.invalid',
	SUPABASE_SERVICE_ROLE_KEY: 'test-only',
	PROBE_USER_ID: owner,
	SUPABASE_MEMORY_PROBE_MAX_MS: '10000'
};
const meetings = { user_id: owner };
const share = { meeting_id: 'one', significance_score: 7, is_user_share: false, meetings };

// Only simulate the transport so the installed SDK builds every PostgREST query.
function simulate(overrides: Record<string, unknown> = {}) {
	const rows: Record<string, unknown> = {
		users: [{ id: owner }],
		callbacks: [{ shares: { meetings } }],
		shares: [
			share,
			{ ...share, meeting_id: 'two', significance_score: 3 },
			{ ...share, meeting_id: 'three', significance_score: 4 },
			{ ...share, meeting_id: 'four', significance_score: 6 },
			{ ...share, meeting_id: 'four', significance_score: 6, is_user_share: true },
			{ ...share, meeting_id: 'four', significance_score: 8 }
		],
		...overrides
	};
	const queries = new Map<string, URLSearchParams>();
	const request = vi.fn<typeof fetch>((input) => {
		const url = new URL(input instanceof Request ? input.url : input);
		const table = url.pathname.split('/').at(-1) ?? '';
		queries.set(table, url.searchParams);
		return Promise.resolve(Response.json(rows[table]));
	});
	return { queries, request };
}

describe('owner-scoped memory probe', () => {
	it('reads only metadata from the probe owner and counts overlapping shares once', async () => {
		const { request, queries } = simulate();
		const result = await probeMemory(config, request);
		expect(request).toHaveBeenCalledTimes(3);
		expect(Object.fromEntries(queries.get('users')!)).toMatchObject({
			select: 'id',
			id: 'eq.' + owner
		});
		expect(Object.fromEntries(queries.get('shares')!)).toMatchObject({
			select: 'meeting_id,significance_score,is_user_share,meetings!inner(user_id)',
			'meetings.user_id': 'eq.' + owner,
			order: 'created_at.desc',
			limit: '500'
		});
		expect(Object.fromEntries(queries.get('callbacks')!)).toMatchObject({
			select: 'shares!inner(meetings!inner(user_id))',
			'shares.meetings.user_id': 'eq.' + owner,
			limit: '30'
		});
		expect(result).toMatchObject({
			status: 'PASS',
			heavyRows: 2,
			userHeavyRows: 1,
			recentSharesRows: 3,
			mergedRows: 5
		});
		expect(JSON.stringify(result)).not.toContain(owner);
	});

	it.each([
		['missing profile', { users: [] }],
		['unrelated profile', { users: [{ id: 'other' }] }],
		['unrelated share', { shares: [share, { ...share, meetings: { user_id: 'other' } }] }],
		['unrelated callback', { callbacks: [{ shares: { meetings: { user_id: 'other' } } }] }],
		['missing join', { shares: [{ ...share, meetings: null }] }]
	] as const)('rejects a %s', async (_, overrides) => {
		const { request } = simulate(overrides);
		await expect(probeMemory(config, request)).rejects.toThrow(/owner|profile/);
	});

	it('does not include provider error text in the failure', async () => {
		const request = vi
			.fn<typeof fetch>()
			.mockImplementation(() =>
				Promise.resolve(Response.json({ message: 'private ' + owner }, { status: 403 }))
			);
		await expect(probeMemory(config, request)).rejects.toThrow(/^Profile query failed$/);
	});

	it('rejects invalid significance scores instead of recording distorted totals', async () => {
		const { request } = simulate({ shares: [{ ...share, significance_score: 11 }] });
		await expect(probeMemory(config, request)).rejects.toThrow(/Invalid share metadata/);
	});

	it('refuses an invalid owner before any read', async () => {
		const { request } = simulate();
		await expect(probeMemory({ ...config, PROBE_USER_ID: 'missing' }, request)).rejects.toThrow(
			/PROBE_USER_ID/
		);
		expect(request).not.toHaveBeenCalled();
	});
});
