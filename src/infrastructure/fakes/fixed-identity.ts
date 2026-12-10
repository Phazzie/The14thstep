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
// STATUS: AUDITED
// PARITY: tests/parity/small-seams.parity.test.ts checks both return NO_CREDENTIAL for null and CREDENTIAL_INVALID for an unknown value.

// SIGNATURE: resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>>
// STEP 1: If unavailable, return IDENTITY_UNAVAILABLE.
// STEP 2: null or '' = NO_CREDENTIAL.
// STEP 3: Exact lookup in known; absent = CREDENTIAL_INVALID (same code the real adapter gives a tampered or expired cookie).
// STEP 4: Return ok(viewerId).

// SIGNATURE: issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>>
// STEP 1: If unavailable or nextIssued is empty, return IDENTITY_UNAVAILABLE.
// STEP 2: Shift the next IssuedCredential, add it to known so a later resolveViewer accepts it, and return ok(copy).

// SIGNATURE: renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>>
// STEP 1: If unavailable, return IDENTITY_UNAVAILABLE.
// STEP 2: '' = NO_CREDENTIAL. A credential absent from known = CREDENTIAL_INVALID. Never mints a new viewer.
// STEP 3: No renewals entry for it = ok(null) (still fresh).
// STEP 4: Otherwise add renewals[credential] to known under the SAME viewerId, remove that renewals entry (one renewal per credential),
//         and return ok { viewerId: known[credential], credential: renewals[credential] }.
