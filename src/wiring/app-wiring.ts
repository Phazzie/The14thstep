// FILE: src/wiring/app-wiring.ts
// LAYER: 5 - Composition root
// PURPOSE: Bind the five RoomActions to production adapters built once per process.
// ALLOWED IMPORTS: src/contracts/*, src/domain/*, src/application/*, src/infrastructure/real/* (in-memory-request-limits.ts included, AUDIT R6-1), src/wiring/environment.ts, src/wiring/config-builder.ts, src/wiring/content-validator.ts, src/wiring/tuning-validator.ts
// FORBIDDEN IMPORTS: src/presentation/* (wiring never imports presentation); src/infrastructure/fakes/*, src/wiring/test-wiring.ts, src/wiring/dev-wiring.ts, src/wiring/harness-loader.ts (the production bundle never contains fakes)
// INPUTS: none (reads the environment through environment.ts)
// OUTPUTS: bootApp(): Promise<Result<{ services: AppServices; telemetry: TelemetrySeam }, BootErrorCode>>, memoized per process. services is the contract AppServices (src/contracts/boot.ts) with harness null; telemetry is returned beside it for hooks.server.ts to record request_failed.
//          (Changed 2026-12-11, AUDIT X6) BootedApp also carries recheckSchema(), which hooks.server.ts calls after a 5xx response.
// STATUS: TRANSLATED

// SIGNATURE: bootApp(): Promise<Result<BootedApp, BootErrorCode>>   (BootedApp = { services: AppServices; telemetry: TelemetrySeam })
// Resolved ambiguity: STEP 2 names no failure for adapter construction. The Postgres driver parses the connection string when a pool is
// created and may throw on a string environment.ts let through; that throw becomes ENV_INVALID naming DATABASE_URL (never the value or the
// driver's message, which can echo the URL). Pools are lazy: nothing here opens a connection, so an unreachable database never blocks boot.
// Resolved ambiguity: STEP 3 "deep-frozen" freezes the deps object itself; the config slices in it are already deep-frozen by
// config-builder.ts, and the seams are live adapter instances with private state (SystemClock keeps its last value), so they stay unfrozen.

import type { AppServices, BuiltConfig } from '../contracts/boot';
import type { BootErrorCode } from '../contracts/errors';
import type { Result } from '../contracts/result';
import type { ClockSeam } from '../contracts/seams/clock';
import type { TelemetrySeam } from '../contracts/seams/telemetry';
import type { RoomActions, WorkflowDeps } from '../contracts/workflows';
import { PostgresMeetingStore } from '../infrastructure/real/postgres-meeting-store';
import { PostgresMemoryStore } from '../infrastructure/real/postgres-memory-store';
import { XaiAi } from '../infrastructure/real/xai-ai';
import { SystemClock } from '../infrastructure/real/system-clock';
import { CryptoRandom } from '../infrastructure/real/crypto-random';
import { SignedCookieIdentity } from '../infrastructure/real/signed-cookie-identity';
import { ConsoleTelemetry } from '../infrastructure/real/console-telemetry';
import { createSseBroadcast } from '../infrastructure/real/sse-broadcast';
import { InMemoryRequestLimits } from '../infrastructure/real/in-memory-request-limits';
import { checkSchema, type SchemaStatus } from '../infrastructure/real/postgres-schema-check';
import { startMeeting } from '../application/start-meeting';
import { loadRoom } from '../application/load-room';
import { handleIntent } from '../application/handle-intent';
import { listMemory } from '../application/list-memory';
import { forgetMemory } from '../application/forget-memory';
import { readEnvironment } from './environment';
import { buildConfig } from './config-builder';
import { validateContent } from './content-validator';
import { validateTuning } from './tuning-validator';

/** What a successful boot hands the server hook (and dev-wiring). */
export interface BootedApp {
	services: AppServices;
	telemetry: TelemetrySeam;
	/** Look at the database schema again when the last look was not 'ready', at most once per schemaRecheckMs; logs a change. Never throws. (AUDIT X6) */
	recheckSchema: () => Promise<void>;
}

type BootResult = Result<BootedApp, BootErrorCode>;
type Sockets = Pick<WorkflowDeps, 'meetings' | 'memory' | 'ai' | 'clock' | 'random' | 'telemetry'>;
type Built = Omit<BootedApp, 'recheckSchema'> & { clock: ClockSeam; postgres: BuiltConfig['postgres'] };
type SchemaLook = SchemaStatus | 'skipped';

const DATABASE_URL_REFUSED = 'environment rejected: DATABASE_URL ENV_INVALID (the driver refused the connection string)';
const SCHEMA_MISSING = 'database schema missing or out of date: run npm run db:migrate (the app looks again after a failed request; no restart needed)';
const SCHEMA_READY = 'database schema ready';

