// FILE: src/infrastructure/real/postgres-schema-check.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Report at boot whether the database holds every table the Postgres stores need.
// IMPLEMENTS: no seam; called once by src/wiring/app-wiring.ts after the stores are built (added 2026-12-11, AUDIT W5)
// ALLOWED IMPORTS: ../../contracts/config.ts (types only), `postgres` (porsager driver)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, any other DB client or ORM
// INPUTS: PostgresAdapterConfig — connectionString (secret, never logged), connectTimeoutSeconds, statementTimeoutMs
// OUTPUTS: Promise<SchemaStatus>: 'ready' when every table exists, 'missing' when one or more are absent (run npm run db:migrate),
//          'unknown' when the database could not be asked (unreachable, refused). Never throws; never returns a driver message.
// STATUS: TRANSLATED

import postgres from 'postgres';
import type { PostgresAdapterConfig } from '../../contracts/config';

export type SchemaStatus = 'ready' | 'missing' | 'unknown';

/** Every table the migrations under ./migrations create. A new migration that adds a table adds its name here. */
export const REQUIRED_TABLES: readonly string[] = [
	'meetings', 'transcript_entries', 'beat_claims', 'memory_notes', 'memory_saves', 'memory_forgets'
];

/** Columns a later migration added to an existing table, as [table, column] (added 2026-12-11, AUDIT X4: migration 0003). */
export const REQUIRED_COLUMNS: readonly (readonly [string, string])[] = [
	['meetings', 'forget_generation'], ['memory_forgets', 'generation']
];

// SIGNATURE: checkSchema(config: PostgresAdapterConfig): Promise<SchemaStatus>
export async function checkSchema(config: PostgresAdapterConfig): Promise<SchemaStatus> {
// STEP 1: Open a one-connection client with the configured connect timeout and statement timeout. The constructor can throw on a
//         connection string the driver refuses; that answers 'unknown' (the store constructors already turned it into ENV_INVALID).
	let sql: postgres.Sql;
	try {
		sql = postgres(config.connectionString, {
			max: 1, connect_timeout: config.connectTimeoutSeconds, connection: { statement_timeout: config.statementTimeoutMs }, onnotice: () => undefined
		});
	} catch {
		return 'unknown'; // The driver's message can quote the connection string, so it is dropped.
	}
// STEP 2: Ask to_regclass for each required table (one bound query per name); any table that comes back null makes the answer 'missing'.
//         (Changed 2026-12-11, AUDIT X4) Then ask information_schema.columns for each REQUIRED_COLUMNS pair in the current schema search path;
//         an absent column also makes the answer 'missing' (a database migrated to 0002 but not 0003).
	try {
		for (const name of REQUIRED_TABLES) {
			const rows = await sql`SELECT to_regclass(${name}) IS NOT NULL AS present`;
			if (rows[0]?.present !== true) return 'missing';
		}
		for (const [table, column] of REQUIRED_COLUMNS) {
			const rows = await sql`SELECT 1 AS present FROM information_schema.columns
				WHERE table_schema = ANY (current_schemas(false)) AND table_name = ${table} AND column_name = ${column}`;
			if (rows.length === 0) return 'missing';
		}
		return 'ready';
	} catch {
		return 'unknown'; // Unreachable or refused: boot goes on with lazy pools, and the stores answer STORAGE_UNAVAILABLE per request.
	} finally {
// STEP 3: Close the client in every path, so the probe holds no connection after boot.
		await sql.end({ timeout: 1 }).catch(() => undefined);
	}
}
