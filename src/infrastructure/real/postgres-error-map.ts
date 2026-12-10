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
// STATUS: AUDITED

// SIGNATURE: mapDbError(error: unknown, table: string, retryAfterMs: number): Failure<StorageErrorCode>
// STEP 1: Read the SQLSTATE (error.code) and the network errno when present; anything else about the error is ignored.
// STEP 2: 23505 unique_violation → DUPLICATE_ENTRY, retryAfterMs null.
// STEP 3: 23514 check_violation and 23502 not_null_violation → CORRUPT_RECORD, retryAfterMs null (a value broke a schema rule the codec missed).
// STEP 4: 57014 query_canceled (statement timeout) → STORAGE_TIMEOUT, retryAfterMs = the given value.
// STEP 5: 08xxx connection classes, ECONNREFUSED, ECONNRESET, pool acquire timeout → STORAGE_UNAVAILABLE, retryAfterMs = the given value.
// STEP 6: Anything else → STORAGE_UNAVAILABLE, retryAfterMs = the given value.
// STEP 7: message = `${SQLSTATE or errno or 'unknown'} on ${table}` only. Never row data, SQL text, parameters or the connection string.
