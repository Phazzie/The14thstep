import { describe, expect, it, vi } from 'vitest';
import { err, ok, SeamErrorCodes } from '$lib/core/seam';
import { createAuthAdapter } from '$lib/server/seams/auth/adapter';
import { probeGuestSession } from './probe';

describe('local guest session probe', () => {
	it('uses the real adapter offline and emits only the guest check results', async () => {
		const fetch = vi
			.spyOn(globalThis, 'fetch')
			.mockRejectedValue(new Error('Unexpected network call'));
		try {
			const result = await probeGuestSession();
			expect(fetch).not.toHaveBeenCalled();
			expect(result).toStrictEqual({
				probedAt: new Date(result.probedAt).toISOString(),
				environment: 'local',
				probe: 'auth-session',
				scope: 'signed-guest-only',
				status: 'PASS',
				missingCookie: 'UNAUTHORIZED',
				sameGuest: true,
				clerkTested: false
			});
		} finally {
			fetch.mockRestore();
		}
	});

	it('does not report a passing check when credentials are unavailable', async () => {
		const auth = createAuthAdapter({ env: {} });
		await expect(probeGuestSession(auth)).rejects.toThrow('Guest sign-in failed');
	});

	it('distinguishes missing credentials from an authentication service failure', async () => {
		const auth = createAuthAdapter({ env: {} });
		vi.spyOn(auth, 'getSession').mockResolvedValue(
			err(SeamErrorCodes.UPSTREAM_UNAVAILABLE, 'offline')
		);
		await expect(probeGuestSession(auth)).rejects.toThrow('Expected an unauthorized session');
	});

	it('fails if the returned identity differs from the guest who signed in', async () => {
		const auth = createAuthAdapter({ env: { APP_SESSION_SECRET: 'probe-test-only' } });
		vi.spyOn(auth, 'getSession')
			.mockResolvedValueOnce(err(SeamErrorCodes.UNAUTHORIZED, 'No session'))
			.mockResolvedValueOnce(
				ok({
					userId: 'somebody-else',
					email: 'guest@local.invalid',
					expiresAt: '2026-12-31T00:00:00.000Z'
				})
			);
		await expect(probeGuestSession(auth)).rejects.toThrow('Guest identity mismatch');
	});
});
