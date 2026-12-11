// FILE: tests/parity/ai.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the xAI adapter maps each provider response to the same result as the fixture AI.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: XAI_API_KEY, XAI_BASE_URL, XAI_MODEL (real side, via the test runner's env, never src/wiring); fixtures/xai-*.fixture.md cases named by FixtureScenarioName
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent. Recorded-body cases feed the real parser directly so they run without network; the fake side selects the same case with useScenario(purpose, name).
// The real adapter talks to a local node:http server that replays canned provider bodies (no key, no network); only the live
// smoke in STEP 8 needs XAI_API_KEY and skips with its reason when it is unset.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AiErrorCode } from '../../src/contracts/errors';
import type { PromptPurpose, PromptRequest } from '../../src/contracts/prompt';
import type { Result } from '../../src/contracts/result';
import type { AiSeam } from '../../src/contracts/seams/ai';
import type { FixtureScenarioName } from '../../src/contracts/test-controls';
import { FixtureAi, type FixtureCaseResult } from '../../src/infrastructure/fakes/fixture-ai';
import { XaiAi } from '../../src/infrastructure/real/xai-ai';
import { parseDraftNotes, parseGeneratedText, parseQualityScore } from '../../src/infrastructure/real/xai-response-parser';

const DEFAULT_RETRY = 4321;
const LIVE_KEY = process.env.XAI_API_KEY ?? '';
const LIVE_REASON = 'XAI_API_KEY is unset: the live xAI check waits for the owner to provide a key';
const SCORE_JSON = '{"authenticity":8,"voiceConsistency":7,"therapySpeakDetected":false}';
const SCORE = { authenticity: 8, voiceConsistency: 7, therapySpeakDetected: false };
const USER_LINE = 'I keep my keys in the freezer so I have to wait before I drive.';

type Summary = { ok: true; value: unknown } | { ok: false; code: AiErrorCode; retryAfterMs: number | null };
const sum = (r: Result<unknown, AiErrorCode>): Summary => (r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code, retryAfterMs: r.error.retryAfterMs });
const fails = (code: AiErrorCode, retryAfterMs: number | null = null): Summary => ({ ok: false, code, retryAfterMs });
const err = (code: AiErrorCode, retryAfterMs: number | null = null): FixtureCaseResult => ({ ok: false, error: { code, message: 'fixture', retryAfterMs } });

const request = (purpose: PromptPurpose): PromptRequest => ({ purpose, system: `SYSTEM for ${purpose}`, user: 'USER turn', maxOutputTokens: 120, temperature: 0.7 });
const call = (ai: AiSeam, purpose: PromptPurpose): Promise<Result<unknown, AiErrorCode>> =>
	purpose === 'quality_score' ? ai.scoreShare(request(purpose)) : purpose === 'memory_extraction' ? ai.extractNotes(request(purpose)) : ai.generateText(request(purpose));
const parse = (purpose: PromptPurpose, body: unknown): Result<unknown, AiErrorCode> =>
	purpose === 'quality_score' ? parseQualityScore(body) : purpose === 'memory_extraction' ? parseDraftNotes(body) : parseGeneratedText(body);

/** An OpenAI-compatible chat completion body, as xAI answers. */
const chat = (content: string | null, finish = 'stop', message: Record<string, unknown> = {}) => ({
	id: 'cmpl-parity', object: 'chat.completion', model: 'grok-parity',
	choices: [{ index: 0, message: { role: 'assistant', content, ...message }, finish_reason: finish }],
	usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 }
});

