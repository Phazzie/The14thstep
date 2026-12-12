// FILE: src/presentation/routes/dev/harness/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Serve the development harness page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json); ../../../harness/scenario-catalog.ts (names only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.url.searchParams.get('scenario') (untrusted), event.locals.harness (HarnessLoader | null; non-null only when src/wiring/dev-wiring.ts built it with APP_MODE development), event.locals.inputLimits (added 2026-12-12, AUDIT G6-1)
// OUTPUTS: load: { scenarioNames, selected, snapshot, inputLimits } or error(404) (inputLimits added 2026-12-12, AUDIT G6-1: the Composer needs its counter copy)
// STATUS: TRANSLATED

import { error, type ServerLoad } from '@sveltejs/kit';
import type { RoomSnapshot } from '../../../../contracts/snapshot';
import type { InputLimitsCopyConfig } from '../../../../contracts/config';
import { HARNESS_SCENARIOS } from '../../../harness/scenario-catalog';

interface HarnessPageData {
	scenarioNames: readonly string[];
	selected: string | null;
	snapshot: RoomSnapshot | null;
	inputLimits: InputLimitsCopyConfig;
}

const NOT_FOUND = 404;
const NOT_FOUND_LINE = 'Not found';
const NO_STORE = 'no-store';
const NO_INDEX = 'noindex';

// STEP 1: If event.locals.harness is null, respond error(404). The route must look absent in production; never a 403 that reveals it.
export const load: ServerLoad = async ({ locals, url, setHeaders }): Promise<HarnessPageData> => {
	const harness = locals.harness;
	if (harness === null) error(NOT_FOUND, NOT_FOUND_LINE);
// STEP 2: Read the scenario name; accept it only if it is one of HARNESS_SCENARIOS' names. Otherwise selected = null and snapshot = null.
	const scenarioNames = HARNESS_SCENARIOS.map((s) => s.name);
	const asked = url.searchParams.get('scenario');
	const selected = asked !== null && scenarioNames.includes(asked) ? asked : null;
// STEP 3: For an accepted name, call locals.harness.load(name). It returns the RoomSnapshot built by driving fresh fakes to that state, or null (the loader refuses any non-MeetingScenarioName name itself).
	const snapshot = selected === null ? null : await harness.load(selected);
// STEP 4: Return scenarioNames, selected and snapshot. Set Cache-Control: no-store and X-Robots-Tag: noindex. (Changed 2026-12-12, AUDIT G6-1) Also return locals.inputLimits, which the Composer needs since AUDIT X1.
	setHeaders({ 'cache-control': NO_STORE, 'x-robots-tag': NO_INDEX });
	return { scenarioNames, selected, snapshot, inputLimits: locals.inputLimits };
};