/** STEPs 1-6: everything bootApp builds, before the one boot_completed event. */
function buildServices(): Result<Built, BootErrorCode> {
// STEP 1: Boot order, returning the first failure so the init hook halts startup (nothing serves a request until all pass):
//   - read the environment (environment.ts); ENV_MISSING / ENV_INVALID stops boot
//   - build config (config-builder.ts)
//   - validate it with content-validator.ts, then tuning-validator.ts; CONTENT_INVALID stops boot
	const environment = readEnvironment();
	if (!environment.ok) return environment;
	const config = buildConfig(environment.value);
	const content = validateContent(config);
	if (!content.ok) return content;
	const tuning = validateTuning(config);
	if (!tuning.ok) return tuning;
// STEP 2: Construct real seams once per process: the Postgres meeting store (postgres-meeting-store.ts with postgres-beat-commit.ts; it uses postgres-row-codec.ts, postgres-state-codec.ts, postgres-error-map.ts and uuid-shape.ts internally) and Postgres memory store from BuiltConfig.postgres, the xAI adapter from BuiltConfig.xai, the system clock, crypto random, the signed-cookie identity from BuiltConfig.cookie with the clock, console telemetry.
	const stores = constructStores(config);
	if (!stores.ok) return stores;
	const clock = new SystemClock();
	const sockets: Sockets = {
		...stores.value, ai: new XaiAi(config.xai), clock, random: new CryptoRandom(), telemetry: new ConsoleTelemetry()
	};
	const identity = new SignedCookieIdentity(config.cookie, clock);
// STEP 3: Assemble WorkflowDeps: the six seams (meetings, memory, ai, clock, random, telemetry) plus every slice of BuiltConfig.core, deep-frozen.
	// (Changed 2026-12-12, AUDIT R7-1) deps also carry requestLimits: one InMemoryRequestLimits for the process (moved here from AppServices).
	const requestLimits = new InMemoryRequestLimits(config.requestLimits, clock);
	const deps: WorkflowDeps = Object.freeze({ ...sockets, ...config.core, requestLimits });
// STEP 4: Bind RoomActions so presentation never sees WorkflowDeps; each workflow receives only its own Pick of deps:
//   - startMeeting(viewerId, form) -> application/start-meeting.ts
//   - loadRoom(viewerId, meetingId) -> application/load-room.ts
//   - handleIntent(viewerId, meetingId, intent, broadcast) -> application/handle-intent.ts, passing the per-request broadcast through
//   - listMemory(viewerId) -> application/list-memory.ts
//   - forgetMemory(viewerId) -> application/forget-memory.ts
	// The same mapping as test-wiring.ts STEP 5. Each workflow's parameter is typed as its own Pick<WorkflowDeps, ...>.
	const actions: RoomActions = Object.freeze({
		startMeeting: (viewerId, form, requester) => startMeeting(deps, viewerId, form, requester ?? null),
		loadRoom: (viewerId, meetingId) => loadRoom(deps, viewerId, meetingId),
		handleIntent: (viewerId, meetingId, intent, broadcast, requester) => handleIntent(deps, viewerId, meetingId, intent, broadcast, requester ?? null),
		listMemory: (viewerId) => listMemory(deps, viewerId),
		forgetMemory: (viewerId) => forgetMemory(deps, viewerId)
	} satisfies RoomActions);
// STEP 5: makeBroadcast: a zero-argument function that returns a new BroadcastStream { broadcast, stream, opened, writeFinal, close } from the sse-broadcast factory for each call; never share a stream across requests.
	// Each stream writes a heartbeat comment every BuiltConfig.sse.heartbeatMs. (Changed 2026-12-11, AUDIT W6)
	const makeBroadcast: AppServices['makeBroadcast'] = () => createSseBroadcast(config.sse.heartbeatMs);
// STEP 6: Build AppServices with exactly the contract fields:
//   - mode (from AppEnvironment), actions, identity, makeBroadcast
//   - intakeOptions = core.intakeOptions; collapsedCrisisPanel = { resourceTitle, resourceLines } from core.crisis; clientTuning = BuiltConfig.clientTuning
//   - (Changed 2026-12-11, AUDIT X1) inputLimits = BuiltConfig.inputLimits
//   - (Changed 2026-12-12, AUDIT R6-1) requestLimits = one InMemoryRequestLimits for the process, from BuiltConfig.requestLimits and the system clock
//     (Changed 2026-12-12, AUDIT R7-1) now built in STEP 3 and held by WorkflowDeps, not AppServices
//   - cookie = { cookieName, maxAgeSeconds, secureCookies } from BuiltConfig.cookie (never signingSecret)
//   - harness = null (only dev-wiring.ts attaches a loader)
	const services: AppServices = Object.freeze({
		mode: environment.value.mode,
		actions,
		identity,
		makeBroadcast,
		intakeOptions: config.core.intakeOptions,
		collapsedCrisisPanel: Object.freeze({ resourceTitle: config.core.crisis.resourceTitle, resourceLines: config.core.crisis.resourceLines }),
		clientTuning: config.clientTuning,
		inputLimits: config.inputLimits, // AUDIT X1: the length limits and counter copy the browser shows
		harness: null,
		cookie: Object.freeze({ cookieName: config.cookie.cookieName, maxAgeSeconds: config.cookie.maxAgeSeconds, secureCookies: config.cookie.secureCookies })
	});
	return { ok: true, value: { services, telemetry: sockets.telemetry, clock, postgres: config.postgres } };
}

