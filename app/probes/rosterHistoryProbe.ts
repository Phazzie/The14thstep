// Read-only. Run from app after svelte-kit sync with
// node --env-file-if-exists=.env.local --import tsx probes/rosterHistoryProbe.ts
import { createDatabaseAdapter } from '../src/lib/server/seams/database/adapter';
import { validateCharacterNarrativeFields } from '../src/lib/core/characters';
import { validateUuid } from '../src/lib/seams/uuid/contract';

const userId = process.env.PROBE_USER_ID?.trim();
if (!validateUuid(userId)) throw new Error('A dedicated PROBE_USER_ID is required');
const db = createDatabaseAdapter();
if (!db.getCompletedRosters) throw new Error('Roster history read unavailable');
const history = await db.getCompletedRosters({ userId, before: new Date().toISOString() });
if (!history.ok) throw new Error('Roster history read failed: ' + history.error.code);
const visitors = history.value.flatMap((roster) => {
	if (roster.userId !== userId) throw new Error('Roster owner mismatch');
	return roster.participants.filter((p) => p.tier !== 'core');
});
const eligible = visitors.filter(
	(p) => validateUuid(p.id) && validateCharacterNarrativeFields(p).ok
);
if (!eligible.length)
	throw new Error('No complete visitor profile. Finish a meeting with the probe account first.');
console.log('Completed rosters', history.value.length, 'eligible visitor seats', eligible.length);
