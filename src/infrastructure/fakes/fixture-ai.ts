// FILE: src/infrastructure/fakes/fixture-ai.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Answer model requests from recorded fixture cases so the whole meeting runs offline.
// IMPLEMENTS: AiSeam (src/contracts/seams/ai.ts); FixtureAiControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package (no fetch, no fs)
// INPUTS: constructor options { cases: Readonly<Record<FixtureScenarioName, readonly Result<GeneratedText | QualityScore | readonly DraftNote[], AiErrorCode>[]>> }.
//         test-wiring loads every case from fixtures/*.fixture.md (each case heading names its FixtureScenarioName); each case holds 1..n results.
//         The case shape is local to this file and never exported to core layers.
// OUTPUTS: an AiSeam object; controls exactly as FixtureAiControls: useScenario(purpose, scenario), failNext(purpose, code, retryAfterMs), callCount(purpose)
// STATUS: TRANSLATED
// PARITY: tests/parity/ai.parity.test.ts feeds the captured raw bodies through xai-response-parser.ts and asserts this fake returns
//         the same contract result for the same FixtureScenarioName, so the fake never answers something the real adapter could not.
// RULES (same as xai-ai.ts): never return '...' or placeholder text as success; never invent fallback text; purpose mismatch is AI_MALFORMED.
// SCENARIO FAMILIES: 'generate.*' serves purposes character_share, close_summary and expansion; 'score.*' serves quality_score;
//                    'extract.*' serves memory_extraction. Default per purpose = that family's '.happy' case.
// STATE (private): activeScenario Map<PromptPurpose, FixtureScenarioName>; pendingFailure Map<PromptPurpose, Failure<AiErrorCode>>;
//                  calls Map<PromptPurpose, number>; served Map<FixtureScenarioName, number> (results handed out per case).

import type { PromptPurpose, PromptRequest } from '../../contracts/prompt';
import type { QualityScore } from '../../contracts/quality';
import type { DraftNote } from '../../contracts/memory';
import type { Failure, Result } from '../../contracts/result';
import type { AiErrorCode } from '../../contracts/errors';
import type { AiSeam, GeneratedText } from '../../contracts/seams/ai';
import type { FixtureAiControls, FixtureScenarioName } from '../../contracts/test-controls';

/** One fixture case: 1..n results served in rotation. Local to the fakes; core layers never see it. */
export type FixtureCaseResult = Result<GeneratedText | QualityScore | readonly DraftNote[], AiErrorCode>;

export interface FixtureAiOptions {
	// Partial so a test can load only the cases it needs; a missing case answers AI_UNAVAILABLE at call time (generateText STEP 4).
	cases: Readonly<Partial<Record<FixtureScenarioName, readonly FixtureCaseResult[]>>>;
}

type Family = 'generate' | 'score' | 'extract';

const FAMILY_OF_PURPOSE: Readonly<Record<PromptPurpose, Family>> = {
	character_share: 'generate',
	close_summary: 'generate',
	expansion: 'generate',
	quality_score: 'score',
	memory_extraction: 'extract',
};

const HAPPY_OF_FAMILY: Readonly<Record<Family, FixtureScenarioName>> = {
	generate: 'generate.happy',
	score: 'score.happy',
	extract: 'extract.happy',
};

const SCORE_MIN = 0;
const SCORE_MAX = 10;
const DOTS_ONLY = /^[.…]+$/; // '.' and the ellipsis character '…', the same placeholder rule as xai-response-parser.
// U+0000 or a lone UTF-16 surrogate, the same AI_MALFORMED rule as xai-response-parser (AUDIT Gate 4 G1).
const UNSTORABLE = /[\u0000\p{Cs}]/u;

function fail<T>(code: AiErrorCode, message: string, retryAfterMs: number | null = null): Result<T, AiErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScore(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= SCORE_MIN && value <= SCORE_MAX;
}

