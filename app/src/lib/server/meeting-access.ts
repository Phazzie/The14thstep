import { error, json, type RequestEvent } from '@sveltejs/kit';
import { SeamErrorCodes, err, type SeamError, type SeamResult } from '$lib/core/seam';
import type { AuthPort } from '$lib/seams/auth/contract';
import type { DatabasePort } from '$lib/seams/database/contract';
import { validateUuid } from '$lib/seams/uuid/contract';

export interface MeetingAccessSeams {
	auth: AuthPort;
	database: DatabasePort;
	[key: string]: unknown;
}

const MEETING_ROUTE_PATTERN = /^\/meeting\/([^/?#]+)/i;

export function isMeetingRoute(pathname: string): boolean {
	return MEETING_ROUTE_PATTERN.test(pathname);
}

export function extractMeetingId(pathname: string): string | null {
	const match = MEETING_ROUTE_PATTERN.exec(pathname);
	return match ? match[1] : null;
}

export function isApiRequest(event: RequestEvent, pathname: string): boolean {
	const accept = event.request.headers.get('accept') ?? '';
	const contentType = event.request.headers.get('content-type') ?? '';
	if (accept.includes('application/json') || contentType.includes('application/json')) {
		return true;
	}
	return /^\/meeting\/[^/?#]+\/(share|user-share|crisis|close|expand)(\/|$)/i.test(pathname);
}

function dispatchNotFound(isApi: boolean): Response {
	if (isApi) {
		return json(err(SeamErrorCodes.NOT_FOUND, 'Meeting not found'), { status: 404 });
	}
	throw error(404, 'Meeting not found');
}

function accessFailureStatus(code: SeamError['code']): number {
	if (code === SeamErrorCodes.UPSTREAM_UNAVAILABLE) return 503;
	if (code === SeamErrorCodes.CONTRACT_VIOLATION) return 502;
	return 500;
}

function dispatchAccessError(isApi: boolean, { code, message }: SeamError): Response {
	const status = accessFailureStatus(code);
	if (isApi) return json(err(code, message), { status });
	throw error(status, message);
}

export async function resolveMeetingAccess(
	event: RequestEvent,
	seams: MeetingAccessSeams,
	existingAuthResult?: SeamResult<{ userId: string }>
): Promise<Response | null> {
	const pathname =
		event.url?.pathname ?? (event.request ? new URL(event.request.url).pathname : '');
	const meetingId = extractMeetingId(pathname);
	if (!meetingId) {
		event.locals.meetingContext = null;
		return null;
	}

	const isApi = isApiRequest(event, pathname);

	// 1. Validate UUID format before any database I/O
	if (!validateUuid(meetingId)) {
		return dispatchNotFound(isApi);
	}

	// 2. Authenticate
	const authResult =
		existingAuthResult ?? (await seams.auth.getSession(event.request.headers.get('cookie')));

	if (!authResult.ok) {
		if (authResult.error.code === SeamErrorCodes.UNAUTHORIZED) return dispatchNotFound(isApi);
		return dispatchAccessError(isApi, authResult.error);
	}

	const userId = authResult.value.userId;
	if (!userId) {
		return dispatchNotFound(isApi);
	}

	// 3. Centralized owner-filtered meeting query
	const meetingResult = await seams.database.getOwnedMeeting({ meetingId, userId });
	if (!meetingResult.ok) {
		if (meetingResult.error.code === SeamErrorCodes.NOT_FOUND) return dispatchNotFound(isApi);
		return dispatchAccessError(isApi, meetingResult.error);
	}

	event.locals.meetingContext = meetingResult.value;
	return null;
}