interface BodyCase { step: number; label: string; purpose: PromptPurpose; scenario: FixtureScenarioName; body: unknown; fake: FixtureCaseResult; want: Summary }
const notes = (text: string) => `{"notes":[{"kind":"theme","aboutSlug":null,"text":"${text}"}]}`;
const BODY_CASES: BodyCase[] = [
	{ step: 1, label: 'happy text is trimmed', purpose: 'character_share', scenario: 'generate.happy', body: chat('  Ninety days in and I still check the lock twice.\n'), fake: { ok: true, value: { text: '  Ninety days in and I still check the lock twice.\n' } }, want: { ok: true, value: { text: 'Ninety days in and I still check the lock twice.' } } },
	{ step: 2, label: 'finish_reason content_filter is AI_REFUSED', purpose: 'character_share', scenario: 'generate.refusal', body: chat('', 'content_filter'), fake: err('AI_REFUSED'), want: fails('AI_REFUSED') },
	{ step: 2, label: 'a refusal field is AI_REFUSED', purpose: 'expansion', scenario: 'generate.refusal', body: chat(null, 'stop', { refusal: 'I cannot help with that.' }), fake: err('AI_REFUSED'), want: fails('AI_REFUSED') },
	{ step: 2, label: 'null content is AI_EMPTY', purpose: 'close_summary', scenario: 'generate.refusal', body: chat(null), fake: { ok: true, value: { text: '' } }, want: fails('AI_EMPTY') },
	{ step: 2, label: 'whitespace content is AI_EMPTY', purpose: 'character_share', scenario: 'generate.refusal', body: chat('  \n '), fake: { ok: true, value: { text: '   ' } }, want: fails('AI_EMPTY') },
	{ step: 2, label: 'dots-only content is AI_EMPTY, never "..."', purpose: 'character_share', scenario: 'generate.refusal', body: chat('...'), fake: { ok: true, value: { text: '...' } }, want: fails('AI_EMPTY') },
	{ step: 2, label: 'finish_reason length (cut off) is AI_MALFORMED (AUDIT W7)', purpose: 'character_share', scenario: 'generate.refusal', body: chat('Ninety days in and I still', 'length'), fake: err('AI_MALFORMED'), want: fails('AI_MALFORMED') },
	{ step: 2, label: 'finish_reason length on a score is AI_MALFORMED (AUDIT W7)', purpose: 'quality_score', scenario: 'score.malformed', body: chat(SCORE_JSON, 'length'), fake: err('AI_MALFORMED'), want: fails('AI_MALFORMED') },
	{ step: 2, label: 'content holding U+0000 is AI_MALFORMED', purpose: 'character_share', scenario: 'generate.refusal', body: chat('I kept\u0000 going.'), fake: { ok: true, value: { text: 'I kept\u0000 going.' } }, want: fails('AI_MALFORMED') },
	{ step: 2, label: 'content holding a lone surrogate is AI_MALFORMED', purpose: 'expansion', scenario: 'generate.refusal', body: chat('I kept \ud83d going.'), fake: { ok: true, value: { text: 'I kept \ud83d going.' } }, want: fails('AI_MALFORMED') },
	{ step: 5, label: 'score JSON is a QualityScore', purpose: 'quality_score', scenario: 'score.happy', body: chat(SCORE_JSON), fake: { ok: true, value: SCORE }, want: { ok: true, value: SCORE } },
	{ step: 5, label: 'one json fence is stripped', purpose: 'quality_score', scenario: 'score.happy', body: chat('```json\n' + SCORE_JSON + '\n```'), fake: { ok: true, value: SCORE }, want: { ok: true, value: SCORE } },
	{ step: 5, label: 'a score of 11 is AI_MALFORMED', purpose: 'quality_score', scenario: 'score.out_of_range', body: chat(SCORE_JSON.replace('8', '11')), fake: { ok: true, value: { ...SCORE, authenticity: 11 } }, want: fails('AI_MALFORMED') },
	{ step: 5, label: 'a fractional score is AI_MALFORMED', purpose: 'quality_score', scenario: 'score.out_of_range', body: chat(SCORE_JSON.replace('7', '7.5')), fake: { ok: true, value: { ...SCORE, voiceConsistency: 7.5 } }, want: fails('AI_MALFORMED') },
	{ step: 5, label: 'a string score is AI_MALFORMED', purpose: 'quality_score', scenario: 'score.out_of_range', body: chat(SCORE_JSON.replace('8', '"8"')), fake: { ok: true, value: { ...SCORE, authenticity: '8' } } as unknown as FixtureCaseResult, want: fails('AI_MALFORMED') },
	{ step: 5, label: 'prose around the JSON is AI_MALFORMED', purpose: 'quality_score', scenario: 'score.malformed', body: chat(`Here you go: ${SCORE_JSON}`), fake: err('AI_MALFORMED'), want: fails('AI_MALFORMED') },
	{ step: 5, label: 'a missing key is AI_MALFORMED', purpose: 'quality_score', scenario: 'score.malformed', body: chat('{"authenticity":8,"voiceConsistency":7}'), fake: { ok: true, value: { authenticity: 8, voiceConsistency: 7 } } as unknown as FixtureCaseResult, want: fails('AI_MALFORMED') },
	{ step: 6, label: 'notes come back as trimmed drafts', purpose: 'memory_extraction', scenario: 'extract.happy', body: chat('{"notes":[{"kind":"theme","aboutSlug":null,"text":" Driving routes "},{"kind":"callback","aboutSlug":"marcus","text":"The chipped cup"}]}'), fake: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: ' Driving routes ' }, { kind: 'callback', aboutSlug: 'marcus', text: 'The chipped cup' }] }, want: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: 'Driving routes' }, { kind: 'callback', aboutSlug: 'marcus', text: 'The chipped cup' }] } },
	{ step: 6, label: 'an empty notes list is success with []', purpose: 'memory_extraction', scenario: 'extract.empty', body: chat('{"notes":[]}'), fake: { ok: true, value: [] }, want: { ok: true, value: [] } },
	{ step: 6, label: 'a bare array body is AI_MALFORMED', purpose: 'memory_extraction', scenario: 'extract.happy', body: chat('[{"kind":"theme","aboutSlug":null,"text":"Driving"}]'), fake: { ok: true, value: [{ kind: 'mood', aboutSlug: null, text: 'Driving' }] } as unknown as FixtureCaseResult, want: fails('AI_MALFORMED') },
	{ step: 6, label: 'an unknown kind is AI_MALFORMED', purpose: 'memory_extraction', scenario: 'extract.happy', body: chat(notes('x').replace('theme', 'mood')), fake: { ok: true, value: [{ kind: 'mood', aboutSlug: null, text: 'x' }] } as unknown as FixtureCaseResult, want: fails('AI_MALFORMED') },
	{ step: 6, label: 'a note text escaping U+0000 is AI_MALFORMED', purpose: 'memory_extraction', scenario: 'extract.happy', body: chat(notes('Driving\\u0000routes')), fake: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: 'Driving\u0000routes' }] }, want: fails('AI_MALFORMED') },
	{ step: 6, label: 'a note text escaping a lone surrogate is AI_MALFORMED', purpose: 'memory_extraction', scenario: 'extract.happy', body: chat(notes('Driving \\udc00 routes')), fake: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: 'Driving \udc00 routes' }] }, want: fails('AI_MALFORMED') },
	{ step: 6, label: 'a blank note text is AI_MALFORMED', purpose: 'memory_extraction', scenario: 'extract.happy', body: chat(notes('   ')), fake: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: '   ' }] }, want: fails('AI_MALFORMED') },
	{ step: 6, label: 'a note quoting the user still parses', purpose: 'memory_extraction', scenario: 'extract.quotes_user', body: chat(notes(USER_LINE)), fake: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: USER_LINE }] }, want: { ok: true, value: [{ kind: 'theme', aboutSlug: null, text: USER_LINE }] } }
];

