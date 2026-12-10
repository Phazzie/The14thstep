// FILE: src/wiring/dev-wiring.ts
// LAYER: 5 - Composition root
// PURPOSE: Attach the scenario harness to the app services in development.
// ALLOWED IMPORTS: src/contracts/*, src/wiring/app-wiring.ts, src/wiring/harness-loader.ts
// FORBIDDEN IMPORTS: src/presentation/*; src/infrastructure/* directly (fakes arrive only through harness-loader.ts -> test-wiring.ts)
// INPUTS: none
// OUTPUTS: bootDevApp(): Promise<Result<{ services: AppServices; telemetry: TelemetrySeam }, BootErrorCode>>, the same shape as app-wiring's bootApp
// STATUS: AUDITED
// NOTE: Imported only by hooks.server.ts inside an import.meta.env.DEV branch, which the production build removes, so this file, harness-loader.ts, test-wiring.ts and every fake stay out of the production bundle. check-boundaries.ts enforces that.

// STEP 1: Call app-wiring's bootApp(); return its failure unchanged.
// STEP 2: When services.mode is 'development' (APP_MODE=development), set services.harness to harness-loader's createHarnessLoader(). In any other mode keep harness null, so even a dev build refuses the harness unless the mode says development.
// STEP 3: Return { services, telemetry } with no other change; the actions stay the real ones.
