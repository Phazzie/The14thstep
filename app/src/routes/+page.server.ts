import { createMeeting } from '$lib/core/meeting';
import { SeamErrorCodes } from '$lib/core/seam';
import {
	clearAllAuthCookies,
	readClerkSessionCookie,
	readSessionKindCookie,
	setSessionKindCookie,
	setSupabaseSessionCookies
} from '$lib/server/auth/public-auth';
import { fail, redirect, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

function asTrimmedString(value: FormDataEntryValue | null): string {
	return typeof value === 'string' ? value.trim() : '';
}

function statusFromSeamCode(code: string): number {
	if (code === SeamErrorCodes.INPUT_INVALID) return 400;
	if (code === SeamErrorCodes.UNAUTHORIZED) return 401;
	if (code === SeamErrorCodes.NOT_FOUND) return 404;
	if (code === SeamErrorCodes.RATE_LIMITED) return 429;
	if (code === SeamErrorCodes.UPSTREAM_UNAVAILABLE) return 503;
	return 500;
}

function meetingStartFailureMessage(status: number): string {
	if (status === 400) return 'Name, clean time, mood, and mind are required.';
	if (status === 401) return 'Your session is no longer valid. Sign in again or continue as guest.';
	if (status === 404) return 'We could not find that account. Sign in again or continue as guest.';
	if (status === 429) return 'Too many requests right now. Please try again in a minute.';
	if (status === 503) return 'Meeting services are temporarily unavailable. Please retry shortly.';
	return 'Unable to start the meeting right now.';
}

function noticeFromQuery(url: URL): {
	authNotice: string | null;
	authNoticeKind: 'success' | 'error' | null;
} {
	const code = url.searchParams.get('auth');
	if (code === 'signed-in') {
		return { authNotice: 'You are signed in.', authNoticeKind: 'success' };
	}
	if (code === 'signed-out') {
		return { authNotice: 'You are signed out.', authNoticeKind: 'success' };
	}
	if (code === 'auth-failed') {
		return { authNotice: "We couldn't complete sign-in. Try again.", authNoticeKind: 'error' };
	}
	return { authNotice: null, authNoticeKind: null };
}

type JoinIdentity = { ok: true; userId: string } | { ok: false; status: number; message: string };

async function startGuest(locals: App.Locals, cookies: Cookies): Promise<JoinIdentity> {
	if (!locals.seams.auth?.signInGuest) {
		return {
			ok: false,
			status: 400,
			message: 'Continue as guest or sign in before starting a meeting.'
		};
	}
	const session = await locals.seams.auth.signInGuest();
	if (!session.ok) {
		return {
			ok: false,
			status: statusFromSeamCode(session.error.code),
			message: "Couldn't start a guest session right now. Try again."
		};
	}

	const { userId, accessToken, refreshToken } = session.value;
	const profile = await locals.seams.database.ensureUserProfile({
		id: userId,
		displayName: 'Guest',
		cleanTime: null,
		isAnonymous: true
	});
	if (!profile.ok) {
		const status = statusFromSeamCode(profile.error.code);
		const message =
			status >= 500
				? "Couldn't finish account setup right now. Try again."
				: 'Unable to sign in right now.';
		return { ok: false, status, message };
	}

	// Publish the session only once both identity and profile are ready.
	setSupabaseSessionCookies(cookies, { access_token: accessToken, refresh_token: refreshToken });
	setSessionKindCookie(cookies, 'guest');
	locals.userId = userId;
	return { ok: true, userId };
}

async function resolveJoinIdentity(locals: App.Locals, cookies: Cookies): Promise<JoinIdentity> {
	const { userId } = locals;
	if (!userId) return startGuest(locals, cookies);

	const database = locals.seams.database;
	const profile = await database.getUserById(userId);
	if (profile.ok) return { ok: true, userId };

	const message = 'Unable to start the meeting right now.';
	if (profile.error.code !== SeamErrorCodes.NOT_FOUND) {
		return { ok: false, status: statusFromSeamCode(profile.error.code), message };
	}

	const isAnonymous = readSessionKindCookie(cookies) === 'guest';
	const created = await database.ensureUserProfile({
		id: userId,
		displayName: isAnonymous ? 'Guest' : 'Member',
		cleanTime: null,
		isAnonymous
	});
	if (!created.ok) return { ok: false, status: statusFromSeamCode(created.error.code), message };
	return { ok: true, userId };
}

export const load: PageServerLoad = async ({ locals, cookies, url }) => {
	const { authNotice, authNoticeKind } = noticeFromQuery(url);
	const sessionKindCookie = readSessionKindCookie(cookies);
	const sessionKind = locals.userId
		? sessionKindCookie === 'guest'
			? 'guest'
			: 'member'
		: sessionKindCookie;

	return {
		userId: locals.userId,
		sessionKind,
		authNotice,
		authNoticeKind,
		clerkPublishableKey: process.env.PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? '',
		clerkPublishableKeyConfigured: Boolean(process.env.PUBLIC_CLERK_PUBLISHABLE_KEY?.trim())
	};
};

export const actions: Actions = {
	continueGuest: async ({ cookies, locals }) => {
		// A repeated form submission must not replace a verified guest or member identity.
		if (locals.userId) throw redirect(303, '/');
		const identity = await startGuest(locals, cookies);
		if (!identity.ok) return fail(identity.status, { authMessage: identity.message });
		throw redirect(303, '/');
	},

	signOut: async ({ cookies, locals }) => {
		const memberToken = readClerkSessionCookie(cookies);
		const guestToken = cookies.get('sb-access-token')?.trim() ?? '';
		const sessionToken = memberToken || guestToken;
		if (sessionToken) {
			await locals.seams.auth.signOut(sessionToken);
		}

		clearAllAuthCookies(cookies);
		throw redirect(303, '/?auth=signed-out');
	},

	join: async ({ request, locals, cookies }) => {
		const formData = await request.formData();

		const userName = asTrimmedString(formData.get('userName'));
		const cleanTime = asTrimmedString(formData.get('cleanTime'));
		const mood = asTrimmedString(formData.get('mood'));
		const mind = asTrimmedString(formData.get('mind'));
		const submittedUserId = asTrimmedString(formData.get('userId'));
		const listeningOnly = formData.get('listeningOnly') === 'on';

		const values = {
			userName,
			cleanTime,
			mood,
			mind,
			userId: submittedUserId,
			listeningOnly
		};

		if (!userName || !cleanTime || !mind || !mood) {
			return fail(400, { message: 'Name, clean time, mood, and mind are required.', values });
		}

		const identity = await resolveJoinIdentity(locals, cookies);
		if (!identity.ok) return fail(identity.status, { message: identity.message, values });

		const result = await createMeeting(
			{
				database: locals.seams.database,
				grokAi: locals.seams.grokAi
			},
			{
				userId: identity.userId,
				topic: mind,
				userMood: mood,
				userMind: mind,
				userDisplayName: userName,
				userCleanTime: cleanTime,
				listeningOnly
			}
		);

		if (!result.ok) {
			const status = statusFromSeamCode(result.error.code);
			console.warn(
				`[meeting.join] createMeeting failed code=${result.error.code} status=${status} message=${result.error.message}`
			);
			const message = meetingStartFailureMessage(status);
			return fail(status, { message, values });
		}

		throw redirect(303, `/meeting/${result.value.id}`);
	}
};
