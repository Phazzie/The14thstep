// FILE: src/wiring/config-builder.ts
// LAYER: 5 - Composition root
// PURPOSE: Assemble every config slice for boot.
// ALLOWED IMPORTS: src/contracts/boot.ts (AppEnvironment, BuiltConfig), src/contracts/config.ts, src/wiring/content/*.data.ts (input-limits-copy.data.ts added 2026-12-11, AUDIT X1)
// FORBIDDEN IMPORTS: process.env, $env/*; src/infrastructure/*; src/application/*; src/presentation/*
// INPUTS: AppEnvironment (from environment.ts, or test-wiring's fixed test record), every src/wiring/content/*.data.ts export
// OUTPUTS: BuiltConfig (src/contracts/boot.ts): { core, xai, postgres, cookie, clientTuning, sse, inputLimits (AUDIT X1), requestLimits (AUDIT R6-1) }, where core holds catalog, flow, pauses, quality, safety, style, crisis, roomCopy, promptCopy, limits, lease, aiCalls, intakeOptions, seedHash
// STATUS: TRANSLATED

// SIGNATURE: buildConfig(env: AppEnvironment): BuiltConfig

import type { AppEnvironment, BuiltConfig } from '../contracts/boot';
import type {
	CharacterCatalog, CookieIdentityConfig, InputLimitsCopyConfig, MeetingFlowConfig, PostgresAdapterConfig, XaiAdapterConfig
} from '../contracts/config';
import { coreCharacters } from './content/characters.data';
import { visitorPool } from './content/visitors.data';
import { roomCopy } from './content/room-copy.data';
import { topicOptions } from './content/topics.data';
import { intakeOptions } from './content/intake-options.data';
import { crisisScript } from './content/crisis-script.data';
import { safetyPhrases } from './content/safety-phrases.data';
import { styleRules } from './content/style-rules.data';
import { promptCopy } from './content/prompt-copy.data';
import { seatAssignments } from './content/seat-assignments.data';
import { inputLimitsCopy } from './content/input-limits-copy.data';
import {
	aiCallTuning, clientTuning, flowTuning, leaseTuning, limitsTuning, pauseTuning, postgresTuning, qualityTuning, requestLimitsTuning, seedHashTuning, sseTuning, styleTuning
} from './content/flow-tuning.data';