function checkText(value: unknown): Result<GeneratedText, AiErrorCode> {
	if (!isRecord(value) || typeof value.text !== 'string') {
		return fail('AI_MALFORMED', 'fixture value is not GeneratedText');
	}
	const text = value.text.trim();
	if (text === '' || DOTS_ONLY.test(text)) {
		return fail('AI_EMPTY', 'fixture text is empty or placeholder');
	}
	if (UNSTORABLE.test(text)) {
		return fail('AI_MALFORMED', 'fixture text holds a NUL or a lone surrogate');
	}
	return { ok: true, value: { text } };
}

function checkScore(value: unknown): Result<QualityScore, AiErrorCode> {
	if (!isRecord(value) || !isScore(value.authenticity) || !isScore(value.voiceConsistency) || typeof value.therapySpeakDetected !== 'boolean') {
		return fail('AI_MALFORMED', 'fixture score is not integers 0..10 with a boolean');
	}
	return { ok: true, value: { authenticity: value.authenticity, voiceConsistency: value.voiceConsistency, therapySpeakDetected: value.therapySpeakDetected } };
}

function checkNotes(value: unknown): Result<readonly DraftNote[], AiErrorCode> {
	if (!Array.isArray(value)) {
		return fail('AI_MALFORMED', 'fixture notes are not an array');
	}
	const drafts: DraftNote[] = [];
	for (const item of value as readonly unknown[]) {
		if (!isRecord(item) || (item.kind !== 'theme' && item.kind !== 'callback')) {
			return fail('AI_MALFORMED', 'fixture note has an unknown kind');
		}
		const aboutSlug = item.aboutSlug;
		const storable = typeof item.text === 'string' && !UNSTORABLE.test(item.text) && (typeof aboutSlug !== 'string' || !UNSTORABLE.test(aboutSlug));
		if (!(aboutSlug === null || typeof aboutSlug === 'string') || typeof item.text !== 'string' || item.text.trim() === '' || !storable) {
			return fail('AI_MALFORMED', 'fixture note has a bad aboutSlug or empty text');
		}
		// Built from checked fields only, with trimmed text, exactly as the parser returns drafts (a fresh object is the deep copy).
		drafts.push({ kind: item.kind, aboutSlug: aboutSlug as DraftNote['aboutSlug'], text: item.text.trim() });
	}
	return { ok: true, value: drafts };
}

export class FixtureAi implements AiSeam, FixtureAiControls {
	private readonly cases: FixtureAiOptions['cases'];
	private readonly activeScenario = new Map<PromptPurpose, FixtureScenarioName>();
	private readonly pendingFailure = new Map<PromptPurpose, Failure<AiErrorCode>>();
	private readonly calls = new Map<PromptPurpose, number>();
	private readonly served = new Map<FixtureScenarioName, number>();

	constructor(options: FixtureAiOptions) {
		this.cases = structuredClone(options.cases);
	}

// SIGNATURE: useScenario(purpose: PromptPurpose, scenario: FixtureScenarioName): void   (FixtureAiControls)
	useScenario(purpose: PromptPurpose, scenario: FixtureScenarioName): void {
// STEP 1: Set activeScenario[purpose] = scenario for every later call with that purpose, even when the family does not fit the purpose;
//         a misfit is reported at call time (STEP 4 of each method), so the test fails visibly instead of silently.
		this.activeScenario.set(purpose, scenario);
	}

// SIGNATURE: failNext(purpose: PromptPurpose, code: AiErrorCode, retryAfterMs: number | null): void   (FixtureAiControls)
	failNext(purpose: PromptPurpose, code: AiErrorCode, retryAfterMs: number | null): void {
// STEP 1: Set pendingFailure[purpose] = { code, message: 'injected', retryAfterMs }. It is used by the next call for that purpose only.
//         Any AiErrorCode is allowed, including AI_BAD_REQUEST and AI_AUTH_FAILED.
		this.pendingFailure.set(purpose, { code, message: 'injected', retryAfterMs });
	}

// SIGNATURE: callCount(purpose: PromptPurpose): number   (FixtureAiControls)
	callCount(purpose: PromptPurpose): number {
// STEP 1: Return calls[purpose] or 0. Every call received for that purpose counts, failed and misused calls included.
		return this.calls.get(purpose) ?? 0;
	}