let bootPromise: Promise<BootResult> | null = null;

export function bootApp(): Promise<BootResult> {
// STEP 7: Memoize the boot promise so the process builds once; a second call returns the same result.
	// A failed boot is memoized too: the init hook halts startup on it, and nothing retries a broken environment.
	bootPromise ??= bootOnce();
	return bootPromise;
}

async function bootOnce(): Promise<BootResult> {
	const built = buildServices();
	if (!built.ok) return built;
	const { services, telemetry, clock, postgres } = built.value;
	// Schema probe (added 2026-12-11, AUDIT W5): a reachable database without every table stops boot with ENV_INVALID naming
	// npm run db:migrate; an unreachable one lets boot go on (pools stay lazy) and the event below says schema 'unknown'.
	// (Changed 2026-12-11, AUDIT X6) A missing schema no longer stops boot, because a boot that raced a migration then stayed down for good:
	// boot goes on, logs SCHEMA_MISSING loudly, and requests answer STORAGE_UNAVAILABLE (42P01) until the schema is there. Any look that was
	// not 'ready' is repeated by recheckSchema() after a failed request, at most once per postgres.schemaRecheckMs. APP_MODE=development
	// skips the probe ('skipped'), so a dev or harness boot needs no database.
	const schema: SchemaLook = services.mode === 'development' ? 'skipped' : await checkSchema(postgres);
	if (schema === 'missing') console.error(`boot warning: ${SCHEMA_MISSING}`);
// STEP 8: Record telemetry boot_completed with fields { mode } only; no secret or content value in any field.
//         (Changed 2026-12-11, AUDIT W5: the fields are { mode, schema }, where schema is 'ready' or 'unknown' from the boot schema probe.)
//         (Changed 2026-12-11, AUDIT X6: schema may also be 'missing', or 'skipped' in development.)
	// Fire and forget: a clock failure skips the event (there is no honest timestamp), and TELEMETRY_DROPPED is ignored.
	const at = clock.now();
	if (at.ok) await telemetry.record({ name: 'boot_completed', at: at.value, meetingId: null, fields: { mode: services.mode, schema } });
	const recheckSchema = schemaRechecker(schema, clock, postgres);
	return { ok: true, value: Object.freeze({ services, telemetry, recheckSchema }) };
}

/** AUDIT X6: the lazy recheck. Stops looking once the schema is 'ready' (or was skipped); one look at a time; logs only a change. */
function schemaRechecker(first: SchemaLook, clock: ClockSeam, postgres: BuiltConfig['postgres']): BootedApp['recheckSchema'] {
	let last = first;
	let lastAt = clock.now();
	let looking = false;
	return async () => {
		if (last === 'ready' || last === 'skipped' || looking) return;
		const now = clock.now();
		if (!now.ok || (lastAt.ok && now.value - lastAt.value < postgres.schemaRecheckMs)) return;
		looking = true;
		lastAt = now;
		try {
			const next = await checkSchema(postgres);
			if (next !== last && next === 'ready') console.info(`boot notice: ${SCHEMA_READY}`);
			if (next !== last && next === 'missing') console.error(`boot warning: ${SCHEMA_MISSING}`);
			last = next;
		} finally {
			looking = false;
		}
	};
}

/** STEP 2 helper: open both lazy Postgres pools. Only these constructors can throw (the driver parses the connection string). */
function constructStores(config: BuiltConfig): Result<Pick<Sockets, 'meetings' | 'memory'>, BootErrorCode> {
	try {
		const meetings = new PostgresMeetingStore(config.postgres);
		const memory = new PostgresMemoryStore(config.postgres, config.core.limits.maxNotesPerViewer);
		return { ok: true, value: { meetings, memory } };
	} catch {
		// The thrown error is dropped on purpose: a driver message can quote the connection string. Name the variable only.
		return { ok: false, error: { code: 'ENV_INVALID', message: DATABASE_URL_REFUSED, retryAfterMs: null } };
	}
}
