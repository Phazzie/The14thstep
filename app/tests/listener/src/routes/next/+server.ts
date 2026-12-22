import { error, json, type RequestHandler } from '@sveltejs/kit';
import { roomFor } from '../../rooms.server';

export const POST: RequestHandler = async ({ cookies, request, url }) => {
	if (request.headers.get('origin') !== url.origin) error(403, 'Same origin required');
	const { room } = roomFor(cookies);
	const body = await request.json().catch(() => null);
	if (
		!body ||
		Object.keys(body).length !== 1 ||
		!Number.isSafeInteger(body.cursor) ||
		body.cursor < 0 ||
		body.cursor > room.snapshot().cursor
	)
		error(400, 'Expected a valid cursor only');
	return json(await room.advance(body.cursor), {
		headers: { 'cache-control': 'private, no-store' }
	});
};
