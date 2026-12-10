// FILE: src/presentation/routes/dev/harness/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Serve the development harness page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json); ../../../harness/scenario-catalog.ts (names only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.url.searchParams.get('scenario') (untrusted), event.locals.harness (HarnessLoader | null; non-null only when src/wiring/dev-wiring.ts built it with APP_MODE development)
// OUTPUTS: load: { scenarioNames, selected, snapshot } or error(404)
// STATUS: AUDITED

// STEP 1: If event.locals.harness is null, respond error(404). The route must look absent in production; never a 403 that reveals it.
// STEP 2: Read the scenario name; accept it only if it is one of HARNESS_SCENARIOS' names. Otherwise selected = null and snapshot = null.
// STEP 3: For an accepted name, call locals.harness.load(name). It returns the RoomSnapshot built by driving fresh fakes to that state, or null (the loader refuses any non-MeetingScenarioName name itself).
// STEP 4: Return scenarioNames, selected and snapshot. Set Cache-Control: no-store and X-Robots-Tag: noindex.