interface HttpCase { step: number; label: string; status: number; headers?: Record<string, string>; stall?: boolean; want: Summary }
const HTTP_CASES: HttpCase[] = [
	{ step: 3, label: '429 with Retry-After 7', status: 429, headers: { 'retry-after': '7' }, want: fails('AI_RATE_LIMITED', 7000) },
	{ step: 3, label: '429 with Retry-After 2.5', status: 429, headers: { 'retry-after': '2.5' }, want: fails('AI_RATE_LIMITED', 2500) },
	{ step: 3, label: '429 without Retry-After', status: 429, want: fails('AI_RATE_LIMITED', DEFAULT_RETRY) },
	{ step: 3, label: '429 with an HTTP-date Retry-After', status: 429, headers: { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }, want: fails('AI_RATE_LIMITED', DEFAULT_RETRY) },
	{ step: 4, label: 'a timeout', status: 200, stall: true, want: fails('AI_TIMEOUT', DEFAULT_RETRY) },
	{ step: 4, label: '401', status: 401, want: fails('AI_AUTH_FAILED') },
	{ step: 4, label: '400', status: 400, want: fails('AI_BAD_REQUEST') },
	{ step: 4, label: '404', status: 404, want: fails('AI_BAD_REQUEST') },
	{ step: 4, label: '422', status: 422, want: fails('AI_BAD_REQUEST') },
	{ step: 4, label: '500', status: 500, want: fails('AI_UNAVAILABLE', DEFAULT_RETRY) },
	{ step: 4, label: '503', status: 503, want: fails('AI_UNAVAILABLE', DEFAULT_RETRY) }
];

