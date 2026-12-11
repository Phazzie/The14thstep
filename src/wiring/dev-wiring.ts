// FILE: src/wiring/dev-wiring.ts
// LAYER: 5 - Composition root
// PURPOSE: Attach the scenario harness to the app services in development.
// ALLOWED IMPORTS: src/contracts/*, src/wiring/app-wiring.ts, src/wiring/harness-loader.ts
// FORBIDDEN IMPORTS: src/presentation/*; src/infrastructure/* directly (fakes arrive only through harness-loader.ts -> test-wiring.ts)
// INPUTS: none
// OUTPUTS: bootDevApp(): Promise<Result<{ services: AppServices; telemetry: TelemetrySeam }, BootErrorCode>>, the same shape as app-wiring's bootApp
// STATUS: TRANSLATED
// NOTE: Imported only by hooks.server.ts inside an import.meta.env.DEV branch, which the production build removes, so this file, harness-loader.ts, test-wiring.ts and every fake stay out of the production bundle. check-boundaries.ts enforces that.

// SIGNATURE: bootDevApp(): Promise<Result<BootedApp, BootErrorCode>>
// Resolved ambiguity: STEP 2 "set services.harness" is done on a copy ({ ...services, harness }), because bootApp's memoized services
// object is frozen and shared; every field other than harness is the same value, so STEP 3's "no other change" holds.

import type { BootErrorCode } from '../contracts/errors';
import type { Result } from '../contracts/result';
import { bootApp, type BootedApp } from './app-wiring';
import { createHarnessLoader } from './harness-loader';

export async function bootDevApp(): Promise<Result<BootedApp, BootErrorCode>> {
// STEP 1: Call app-wiring's bootApp(); return its failure unchanged.
	const booted = await bootApp();
	if (!booted.ok) return booted;
	const { services, telemetry } = booted.value;
// STEP 2: When services.mode is 'development' (APP_MODE=development), set services.harness to harness-loader's createHarnessLoader(). In any other mode keep harness null, so even a dev build refuses the harness unless the mode says development.
	// The harness runs its scenarios on fresh fakes and fixture AI (harness-loader.ts -> test-wiring.ts); the app's own actions stay real.
	const harness = services.mode === 'development' ? createHarnessLoader() : null;
// STEP 3: Return { services, telemetry } with no other change; the actions stay the real ones.
//         (Changed 2026-12-11, AUDIT X6) recheckSchema is passed through unchanged too (BootedApp gained it).
	return { ok: true, value: Object.freeze({ ...booted.value, services: Object.freeze({ ...services, harness }), telemetry }) };
}
