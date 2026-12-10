// FILE: src/infrastructure/fakes/fixed-identity.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Resolve credentials to known test viewers without cookies or cryptography.
// IMPLEMENTS: IdentitySeam (src/contracts/seams/identity.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { known: Record<string /* credential */, ViewerId>; nextIssued: IssuedCredential[];
//         renewals?: Record<string /* credential */, string /* re-signed credential, same viewer */>; unavailable?: boolean }.
//         unavailable true makes every call return IDENTITY_UNAVAILABLE (set once at construction; test-controls defines no identity control).
//         A known credential with no renewals entry counts as fresh.
// OUTPUTS: an IdentitySeam object
// STATUS: TRANSLATED
// PARITY: tests/parity/small-seams.parity.test.ts checks both return NO_CREDENTIAL for null and CREDENTIAL_INVALID for an unknown value.

import type { ViewerId } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { IdentityErrorCode } from '../../contracts/errors';
import type { IdentitySeam, IssuedCredential } from '../../contracts/seams/identity';

export interface FixedIdentityOptions {
	known: Readonly<Record<string, ViewerId>>;
	nextIssued: readonly IssuedCredential[];
	renewals?: Readonly<Record<string, string>>;
	unavailable?: boolean;
}

function fail<T>(code: IdentityErrorCode, message: string): Result<T, IdentityErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs: null } };
}

export class FixedIdentity implements IdentitySeam {
	// Maps, not plain objects, so a credential such as '__proto__' or 'toString' never matches an inherited key.
	private readonly known: Map<string, ViewerId>;
	private readonly nextIssued: IssuedCredential[];
	private readonly renewals: Map<string, string>;
	private readonly unavailable: boolean;

	constructor(options: FixedIdentityOptions) {
		this.known = new Map(Object.entries(options.known));
		this.nextIssued = options.nextIssued.map((issued) => ({ viewerId: issued.viewerId, credential: issued.credential }));
		this.renewals = new Map(Object.entries(options.renewals ?? {}));
		this.unavailable = options.unavailable === true;
	}

// SIGNATURE: resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>>
	async resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>> {
// STEP 1: If unavailable, return IDENTITY_UNAVAILABLE.
		if (this.unavailable) {
			return fail('IDENTITY_UNAVAILABLE', 'fake identity built unavailable');
		}
// STEP 2: null or '' = NO_CREDENTIAL.
		if (credential === null || credential === '') {
			return fail('NO_CREDENTIAL', 'no credential');
		}
// STEP 3: Exact lookup in known; absent = CREDENTIAL_INVALID (same code the real adapter gives a tampered or expired cookie).
		const viewerId = this.known.get(credential);
		if (viewerId === undefined) {
			return fail('CREDENTIAL_INVALID', 'unknown credential');
		}
// STEP 4: Return ok(viewerId).
		return { ok: true, value: viewerId };
	}

// SIGNATURE: issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>>
	async issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>> {
// STEP 1: If unavailable or nextIssued is empty, return IDENTITY_UNAVAILABLE.
		if (this.unavailable) {
			return fail('IDENTITY_UNAVAILABLE', 'fake identity built unavailable');
		}
		const issued = this.nextIssued[0];
		if (issued === undefined) {
			return fail('IDENTITY_UNAVAILABLE', 'no credential left to issue');
		}
// STEP 2: Shift the next IssuedCredential, add it to known so a later resolveViewer accepts it, and return ok(copy).
		this.nextIssued.shift();
		this.known.set(issued.credential, issued.viewerId);
		return { ok: true, value: { viewerId: issued.viewerId, credential: issued.credential } };
	}

// SIGNATURE: renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>>
	async renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>> {
// STEP 1: If unavailable, return IDENTITY_UNAVAILABLE.
		if (this.unavailable) {
			return fail('IDENTITY_UNAVAILABLE', 'fake identity built unavailable');
		}
// STEP 2: '' = NO_CREDENTIAL. A credential absent from known = CREDENTIAL_INVALID. Never mints a new viewer.
		if (credential === '') {
			return fail('NO_CREDENTIAL', 'no credential');
		}
		const viewerId = this.known.get(credential);
		if (viewerId === undefined) {
			return fail('CREDENTIAL_INVALID', 'unknown credential');
		}
// STEP 3: No renewals entry for it = ok(null) (still fresh).
		const renewed = this.renewals.get(credential);
		if (renewed === undefined) {
			return { ok: true, value: null };
		}
// STEP 4: Otherwise add renewals[credential] to known under the SAME viewerId, remove that renewals entry (one renewal per credential),
//         and return ok { viewerId: known[credential], credential: renewals[credential] }.
		this.known.set(renewed, viewerId);
		this.renewals.delete(credential);
		return { ok: true, value: { viewerId, credential: renewed } };
	}
}
