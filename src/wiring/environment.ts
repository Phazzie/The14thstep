// FILE: src/wiring/environment.ts
// LAYER: 5 - Composition root
// PURPOSE: Turn the process environment into one validated AppEnvironment.
// ALLOWED IMPORTS: src/contracts/boot.ts (AppEnvironment, AppMode), src/contracts/errors.ts (BootErrorCode), src/contracts/result.ts; src/wiring/content/flow-tuning.data.ts (the optional-variable defaults); $env/dynamic/private (the ONLY file that reads env)
// FORBIDDEN IMPORTS: process.env anywhere else; src/domain/*; src/application/*; src/infrastructure/*; src/presentation/*
// INPUTS: the raw environment map from $env/dynamic/private (string | undefined values)
// OUTPUTS: Result<AppEnvironment, BootErrorCode>; AppEnvironment is declared in src/contracts/boot.ts (no new type here); readOriginNotice() / originNotice(raw): string | null, the boot-log warning when a production build has no ORIGIN (added 2026-12-10, AUDIT Gate 4 P11); readAddressNotice() / addressNotice(raw): string | null, the same for ADDRESS_HEADER (added 2026-12-12, AUDIT R7-2)
// STATUS: TRANSLATED

// SIGNATURE: readEnvironment(): Result<AppEnvironment, BootErrorCode>   (reads $env/dynamic/private once)
// SIGNATURE: parseEnvironment(raw: Readonly<Record<string, string | undefined>>): Result<AppEnvironment, BootErrorCode>   (pure; test entry)
// SIGNATURE: readOriginNotice(): string | null   (reads $env/dynamic/private; hooks.server.ts logs it in a production build)
// SIGNATURE: originNotice(raw: Readonly<Record<string, string | undefined>>): string | null   (pure; test entry)

import { env } from '$env/dynamic/private';
import type { AppEnvironment, AppMode } from '../contracts/boot';
import type { BootErrorCode } from '../contracts/errors';
import type { Result } from '../contracts/result';
import { environmentDefaults } from './content/flow-tuning.data';

type RawEnv = Readonly<Record<string, string | undefined>>;
type EnvFailure = { name: string; code: Extract<BootErrorCode, 'ENV_MISSING' | 'ENV_INVALID'> };

const MIN_SECRET_BYTES = 32; // IDENTITY_SIGNING_SECRET, contracts/config.ts CookieIdentityConfig.signingSecret
const MIN_TIMEOUT_MS = 1000; // XAI_TIMEOUT_MS, contracts/config.ts XaiAdapterConfig.timeoutMs
const MIN_STATEMENT_TIMEOUT_MS = 100; // DB_STATEMENT_TIMEOUT_MS, contracts/config.ts PostgresAdapterConfig.statementTimeoutMs
const MIN_MAX_AGE_SECONDS = 60; // IDENTITY_MAX_AGE_SECONDS, contracts/config.ts CookieIdentityConfig.maxAgeSeconds
const COOKIE_NAME = /^[a-z0-9_-]+$/;
const DECIMAL_INTEGER = /^[0-9]+$/;
const DATABASE_URL_PREFIXES = ['postgres://', 'postgresql://'];

export function readEnvironment(): Result<AppEnvironment, BootErrorCode> {
	return parseEnvironment(env);
}

