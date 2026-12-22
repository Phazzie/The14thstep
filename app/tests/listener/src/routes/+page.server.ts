import type { ServerLoadEvent } from '@sveltejs/kit';
import { roomFor } from '../rooms.server';

export const load = ({ cookies, setHeaders }: ServerLoadEvent) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const { room, characters } = roomFor(cookies, true);
	return { characters, initial: room.snapshot() };
};
