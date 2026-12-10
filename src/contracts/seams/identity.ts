// FILE: src/contracts/seams/identity.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare how a request's credential becomes a viewer id, which is the single owner check in v1.
// ALLOWED IMPORTS: ../ids.ts, ../result.ts, ../errors.ts
// FORBIDDEN IMPORTS: every package (no Clerk, Supabase Auth or cookie libraries); every non-contract layer
// INPUTS: none (interface definitions only)
// OUTPUTS: IdentitySeam, IssuedCredential
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// IMPLEMENTATIONS: src/infrastructure/fakes/fixed-identity.ts, src/infrastructure/real/signed-cookie-identity.ts
// OPEN DECISION: auth beyond this owner check (accounts, sign-in) is undecided. This seam is the socket a later provider plugs into.

import type { ViewerId } from '../ids';
import type { Result } from '../result';
import type { IdentityErrorCode } from '../errors';

export interface IssuedCredential {
	viewerId: ViewerId;
	credential: string; // Opaque value the presentation stores in an httpOnly cookie. Never shown, never in a URL.
}

export interface IdentitySeam {
	/** null credential = NO_CREDENTIAL. A tampered or expired credential = CREDENTIAL_INVALID. */
	resolveViewer(credential: string | null): Promise<Result<ViewerId, IdentityErrorCode>>;
	/** Mint a new anonymous viewer. Called only when resolveViewer returned NO_CREDENTIAL or CREDENTIAL_INVALID. */
	issueCredential(): Promise<Result<IssuedCredential, IdentityErrorCode>>;
	/** Re-sign a valid credential for the SAME viewer when less than half its lifetime remains, so an active person never loses their meeting at expiry. null = still fresh, keep the current cookie. Invalid or missing input = CREDENTIAL_INVALID / NO_CREDENTIAL (never mints a new viewer). */
	renewCredential(credential: string): Promise<Result<IssuedCredential | null, IdentityErrorCode>>;
}
