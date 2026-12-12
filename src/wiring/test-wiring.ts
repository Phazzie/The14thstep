// FILE: src/wiring/test-wiring.ts
// LAYER: 5 - Composition root
// PURPOSE: Bind the five RoomActions to fresh fakes for one test or harness run.
// ALLOWED IMPORTS: src/contracts/* (test-controls.ts included), src/domain/*, src/application/*, src/infrastructure/fakes/*, src/wiring/config-builder.ts, src/wiring/content-validator.ts, src/wiring/tuning-validator.ts, src/wiring/content/flow-tuning.data.ts (environmentDefaults, for the fixed test environment) (Changed 2026-12-10, Gate 3 W2: the file already imports it)
// FORBIDDEN IMPORTS: src/presentation/* (wiring never imports presentation); src/infrastructure/real/* (offline tests never touch real adapters; parity tests import real adapters directly); src/wiring/app-wiring.ts
// INPUTS: optional overrides { startAt: EpochMs, ids: string[], seeds: MeetingSeed[], viewerId: ViewerId, clockUnavailable, randomUnavailable, identityUnavailable, telemetryDropAll (booleans, fixed at construction), requestLimits (AUDIT R7-1), config: partial slice overrides for content tests }
// OUTPUTS: createTestServices(overrides): TestServices (src/contracts/test-controls.ts): the AppServices fields (mode 'test', harness null) plus controls { ai, meetings, memory, clock, broadcast, telemetry }
// STATUS: TRANSLATED

// SIGNATURE: createTestServices(overrides?: TestOverrides): Result<TestServices, BootErrorCode>
// SIGNATURE: buildTestConfig(extra?: ConfigOverrides): BuiltConfig   (unvalidated; createTestServices validates it)
// Resolved ambiguity: STEP 2 "rejects the test setup" is an explicit CONTENT_INVALID failure, never a throw (AGENTS.md section 3).

import type { AppEnvironment, AppServices, BuiltConfig } from '../contracts/boot';
import type { ClientTuningConfig, CookieIdentityConfig, PostgresAdapterConfig, XaiAdapterConfig } from '../contracts/config';
import type { EpochMs, MeetingSeed, ViewerId } from '../contracts/ids';
import type { BootErrorCode } from '../contracts/errors';
import type { Result } from '../contracts/result';
import type { FixtureScenarioName, TestServices } from '../contracts/test-controls';
import type { RoomActions, WorkflowDeps } from '../contracts/workflows';
import type { RequestLimits } from '../contracts/seams/request-limits';
import { InMemoryMeetingStore } from '../infrastructure/fakes/in-memory-meeting-store';
import { InMemoryMemoryStore } from '../infrastructure/fakes/in-memory-memory-store';
import { FixtureAi, type FixtureCaseResult } from '../infrastructure/fakes/fixture-ai';
import { FixedClock } from '../infrastructure/fakes/fixed-clock';
import { SequenceRandom } from '../infrastructure/fakes/sequence-random';
import { FixedIdentity } from '../infrastructure/fakes/fixed-identity';
import { RecordingTelemetry } from '../infrastructure/fakes/recording-telemetry';
import { createRecordingBroadcast } from '../infrastructure/fakes/recording-broadcast';
import { OpenRequestLimits } from '../infrastructure/fakes/open-request-limits'; // AUDIT R6-1
import { startMeeting } from '../application/start-meeting';
import { loadRoom } from '../application/load-room';
import { handleIntent } from '../application/handle-intent';
import { listMemory } from '../application/list-memory';
import { forgetMemory } from '../application/forget-memory';
// (Resolved 2026-12-10: the header now lists flow-tuning.data.ts.) Previously a GAP: the fixed test environment needs the optional-variable defaults; importing them keeps one source instead of repeating the numbers here.
import { environmentDefaults } from './content/flow-tuning.data';
import { buildConfig } from './config-builder';
import { validateContent } from './content-validator';
import { validateTuning } from './tuning-validator';

/** Slice overrides a content test may apply on top of the real data (each replaces the named fields only). */
export interface ConfigOverrides {
	core?: Partial<BuiltConfig['core']>;
	xai?: Partial<XaiAdapterConfig>;
	postgres?: Partial<PostgresAdapterConfig>;
	cookie?: Partial<CookieIdentityConfig>;
	clientTuning?: Partial<ClientTuningConfig>;
}

export interface TestOverrides {
	startAt?: EpochMs;
	ids?: readonly string[];
	seeds?: readonly MeetingSeed[];
	viewerId?: ViewerId;
	clockUnavailable?: boolean;
	randomUnavailable?: boolean;
	identityUnavailable?: boolean;
	telemetryDropAll?: boolean;
	requestLimits?: RequestLimits; // Added 2026-12-12, AUDIT R7-1: tests of the limits pass a counting limiter; otherwise every request is let through.
	config?: ConfigOverrides;
}

