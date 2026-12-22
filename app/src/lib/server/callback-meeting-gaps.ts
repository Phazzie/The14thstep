import type { CallbackRecord, DatabasePort } from '$lib/seams/database/contract';

// A prompt has room for three suggestions. Never issue a count for every line in the archive.
const MAX_COUNT_LOOKUPS = 3;

export async function loadCallbackMeetingGaps(
	userId: string,
	candidates: ReadonlyArray<Pick<CallbackRecord, 'status' | 'lastReferencedAt'>>,
	database: Pick<DatabasePort, 'getMeetingCountAfterDate'>
): Promise<ReadonlyMap<string, number>> {
	const dates = new Set<string>();
	const now = Date.now();
	for (const { status, lastReferencedAt } of candidates) {
		// Only active callbacks change probability based on attendance.
		if (status !== 'active' || !lastReferencedAt) continue;
		const timestamp = Date.parse(lastReferencedAt);
		if (!Number.isFinite(timestamp) || timestamp > now) continue;
		dates.add(lastReferencedAt);
		if (dates.size === MAX_COUNT_LOOKUPS) break;
	}

	// Failed and unqueried dates stay unknown, so selection uses its ordinary speaker rules.
	const results = await Promise.allSettled(
		Array.from(dates, async (startedAfter) => {
			const result = await database.getMeetingCountAfterDate({ userId, startedAfter });
			return { startedAfter, result };
		})
	);
	const gaps = new Map<string, number>();
	for (const entry of results) {
		if (entry.status === 'fulfilled' && entry.value.result.ok) {
			gaps.set(entry.value.startedAfter, entry.value.result.value);
		}
	}
	return gaps;
}
