// FILE: src/presentation/routes/+layout.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Give the root layout the collapsed crisis panel on every page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.locals.collapsedCrisisPanel (Pick<CrisisScriptConfig, 'resourceTitle' | 'resourceLines'>, set by wiring)
// OUTPUTS: load: { collapsedCrisisPanel: CrisisPanelView } with expanded false
// STATUS: TRANSLATED
// NOTE: This load reads only locals and never fails, so the layout (and its banner) also renders around every error page (404, 500, 503).

import type { ServerLoad } from '@sveltejs/kit';
import type { CrisisPanelView } from '../../contracts/snapshot';

// STEP 1: Read locals.collapsedCrisisPanel. Never call an action, never read a meeting, never read params or the URL.
export const load: ServerLoad = ({ locals }): { collapsedCrisisPanel: CrisisPanelView } => {
	const { resourceTitle, resourceLines } = locals.collapsedCrisisPanel;
// STEP 2: Return { collapsedCrisisPanel: { expanded: false, title: resourceTitle, resourceLines } }. The copy is scripted crisis config; nothing here is generated or hard-coded.
	return { collapsedCrisisPanel: { expanded: false, title: resourceTitle, resourceLines } };
};
