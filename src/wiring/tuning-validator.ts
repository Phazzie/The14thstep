// FILE: src/wiring/tuning-validator.ts
// LAYER: 5 - Composition root
// PURPOSE: Check every numeric config value in the built config against its contract range.
// ALLOWED IMPORTS: src/contracts/boot.ts (BuiltConfig), src/contracts/config.ts, src/contracts/beat.ts (BeatKind), src/contracts/intake.ts (CleanTimeChoice), src/contracts/prompt.ts (PromptPurpose), src/contracts/errors.ts, src/contracts/result.ts
// FORBIDDEN IMPORTS: process.env, $env/*; src/infrastructure/*; src/application/*; src/presentation/*
// INPUTS: BuiltConfig from config-builder.ts (core.flow numbers, core.pauses, core.quality, core.limits, core.lease, core.aiCalls, core.seedHash, core.style.maxShareChars, core.safety.normalization numbers, xai, postgres, cookie, clientTuning, sse, requestLimits (AUDIT R6-1))
// OUTPUTS: Result<void, BootErrorCode>; on failure code CONTENT_INVALID and a message listing every rule id that failed
// STATUS: TRANSLATED

// SIGNATURE: validateTuning(config: BuiltConfig): Result<void, BootErrorCode>

import type { BuiltConfig } from '../contracts/boot';
import type { BeatKind, RoomLineKey } from '../contracts/beat';
import type { CleanTimeChoice } from '../contracts/intake';
import type { PromptPurpose } from '../contracts/prompt';
import type { BootErrorCode } from '../contracts/errors';
import type { Result } from '../contracts/result';

type Need = (ok: boolean, ruleId: string) => void;

// Every member of each union, written as a Record so the compiler rejects a missing or an extra key.
const BEAT_KINDS: Readonly<Record<BeatKind, true>> = {
	character_share: true, room_line: true, character_action: true, user_gate: true, topic_choice: true,
	crisis_support: true, crisis_choice: true, close_meeting: true, finished: true
};
const ROOM_LINE_KEYS: Readonly<Record<RoomLineKey, true>> = {
	empty_chair: true, moment_of_silence: true, reading_setup: true, introductions_header: true, greet_character: true,
	room_settles: true, greet_user: true, newcomer_nod: true, keep_coming_back: true
};
const CLEAN_TIMES: Readonly<Record<CleanTimeChoice, true>> = {
	first_meeting: true, under_week: true, not_clean_now: true, under_month: true, under_year: true,
	one_to_five_years: true, over_five_years: true, prefer_not_to_say: true
};
const PURPOSES: Readonly<Record<PromptPurpose, true>> = {
	character_share: true, quality_score: true, close_summary: true, memory_extraction: true, expansion: true
};

// Contract ranges and owner locks (contracts/config.ts, AGENTS.md section 4). Ranges, not tunables: the values live in flow-tuning.data.ts.
const QUALITY_LOCK = 6;
const MIN_LEASE_MS = 1000;
const MIN_XAI_TIMEOUT_MS = 1000;
const MIN_SSE_HEARTBEAT_MS = 1000; // AUDIT W6: SseAdapterConfig.heartbeatMs floor.
const MIN_LIMIT_WINDOW_MS = 1000; // AUDIT R6-1: RequestLimitRule.windowMs floor.
const MIN_STATEMENT_TIMEOUT_MS = 100;
const MIN_COOKIE_MAX_AGE_SECONDS = 60;
const MIN_VERBATIM_RUN_WORDS = 2;
const MIN_LETTER_RUN_JOIN = 2;
// The shortest key word that may catch typos (Added 2026-12-11, AUDIT Gate 4 C8): below four letters almost every word sits one typo from another real word.
const MIN_FUZZY_LETTERS = 4;
const MAX_TEMPERATURE = 2;
const MAX_UINT32 = 0xffffffff;
const UTF8_MAX_BYTES_PER_CHAR = 4;
const MIN_SCAN_WINDOWS = 2; // AUDIT X1: one head window and one tail window at least.
const MIN_SCHEMA_RECHECK_MS = 1000; // AUDIT X6: PostgresAdapterConfig.schemaRecheckMs floor.

const isInt = (value: number, min: number): boolean => Number.isInteger(value) && value >= min;
const isMs = (value: number): boolean => Number.isFinite(value) && value >= 0;
const isUint32 = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= MAX_UINT32;
const has = <K extends string>(set: Readonly<Record<K, true>>, key: string): boolean => Object.hasOwn(set, key);

