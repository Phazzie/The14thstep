// FILE: src/wiring/environment.ts
// LAYER: 5 - Composition root
// PURPOSE: Turn the process environment into one validated AppEnvironment.
// ALLOWED IMPORTS: src/contracts/boot.ts (AppEnvironment, AppMode), src/contracts/errors.ts (BootErrorCode), src/contracts/result.ts; src/wiring/content/flow-tuning.data.ts (the optional-variable defaults); $env/dynamic/private (the ONLY file that reads env)
// FORBIDDEN IMPORTS: process.env anywhere else; src/domain/*; src/application/*; src/infrastructure/*; src/presentation/*
// INPUTS: the raw environment map from $env/dynamic/private (string | undefined values)
// OUTPUTS: Result<AppEnvironment, BootErrorCode>; AppEnvironment is declared in src/contracts/boot.ts (no new type here)
// STATUS: AUDITED

// STEP 1: REQUIRED variables; a missing or blank value is ENV_MISSING naming the variable (never its value):
//   - DATABASE_URL -> databaseUrl: postgres:// or postgresql:// connection string
//   - XAI_API_KEY -> xaiApiKey: non-empty secret
//   - XAI_BASE_URL -> xaiBaseUrl: https URL, no trailing slash
//   - XAI_MODEL -> xaiModel: non-empty provider model id
//   - IDENTITY_SIGNING_SECRET -> identitySigningSecret: at least 32 bytes
// STEP 2: OPTIONAL variables; the default (from flow-tuning.data.ts adapter defaults) applies only when the variable is absent, never when it is malformed:
//   - APP_MODE -> mode: 'production' | 'development'; absent = 'production'. 'test' is refused here (ENV_INVALID): only test-wiring sets mode 'test'.
//   - XAI_TIMEOUT_MS -> xaiTimeoutMs: integer >= 1000
//   - XAI_DEFAULT_RETRY_AFTER_MS -> xaiDefaultRetryAfterMs: integer >= 0
//   - DB_STATEMENT_TIMEOUT_MS -> dbStatementTimeoutMs: integer >= 100
//   - IDENTITY_COOKIE_NAME -> identityCookieName: matches [a-z0-9_-]+
//   - IDENTITY_MAX_AGE_SECONDS -> identityMaxAgeSeconds: integer >= 60
// STEP 3: Parse each numeric variable as a base-10 integer; anything else (NaN, decimal, negative, out of range) is ENV_INVALID naming the variable.
// STEP 4: Check URL shapes: XAI_BASE_URL must parse as https with no trailing slash; DATABASE_URL must start with postgres:// or postgresql://; failure is ENV_INVALID.
// STEP 5: Collect every failure before returning, so one boot log lists all bad variables at once; never log any value, only names and codes.
// STEP 6: Return ok with the frozen AppEnvironment (every field filled), or the first failure code with a message listing every failing variable name.
// STEP 7: The caller (app-wiring boot) halts startup on failure; nothing here retries, defaults a required value, or reads env a second time.
