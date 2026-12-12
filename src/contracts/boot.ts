// FILE: src/contracts/boot.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the shapes the composition root builds at boot so wiring holds no type definitions of its own.
// ALLOWED IMPORTS: ./config.ts, ./workflows.ts, ./ids.ts, ./snapshot.ts, ./seams/identity.ts, ./seams/broadcast.ts, ./seams/request-limits.ts (added 2026-12-12, AUDIT R6-1; no longer needed after R7-1 and removed)
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: AppMode, AppEnvironment, BuiltConfig, HarnessLoader, AppServices, RequestLocals
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { ViewerId } from './ids';
import type { RoomSnapshot } from './snapshot';
import type { ClientTuningConfig, CookieIdentityConfig, InputLimitsCopyConfig, IntakeOptionsConfig, PostgresAdapterConfig, RequestLimitsConfig, SseAdapterConfig, XaiAdapterConfig, CrisisScriptConfig } from './config';
import type { RoomActions, WorkflowDeps } from './workflows';
import type { IdentitySeam } from './seams/identity';
import type { BroadcastStream } from './seams/broadcast';

/** 'development' unlocks the dev harness route; 'test' is set only by test-wiring; 'production' everywhere else. */
export type AppMode = 'development' | 'test' | 'production';

/** The validated environment. Built only by src/wiring/environment.ts; a missing required value halts boot with ENV_MISSING. */
export interface AppEnvironment {
	mode: AppMode; // From APP_MODE. Missing = 'production'.
	databaseUrl: string; // DATABASE_URL. Secret. Required.
	xaiApiKey: string; // XAI_API_KEY. Secret. Required.
	xaiBaseUrl: string; // XAI_BASE_URL. https, no trailing slash. Required.
	xaiModel: string; // XAI_MODEL. Required.
	identitySigningSecret: string; // IDENTITY_SIGNING_SECRET. Secret, >= 32 bytes. Required.
	xaiTimeoutMs: number; // XAI_TIMEOUT_MS. Optional; default from flow-tuning data.
	xaiDefaultRetryAfterMs: number; // XAI_DEFAULT_RETRY_AFTER_MS. Optional.
	dbStatementTimeoutMs: number; // DB_STATEMENT_TIMEOUT_MS. Optional.
	identityCookieName: string; // IDENTITY_COOKIE_NAME. Optional.
	identityMaxAgeSeconds: number; // IDENTITY_MAX_AGE_SECONDS. Optional.
}

/** Every config slice, built once by src/wiring/config-builder.ts from content data plus the environment. */
export interface BuiltConfig {
	core: Omit<WorkflowDeps, 'meetings' | 'memory' | 'ai' | 'clock' | 'random' | 'telemetry' | 'requestLimits'>; // The slices workflows may Pick from. ('requestLimits' excluded 2026-12-12, AUDIT R7-1: it is a seam built by wiring.)
	xai: XaiAdapterConfig;
	postgres: PostgresAdapterConfig;
	cookie: CookieIdentityConfig;
	clientTuning: ClientTuningConfig;
	sse: SseAdapterConfig; // Added 2026-12-11, AUDIT W6: the intent stream's heartbeat interval.
	inputLimits: InputLimitsCopyConfig; // Added 2026-12-11, AUDIT X1: text-box limits and counter copy for the browser.
	requestLimits: RequestLimitsConfig; // Added 2026-12-12, AUDIT R6-1: how many meetings and intents one person or address may send.
}

/** Dev-only scenario renderer. Built only by the development entry of src/wiring; null in production, so the production bundle never contains fakes. */
export interface HarnessLoader {
	load(scenario: string): Promise<RoomSnapshot | null>; // scenario is untrusted; the loader accepts only a MeetingScenarioName from test-controls.ts and returns null otherwise.
}

/** What app-wiring (real) and test-wiring (fakes) both return, so the server hook cannot tell them apart. */
export interface AppServices {
	mode: AppMode;
	actions: RoomActions;
	identity: IdentitySeam;
	makeBroadcast: () => BroadcastStream; // A new stream per intent request.
	intakeOptions: IntakeOptionsConfig; // Labels for the setup form.
	collapsedCrisisPanel: Pick<CrisisScriptConfig, 'resourceTitle' | 'resourceLines'>; // Shown on every page, before any meeting exists.
	clientTuning: ClientTuningConfig;
	inputLimits: InputLimitsCopyConfig; // Added 2026-12-11, AUDIT X1: the setup form and the composer show a length counter from it.
	// (Changed 2026-12-12, AUDIT R7-1) requestLimits moved from here to WorkflowDeps: the workflows ask it after the owner check, so routes no longer see it.
	harness: HarnessLoader | null; // null unless mode = 'development' AND the dev entry built it.
	cookie: Pick<CookieIdentityConfig, 'cookieName' | 'maxAgeSeconds' | 'secureCookies'>; // Read only by hooks.server.ts to set the cookie. Never the secret.
}

/** SvelteKit's App.Locals, declared in src/app.d.ts from this type. Set only by src/wiring/hooks.server.ts. */
export interface RequestLocals extends Omit<AppServices, 'identity' | 'cookie'> {
	viewerId: ViewerId; // From IdentitySeam via the signed cookie. Never from a body, query or param.
}
