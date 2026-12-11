// FILE: tools/migrate.ts
// LAYER: Tooling
// PURPOSE: Apply every pending database migration in file-name order.
// ALLOWED IMPORTS: node:fs, node:path, node:url, `postgres` (porsager driver)
// FORBIDDEN IMPORTS: every src/ file as a module (it reads the .sql files as text only)
// INPUTS: DATABASE_URL from the process environment (secret, never printed); src/infrastructure/real/migrations/*.sql
// OUTPUTS: table schema_migrations (name text PRIMARY KEY, applied_at timestamptz); one line per applied file; exit code 0 when the
//          schema is current, 1 on any failure (the run is one transaction, so a failure keeps nothing from it)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-11 (AUDIT W5). Run with `npm run db:migrate`. A second runner waits on an advisory lock instead of racing.
// NOTE: (Changed 2026-12-11, AUDIT X5) A database set up before the ledger existed (0001, and maybe 0002, applied by hand) is baselined:
//       with an empty ledger, each leading file whose tables all exist is recorded as applied without running it (STEP 4).

// Usage: DATABASE_URL=... node tools/migrate.ts
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

/** The driver calls this tool uses; unsafe() runs a whole migration file (simple protocol, several statements, no parameters). */
interface MigrationSql {
	unsafe(text: string): Promise<readonly Record<string, unknown>[]>;
	begin<T>(options: string, cb: (sql: MigrationSql) => Promise<T>): Promise<T>;
	end(options?: { timeout?: number }): Promise<void>;
}

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'infrastructure', 'real', 'migrations');
const FILE_NAME = /^\d{4}-[a-z0-9-]+\.sql$/;
const LOCK_KEY = "hashtext('the-14th-step:migrate')";
const CREATE_LEDGER = 'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())';
/** AUDIT X5: the tables each pre-ledger migration created; a file is baselined only when every one of them exists. */
const BASELINE: Readonly<Record<string, readonly string[]>> = {
	'0001-initial-schema.sql': ['meetings', 'transcript_entries', 'beat_claims', 'memory_notes', 'memory_saves'],
	'0002-memory-forgets.sql': ['memory_forgets']
};
const TABLE_NAME = /^[a-z_]+$/;

/** A refusal whose message names files or tables only, so it may be printed (unlike a driver message). */
class Refusal extends Error {}

/** Prints one line and ends the process with that code. Never prints DATABASE_URL or a driver message (either can quote it). */
function finish(code: number, line: string): never {
	(code === 0 ? console.log : console.error)(`db:migrate: ${line}`);
	process.exit(code);
}

/** A driver error's SQLSTATE or errno name, or 'error' when it has neither; the message itself is never shown. */
function codeOf(error: unknown): string {
	const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
	return typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code) ? code : 'error';
}

// STEP 1: Read DATABASE_URL; stop with exit 1 when it is unset.
const url = process.env.DATABASE_URL ?? '';
if (url === '') finish(1, 'DATABASE_URL is unset');

// STEP 2: List the migration files in file-name order; every .sql name must be NNNN-name.sql, so the order is the number order.
const files = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql')).sort();
const badName = files.find((name) => !FILE_NAME.test(name));
if (badName !== undefined) finish(1, `migration file name ${badName} is not NNNN-name.sql`);

// STEP 3: Open one connection. The driver throws on a connection string it cannot parse; that ends the run without its message.
let sql: MigrationSql;
try {
	sql = postgres(url, { max: 1, onnotice: () => undefined }) as unknown as MigrationSql;
} catch {
	finish(1, 'the driver refused DATABASE_URL');
}

// STEP 4: In one transaction: take the advisory lock, create the ledger if absent, refuse a ledger that names a file that no longer
//         exists, then run each pending file in order and record its name. Any failure rolls the whole run back.
//         (Changed 2026-12-11, AUDIT X5) With an empty ledger, first baseline: walk BASELINE in file order; a file whose tables all exist is
//         recorded as applied without running; the first file with none of its tables ends the walk (it and later files run normally);
//         a file with only some of its tables stops the run (a half-made schema needs a person, not a guess).
const baseline = async (tx: MigrationSql): Promise<string[]> => {
	const recorded: string[] = [];
	for (const name of files) {
		const tables = BASELINE[name];
		if (tables === undefined) break; // Only the pre-ledger files can be baselined; later ones always run.
		if (!tables.every((table) => TABLE_NAME.test(table))) throw new Refusal(`baseline table name in ${name} is not plain`);
		const rows = await tx.unsafe(`SELECT count(*)::int AS present FROM unnest(ARRAY['${tables.join("','")}']) AS t(name) WHERE to_regclass(t.name) IS NOT NULL`);
		const present = Number(rows[0]?.present ?? 0);
		if (present === 0) break;
		if (present !== tables.length) throw new Refusal(`${name} is only partly applied (${present} of ${tables.length} tables); fix the schema by hand`);
		await tx.unsafe(`INSERT INTO schema_migrations (name) VALUES ('${name}')`); // name matched FILE_NAME: digits, a-z, '-', '.'
		recorded.push(name);
	}
	return recorded;
};

const run = async (): Promise<{ baselined: string[]; pending: string[] }> =>
	sql.begin('isolation level read committed', async (tx) => {
		await tx.unsafe(`SELECT pg_advisory_xact_lock(${LOCK_KEY})`);
		await tx.unsafe(CREATE_LEDGER);
		const applied = new Set((await tx.unsafe('SELECT name FROM schema_migrations')).map((row) => String(row.name)));
		const unknown = [...applied].find((name) => !files.includes(name));
		if (unknown !== undefined) throw new Refusal(`ledger names ${unknown}, which is not in the migrations folder`);
		const baselined = applied.size === 0 ? await baseline(tx) : [];
		for (const name of baselined) applied.add(name);
		const pending = files.filter((name) => !applied.has(name));
		for (const name of pending) {
			await tx.unsafe(readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));
			await tx.unsafe(`INSERT INTO schema_migrations (name) VALUES ('${name}')`); // name matched FILE_NAME: digits, a-z, '-', '.'
		}
		return { baselined, pending };
	});

// STEP 5: Report each applied file (or that the schema was current), close the connection, exit 0; on failure exit 1 with the code only.
try {
	const { baselined, pending } = await run();
	await sql.end({ timeout: 5 });
	// AUDIT X5: baselined files are named apart, so nobody reads them as freshly run.
	if (baselined.length > 0) console.log(`db:migrate: baselined ${baselined.join(', ')} (their tables already existed; not run)`);
	finish(0, pending.length === 0 ? `schema current (${files.length} migrations)` : `applied ${pending.join(', ')}`);
} catch (error) {
	await sql.end({ timeout: 5 }).catch(() => undefined);
	const ledger = error instanceof Refusal ? error.message : codeOf(error);
	finish(1, `failed (${ledger}); nothing from this run was kept`);
}