export function buildConfig(env: AppEnvironment): BuiltConfig {
// STEP 1: core.catalog (CharacterCatalog): core = characters.data.ts in seat order (chair first); visitorPool = visitors.data.ts.
	// characters.data.ts already holds the six profiles in seat order, chair first (content-validator checks it against coreSlugs).
	const catalog: CharacterCatalog = { core: coreCharacters, visitorPool };
// STEP 2: core.flow (MeetingFlowConfig): coreSlugs, chairSlug, readerSlug, goodbyeSlug, hardQuestionSlugs and parallelStoryRules from seat-assignments.data.ts; visitorSeatCount, roundSeatCount, newcomerCleanTimes, chanceScale, the three ...ChancePer100 values, meaningfulShareMinChars and hardQuestionMinMeaningfulShares from flow-tuning.data.ts.
	const flow: MeetingFlowConfig = { ...seatAssignments, ...flowTuning };
// STEP 3: core.pauses (PauseConfig): afterBeatMs for every BeatKind and the afterRoomLineMs overrides from flow-tuning.data.ts.
	const pauses = pauseTuning;
// STEP 4: core.quality (QualityGateConfig): minAuthenticity, minVoiceConsistency, maxCandidatesPerBeat, rejectWhenModelFlagsTherapySpeak, scoreMin, scoreMax from flow-tuning.data.ts.
	const quality = qualityTuning;
// STEP 5: core.safety (SafetyConfig) from safety-phrases.data.ts; core.style (StyleConfig) from style-rules.data.ts (therapy, lesson, emotion, echo lists, emptyRuleId, overLengthRuleId) plus maxShareChars from flow-tuning.data.ts.
	const safety = safetyPhrases;
	const style = { ...styleRules, ...styleTuning };
// STEP 6: core.crisis (CrisisScriptConfig) from crisis-script.data.ts, every field including choicePromptText, resumeLabel, stayLabel, stayClosingLines and nameToken.
	const crisis = crisisScript;
// STEP 7: core.roomCopy (RoomCopyConfig) from room-copy.data.ts plus topicOptions from topics.data.ts; core.promptCopy (PromptCopyConfig) from prompt-copy.data.ts.
	const room = { ...roomCopy, topicOptions };
// STEP 8: core.limits, core.lease (leaseMs, inProgressRetryAfterMs, maxCommitRetries, aiCallsPerCandidate, leaseMarginMs), core.aiCalls and core.seedHash from flow-tuning.data.ts; core.intakeOptions from intake-options.data.ts.
	const core: BuiltConfig['core'] = {
		catalog, flow, pauses, quality, safety, style, crisis, roomCopy: room, promptCopy,
		limits: limitsTuning, lease: leaseTuning, aiCalls: aiCallTuning, intakeOptions, seedHash: seedHashTuning
	};
// STEP 9: Adapter slices from AppEnvironment:
//   - xai (XaiAdapterConfig): baseUrl = xaiBaseUrl, model = xaiModel, apiKey = xaiApiKey, timeoutMs = xaiTimeoutMs, defaultRetryAfterMs = xaiDefaultRetryAfterMs
//   - postgres (PostgresAdapterConfig): connectionString = databaseUrl, statementTimeoutMs = dbStatementTimeoutMs, defaultRetryAfterMs from flow-tuning.data.ts (v1 1000, never 0)
//     connectTimeoutSeconds, idleTimeoutSeconds and maxConnections from flow-tuning.data.ts postgresTuning too (v1 10, 30, 10). (Changed 2026-12-10, AUDIT Gate 4 G5)
//     schemaRecheckMs from postgresTuning too (v1 30000). (Changed 2026-12-11, AUDIT X6)
//   - cookie (CookieIdentityConfig): cookieName = identityCookieName, signingSecret = identitySigningSecret, maxAgeSeconds = identityMaxAgeSeconds, secureCookies = (mode !== 'development')
	const xai: XaiAdapterConfig = {
		baseUrl: env.xaiBaseUrl, model: env.xaiModel, apiKey: env.xaiApiKey, timeoutMs: env.xaiTimeoutMs, defaultRetryAfterMs: env.xaiDefaultRetryAfterMs
	};
	const postgres: PostgresAdapterConfig = {
		connectionString: env.databaseUrl, statementTimeoutMs: env.dbStatementTimeoutMs, defaultRetryAfterMs: postgresTuning.defaultRetryAfterMs,
		connectTimeoutSeconds: postgresTuning.connectTimeoutSeconds, idleTimeoutSeconds: postgresTuning.idleTimeoutSeconds,
		maxConnections: postgresTuning.maxConnections, schemaRecheckMs: postgresTuning.schemaRecheckMs
	};
	const cookie: CookieIdentityConfig = {
		cookieName: env.identityCookieName, signingSecret: env.identitySigningSecret, maxAgeSeconds: env.identityMaxAgeSeconds,
		secureCookies: env.mode !== 'development'
	};
// STEP 10: clientTuning (ClientTuningConfig) from flow-tuning.data.ts: maxPauseMs, maxRetryAfterMs, maxIntentBodyBytes, maxAutoRetries, reducedMotionMaxPauseMs, defaultRetryAfterMs.
	const client = clientTuning;
	// The intent stream's heartbeat (SseAdapterConfig) comes from flow-tuning.data.ts too. (Changed 2026-12-11, AUDIT W6)
	// inputLimits (InputLimitsCopyConfig): the three length limits from limitsTuning plus the copy from input-limits-copy.data.ts. (Changed 2026-12-11, AUDIT X1)
	const inputLimits: InputLimitsCopyConfig = {
		maxNameChars: limitsTuning.maxNameChars, maxMindChars: limitsTuning.maxMindChars, maxShareInputChars: limitsTuning.maxShareInputChars,
		...inputLimitsCopy
	};
	// requestLimits (RequestLimitsConfig) comes from flow-tuning.data.ts requestLimitsTuning as written. (Changed 2026-12-12, AUDIT R6-1)
// STEP 11: Deep-freeze every slice so no workflow can mutate shared config at runtime.
	// structuredClone first, so freezing never reaches the imported content modules and every boot gets its own copy.
	const built: BuiltConfig = deepFreeze(structuredClone({ core, xai, postgres, cookie, clientTuning: client, sse: sseTuning, inputLimits, requestLimits: requestLimitsTuning }));
// STEP 12: Return the BuiltConfig. Validation is NOT done here: content-validator.ts and tuning-validator.ts run next, called by the boot of app-wiring and test-wiring.
	return built;
}

/** Freeze a plain data tree (objects and arrays) all the way down. Config holds no functions, Maps or class instances. */
function deepFreeze<T>(value: T): T {
	if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const child of Object.values(value)) deepFreeze(child);
	}
	return value;
}