export function validateTuning(config: BuiltConfig): Result<void, BootErrorCode> {
	const { flow, quality, lease, pauses, limits, aiCalls, seedHash, style, catalog } = config.core;
	const failed: string[] = [];
	const need: Need = (ok, ruleId) => {
		if (!ok) failed.push(ruleId);
	};
// STEP 1: Seats (D22): roundSeatCount is an integer >= 1; visitorSeatCount is an integer >= 0 AND equals roundSeatCount - (flow.coreSlugs.length - 1) (v1 6 - 5 = 1); catalog.visitorPool length >= visitorSeatCount.
	need(isInt(flow.roundSeatCount, 1), 'flow.round_seat_count');
	need(isInt(flow.visitorSeatCount, 0), 'flow.visitor_seat_count');
	need(flow.visitorSeatCount === flow.roundSeatCount - (flow.coreSlugs.length - 1), 'flow.visitor_seats_fill_round');
	need(catalog.visitorPool.length >= flow.visitorSeatCount, 'catalog.visitor_pool_size');
// STEP 2: Flow: chanceScale integer >= 1; every ...ChancePer100 an integer 0..chanceScale; meaningfulShareMinChars and hardQuestionMinMeaningfulShares integers >= 1; newcomerCleanTimes holds only known CleanTimeChoice values, no duplicates.
	need(isInt(flow.chanceScale, 1), 'flow.chance_scale');
	for (const [ruleId, chance] of [
		['flow.greet_chance', flow.greetCharacterChancePer100],
		['flow.crosstalk_chance', flow.crosstalkChancePer100],
		['flow.action_chance', flow.actionLineChancePer100]
	] as const) need(isInt(chance, 0) && chance <= flow.chanceScale, ruleId);
	need(isInt(flow.meaningfulShareMinChars, 1), 'flow.meaningful_share_min_chars');
	need(isInt(flow.hardQuestionMinMeaningfulShares, 1), 'flow.hard_question_min_shares');
	need(flow.newcomerCleanTimes.every((choice) => has(CLEAN_TIMES, choice)), 'flow.newcomer_clean_times_known');
	need(new Set(flow.newcomerCleanTimes).size === flow.newcomerCleanTimes.length, 'flow.newcomer_clean_times_unique');
// STEP 3: Quality bar: minAuthenticity === 6 and minVoiceConsistency === 6 exactly (owner lock; any other value fails boot until the owner changes BLUEPRINT); scoreMin and scoreMax integers with scoreMin < scoreMax and both locks inside [scoreMin, scoreMax]; maxCandidatesPerBeat integer >= 1.
	need(quality.minAuthenticity === QUALITY_LOCK, 'quality.min_authenticity_locked');
	need(quality.minVoiceConsistency === QUALITY_LOCK, 'quality.min_voice_consistency_locked');
	need(Number.isInteger(quality.scoreMin) && Number.isInteger(quality.scoreMax) && quality.scoreMin < quality.scoreMax, 'quality.score_range');
	need(QUALITY_LOCK >= quality.scoreMin && QUALITY_LOCK <= quality.scoreMax, 'quality.lock_inside_score_range');
	need(isInt(quality.maxCandidatesPerBeat, 1), 'quality.max_candidates');
// STEP 4: Lease budget (D17): leaseMs >= 1000, and leaseMs > quality.maxCandidatesPerBeat * lease.aiCallsPerCandidate * xai.timeoutMs + lease.leaseMarginMs (v1 2 * 2 * 20000 + 10000 = 90000 < 100000). aiCallsPerCandidate integer >= 1; leaseMarginMs, inProgressRetryAfterMs >= 0; maxCommitRetries integer >= 0.
	need(isMs(lease.leaseMs) && lease.leaseMs >= MIN_LEASE_MS, 'lease.lease_ms');
	const worstBeatMs = quality.maxCandidatesPerBeat * lease.aiCallsPerCandidate * config.xai.timeoutMs + lease.leaseMarginMs;
	need(lease.leaseMs > worstBeatMs, 'lease.covers_worst_beat');
	need(isInt(lease.aiCallsPerCandidate, 1), 'lease.ai_calls_per_candidate');
	need(isMs(lease.leaseMarginMs), 'lease.margin_ms');
	need(isMs(lease.inProgressRetryAfterMs), 'lease.in_progress_retry_after_ms');
	need(isInt(lease.maxCommitRetries, 0), 'lease.max_commit_retries');
// STEP 5: Pauses: afterBeatMs has a value >= 0 for every BeatKind; every afterRoomLineMs override is >= 0 and keyed by a RoomLineKey.
	for (const kind of Object.keys(BEAT_KINDS)) need(isMs(pauses.afterBeatMs[kind as BeatKind]), 'pauses.after_beat.' + kind);
	for (const [key, ms] of Object.entries(pauses.afterRoomLineMs)) {
		need(has(ROOM_LINE_KEYS, key) && typeof ms === 'number' && isMs(ms), 'pauses.after_room_line.' + key);
	}
// STEP 6: Limits: every LimitsConfig value within the range written in config.ts (verbatimRunWords >= 2, maxShareInputChars >= 1, and the rest); style.maxShareChars integer >= 1. Safety normalization numbers too: countMinDigits integer >= 1, letterRunJoinMin integer >= 2 (1 would glue every lone letter to its neighbours). (Changed 2026-12-10, AUDIT Gate 4 C2) unlessWindowWords integer >= 0. (Changed 2026-12-10, AUDIT Gate 4 C3) fuzzyMinLetters integer >= 4. (Changed 2026-12-11, AUDIT Gate 4 C8)
	for (const [name, min] of [
		['maxNameChars', 1], ['maxMindChars', 0], ['maxShareInputChars', 1], ['contextEntryCount', 0], ['maxNotesPerViewer', 0],
		['maxNotesInPrompt', 0], ['maxNoteChars', 1], ['verbatimRunWords', MIN_VERBATIM_RUN_WORDS], ['maxNotesPerMeeting', 0]
	] as const) need(isInt(limits[name], min), 'limits.' + name);
	need(isInt(style.maxShareChars, 1), 'style.max_share_chars');
	const norm = config.core.safety.normalization;
	need(isInt(norm.countMinDigits, 1), 'safety.count_min_digits');
	need(isInt(norm.letterRunJoinMin, MIN_LETTER_RUN_JOIN), 'safety.letter_run_join_min');
	need(isInt(norm.unlessWindowWords, 0), 'safety.unless_window_words');
	need(isInt(norm.fuzzyMinLetters, MIN_FUZZY_LETTERS), 'safety.fuzzy_min_letters');
//         (Changed 2026-12-11, AUDIT X1) Safety scan: safetyScanWindowChars an integer >= maxShareInputChars and >= maxMindChars (every accepted
//         text is classified whole, exactly as before); safetyScanOverlapChars an integer in [0, safetyScanWindowChars); safetyScanMaxWindows an integer >= 2.
	need(isInt(limits.safetyScanWindowChars, Math.max(limits.maxShareInputChars, limits.maxMindChars, 1)), 'limits.safetyScanWindowChars');
	need(isInt(limits.safetyScanOverlapChars, 0) && limits.safetyScanOverlapChars < limits.safetyScanWindowChars, 'limits.safetyScanOverlapChars');
	need(isInt(limits.safetyScanMaxWindows, MIN_SCAN_WINDOWS), 'limits.safetyScanMaxWindows');
//         (Added 2026-12-12, AUDIT R9-1) safetyScanLimitedWindows an integer in [1, safetyScanMaxWindows].
	need(isInt(limits.safetyScanLimitedWindows, 1) && limits.safetyScanLimitedWindows <= limits.safetyScanMaxWindows, 'limits.safetyScanLimitedWindows');
// STEP 7: AI calls: aiCalls.perPurpose has every PromptPurpose, each maxOutputTokens integer >= 1 and temperature 0..2.
	for (const purpose of Object.keys(PURPOSES)) {
		const call = aiCalls.perPurpose[purpose as PromptPurpose];
		const ok = call !== undefined && isInt(call.maxOutputTokens, 1) && call.temperature >= 0 && call.temperature <= MAX_TEMPERATURE;
		need(ok, 'ai_calls.' + purpose);
	}
// STEP 8: Seed hash: offsetBasis and prime are unsigned 32-bit integers.
	need(isUint32(seedHash.offsetBasis), 'seed_hash.offset_basis');
	need(isUint32(seedHash.prime), 'seed_hash.prime');
// STEP 9: Adapters: xai.timeoutMs >= 1000 and defaultRetryAfterMs >= 0; postgres.statementTimeoutMs >= 100 and defaultRetryAfterMs >= 1 (never 0); cookie.maxAgeSeconds >= 60 and cookieName non-empty.
//         postgres.connectTimeoutSeconds, idleTimeoutSeconds and maxConnections are integers >= 1. (Changed 2026-12-10, AUDIT Gate 4 G5)
	need(isInt(config.xai.timeoutMs, MIN_XAI_TIMEOUT_MS), 'xai.timeout_ms');
	need(isMs(config.xai.defaultRetryAfterMs), 'xai.default_retry_after_ms');
	need(isInt(config.postgres.statementTimeoutMs, MIN_STATEMENT_TIMEOUT_MS), 'postgres.statement_timeout_ms');
	need(isMs(config.postgres.defaultRetryAfterMs) && config.postgres.defaultRetryAfterMs >= 1, 'postgres.default_retry_after_ms');
	need(isInt(config.postgres.connectTimeoutSeconds, 1), 'postgres.connect_timeout_seconds');
	need(isInt(config.postgres.idleTimeoutSeconds, 1), 'postgres.idle_timeout_seconds');
	need(isInt(config.postgres.maxConnections, 1), 'postgres.max_connections');
//         (Changed 2026-12-11, AUDIT X6) postgres.schemaRecheckMs is an integer >= 1000.
	need(isInt(config.postgres.schemaRecheckMs, MIN_SCHEMA_RECHECK_MS), 'postgres.schema_recheck_ms');
	need(isInt(config.cookie.maxAgeSeconds, MIN_COOKIE_MAX_AGE_SECONDS), 'cookie.max_age_seconds');
	need(config.cookie.cookieName.trim() !== '', 'cookie.cookie_name');
// STEP 10: Client tuning: maxPauseMs, maxRetryAfterMs, reducedMotionMaxPauseMs >= 0 with reducedMotionMaxPauseMs <= maxPauseMs; defaultRetryAfterMs >= 1 and <= maxRetryAfterMs; maxIntentBodyBytes > limits.maxShareInputChars * 4 (UTF-8 worst case), so a valid share is never refused with 413; maxAutoRetries integer >= 0.
	const client = config.clientTuning;
	need(isMs(client.maxPauseMs) && isMs(client.maxRetryAfterMs), 'client.caps');
	need(isMs(client.reducedMotionMaxPauseMs) && client.reducedMotionMaxPauseMs <= client.maxPauseMs, 'client.reduced_motion_pause');
	need(isMs(client.defaultRetryAfterMs) && client.defaultRetryAfterMs >= 1 && client.defaultRetryAfterMs <= client.maxRetryAfterMs, 'client.default_retry_after_ms');
	need(isInt(client.maxIntentBodyBytes, 1) && client.maxIntentBodyBytes > limits.maxShareInputChars * UTF8_MAX_BYTES_PER_CHAR, 'client.max_intent_body_bytes');
	need(isInt(client.maxAutoRetries, 0), 'client.max_auto_retries');
	// The intent stream's heartbeat is an integer >= MIN_SSE_HEARTBEAT_MS, so a comment frame never floods the stream. (Changed 2026-12-11, AUDIT W6)
	need(isInt(config.sse.heartbeatMs, MIN_SSE_HEARTBEAT_MS), 'sse.heartbeat_ms');
	// Request limits: each rule's max is an integer >= 1 and its windowMs an integer >= MIN_LIMIT_WINDOW_MS; maxTrackedKeys an integer >= 1. (Changed 2026-12-12, AUDIT R6-1)
	const rl = config.requestLimits;
	for (const [name, rule] of [['meeting_starts_per_viewer', rl.meetingStartsPerViewer], ['meeting_starts_per_address', rl.meetingStartsPerAddress],
		['intents_per_viewer', rl.intentsPerViewer], ['intents_per_address', rl.intentsPerAddress]] as const) {
		need(isInt(rule.max, 1) && isInt(rule.windowMs, MIN_LIMIT_WINDOW_MS), `request_limits.${name}`);
	}
	need(isInt(rl.maxTrackedKeys, 1), 'request_limits.max_tracked_keys');
// STEP 11: Collect every failing rule id, then return CONTENT_INVALID with the list, or ok when none failed.
	if (failed.length === 0) return { ok: true, value: undefined };
	return { ok: false, error: { code: 'CONTENT_INVALID', message: 'tuning rules failed: ' + failed.join(', '), retryAfterMs: null } };
}