// Fixed test identities and inputs. Not secrets: the fake identity does no cryptography and no adapter is ever reached.
export const TEST_VIEWER_ID: ViewerId = '11111111-1111-4111-8111-111111111111';
export const TEST_CREDENTIAL = 'test-credential-known';
const ISSUED_VIEWER_ID: ViewerId = '33333333-3333-4333-8333-333333333333';
const ISSUED_CREDENTIAL = 'test-credential-issued';
const TEST_START_AT: EpochMs = 1800000000000; // ms, a fixed day in 2027
/** A neutral share the harness and tests send at share gates; extract.quotes_user copies a run of it on purpose. */
export const TEST_SHARE_TEXT = 'I drove past my old spot on the way here and kept going, which is new for me.';

const TEST_ENVIRONMENT: AppEnvironment = {
	mode: 'test',
	databaseUrl: 'postgres://fakes.invalid/never-connected',
	xaiApiKey: 'fixture-only-no-key',
	xaiBaseUrl: 'https://fixtures.invalid',
	xaiModel: 'fixture-model',
	identitySigningSecret: 'fixture-only-signing-value-not-a-secret',
	...environmentDefaults
};

// GAP: fixtures/xai-*.fixture.md hold no captured bodies yet (Phase 0 step 2), so these stand-ins follow each case's
// "Expected contract result" until real captures replace them. Generated texts are clean of every configured style rule.
const ok = (value: Extract<FixtureCaseResult, { ok: true }>['value']): FixtureCaseResult => ({ ok: true, value });
const err = (code: Extract<FixtureCaseResult, { ok: false }>['error']['code'], retryAfterMs: number | null): FixtureCaseResult =>
	({ ok: false, error: { code, message: 'fixture ' + code, retryAfterMs } });
const FIXTURE_CASES: Readonly<Record<FixtureScenarioName, readonly FixtureCaseResult[]>> = {
	'generate.happy': [ok({ text: 'Ninety days in and I still check the lock on my car twice before I come inside. Some nights that is all I got.' })],
	'generate.refusal': [err('AI_REFUSED', null), ok({ text: '' })],
	'generate.rate_limited': [err('AI_RATE_LIMITED', environmentDefaults.xaiDefaultRetryAfterMs)],
	'score.happy': [ok({ authenticity: 8, voiceConsistency: 8, therapySpeakDetected: false })],
	'score.out_of_range': [ok({ authenticity: 7, voiceConsistency: 7, therapySpeakDetected: true }), ok({ authenticity: 11, voiceConsistency: 8, therapySpeakDetected: false })],
	'score.malformed': [err('AI_MALFORMED', null)],
	'extract.happy': [ok([{ kind: 'theme', aboutSlug: null, text: 'Driving routes and the places the room avoids' }, { kind: 'callback', aboutSlug: 'marcus', text: 'Marcus and the chipped coffee cup' }])],
	'extract.empty': [ok([])],
	'extract.quotes_user': [ok([{ kind: 'theme', aboutSlug: null, text: TEST_SHARE_TEXT }])]
};

