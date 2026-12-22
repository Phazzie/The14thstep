/**
 * A single-process rehearsal of a meeting, owned by the server. The caller
 * resolves the private room. Only a cursor can come from the renderer.
 * The in-flight promise is local to this room and is not a database lease.
 */
import { planListeningMeeting } from '$lib/core/listener-plan';
import type { MeetingParticipant, NormalMeetingBeat } from '$lib/core/types';

export type ListeningEntry = {
	beat: NormalMeetingBeat;
	text: string;
	speaker: string | null;
};

export type ListeningSnapshot = {
	entries: readonly ListeningEntry[];
	cursor: number;
	finished: boolean;
};

export type RenderBeat = (
	beat: NormalMeetingBeat,
	history: readonly ListeningEntry[]
) => Promise<string>;

export function createListeningRoom(
	meetingId: string,
	seats: readonly MeetingParticipant[],
	render: RenderBeat
) {
	const plan = planListeningMeeting(meetingId, seats);
	const names = new Map(seats.map((s) => [s.id, s.name]));
	let entries: readonly ListeningEntry[] = [];
	let pending: Promise<ListeningSnapshot> | undefined;

	function snapshot(): ListeningSnapshot {
		return { entries, cursor: entries.length, finished: entries.at(-1)?.beat.kind === 'finished' };
	}

	async function commit(beat: NormalMeetingBeat) {
		const text = (await render(beat, entries)).trim();
		if (!text) throw new Error('A listening turn requires accepted text');
		const speaker = beat.kind === 'character_share' ? names.get(beat.characterId) : null;
		if (speaker === undefined) throw new Error('Unseated speaker');
		entries = [...entries, { beat, text, speaker }];
		return snapshot();
	}

	function advance(cursor: number): Promise<ListeningSnapshot> {
		if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > entries.length) {
			return Promise.reject(new RangeError('Invalid listening cursor'));
		}
		if (cursor < entries.length || cursor === plan.length) return Promise.resolve(snapshot());
		if (!pending) {
			pending = commit(plan[cursor]).finally(() => {
				pending = undefined;
			});
		}
		return pending;
	}

	return { snapshot, advance };
}
