import { describe, expect, it, vi } from 'vitest';
import {
	probeCoreIdentity,
	localIdentitySql
} from '../../../../../probes/coreCharacterIdentityProbe.mjs';

const env = { SUPABASE_URL: 'https://database.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-only' };
const cast = ['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'].map(
	(core_slug, index) => ({ core_slug, id: '11111111-1111-4111-8111-11111111111' + index })
);

// Use the installed SDK and real adapter. Replace only their HTTP transport.
function transport(rows: unknown = cast) {
	return vi.fn<typeof fetch>(async (input) => {
		const url = new URL(input instanceof Request ? input.url : input);
		if (url.pathname === '/rest/v1/characters') return Response.json(rows);
		if (url.pathname === '/rest/v1/callbacks') return Response.json([]);
		throw new Error('Unexpected request');
	});
}

describe('durable core identity probe', () => {
	it('resolves a seeded cast using only read operations and a synthetic owner', async () => {
		const request = transport();
		const result = await probeCoreIdentity(env, request);
		expect(result).toEqual({ coreCharacters: 6, characterWrites: 0 });
		const lookups = [];
		for (const [input, init] of request.mock.calls) {
			const url = new URL(input instanceof Request ? input.url : input);
			expect(init).toMatchObject({ method: 'GET', redirect: 'error' });
			if (url.pathname.endsWith('/callbacks')) {
				expect(url.searchParams.get('shares.meetings.user_id')).toMatch(/^eq\.[\da-f-]{36}$/);
				lookups.push(url.searchParams.get('or'));
			}
		}
		expect(lookups).toContainEqual(expect.stringContaining(cast[0].id));
		expect(lookups).toContainEqual(expect.stringContaining(cast[5].id));
	});

	it.each([
		['missing seed', cast.slice(1)],
		['extra row', [...cast, cast[0]]],
		['duplicate slug', [...cast.slice(1), { ...cast[0], core_slug: 'heather' }]],
		['unknown slug', [...cast.slice(1), { ...cast[0], core_slug: 'guest' }]],
		['duplicate UUID', [...cast.slice(1), { ...cast[0], id: cast[1].id }]],
		['invalid UUID', [...cast.slice(1), { ...cast[0], id: 'incorrect' }]]
	])('rejects invalid seed data (%s) before using the adapter', async (_, rows) => {
		const request = transport(rows);
		await expect(probeCoreIdentity(env, request)).rejects.toThrow(/seed/);
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('refuses insecure hosted URLs before sending credentials', async () => {
		const request = transport();
		await expect(
			probeCoreIdentity({ ...env, SUPABASE_URL: 'http://database.invalid' }, request)
		).rejects.toThrow(/HTTPS/);
		expect(request).not.toHaveBeenCalled();
	});

	it('detects changed identity between seed check and cold read', async () => {
		const request = transport([
			{ ...cast[0], id: '22222222-1111-4111-8111-111111111111' },
			...cast.slice(1)
		]);
		request.mockResolvedValueOnce(Response.json(cast));
		await expect(probeCoreIdentity(env, request)).rejects.toThrow(/Cold identity/);
	});

	it('does not expose a provider message or attempt to create missing profiles', async () => {
		const request = vi.fn<typeof fetch>(async () =>
			Response.json({ message: env.SUPABASE_SERVICE_ROLE_KEY }, { status: 403 })
		);
		await expect(probeCoreIdentity(env, request)).rejects.toThrow(/^Core seed check failed$/);
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('emits the local replay check inside a rollback transaction', async () => {
		const sql = await localIdentitySql();
		expect(sql).toMatch(/begin;[\s\S]+alter table public\.characters[\s\S]+rollback;\s*$/i);
		expect(sql).not.toContain('-- REAPPLY_IDENTITY_MIGRATION');
	});
});