export function parseEnvironment(raw: RawEnv): Result<AppEnvironment, BootErrorCode> {
	const failures: EnvFailure[] = [];
	const failed = (name: string, code: EnvFailure['code']): void => {
		failures.push({ name, code });
	};
// STEP 1: REQUIRED variables; a missing or blank value is ENV_MISSING naming the variable (never its value):
//   - DATABASE_URL -> databaseUrl: postgres:// or postgresql:// connection string
//   - XAI_API_KEY -> xaiApiKey: non-empty secret
//   - XAI_BASE_URL -> xaiBaseUrl: https URL, no trailing slash
//   - XAI_MODEL -> xaiModel: non-empty provider model id
//   - IDENTITY_SIGNING_SECRET -> identitySigningSecret: at least 32 bytes
	const databaseUrl = required(raw, 'DATABASE_URL', failed);
	const xaiApiKey = required(raw, 'XAI_API_KEY', failed);
	const xaiBaseUrl = required(raw, 'XAI_BASE_URL', failed);
	const xaiModel = required(raw, 'XAI_MODEL', failed);
	const identitySigningSecret = required(raw, 'IDENTITY_SIGNING_SECRET', failed);
	if (identitySigningSecret !== '' && new TextEncoder().encode(identitySigningSecret).length < MIN_SECRET_BYTES) failed('IDENTITY_SIGNING_SECRET', 'ENV_INVALID');
// STEP 2: OPTIONAL variables; the default (from flow-tuning.data.ts adapter defaults) applies only when the variable is absent, never when it is malformed:
//   - APP_MODE -> mode: 'production' | 'development'; absent = 'production'. 'test' is refused here (ENV_INVALID): only test-wiring sets mode 'test'.
//   - XAI_TIMEOUT_MS -> xaiTimeoutMs: integer >= 1000
//   - XAI_DEFAULT_RETRY_AFTER_MS -> xaiDefaultRetryAfterMs: integer >= 0
//   - DB_STATEMENT_TIMEOUT_MS -> dbStatementTimeoutMs: integer >= 100
//   - IDENTITY_COOKIE_NAME -> identityCookieName: matches [a-z0-9_-]+
//   - IDENTITY_MAX_AGE_SECONDS -> identityMaxAgeSeconds: integer >= 60
	// A blank optional value counts as absent, the same way a blank required value counts as missing.
	const mode = parseMode(present(raw, 'APP_MODE'), failed);
	const identityCookieName = present(raw, 'IDENTITY_COOKIE_NAME') ?? environmentDefaults.identityCookieName;
	if (!COOKIE_NAME.test(identityCookieName)) failed('IDENTITY_COOKIE_NAME', 'ENV_INVALID');
// STEP 3: Parse each numeric variable as a base-10 integer; anything else (NaN, decimal, negative, out of range) is ENV_INVALID naming the variable.
	const xaiTimeoutMs = integer(raw, 'XAI_TIMEOUT_MS', MIN_TIMEOUT_MS, environmentDefaults.xaiTimeoutMs, failed);
	const xaiDefaultRetryAfterMs = integer(raw, 'XAI_DEFAULT_RETRY_AFTER_MS', 0, environmentDefaults.xaiDefaultRetryAfterMs, failed);
	const dbStatementTimeoutMs = integer(raw, 'DB_STATEMENT_TIMEOUT_MS', MIN_STATEMENT_TIMEOUT_MS, environmentDefaults.dbStatementTimeoutMs, failed);
	const identityMaxAgeSeconds = integer(raw, 'IDENTITY_MAX_AGE_SECONDS', MIN_MAX_AGE_SECONDS, environmentDefaults.identityMaxAgeSeconds, failed);
// STEP 4: Check URL shapes: XAI_BASE_URL must parse as https with no trailing slash; DATABASE_URL must start with postgres:// or postgresql://; failure is ENV_INVALID.
//         XAI_BASE_URL must also have no search ('?'), no hash ('#') and no userinfo ('user:pass@'), even an empty one, because the adapter
//         appends paths to it and a key or query there would leak into every request or break it. (Changed 2026-12-10, AUDIT Gate 4 G6)
	if (xaiBaseUrl !== '' && !isHttpsBase(xaiBaseUrl)) failed('XAI_BASE_URL', 'ENV_INVALID');
	if (databaseUrl !== '' && !DATABASE_URL_PREFIXES.some((prefix) => databaseUrl.startsWith(prefix))) failed('DATABASE_URL', 'ENV_INVALID');
// STEP 5: Collect every failure before returning, so one boot log lists all bad variables at once; never log any value, only names and codes.
	// failures holds names and codes only; no value is ever copied into it.
// STEP 6: Return ok with the frozen AppEnvironment (every field filled), or the first failure code with a message listing every failing variable name.
	const first = failures[0];
	if (first !== undefined) {
		const message = 'environment rejected: ' + failures.map((f) => f.name + ' ' + f.code).join(', ');
		return { ok: false, error: { code: first.code, message, retryAfterMs: null } };
	}
	const value: AppEnvironment = {
		mode, databaseUrl, xaiApiKey, xaiBaseUrl, xaiModel, identitySigningSecret,
		xaiTimeoutMs, xaiDefaultRetryAfterMs, dbStatementTimeoutMs, identityCookieName, identityMaxAgeSeconds
	};
	return { ok: true, value: Object.freeze(value) };
}

/** The value of a variable, or null when it is absent or blank. */
function present(raw: RawEnv, name: string): string | null {
	const value = raw[name];
	return value === undefined || value.trim() === '' ? null : value;
}

function required(raw: RawEnv, name: string, failed: (name: string, code: EnvFailure['code']) => void): string {
	const value = present(raw, name);
	if (value === null) failed(name, 'ENV_MISSING');
	return value ?? '';
}

