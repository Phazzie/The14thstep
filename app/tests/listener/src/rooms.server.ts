import { randomUUID } from 'node:crypto';
import { error, type Cookies } from '@sveltejs/kit';
import { selectCharacters } from '$lib/core/character-selector';
import { createSeededRandom } from '$lib/core/random-utils';
import { createListeningRoom } from '$lib/server/listening-room';
import { fixtureRenderer } from '../../composition/listener-fixture';

const cookie = 'step_rehearsal';
const lifetime = 60 * 60;
const rooms = new Map<string, ReturnType<typeof start>>();

function start() {
	const id = randomUUID();
	const seats = selectCharacters({
		random: createSeededRandom(id),
		nowIso: new Date().toISOString()
	}).map((seat, seatOrder) => ({ ...seat, seatOrder, sharesCount: 0 }));
	return {
		expires: Date.now() + lifetime * 1000,
		characters: seats.map(({ id, name, avatar, cleanTime, color }) => ({
			id,
			name,
			avatar,
			cleanTime,
			color
		})),
		room: createListeningRoom(id, seats, fixtureRenderer(seats, id))
	};
}

export function roomFor(cookies: Cookies, create = false) {
	for (const [id, entry] of rooms) if (entry.expires <= Date.now()) rooms.delete(id);
	const key = cookies.get(cookie);
	const existing = key && rooms.get(key);
	if (existing) return existing;
	if (!create) error(401, 'Rehearsal expired');
	if (rooms.size >= 64) error(503, 'Rehearsal capacity reached');
	const token = randomUUID();
	const entry = start();
	rooms.set(token, entry);
	cookies.set(cookie, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'strict',
		secure: false,
		maxAge: lifetime
	});
	return entry;
}
