// FILE: tests/parity/postgres-error-map.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the Postgres error map labels each driver failure with the right storage code.
// ALLOWED IMPORTS: vitest, src/contracts/*, src/infrastructure/real/postgres-error-map.ts
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/*; the `postgres` package (no database is needed)
// INPUTS: hand-made driver error objects (code, errno, message)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-11 (AUDIT W10 and W5). Pure mapping cases; nothing here skips.

import { describe, expect, it } from 'vitest';
import { mapDbError } from '../../src/infrastructure/real/postgres-error-map';

const RETRY = 1000;
const SECRET_TEXT = 'postgres://user:hunter2@db.example/app row (Sam)';
const map = (fields: Record<string, unknown>) => mapDbError({ ...fields, message: SECRET_TEXT }, 'meetings', RETRY);

describe('postgres error map', () => {
// STEP 1: Given an errno name made only of letters and underscores, five letters long included (EPIPE, EBUSY), Then it is read as an errno,
//         never as a SQLSTATE: STORAGE_UNAVAILABLE with the retry and the name in the message.
	it('STEP 1: errno names, five-letter ones included, are network failures', () => {
		for (const name of ['EPIPE', 'EBUSY', 'ECONNRESET', 'ECONNREFUSED', 'CONNECT_TIMEOUT']) {
			expect(map({ code: name })).toEqual({ code: 'STORAGE_UNAVAILABLE', message: `${name} on meetings`, retryAfterMs: RETRY });
		}
		expect(map({ code: undefined, errno: -32 })).toEqual({ code: 'STORAGE_UNAVAILABLE', message: '-32 on meetings', retryAfterMs: RETRY });
	});

// STEP 2: Given a SQLSTATE, Then 23505 is DUPLICATE_ENTRY, 23514 / 23502 / class 22 are CORRUPT_RECORD, 57014 is STORAGE_TIMEOUT and
//         class 08 is STORAGE_UNAVAILABLE.
	it('STEP 2: SQLSTATEs map as the contract says', () => {
		expect(map({ code: '23505' })).toEqual({ code: 'DUPLICATE_ENTRY', message: '23505 on meetings', retryAfterMs: null });
		for (const sqlstate of ['23514', '23502', '22021', '22P05', '22P02']) expect(map({ code: sqlstate }).code).toBe('CORRUPT_RECORD');
		expect(map({ code: '57014' })).toEqual({ code: 'STORAGE_TIMEOUT', message: '57014 on meetings', retryAfterMs: RETRY });
		expect(map({ code: '08006' })).toEqual({ code: 'STORAGE_UNAVAILABLE', message: '08006 on meetings', retryAfterMs: RETRY });
	});

// STEP 3: Given 42P01 undefined_table, Then STORAGE_UNAVAILABLE whose message names the cause and the migration command.
	it('STEP 3: a missing table says the schema was never migrated', () => {
		expect(map({ code: '42P01' })).toEqual({ code: 'STORAGE_UNAVAILABLE', message: '42P01 on meetings: schema missing, run npm run db:migrate', retryAfterMs: RETRY });
	});

// STEP 4: Given any error, Then the message never carries the driver's own text; a code of any other shape reads as 'unknown'.
	it('STEP 4: the driver message never reaches the result', () => {
		for (const fields of [{ code: 'not a code' }, { code: 42 }, {}, { code: '23505' }, { code: 'EPIPE' }]) {
			const failure = map(fields);
			expect(failure.message.includes('hunter2') || failure.message.includes('Sam')).toBe(false);
		}
		expect(map({ code: 'not a code' }).message).toBe('unknown on meetings');
		expect(mapDbError(null, 'beat_claims', RETRY)).toEqual({ code: 'STORAGE_UNAVAILABLE', message: 'unknown on beat_claims', retryAfterMs: RETRY });
	});
});
