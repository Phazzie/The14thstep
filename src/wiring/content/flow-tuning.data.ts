// FILE: src/wiring/content/flow-tuning.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold every tuning value the app runs with.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: the numeric parts of MeetingFlowConfig (plus newcomerCleanTimes), PauseConfig, QualityGateConfig, LimitsConfig, LeaseConfig, AiCallConfig, SeedHashConfig, ClientTuningConfig, StyleConfig.maxShareChars, PostgresAdapterConfig.defaultRetryAfterMs, SseAdapterConfig, RequestLimitsConfig (added 2026-12-12, AUDIT R6-1), and the defaults environment.ts applies to absent optional variables
// STATUS: TRANSLATED
// NOTE: Slug assignments live in seat-assignments.data.ts. Ranges and cross-checks are enforced by tuning-validator.ts at boot.

import type {
	AiCallConfig,
	ClientTuningConfig,
	LeaseConfig,
	LimitsConfig,
	MeetingFlowConfig,
	PauseConfig,
	PostgresAdapterConfig,
	QualityGateConfig,
	RequestLimitsConfig,
	SeedHashConfig,
	SseAdapterConfig,
	StyleConfig
} from '../../contracts/config';

// STEP 1: MeetingFlowConfig values (v1):
//   - roundSeatCount 6 (five non-chair core seats + one visitor); visitorSeatCount 1 (must equal roundSeatCount - 5; BLUEPRINT 7.3)
//   - newcomerCleanTimes ['first_meeting', 'under_week', 'not_clean_now']
//   - chanceScale 100; greetCharacterChancePer100 50; crosstalkChancePer100 40; actionLineChancePer100 30
//   - meaningfulShareMinChars 24; hardQuestionMinMeaningfulShares 2
export const flowTuning: Omit<MeetingFlowConfig, 'coreSlugs' | 'chairSlug' | 'readerSlug' | 'goodbyeSlug' | 'hardQuestionSlugs' | 'parallelStoryRules'> = {
	visitorSeatCount: 1, // seats
	roundSeatCount: 6, // seats
	newcomerCleanTimes: ['first_meeting', 'under_week', 'not_clean_now'],
	chanceScale: 100, // denominator of every ...ChancePer100 roll
	greetCharacterChancePer100: 50, // chances in chanceScale
	crosstalkChancePer100: 40, // chances in chanceScale
	actionLineChancePer100: 30, // chances in chanceScale
	meaningfulShareMinChars: 24, // characters after trim
	hardQuestionMinMeaningfulShares: 2 // meaningful spoken shares
};
// STEP 2: PauseConfig (OPEN decision 5; provisional):
//   - afterBeatMs for all nine BeatKinds (character_share, room_line, character_action, user_gate, topic_choice, crisis_support, crisis_choice, close_meeting, finished); gates and finished are 0
//   - afterRoomLineMs overrides, e.g. moment_of_silence 3000
// Room-line overrides follow the waits in the old meeting page's runFreshMeeting and handleIntroduceSelf.
export const pauseTuning: PauseConfig = {
	afterBeatMs: {
		character_share: 1500, // ms
		room_line: 1200, // ms
		character_action: 1200, // ms
		user_gate: 0, // ms (gate)
		topic_choice: 0, // ms (gate)
		crisis_support: 1500, // ms
		crisis_choice: 0, // ms (gate)
		close_meeting: 1000, // ms
		finished: 0 // ms
	},
	afterRoomLineMs: {
		empty_chair: 2000, // ms
		moment_of_silence: 3000, // ms
		reading_setup: 800, // ms
		introductions_header: 800, // ms
		greet_character: 600, // ms
		room_settles: 1500, // ms
		greet_user: 1200, // ms
		newcomer_nod: 1200, // ms
		keep_coming_back: 1500 // ms
	}
};
// STEP 3: QualityGateConfig:
//   - minAuthenticity 6; minVoiceConsistency 6 (LOCKED)
//   - maxCandidatesPerBeat 2; rejectWhenModelFlagsTherapySpeak true; scoreMin 0; scoreMax 10
export const qualityTuning: QualityGateConfig = {
	minAuthenticity: 6, // score points, LOCKED by the owner 2026-10-23
	minVoiceConsistency: 6, // score points, LOCKED by the owner 2026-10-23
	maxCandidatesPerBeat: 2, // generations
	rejectWhenModelFlagsTherapySpeak: true,
	scoreMin: 0, // score points
	scoreMax: 10 // score points
};
// STEP 4: LimitsConfig:
//   - maxNameChars 40; maxMindChars 1000; maxShareInputChars 2000
//   - contextEntryCount, maxNotesPerViewer, maxNotesInPrompt, maxNoteChars, verbatimRunWords (>= 2), maxNotesPerMeeting: provisional values set at Gate 3 within config.ts ranges
//   (Changed 2026-12-11, AUDIT X1/X2) Also safetyScanWindowChars 2000 (>= maxShareInputChars and maxMindChars, so every accepted text is
//   classified whole), safetyScanOverlapChars 200 and safetyScanMaxWindows 6: text longer than the window is classified in at most 6 windows. (Changed 2026-12-11, AUDIT X1: max windows 10, so any share that fits the 16384-byte intent body is read whole; worst case about 220 ms, only for adversarial text.)
export const limitsTuning: LimitsConfig = {
	maxNameChars: 40, // characters
	maxMindChars: 1000, // characters
	maxShareInputChars: 2000, // characters
	contextEntryCount: 12, // transcript entries (provisional)
	maxNotesPerViewer: 50, // notes (provisional)
	maxNotesInPrompt: 5, // notes (provisional)
	maxNoteChars: 200, // characters (provisional)
	verbatimRunWords: 5, // consecutive words (provisional)
	maxNotesPerMeeting: 5, // notes (provisional)
	safetyScanWindowChars: 2000, // characters per classified window (AUDIT X1)
	safetyScanOverlapChars: 200, // characters shared by neighbouring windows (AUDIT X1)
	safetyScanMaxWindows: 10, // windows classified at most per text (AUDIT X1); 10 x 1800 + 200 covers every intent body up to maxIntentBodyBytes (16384) whole (Changed 2026-12-11)
	safetyScanLimitedWindows: 1 // windows read of a share sent while its sender is over the request limit (AUDIT R9-1, added 2026-12-12); the first window holds more than any accepted share
};
// STEP 5: LeaseConfig:
//   - leaseMs 100000 (BLUEPRINT 7.3 item 9); aiCallsPerCandidate 2 (generate + score); leaseMarginMs 10000; so 2 x 2 x 20000 + 10000 = 90000 < leaseMs
//   - inProgressRetryAfterMs (provisional); maxCommitRetries 1
export const leaseTuning: LeaseConfig = {
	leaseMs: 100000, // ms
	inProgressRetryAfterMs: 3000, // ms (provisional)
	maxCommitRetries: 1, // retries
	aiCallsPerCandidate: 2, // model calls
	leaseMarginMs: 10000 // ms
};
// STEP 6: AiCallConfig.perPurpose: maxOutputTokens and temperature for character_share, quality_score, close_summary, memory_extraction, expansion.
// Provisional: the old app set no token caps or temperatures. Caps leave room for a reasoning model's hidden tokens.
export const aiCallTuning: AiCallConfig = {
	perPurpose: {
		character_share: { maxOutputTokens: 800, temperature: 0.9 }, // tokens, temperature
		quality_score: { maxOutputTokens: 400, temperature: 0.1 }, // tokens, temperature
		close_summary: { maxOutputTokens: 600, temperature: 0.7 }, // tokens, temperature
		memory_extraction: { maxOutputTokens: 800, temperature: 0.3 }, // tokens, temperature
		expansion: { maxOutputTokens: 1200, temperature: 0.9 } // tokens, temperature
	}
};
// STEP 7: SeedHashConfig: offsetBasis 2166136261; prime 16777619 (FNV-1a 32-bit).
export const seedHashTuning: SeedHashConfig = {
	offsetBasis: 2166136261, // unsigned 32-bit FNV-1a offset basis
	prime: 16777619 // unsigned 32-bit FNV-1a prime
};
// STEP 8: StyleConfig.maxShareChars (provisional at Gate 3).
// Sized for an expansion (the longest generated text, also style-checked); an ordinary share runs far shorter.
export const styleTuning: Pick<StyleConfig, 'maxShareChars'> = {
	maxShareChars: 1600 // characters (provisional)
};
// STEP 9: ClientTuningConfig: maxPauseMs, maxRetryAfterMs, maxIntentBodyBytes (> 4 x maxShareInputChars), maxAutoRetries (provisional); reducedMotionMaxPauseMs 300; defaultRetryAfterMs 2000.
export const clientTuning: ClientTuningConfig = {
	maxPauseMs: 5000, // ms (provisional; above the longest configured pause, 3000)
	maxRetryAfterMs: 30000, // ms (provisional)
	maxIntentBodyBytes: 16384, // bytes (provisional; > 4 x 2000 = 8000)
	maxAutoRetries: 3, // retries (provisional)
	reducedMotionMaxPauseMs: 300, // ms
	defaultRetryAfterMs: 2000 // ms
};
// STEP 10: Adapter values: PostgresAdapterConfig.defaultRetryAfterMs 1000 (never 0). Optional-env defaults read by environment.ts: xaiTimeoutMs 20000, xaiDefaultRetryAfterMs 5000, dbStatementTimeoutMs 5000, identityCookieName 'fourteenth_viewer', identityMaxAgeSeconds 31536000 (one year).
//          Pool settings (porsager/postgres v3 connect_timeout and idle_timeout are SECONDS, max is the pool size): connectTimeoutSeconds 10,
//          idleTimeoutSeconds 30, maxConnections 10 per pool. (Changed 2026-12-10, AUDIT Gate 4 G5)
//          (Changed 2026-12-11, AUDIT X6) schemaRecheckMs 30000: how often a booted app may look again at a schema it found not ready.
export const postgresTuning: Pick<PostgresAdapterConfig, 'defaultRetryAfterMs' | 'connectTimeoutSeconds' | 'idleTimeoutSeconds' | 'maxConnections' | 'schemaRecheckMs'> = {
	defaultRetryAfterMs: 1000, // ms, never 0
	connectTimeoutSeconds: 10, // seconds (driver connect_timeout; provisional)
	idleTimeoutSeconds: 30, // seconds (driver idle_timeout; provisional)
	maxConnections: 10, // connections per pool (driver max; provisional)
	schemaRecheckMs: 30000 // ms between schema rechecks after a not-ready boot (AUDIT X6)
};
/** Defaults environment.ts applies when an optional variable is absent (never when it is malformed). */
export const environmentDefaults: {
	readonly xaiTimeoutMs: number;
	readonly xaiDefaultRetryAfterMs: number;
	readonly dbStatementTimeoutMs: number;
	readonly identityCookieName: string;
	readonly identityMaxAgeSeconds: number;
} = {
	xaiTimeoutMs: 20000, // ms
	xaiDefaultRetryAfterMs: 5000, // ms
	dbStatementTimeoutMs: 5000, // ms
	identityCookieName: 'fourteenth_viewer',
	identityMaxAgeSeconds: 31536000 // seconds (one year)
};
// STEP 11: Every number here carries a unit comment at Gate 3; nothing in domain or application repeats any of them.
// STEP 12: SseAdapterConfig.heartbeatMs 15000: the intent stream writes a comment frame this often, so a proxy never closes it during a slow AI turn. (Changed 2026-12-11, AUDIT W6)
export const sseTuning: SseAdapterConfig = {
	heartbeatMs: 15000 // ms (provisional; below the common 30-60 s proxy idle limits; also when a slow turn's headers go out, AUDIT R6-2)
};
// STEP 13: RequestLimitsConfig: meeting starts 6 per hour per viewer and 20 per hour per address; intents 120 per minute per viewer and
//          300 per minute per address; at most 50000 counters kept in memory. A normal meeting needs one start and about 40 intents, double
//          clicks included, so a person never meets these; a script driving hundreds of AI calls a second does. (Added 2026-12-12, AUDIT R6-1)
export const requestLimitsTuning: RequestLimitsConfig = {
	meetingStartsPerViewer: { max: 6, windowMs: 3600000 }, // per hour
	meetingStartsPerAddress: { max: 20, windowMs: 3600000 }, // per hour (several people can share one address)
	intentsPerViewer: { max: 120, windowMs: 60000 }, // per minute
	intentsPerAddress: { max: 300, windowMs: 60000 }, // per minute
	maxTrackedKeys: 50000 // counters
};
