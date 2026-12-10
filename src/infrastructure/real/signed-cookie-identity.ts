// FILE: src/infrastructure/real/signed-cookie-identity.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Turn an HMAC-signed cookie value into a viewer id, which is the v1 owner check.
// IMPLEMENTS: IdentitySeam (src/contracts/seams/identity.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./uuid-shape.ts, `node:crypto` (createHmac, timingSafeEqual, randomUUID)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, cookie or auth packages
// INPUTS: constructor (config: CookieIdentityConfig, clock: ClockSeam) — signingSecret (secret, >= 32 bytes, never logged), maxAgeSeconds.
//         cookieName and secureCookies reach hooks.server.ts through AppServices.cookie; this file does not read or write the cookie itself.
// OUTPUTS: an IdentitySeam object
// STATUS: AUDITED
// CREDENTIAL FORMAT: `${viewerId}.${issuedAtMs}.${base64url(HMAC-SHA256(signingSecret, `${viewerId}.${issuedAtMs}`))}`. Opaque to everyone else.
// PARITY: tests/parity/small-seams.parity.test.ts (null → NO_CREDENTIAL, tampered → CREDENTIAL_INVALID, expired → CREDENTIAL_INVALID,
//         issued → resolves, fresh → renew returns null, past half its lifetime → renew re-signs the same viewerId).

// SIGNATURE: verify(credential: string, now: EpochMs): Result<{ viewerId: ViewerId; issuedAtMs: EpochMs }, IdentityErrorCode>   (private)
// STEP 1: Split into exactly three parts; anything else → CREDENTIAL_INVALID. An unsigned value is never trusted.
// STEP 2: viewerId must pass isLowercaseUuidV4; issuedAtMs must be an integer > 0; else CREDENTIAL_INVALID.
// STEP 3: Recompute the HMAC; compare with timingSafeEqual on equal-length buffers (length mismatch → CREDENTIAL_INVALID without comparing).
// STEP 4: If now - issuedAtMs > maxAgeSeconds × 1000 → CREDENTIAL_INVALID (expired). Otherwise return ok { viewerId, issuedAtMs }.

// SIGNATURE: resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>>
// STEP 1: null or '' → NO_CREDENTIAL.
// STEP 2: Read clock.now(); CLOCK_UNAVAILABLE → IDENTITY_UNAVAILABLE.
// STEP 3: verify(credential, now); pass its error through.
// STEP 4: Return ok(viewerId). Never log the credential or the secret.

// SIGNATURE: renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>>
// STEP 1: '' → NO_CREDENTIAL.
// STEP 2: Read clock.now(); CLOCK_UNAVAILABLE → IDENTITY_UNAVAILABLE.
// STEP 3: verify(credential, now); pass its error through. A bad or expired credential never mints a new viewer.
// STEP 4: If now - issuedAtMs < maxAgeSeconds × 1000 / 2 (more than half the lifetime remains), return ok(null): keep the current cookie.
// STEP 5: Otherwise sign the SAME viewerId with issuedAtMs = now, as in CREDENTIAL FORMAT, and return ok { viewerId, credential }.
//         The hook re-sets the cookie with the attributes issueCredential STEP 3 names. Never log either credential.

// SIGNATURE: issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>>
// STEP 1: randomUUID() lowercased for the new viewerId, checked with isLowercaseUuidV4; any error → IDENTITY_UNAVAILABLE.
// STEP 2: clock.now() for issuedAtMs; error → IDENTITY_UNAVAILABLE.
// STEP 3: Sign as in CREDENTIAL FORMAT. Return ok { viewerId, credential }. The hook sets it httpOnly, SameSite=Lax, Max-Age = maxAgeSeconds,
//         and Secure when AppServices.cookie.secureCookies is true.