	/** STEPs 1-5 shared by the three seam methods: count, purpose check, injected failure, scenario fit, next result in rotation. */
	private next(request: PromptRequest, family: Family): Result<unknown, AiErrorCode> {
		this.calls.set(request.purpose, this.callCount(request.purpose) + 1);
		if (FAMILY_OF_PURPOSE[request.purpose] !== family) {
			return fail('AI_MALFORMED', 'purpose does not fit this method');
		}
		const injected = this.pendingFailure.get(request.purpose);
		if (injected !== undefined) {
			this.pendingFailure.delete(request.purpose);
			return { ok: false, error: injected };
		}
		const scenario = this.activeScenario.get(request.purpose) ?? HAPPY_OF_FAMILY[family];
		if (!scenario.startsWith(`${family}.`)) {
			return fail('AI_MALFORMED', 'fixture scenario does not fit purpose');
		}
		const results = this.cases[scenario];
		if (results === undefined || results.length === 0) {
			return fail('AI_UNAVAILABLE', 'fixture case missing', null);
		}
		const count = this.served.get(scenario) ?? 0;
		const result = results[count % results.length];
		this.served.set(scenario, count + 1);
		if (result === undefined) {
			return fail('AI_UNAVAILABLE', 'fixture case missing', null);
		}
		// A deep copy, so a caller mutating what it got can never change the fixture.
		return structuredClone(result) as Result<unknown, AiErrorCode>;
	}

// SIGNATURE: generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>>
	async generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>> {
// STEP 1: calls[request.purpose] += 1.
// STEP 2: If request.purpose is not 'character_share' | 'close_summary' | 'expansion', return AI_MALFORMED (the real adapter refuses the same misuse).
// STEP 3: If pendingFailure has this purpose, remove it and return it.
// STEP 4: Read the scenario (activeScenario or the default). If it is not a 'generate.*' case, return AI_MALFORMED with message
//         'fixture scenario does not fit purpose'. If cases lacks it, return AI_UNAVAILABLE with retryAfterMs null and message
//         'fixture case missing' (null = never retried, so a test gap fails fast instead of looping).
// STEP 5: Take result number served[scenario] mod length, then served[scenario] += 1.
		const result = this.next(request, 'generate');
// STEP 6: Validate a success the same way xai-response-parser does: trim; '' or dots-only = AI_EMPTY. Return ok { text } or the case's error unchanged.
//         Text holding U+0000 or a lone surrogate = AI_MALFORMED, as the parser answers. (Changed 2026-12-10, AUDIT Gate 4 G1)
		return result.ok ? checkText(result.value) : result;
	}

// SIGNATURE: scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>>
	async scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>> {
// STEP 1: calls[request.purpose] += 1.
// STEP 2: purpose must be 'quality_score', or return AI_MALFORMED.
// STEP 3: Consume a pending failure for the purpose, as in generateText.
// STEP 4: Read the scenario; it must be a 'score.*' case, else AI_MALFORMED; a missing case = AI_UNAVAILABLE, as in generateText.
// STEP 5: Take the next result of the case, as in generateText.
		const result = this.next(request, 'score');
// STEP 6: Validate a success like the parser: authenticity and voiceConsistency integers 0..10, therapySpeakDetected boolean; otherwise AI_MALFORMED.
		return result.ok ? checkScore(result.value) : result;
	}

// SIGNATURE: extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>>
	async extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>> {
// STEP 1: calls[request.purpose] += 1.
// STEP 2: purpose must be 'memory_extraction', or return AI_MALFORMED.
// STEP 3: Consume a pending failure for the purpose.
// STEP 4: Read the scenario; it must be an 'extract.*' case, else AI_MALFORMED; a missing case = AI_UNAVAILABLE.
// STEP 5: Take the next result of the case.
		const result = this.next(request, 'extract');
// STEP 6: Validate each draft like the parser (kind theme|callback, aboutSlug string|null, text non-empty after trim). Drop nothing silently:
//         one invalid draft makes the whole result AI_MALFORMED. [] is a valid success.
//         A text or aboutSlug holding U+0000 or a lone surrogate makes a draft invalid, as in the parser. (Changed 2026-12-10, AUDIT Gate 4 G1)
// STEP 7: Return deep copies.
		return result.ok ? checkNotes(result.value) : result;
	}
}
