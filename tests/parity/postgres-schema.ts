// FILE: tests/parity/postgres-schema.ts
// LAYER: Tests - Parity
// PURPOSE: Give the Postgres parity suites a fresh migrated schema for one run.
// ALLOWED IMPORTS: node:fs, node:crypto, `postgres` (porsager driver; loaded lazily so the fake side runs without it)
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/*; vitest
// INPUTS: TEST_DATABASE_URL from the test runner's env (never from src/wiring)
// OUTPUTS: PG_SKIP_REASON (null when the real side can run); openSchema() → { connectionString, run, drop }
// STATUS: TRANSLATED
// NOTE: Added by Agent T (2026-12-10). The connection string carries `options=-c search_path=<schema>`, so the adapters, which use
//       unqualified table names, only ever see this run's tables. The schema is dropped by drop().

import { readdirSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

/** What one parity run gets: a scoped connection string for the adapter, raw SQL for test setup, and teardown. */
export interface ParitySchema {
	connectionString: string;
	run(sqlText: string): Promise<readonly Record<string, unknown>[]>;
	drop(): Promise<void>;
}

interface Driver {
	unsafe(text: string): Promise<readonly Record<string, unknown>[]>;
	end(): Promise<void>;
}

// STEP 1: Read TEST_DATABASE_URL; when it is unset, the real side skips with this reason.
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? '';
export const PG_SKIP_REASON: string | null = DATABASE_URL === '' ? 'TEST_DATABASE_URL is unset, so the Postgres side is skipped' : null;

// Every migration in file-name order, as tools/migrate.ts applies them (changed 2026-12-11, AUDIT W3: 0002 adds memory_forgets).
const MIGRATIONS = new URL('../../src/infrastructure/real/migrations/', import.meta.url);
const migrationFiles = (): string[] => readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort();

/** The connection string with search_path pinned to one schema (libpq and the porsager driver both pass `options` at startup). */
function scoped(url: string, schema: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${schema}`)}`;
}

export async function openSchema(): Promise<ParitySchema> {
	const { default: postgres } = (await import('postgres')) as unknown as { default: (url: string, options?: object) => Driver };
// STEP 2: Create a schema with a random name, then apply the real migration inside it.
// (Changed 2026-12-11, AUDIT W3) Every migrations/*.sql file is applied, in file-name order.
	const schema = `parity_${randomBytes(6).toString('hex')}`;
	const admin = postgres(DATABASE_URL, { max: 1, onnotice: () => undefined });
	await admin.unsafe(`CREATE SCHEMA ${schema}`);
	const connectionString = scoped(DATABASE_URL, schema);
	const sql = postgres(connectionString, { max: 1, onnotice: () => undefined });
	for (const name of migrationFiles()) await sql.unsafe(readFileSync(new URL(name, MIGRATIONS), 'utf8'));
// STEP 3: Return the scoped connection string, a raw SQL runner for test-only row edits, and drop().
	return {
		connectionString,
		run: (sqlText) => sql.unsafe(sqlText),
// STEP 4: drop() removes the schema with everything in it and closes both connections.
		async drop() {
			await sql.end();
			await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
			await admin.end();
		}
	};
}