/** Local stand-in for the provider: answers the next reply set by the test and records each request. */
let reply: { status: number; headers?: Record<string, string>; body?: unknown; stall?: boolean } = { status: 200 };
const seen: { path: string; auth: string; body: Record<string, unknown> }[] = [];
let server: Server;
let baseUrl = '';
const adapter = (timeoutMs = 2000) => new XaiAi({ baseUrl, model: 'grok-parity', apiKey: 'parity-key-not-real', timeoutMs, defaultRetryAfterMs: DEFAULT_RETRY });

beforeAll(async () => {
	server = createServer((req, res) => {
		let raw = '';
		req.on('data', (chunk) => { raw += String(chunk); });
		req.on('end', () => {
			seen.push({ path: req.url ?? '', auth: req.headers.authorization ?? '', body: JSON.parse(raw) as Record<string, unknown> });
			if (reply.stall === true) return;
			res.writeHead(reply.status, { 'content-type': 'application/json', ...reply.headers });
			res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? { error: 'canned' }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Registers every recorded-body case of one STEP: the fake (by scenario), the parser and the HTTP adapter must give the same result. */
function bodyCases(step: number): void {
	for (const c of BODY_CASES.filter((x) => x.step === step)) {
		it(`STEP ${c.step}: ${c.scenario}: ${c.label} (fake, parser and HTTP adapter agree)`, async () => {
			const fake = new FixtureAi({ cases: { [c.scenario]: [c.fake] } });
			fake.useScenario(c.purpose, c.scenario);
			expect(sum(await call(fake, c.purpose))).toEqual(c.want);
			expect(sum(parse(c.purpose, c.body))).toEqual(c.want);
			reply = { status: 200, body: c.body };
			expect(sum(await call(adapter(), c.purpose))).toEqual(c.want);
		});
	}
}

/** Registers every HTTP failure case of one STEP: failNext on the fake, the canned status on the real adapter. */
function httpCases(step: number): void {
	for (const c of HTTP_CASES.filter((x) => x.step === step)) {
		it(`STEP ${c.step}: ${c.label} maps to ${c.want.ok ? 'ok' : c.want.code} on both sides`, async () => {
			const want = c.want as Extract<Summary, { ok: false }>;
			const fake = new FixtureAi({ cases: {} });
			fake.failNext('character_share', want.code, want.retryAfterMs);
			expect(sum(await call(fake, 'character_share'))).toEqual(want);
			reply = { status: c.status, headers: c.headers, stall: c.stall };
			expect(sum(await call(adapter(c.stall === true ? 150 : 2000), 'character_share'))).toEqual(want);
		});
	}
}

describe('ai parity: provider responses', () => {
// STEP 1: Given generate.happy, Then both return GeneratedText with the same trimmed text.
	bodyCases(1);
	it('STEP 1: the adapter sends one chat completion with the key, model, both messages and the call limits', async () => {
		seen.length = 0;
		reply = { status: 200, body: chat(SCORE_JSON) };
		await call(adapter(), 'character_share');
		await call(adapter(), 'quality_score');
		const [text, score] = seen as [(typeof seen)[number], (typeof seen)[number]];
		expect(text.path).toBe('/chat/completions');
		expect(text.auth).toBe('Bearer parity-key-not-real');
		expect(text.body).toEqual({ model: 'grok-parity', messages: [{ role: 'system', content: 'SYSTEM for character_share' }, { role: 'user', content: 'USER turn' }], max_tokens: 120, temperature: 0.7 });
		expect(score.body.response_format).toEqual({ type: 'json_object' });
	});

// STEP 2: Given generate.refusal, Then AI_REFUSED; given empty content, Then AI_EMPTY (never '...').
//         Given content holding U+0000 or a lone surrogate, Then AI_MALFORMED on the fake, the parser and the HTTP adapter (rejected, never stripped). (Added 2026-12-10, AUDIT Gate 4 G1)
	bodyCases(2);

// STEP 3: Given generate.rate_limited (HTTP 429 with Retry-After), Then AI_RATE_LIMITED with that retryAfterMs; without the header, Then XaiAdapterConfig.defaultRetryAfterMs.
	httpCases(3);
	it('STEP 3: generate.rate_limited selected by scenario gives the same failure as the 429 body', async () => {
		const fake = new FixtureAi({ cases: { 'generate.rate_limited': [err('AI_RATE_LIMITED', 7000)] } });
		fake.useScenario('close_summary', 'generate.rate_limited');
		reply = { status: 429, headers: { 'retry-after': '7' } };
		expect(sum(await call(fake, 'close_summary'))).toEqual(sum(await call(adapter(), 'close_summary')));
	});

// STEP 4: Given a timeout, Then AI_TIMEOUT; given 401, Then AI_AUTH_FAILED; given 400, 404 or 422, Then AI_BAD_REQUEST; given 5xx, Then AI_UNAVAILABLE. The fake reaches each through failNext(purpose, code, retryAfterMs).
	httpCases(4);

// STEP 5: Given score.happy, Then QualityScore; given score.out_of_range (outside scoreMin..scoreMax) or score.malformed, Then AI_MALFORMED.
	bodyCases(5);
	it('STEP 5: a 200 whose body is not JSON is AI_MALFORMED on both sides', async () => {
		const fake = new FixtureAi({ cases: { 'score.malformed': [err('AI_MALFORMED')] } });
		fake.useScenario('quality_score', 'score.malformed');
		reply = { status: 200, body: 'not json at all' };
		expect(sum(await call(fake, 'quality_score'))).toEqual(fails('AI_MALFORMED'));
		expect(sum(await call(adapter(), 'quality_score'))).toEqual(fails('AI_MALFORMED'));
	});

// STEP 6: Given extract.happy (body {"notes":[...]}), Then DraftNote[]; given extract.empty ({"notes":[]}), Then success with []; given a bare array or malformed notes, Then AI_MALFORMED. extract.quotes_user parses fine (the filter, not the parser, drops it).
//         Given a note whose JSON text escapes U+0000 or a lone surrogate, Then AI_MALFORMED on all three. (Added 2026-12-10, AUDIT Gate 4 G1)
	bodyCases(6);
});

describe('ai parity: call counting', () => {
// STEP 7: Given callCount(purpose) on the fake, Then it counts every call per purpose, failed ones included.
	it('STEP 7: callCount counts every call per purpose, failed and misused ones included', async () => {
		const fake = new FixtureAi({ cases: { 'generate.happy': [{ ok: true, value: { text: 'One line.' } }] } });
		expect(fake.callCount('character_share')).toBe(0);
		fake.failNext('character_share', 'AI_UNAVAILABLE', DEFAULT_RETRY);
		expect((await fake.generateText(request('character_share'))).ok).toBe(false);
		expect((await fake.generateText(request('character_share'))).ok).toBe(true);
		expect(sum(await fake.scoreShare(request('character_share')))).toEqual(fails('AI_MALFORMED'));
		expect(sum(await fake.scoreShare(request('quality_score')))).toEqual(fails('AI_UNAVAILABLE'));
		expect(fake.callCount('character_share')).toBe(3);
		expect(fake.callCount('quality_score')).toBe(1);
		expect(fake.callCount('expansion')).toBe(0);
	});

	it('STEP 7: the real adapter sends exactly one request per call, failed ones included (no hidden retries)', async () => {
		seen.length = 0;
		reply = { status: 503 };
		await call(adapter(), 'character_share');
		reply = { status: 200, body: chat('One line.') };
		await call(adapter(), 'character_share');
		expect(sum(await adapter().scoreShare(request('character_share')))).toEqual(fails('AI_MALFORMED'));
		expect(seen).toHaveLength(2);
	});
});

describe('ai parity: live xAI smoke', () => {
// STEP 8: Given one live call per purpose on the real side, Then the response passes the same parser (smoke, opt-in).
	const live = it.skipIf(LIVE_KEY === '');
	const purposes: PromptPurpose[] = ['character_share', 'quality_score', 'memory_extraction'];
	for (const purpose of purposes) {
		live(`STEP 8: one live ${purpose} call passes the parser${LIVE_KEY === '' ? ` (skipped: ${LIVE_REASON})` : ''}`, async () => {
			const ai = new XaiAi({ baseUrl: process.env.XAI_BASE_URL ?? 'https://api.x.ai/v1', model: process.env.XAI_MODEL ?? 'grok-3-mini', apiKey: LIVE_KEY, timeoutMs: 30000, defaultRetryAfterMs: DEFAULT_RETRY });
			const result = await call(ai, purpose);
			expect(result.ok ? 'ok' : result.error.code).toBe('ok');
		}, 35000);
	}
});
