// From app, run `npm run probe:auth`. Only the signed guest path runs locally.
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { SeamErrorCodes } from '$lib/core/seam';
import { createAuthAdapter } from '$lib/server/seams/auth/adapter';
import { type AuthPort, validateAuthSession, validateAuthSignInPayload } from './contract';

// Supplying an isolated environment prevents use of deployed Clerk or signing keys.
function localGuestAdapter() {
	return createAuthAdapter({ env: { APP_SESSION_SECRET: randomBytes(32).toString('hex') } });
}

export async function probeGuestSession(
	auth: Pick<AuthPort, 'getSession' | 'signInGuest'> = localGuestAdapter()
) {
	const empty = await auth.getSession(null);
	if (empty.ok || empty.error.code !== SeamErrorCodes.UNAUTHORIZED) {
		throw new Error('Expected an unauthorized session without cookies');
	}

	const guest = await auth.signInGuest();
	if (
		!guest.ok ||
		!validateAuthSignInPayload(guest.value) ||
		guest.value.userMetadata.sessionKind !== 'guest'
	) {
		throw new Error('Guest sign-in failed');
	}
	const cookies = `app-session-kind=guest; sb-access-token=${encodeURIComponent(guest.value.accessToken)}`;
	const session = await auth.getSession(cookies);
	if (!session.ok || !validateAuthSession(session.value)) throw new Error('Guest session failed');
	if (session.value.userId !== guest.value.userId) throw new Error('Guest identity mismatch');

	// Persist the checks only. Neither the adapter payload nor cookies belong in a fixture.
	return {
		probedAt: new Date().toISOString(),
		environment: 'local',
		probe: 'auth-session',
		scope: 'signed-guest-only',
		status: 'PASS',
		missingCookie: empty.error.code,
		sameGuest: true,
		clerkTested: false
	};
}

if (import.meta.main) {
	const result = await probeGuestSession();
	await writeFile(
		new URL('./fixtures/probe.sample.json', import.meta.url),
		JSON.stringify(result, null, 2) + '\n'
	);
	console.log('[auth-session] PASS local signed guest only. Clerk was not tested.');
}