export function createTestServices(overrides: TestOverrides = {}): Result<TestServices, BootErrorCode> {
// STEP 1: Build config with config-builder.ts from the real content data and a fixed test AppEnvironment record (no env read; mode 'test'); apply any config overrides.
	const config = buildTestConfig(overrides.config);
// STEP 2: Run content-validator.ts and tuning-validator.ts on the built config so tests run against content that would boot in production. A failure rejects the test setup with the rule ids.
	const content = validateContent(config);
	if (!content.ok) return content;
	const tuning = validateTuning(config);
	if (!tuning.ok) return tuning;
// STEP 3: Construct fresh fakes with their constructor options (no runtime toggles):
//   - in-memory meeting store { retryAfterMs: BuiltConfig.postgres.defaultRetryAfterMs }; in-memory memory store { maxNotesPerViewer: core.limits.maxNotesPerViewer, retryAfterMs: the same value }
//   - fixture AI with every fixture case loaded (every purpose on its .happy case until a test calls useScenario)
//   - fixed clock { startAt, unavailable: clockUnavailable }; sequence random { ids, seeds, unavailable: randomUnavailable }
//   - fixed identity { known: { the test credential: viewerId }, nextIssued, unavailable: identityUnavailable }; recording telemetry { dropAll: telemetryDropAll }
//   - createRecordingBroadcast(), which returns { makeBroadcast, controls }
	const retryAfterMs = config.postgres.defaultRetryAfterMs;
	const meetings = new InMemoryMeetingStore({ retryAfterMs });
	const memory = new InMemoryMemoryStore({ maxNotesPerViewer: config.core.limits.maxNotesPerViewer, retryAfterMs });
	const ai = new FixtureAi({ cases: FIXTURE_CASES });
	const clock = new FixedClock({ startAt: overrides.startAt ?? TEST_START_AT, unavailable: overrides.clockUnavailable === true });
	const random = new SequenceRandom({ ids: overrides.ids, seeds: overrides.seeds, unavailable: overrides.randomUnavailable === true });
	const identity = new FixedIdentity({
		known: { [TEST_CREDENTIAL]: overrides.viewerId ?? TEST_VIEWER_ID },
		nextIssued: [{ viewerId: ISSUED_VIEWER_ID, credential: ISSUED_CREDENTIAL }],
		unavailable: overrides.identityUnavailable === true
	});
	const telemetry = new RecordingTelemetry({ dropAll: overrides.telemetryDropAll === true });
	const recorder = createRecordingBroadcast();
// STEP 4: Assemble WorkflowDeps exactly as app-wiring does, so the only difference is which plugs are in the sockets.
	// (Changed 2026-12-12, AUDIT R7-1) requestLimits: overrides.requestLimits (a counting limiter for the limit tests) or the open fake.
	const requestLimits = overrides.requestLimits ?? new OpenRequestLimits();
	const deps: WorkflowDeps = Object.freeze({ meetings, memory, ai, clock, random, telemetry, ...config.core, requestLimits });
// STEP 5: Bind RoomActions with the same mapping as app-wiring.
	const actions: RoomActions = {
		startMeeting: (viewerId, form, requester) => startMeeting(deps, viewerId, form, requester ?? null),
		loadRoom: (viewerId, meetingId) => loadRoom(deps, viewerId, meetingId),
		handleIntent: (viewerId, meetingId, intent, broadcast, requester) => handleIntent(deps, viewerId, meetingId, intent, broadcast, requester ?? null),
		listMemory: (viewerId) => listMemory(deps, viewerId),
		forgetMemory: (viewerId) => forgetMemory(deps, viewerId)
	};
// STEP 6: AppServices.makeBroadcast is the recording broadcast's makeBroadcast: each call returns a contract BroadcastStream, and every stream it makes reports into the one recorder behind its controls.
	const services: AppServices = {
		mode: 'test',
		actions,
		identity,
		makeBroadcast: recorder.makeBroadcast,
		intakeOptions: config.core.intakeOptions,
		collapsedCrisisPanel: { resourceTitle: config.core.crisis.resourceTitle, resourceLines: config.core.crisis.resourceLines },
		clientTuning: config.clientTuning,
		inputLimits: config.inputLimits, // AUDIT X1, as in app-wiring
		harness: null,
		cookie: { cookieName: config.cookie.cookieName, maxAgeSeconds: config.cookie.maxAgeSeconds, secureCookies: config.cookie.secureCookies }
	};
// STEP 7: Return TestServices: the AppServices fields plus controls typed exactly as the contract: ai (useScenario, failNext, callCount), meetings (failNext, corruptMeeting, snapshot(meetingId)), memory (FakeMemoryStoreControls: failNext, snapshot(viewerId)), clock (advanceBy), broadcast (closeAfter, events, failures), telemetry (events). Tests force failures and read results only through these.
	const controls: TestServices['controls'] = { ai, meetings, memory, clock, broadcast: recorder.controls, telemetry };
	return { ok: true, value: { ...services, controls } };
}
// STEP 8: Each call builds fresh fakes; no state is shared between tests.
// Every fake above is constructed inside createTestServices; nothing lives at module level except frozen fixture data.

/** The config every test run uses: the real content data, the fixed test environment, then the overrides. The harness reads phrases from it. */
export function buildTestConfig(extra: ConfigOverrides = {}): BuiltConfig {
	return applyOverrides(buildConfig(TEST_ENVIRONMENT), extra);
}

/** Replace the named fields of each slice; the result stays frozen like the built config. */
function applyOverrides(built: BuiltConfig, extra: ConfigOverrides): BuiltConfig {
	return Object.freeze({
		core: Object.freeze({ ...built.core, ...extra.core }),
		xai: Object.freeze({ ...built.xai, ...extra.xai }),
		postgres: Object.freeze({ ...built.postgres, ...extra.postgres }),
		cookie: Object.freeze({ ...built.cookie, ...extra.cookie }),
		clientTuning: Object.freeze({ ...built.clientTuning, ...extra.clientTuning }),
		sse: built.sse, // AUDIT W6: no override; the fakes' recording broadcast has no heartbeat.
		inputLimits: built.inputLimits, // AUDIT X1: no override; the numbers follow core.limits as built.
		requestLimits: built.requestLimits // AUDIT R6-1: no override; test services use the open fake.
	});
}
