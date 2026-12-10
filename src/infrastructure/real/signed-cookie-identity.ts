// FILE: src/infrastructure/real/signed-cookie-identity.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Turn an HMAC-signed cookie value into a viewer id, which is the v1 owner check.
// IMPLEMENTS: IdentitySeam (src/contracts/seams/identity.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./uuid-shape.ts, `node:crypto` (createHmac, timingSafeEqual, randomUUID)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, cookie or auth packages
// INPUTS: constructor (config: CookieIdentityConfig, clock: ClockSeam) — signingSecret (secret, >= 32 bytes, never logged), maxAgeSeconds.
//         cookieName and secureCookies reach hooks.server.ts through AppServices.cookie; this file does not read or write the cookie itself.
// OUTPUTS: an IdentitySeam object
// STATUS: TRANSLATED
// CREDENTIAL FORMAT: `${viewerId}.${issuedAtMs}.${base64url(HMAC-SHA256(signingSecret, `${viewerId}.${issuedAtMs}`))}`. Opaque to everyone else.
// PARITY: tests/parity/small-seams.parity.test.ts (null → NO_CREDENTIAL, tampered → CREDENTIAL_INVALID, expired → CREDENTIAL_INVALID,
//         issued → resolves, fresh → renew returns null, past half its lifetime → renew re-signs the same viewerId).

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { EpochMs, ViewerId } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { IdentityErrorCode } from '../../contracts/errors';
import type { CookieIdentityConfig } from '../../contracts/config';
import type { ClockSeam } from '../../contracts/seams/clock';
import type { IdentitySeam, IssuedCredential } from '../../contracts/seams/identity';
import { isLowercaseUuidV4 } from './uuid-shape';

const SEPARATOR = '.';
const PART_COUNT = 3;
const MS_PER_SECOND = 1000;
const HALF = 2;
const MIN_SECRET_BYTES = 32;
const POSITIVE_DIGITS = /^[1-9][0-9]*$/; // issuedAtMs as written by sign(): no sign, no leading zero, no exponent.

interface Verified {
	viewerId: ViewerId;
	issuedAtMs: EpochMs;
}

function fail<T>(code: IdentityErrorCode, message: string): Result<T, IdentityErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs: null } };
}

export class SignedCookieIdentity implements IdentitySeam {
	private readonly secret: string;
	private readonly maxAgeMs: number;
	private readonly clock: ClockSeam;

	constructor(config: CookieIdentityConfig, clock: ClockSeam) {
		this.secret = config.signingSecret;
		this.maxAgeMs = config.maxAgeSeconds * MS_PER_SECOND;
		this.clock = clock;
	}

	/** base64url HMAC-SHA256 of `${viewerId}.${issuedAtMs}`, or null when the key is too weak to trust or hashing fails. */
	private mac(payload: string): string | null {
		// Border guard: boot already demands >= 32 bytes; a weaker key never signs or verifies anything.
		if (Buffer.byteLength(this.secret, 'utf8') < MIN_SECRET_BYTES) {
			return null;
		}
		try {
			return createHmac('sha256', this.secret).update(payload, 'utf8').digest('base64url');
		} catch {
			return null;
		}
	}

	/** CREDENTIAL FORMAT. */
	private sign(viewerId: ViewerId, issuedAtMs: EpochMs): Result<IssuedCredential, IdentityErrorCode> {
		const payload = `${viewerId}${SEPARATOR}${issuedAtMs}`;
		const signature = this.mac(payload);
		if (signature === null) {
			return fail('IDENTITY_UNAVAILABLE', 'credential could not be signed');
		}
		return { ok: true, value: { viewerId, credential: `${payload}${SEPARATOR}${signature}` } };
	}

