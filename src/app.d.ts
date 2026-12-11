// FILE: src/app.d.ts
// LAYER: 0 - Contracts (framework bridge)
// PURPOSE: Tell SvelteKit that App.Locals has exactly the RequestLocals contract shape.
// ALLOWED IMPORTS: ./contracts/boot.ts (type only)
// FORBIDDEN IMPORTS: every other file; any runtime value
// INPUTS: none
// OUTPUTS: the global App.Locals declaration
// STATUS: TRANSLATED
// NOTE: This is the one type declaration outside src/contracts/, because SvelteKit requires it at this path. It adds no shape of its own.

// STEP 1: Import the RequestLocals type from ./contracts/boot. RequestLocals is AppServices without identity and cookie, plus viewerId; it carries mode, actions, makeBroadcast, intakeOptions, collapsedCrisisPanel, clientTuning and harness (HarnessLoader | null).
//         (Changed 2026-12-11, AUDIT X1) RequestLocals also carries inputLimits; nothing here changes.
import type { RequestLocals } from './contracts/boot';

// STEP 2: Inside `declare global { namespace App { ... } }`, declare interface Locals as extending RequestLocals with no extra fields.
declare global {
	namespace App {
		interface Locals extends RequestLocals {}
// STEP 3: Declare no other App interfaces (Error, PageData, Platform) in v1; SvelteKit defaults apply.
	}
}

// STEP 4: End with an empty export so the file is a module.
export {};