function parseMode(value: string | null, failed: (name: string, code: EnvFailure['code']) => void): AppMode {
	if (value === null || value === 'production') return 'production';
	if (value === 'development') return 'development';
	failed('APP_MODE', 'ENV_INVALID'); // 'test' included: only test-wiring sets mode 'test'.
	return 'production';
}

function integer(raw: RawEnv, name: string, min: number, fallback: number, failed: (name: string, code: EnvFailure['code']) => void): number {
	const value = present(raw, name);
	if (value === null) return fallback;
	const parsed = DECIMAL_INTEGER.test(value.trim()) ? Number(value.trim()) : Number.NaN;
	if (!Number.isSafeInteger(parsed) || parsed < min) {
		failed(name, 'ENV_INVALID');
		return fallback;
	}
	return parsed;
}

function isHttpsBase(value: string): boolean {
	if (!URL.canParse(value) || value.endsWith('/')) return false;
	const url = new URL(value);
	// The parser drops an empty '?', '#' or 'user@', so the raw text is checked too: '?' and '#' anywhere, '@' in the authority.
	const authority = value.slice(value.indexOf('//') + 2).split('/')[0] ?? '';
	const bare = url.search === '' && url.hash === '' && url.username === '' && url.password === '';
	return url.protocol === 'https:' && bare && !value.includes('?') && !value.includes('#') && !authority.includes('@');
}
// STEP 7: The caller (app-wiring boot) halts startup on failure; nothing here retries, defaults a required value, or reads env a second time.

// STEP 8: ORIGIN (adapter-node's own variable, never part of AppEnvironment): the intent route refuses any POST whose Origin header is not
//         exactly event.url.origin (403), and SvelteKit's CSRF check refuses cross-origin form posts the same way. Behind a reverse proxy or
//         load balancer, adapter-node builds event.url from the socket (http://internal-host:3000) unless ORIGIN is set (for example
//         ORIGIN=https://the-public-host), or PROTOCOL_HEADER and HOST_HEADER both name the proxy's forwarded headers. Without one of
//         those, every intent in production answers 403 and the room never moves. originNotice returns a plain warning naming the
//         variables (never a value) when neither is set, else null; hooks.server.ts logs it at boot of a production build only, so a dev
//         server is never affected. It never halts boot, because a host that serves the app on its own origin needs neither.
//         (Changed 2026-12-10, AUDIT Gate 4 P11)
const ORIGIN_NOTICE = 'ORIGIN is not set (nor PROTOCOL_HEADER with HOST_HEADER). Behind a proxy or load balancer, adapter-node then sees the '
	+ 'internal address as the request origin, so the intent route answers 403 to every intent and SvelteKit refuses form posts. '
	+ 'Set ORIGIN to the public https origin of this app (or set PROTOCOL_HEADER and HOST_HEADER).';

// STEP 9: (Added 2026-12-12, AUDIT R7-2) ADDRESS_HEADER (adapter-node's own variable, never part of AppEnvironment): the request limits
//         count each client address (BLUEPRINT 7.3 #12). Behind a proxy, adapter-node reports the proxy's address for every visitor unless
//         ADDRESS_HEADER (with XFF_DEPTH for X-Forwarded-For) names the forwarded header, so the whole site would share one address limit.
//         addressNotice returns a plain warning naming the variables when ADDRESS_HEADER is unset, else null; hooks.server.ts logs it at
//         boot of a production build only. It never halts boot, because an app served without a proxy needs neither.
const ADDRESS_NOTICE = 'ADDRESS_HEADER is not set. Behind a proxy or load balancer, adapter-node then reports the proxy\'s address for every '
	+ 'visitor, so everyone shares one address limit. Set ADDRESS_HEADER (and XFF_DEPTH for X-Forwarded-For) '
	+ 'to the header your proxy writes, or ignore this when the app is served directly.';

export function readAddressNotice(): string | null {
	return addressNotice(env);
}

export function addressNotice(raw: RawEnv): string | null {
	return present(raw, 'ADDRESS_HEADER') === null ? ADDRESS_NOTICE : null;
}

export function readOriginNotice(): string | null {
	return originNotice(env);
}

export function originNotice(raw: RawEnv): string | null {
	if (present(raw, 'ORIGIN') !== null) return null;
	return present(raw, 'PROTOCOL_HEADER') !== null && present(raw, 'HOST_HEADER') !== null ? null : ORIGIN_NOTICE;
}
// Nothing here retries or caches: readEnvironment reads $env once per call, and app-wiring memoizes its boot.