	private readNow(): Result<EpochMs, IdentityErrorCode> {
		const now = this.clock.now();
		return now.ok ? now : fail('IDENTITY_UNAVAILABLE', 'clock unavailable');
	}

// SIGNATURE: verify(credential: string, now: EpochMs): Result<{ viewerId: ViewerId; issuedAtMs: EpochMs }, IdentityErrorCode>   (private)
	private verify(credential: string, now: EpochMs): Result<Verified, IdentityErrorCode> {
// STEP 1: Split into exactly three parts; anything else → CREDENTIAL_INVALID. An unsigned value is never trusted.
		const parts = credential.split(SEPARATOR);
		if (parts.length !== PART_COUNT) {
			return fail('CREDENTIAL_INVALID', 'credential does not have three parts');
		}
		const [viewerId, issuedText, signature] = parts as [string, string, string];
// STEP 2: viewerId must pass isLowercaseUuidV4; issuedAtMs must be an integer > 0; else CREDENTIAL_INVALID.
		const issuedAtMs = POSITIVE_DIGITS.test(issuedText) ? Number(issuedText) : Number.NaN;
		if (!isLowercaseUuidV4(viewerId) || !Number.isSafeInteger(issuedAtMs) || issuedAtMs <= 0) {
			return fail('CREDENTIAL_INVALID', 'credential fields are malformed');
		}
// STEP 3: Recompute the HMAC; compare with timingSafeEqual on equal-length buffers (length mismatch → CREDENTIAL_INVALID without comparing).
		const expected = this.mac(`${viewerId}${SEPARATOR}${issuedText}`);
		if (expected === null) {
			return fail('IDENTITY_UNAVAILABLE', 'credential could not be verified');
		}
		const given = Buffer.from(signature, 'utf8');
		const wanted = Buffer.from(expected, 'utf8');
		if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
			return fail('CREDENTIAL_INVALID', 'credential signature does not match');
		}
// STEP 4: If now - issuedAtMs > maxAgeSeconds × 1000 → CREDENTIAL_INVALID (expired). Otherwise return ok { viewerId, issuedAtMs }.
		if (now - issuedAtMs > this.maxAgeMs) {
			return fail('CREDENTIAL_INVALID', 'credential expired');
		}
		return { ok: true, value: { viewerId, issuedAtMs } };
	}

// SIGNATURE: resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>>
	async resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>> {
// STEP 1: null or '' → NO_CREDENTIAL.
		if (credential === null || credential === '') {
			return fail('NO_CREDENTIAL', 'no credential');
		}
// STEP 2: Read clock.now(); CLOCK_UNAVAILABLE → IDENTITY_UNAVAILABLE.
		const now = this.readNow();
		if (!now.ok) {
			return now;
		}
// STEP 3: verify(credential, now); pass its error through.
		const verified = this.verify(credential, now.value);
		if (!verified.ok) {
			return verified;
		}
// STEP 4: Return ok(viewerId). Never log the credential or the secret.
		return { ok: true, value: verified.value.viewerId };
	}

// SIGNATURE: renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>>
	async renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>> {
// STEP 1: '' → NO_CREDENTIAL.
		if (credential === '') {
			return fail('NO_CREDENTIAL', 'no credential');
		}
// STEP 2: Read clock.now(); CLOCK_UNAVAILABLE → IDENTITY_UNAVAILABLE.
		const now = this.readNow();
		if (!now.ok) {
			return now;
		}
// STEP 3: verify(credential, now); pass its error through. A bad or expired credential never mints a new viewer.
		const verified = this.verify(credential, now.value);
		if (!verified.ok) {
			return verified;
		}
// STEP 4: If now - issuedAtMs < maxAgeSeconds × 1000 / 2 (more than half the lifetime remains), return ok(null): keep the current cookie.
		if (now.value - verified.value.issuedAtMs < this.maxAgeMs / HALF) {
			return { ok: true, value: null };
		}
// STEP 5: Otherwise sign the SAME viewerId with issuedAtMs = now, as in CREDENTIAL FORMAT, and return ok { viewerId, credential }.
//         The hook re-sets the cookie with the attributes issueCredential STEP 3 names. Never log either credential.
		return this.sign(verified.value.viewerId, now.value);
	}

// SIGNATURE: issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>>
	async issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>> {
// STEP 1: randomUUID() lowercased for the new viewerId, checked with isLowercaseUuidV4; any error → IDENTITY_UNAVAILABLE.
		let viewerId: ViewerId;
		try {
			viewerId = randomUUID().toLowerCase();
		} catch {
			return fail('IDENTITY_UNAVAILABLE', 'randomUUID failed');
		}
		if (!isLowercaseUuidV4(viewerId)) {
			return fail('IDENTITY_UNAVAILABLE', 'randomUUID returned a value that is not a UUID v4');
		}
// STEP 2: clock.now() for issuedAtMs; error → IDENTITY_UNAVAILABLE.
		const now = this.readNow();
		if (!now.ok) {
			return now;
		}
// STEP 3: Sign as in CREDENTIAL FORMAT. Return ok { viewerId, credential }. The hook sets it httpOnly, SameSite=Lax, Max-Age = maxAgeSeconds,
//         and Secure when AppServices.cookie.secureCookies is true.
		return this.sign(viewerId, now.value);
	}
}
