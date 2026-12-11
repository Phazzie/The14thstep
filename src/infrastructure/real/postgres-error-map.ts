// FILE: src/infrastructure/real/postgres-error-map.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Translate one Postgres driver failure into a storage error result.
// IMPLEMENTS: no seam; the one error map shared by postgres-meeting-store.ts, postgres-beat-commit.ts and postgres-memory-store.ts
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (it reads the
//                    driver error as unknown and looks only at its code and errno fields)
// INPUTS: the caught driver error (unknown); table name (string, for the message); retryAfterMs = PostgresAdapterConfig.defaultRetryAfterMs
//         (milliseconds >= 1, v1 1000, never 0)
// OUTPUTS: mapDbError(error, table, retryAfterMs): Failure<StorageErrorCode>
// STATUS: TRANSLATED

import type { Failure } from '../../contracts/result';
import type { StorageErrorCode } from '../../contracts/errors';

const SQLSTATE = /^[0-9A-Z]{5}$/; // Five characters, digits or uppercase letters (e.g. 23505, 08006, 57014).
const SYMBOLIC_ERRNO = /^[A-Z][A-Z0-9_]{0,63}$/; // Node errno names (ECONNREFUSED) and driver connection codes (CONNECT_TIMEOUT).
const NUMERIC_ERRNO = /^-?[0-9]{1,6}$/;
// An errno name is letters and underscores only (EPIPE, EBUSY, ECONNRESET, CONNECT_TIMEOUT); every SQLSTATE holds a digit. A code of this
// shape is read as an errno before the SQLSTATE pattern is tried, so a five-letter errno is never taken for a SQLSTATE (AUDIT W10).
const ERRNO_NAME = /^[A-Z][A-Z_]{0,63}$/;
const UNDEFINED_TABLE = '42P01'; // undefined_table: the schema was never migrated (AUDIT W5).
const CONNECTION_CLASS = '08';
const DATA_EXCEPTION_CLASS = '22'; // 22021 character_not_in_repertoire, 22P02 invalid_text_representation, 22P05 untranslatable_character, ...

/** A label that is safe to log: an exact SQLSTATE or errno shape, never free text from the error. */
function readLabel(value: unknown, shape: RegExp): string | null {
	const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
	return typeof text === 'string' && shape.test(text) ? text : null;
}

// SIGNATURE: mapDbError(error: unknown, table: string, retryAfterMs: number): Failure<StorageErrorCode>
export function mapDbError(error: unknown, table: string, retryAfterMs: number): Failure<StorageErrorCode> {
// STEP 1: Read the SQLSTATE (error.code) and the network errno when present; anything else about the error is ignored.
	const fields: { code?: unknown; errno?: unknown } = typeof error === 'object' && error !== null ? error : {};
//         (Changed 2026-12-11, AUDIT W10) The errno pattern is checked first: a code made only of letters and underscores is an errno name,
//         never a SQLSTATE, even when it is five characters long (EPIPE, EBUSY).
	const codeIsErrno = readLabel(fields.code, ERRNO_NAME) !== null;
	const sqlstate = codeIsErrno ? null : readLabel(fields.code, SQLSTATE);
	// A Node socket error carries code 'ECONNREFUSED' and a numeric errno; the driver's own connection errors carry the same name in both.
	const errno = (codeIsErrno ? readLabel(fields.code, SYMBOLIC_ERRNO) : null) ?? readLabel(fields.errno, SYMBOLIC_ERRNO) ?? readLabel(fields.errno, NUMERIC_ERRNO);
	const failure = (code: StorageErrorCode, retry: number | null): Failure<StorageErrorCode> =>
		({ code, message: `${sqlstate ?? errno ?? 'unknown'} on ${table}`, retryAfterMs: retry });
// STEP 2: 23505 unique_violation → DUPLICATE_ENTRY, retryAfterMs null.
	if (sqlstate === '23505') {
		return failure('DUPLICATE_ENTRY', null);
	}
// STEP 3: 23514 check_violation and 23502 not_null_violation → CORRUPT_RECORD, retryAfterMs null (a value broke a schema rule the codec missed).
//         Every SQLSTATE of class 22 (data exception, e.g. 22021 a NUL byte in text, 22P05 / 22P02 a NUL or lone surrogate in jsonb) →
//         CORRUPT_RECORD, retryAfterMs null too: the same value fails the same way on every retry. (Changed 2026-12-10, AUDIT Gate 4 G1)
	if (sqlstate === '23514' || sqlstate === '23502' || sqlstate?.startsWith(DATA_EXCEPTION_CLASS) === true) {
		return failure('CORRUPT_RECORD', null);
	}
// STEP 4: 57014 query_canceled (statement timeout) → STORAGE_TIMEOUT, retryAfterMs = the given value.
	if (sqlstate === '57014') {
		return failure('STORAGE_TIMEOUT', retryAfterMs);
	}
// STEP 5: 08xxx connection classes, ECONNREFUSED, ECONNRESET, pool acquire timeout → STORAGE_UNAVAILABLE, retryAfterMs = the given value.
	if (sqlstate?.startsWith(CONNECTION_CLASS) === true || errno !== null) {
		return failure('STORAGE_UNAVAILABLE', retryAfterMs);
	}
// STEP 6: Anything else → STORAGE_UNAVAILABLE, retryAfterMs = the given value.
//         (Changed 2026-12-11, AUDIT W5) 42P01 undefined_table says the database was never migrated: still STORAGE_UNAVAILABLE, but its
//         message names the cause (`42P01 on <table>: schema missing, run npm run db:migrate`), a fixed line with no row data.
	if (sqlstate === UNDEFINED_TABLE) {
		return { code: 'STORAGE_UNAVAILABLE', message: `${UNDEFINED_TABLE} on ${table}: schema missing, run npm run db:migrate`, retryAfterMs };
	}
	// (Includes 23503 foreign_key_violation, e.g. an expansion whose parent entry does not exist; the fake answers the same.)
// STEP 7: message = `${SQLSTATE or errno or 'unknown'} on ${table}` only. Never row data, SQL text, parameters or the connection string.
	return failure('STORAGE_UNAVAILABLE', retryAfterMs);
}
