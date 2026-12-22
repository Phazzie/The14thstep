// Run npm run probe:supabase-core-character-identity after svelte-kit sync.
// For a disposable local database only, pipe the --local-sql output to psql
// with ON_ERROR_STOP=1. That mode prints SQL and never connects to a database.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { CORE_CHARACTERS } from '../src/lib/core/characters.ts';
import { createDatabaseAdapter } from '../src/lib/server/seams/database/adapter.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function localIdentitySql() {
	const root = new URL('../supabase/', import.meta.url);
	const test = await readFile(new URL('tests/core_character_identity.sql', root), 'utf8');
	const migration = await readFile(
		new URL('migrations/20261222231942_durable_core_character_identity.sql', root),
		'utf8'
	);
	const parts = test.split('-- REAPPLY_IDENTITY_MIGRATION');
	if (parts.length !== 2 || !migration.trim()) throw new Error('Missing identity replay check');
	return parts.join(migration);
}

/** @param {{id: string, core_slug: string}[]} rows */
function validateSeed(rows) {
	const expected = new Set(CORE_CHARACTERS.map((c) => c.id));
	const ids = new Set();
	if (rows.length !== expected.size) throw new Error('Unexpected core seed count');
	for (const row of rows) {
		if (
			!expected.delete(row?.core_slug) ||
			typeof row.id !== 'string' ||
			!uuid.test(row.id) ||
			ids.has(row.id.toLowerCase())
		) {
			throw new Error('Invalid core seed mapping');
		}
		ids.add(row.id.toLowerCase());
	}
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {typeof fetch} request
 */
export async function probeCoreIdentity(env, request) {
	const url = env.SUPABASE_URL?.trim();
	const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
	if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
	const { origin, protocol, hostname } = new URL(url);
	if (protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
		throw new Error('Hosted Supabase probes require HTTPS');
	}
	const owner = randomUUID();
	let writes = 0;
	const lookups = new Set();
	/** @type {typeof fetch} */
	const readOnly = async (input, init) => {
		const target = new URL(input instanceof Request ? input.url : input);
		const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
		if (method !== 'GET') {
			writes++;
			throw new Error('Probe refused a write');
		}
		const callbacks =
			target.pathname === '/rest/v1/callbacks' &&
			target.searchParams.get('shares.meetings.user_id') === 'eq.' + owner;
		if (target.origin !== origin || !(callbacks || target.pathname === '/rest/v1/characters')) {
			throw new Error('Unexpected identity query');
		}
		if (callbacks) lookups.add(target.searchParams.get('or'));
		return request(input, { ...init, method, redirect: 'error' });
	};
	const supabase = createClient(url, key, {
		auth: { autoRefreshToken: false, persistSession: false },
		global: { fetch: readOnly }
	});
	const { data, error } = await supabase
		.from('characters')
		.select('id,core_slug')
		.eq('tier', 'core')
		.limit(CORE_CHARACTERS.length + 1);
	if (error || !Array.isArray(data)) throw new Error('Core seed check failed');
	validateSeed(data);

	// Each new adapter starts without a cached map. Both lookups must work
	// without creating rows or reading an actual person's history.
	for (const characterId of ['marcus', 'chrystal']) {
		const db = createDatabaseAdapter({ supabase });
		const result = await db.getActiveCallbacks({ userId: owner, characterId });
		const expectedId = data.find((row) => row.core_slug === characterId)?.id;
		if (
			!result.ok ||
			result.value.length ||
			writes ||
			!lookups.has(`(character_id.eq.${expectedId},scope.eq.room)`)
		)
			throw new Error('Cold identity lookup failed');
	}
	return { coreCharacters: data.length, characterWrites: writes };
}

if (import.meta.main) {
	try {
		if (process.argv[2] === '--local-sql') process.stdout.write(await localIdentitySql());
		else {
			const result = await probeCoreIdentity(process.env, fetch);
			console.log('[core-identity] PASS read-only', result);
		}
	} catch {
		// Database errors can include credentials or private row contents.
		console.error('[core-identity] FAIL. Check configuration, migrations and core identities.');
		process.exitCode = 1;
	}
}
