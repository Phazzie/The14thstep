// FILE: src/infrastructure/real/xai-ai.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Send prompt requests to the xAI chat completions API over HTTPS.
// IMPLEMENTS: AiSeam (src/contracts/seams/ai.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./xai-response-parser.ts, global fetch + AbortController (no SDK package)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, openai / xai SDKs
// INPUTS: constructor (config: XaiAdapterConfig) — baseUrl, model, apiKey (secret), timeoutMs, defaultRetryAfterMs
// OUTPUTS: an AiSeam object
// STATUS: TRANSLATED
// PARITY: tests/parity/ai.parity.test.ts sends fixture requests through this adapter and fixture-ai.ts and compares contract results.
// SECRET RULE: apiKey goes only in the Authorization header. Never in a log line, error message, telemetry field or thrown error.
//              Prompt text and model output are never logged either.
// HTTP → ERROR MAP (private mapHttpFailure):
//   401, 403 → AI_AUTH_FAILED (retryAfterMs null)
//   400, 404, 422 → AI_BAD_REQUEST (retryAfterMs null). Not retryable and never a skip reason; the application surfaces it as
//                   SERVICE_UNAVAILABLE. Never mapped to AI_MALFORMED, which is a skip reason and would hide a broken prompt.
//   429 → AI_RATE_LIMITED, retryAfterMs = Retry-After seconds × 1000 when it parses as a non-negative number, else defaultRetryAfterMs
//   408, 5xx, network error (fetch rejects) → AI_UNAVAILABLE, retryAfterMs = defaultRetryAfterMs
//   abort after timeoutMs → AI_TIMEOUT, retryAfterMs = defaultRetryAfterMs
//   200 → parser result (AI_REFUSED / AI_EMPTY / AI_MALFORMED or success)
//   any other status → AI_UNAVAILABLE, retryAfterMs = defaultRetryAfterMs

import type { PromptPurpose, PromptRequest } from '../../contracts/prompt';
import type { QualityScore } from '../../contracts/quality';
import type { DraftNote } from '../../contracts/memory';
import type { Result } from '../../contracts/result';
import type { AiErrorCode } from '../../contracts/errors';
import type { XaiAdapterConfig } from '../../contracts/config';
import type { AiSeam, GeneratedText } from '../../contracts/seams/ai';
import { parseDraftNotes, parseGeneratedText, parseQualityScore } from './xai-response-parser';

const HTTP_OK = 200;
const AUTH_FAILED_STATUSES: ReadonlySet<number> = new Set([401, 403]);
const BAD_REQUEST_STATUSES: ReadonlySet<number> = new Set([400, 404, 422]);
const RATE_LIMITED_STATUS = 429;
const MS_PER_SECOND = 1000;
const RETRY_AFTER_SECONDS = /^\d+(?:\.\d+)?$/; // Delta-seconds only; an HTTP-date or anything else falls back to defaultRetryAfterMs.
const TEXT_PURPOSES: ReadonlySet<PromptPurpose> = new Set<PromptPurpose>(['character_share', 'close_summary', 'expansion']);

function fail<T>(code: AiErrorCode, message: string, retryAfterMs: number | null): Result<T, AiErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs } };
}

export class XaiAi implements AiSeam {
	private readonly config: XaiAdapterConfig;

	constructor(config: XaiAdapterConfig) {
		this.config = { ...config };
	}

	/** HTTP → ERROR MAP for every status other than 200. Messages carry the status only; never the key, the prompt or the body. */
	private mapHttpFailure(status: number, retryAfter: string | null): Result<never, AiErrorCode> {
		const fallback = this.config.defaultRetryAfterMs;
		if (AUTH_FAILED_STATUSES.has(status)) {
			return fail('AI_AUTH_FAILED', `xai answered HTTP ${status}`, null);
		}
		if (BAD_REQUEST_STATUSES.has(status)) {
			return fail('AI_BAD_REQUEST', `xai answered HTTP ${status}`, null);
		}
		if (status === RATE_LIMITED_STATUS) {
			const text = retryAfter?.trim() ?? '';
			const seconds = RETRY_AFTER_SECONDS.test(text) ? Number(text) : Number.NaN;
			// Whole milliseconds, rounded up so the caller never retries early.
			const retryAfterMs = Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * MS_PER_SECOND) : fallback;
			return fail('AI_RATE_LIMITED', `xai answered HTTP ${status}`, retryAfterMs);
		}
		// 408, 5xx and any other status, 2xx other than 200 included.
		return fail('AI_UNAVAILABLE', `xai answered HTTP ${status}`, fallback);
	}

// SIGNATURE: send(request: PromptRequest, wantsJson: boolean): Promise<Result<unknown, AiErrorCode>>   (private)
	private async send(request: PromptRequest, wantsJson: boolean): Promise<Result<unknown, AiErrorCode>> {
// STEP 1: Build the body: { model, messages: [{ role:'system', content: request.system }, { role:'user', content: request.user }],
//         max_tokens: request.maxOutputTokens, temperature: request.temperature, response_format: { type:'json_object' } only when wantsJson }.
//         request.purpose is never sent to the model.
		const payload: Record<string, unknown> = {
			model: this.config.model,
			messages: [
				{ role: 'system', content: request.system },
				{ role: 'user', content: request.user },
			],
			max_tokens: request.maxOutputTokens,
			temperature: request.temperature,
		};
		if (wantsJson) {
			payload.response_format = { type: 'json_object' };
		}
		const fallback = this.config.defaultRetryAfterMs;
// STEP 2: Start an AbortController timer for timeoutMs; POST `${baseUrl}/chat/completions` with Authorization: Bearer apiKey.
		const controller = new AbortController();
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			controller.abort();
		}, this.config.timeoutMs);
		// The timer stays armed until the whole body is read, so a server that stalls mid-body still times out; finally always clears it.
		try {
			let response: Response;
			try {
				response = await fetch(`${this.config.baseUrl}/chat/completions`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', authorization: `Bearer ${this.config.apiKey}` },
					body: JSON.stringify(payload),
					signal: controller.signal,
					redirect: 'error', // A redirect would carry the key to another URL; treat it as a network failure instead.
				});
			} catch {
// STEP 3: Map a rejected fetch: abort → AI_TIMEOUT; anything else → AI_UNAVAILABLE.
				return timedOut
					? fail('AI_TIMEOUT', 'xai request timed out', fallback)
					: fail('AI_UNAVAILABLE', 'xai request failed before a response', fallback);
			}
// STEP 4: Non-2xx → mapHttpFailure (read Retry-After for 429 only). Always clear the timer.
			if (response.status !== HTTP_OK) {
				const retryAfter = response.status === RATE_LIMITED_STATUS ? response.headers.get('retry-after') : null;
				// Release the connection; the error body is never read or logged.
				await response.body?.cancel().catch(() => undefined);
				return this.mapHttpFailure(response.status, retryAfter);
			}
// STEP 5: Parse the body as JSON in a guarded block; failure → AI_MALFORMED. Return ok(body).
			let text: string;
			try {
				text = await response.text();
			} catch {
				// The body stream broke: a timeout while reading, or a dropped connection (a network error, not a bad body).
				return timedOut
					? fail('AI_TIMEOUT', 'xai response timed out while reading', fallback)
					: fail('AI_UNAVAILABLE', 'xai response body could not be read', fallback);
			}
			try {
				return { ok: true, value: JSON.parse(text) as unknown };
			} catch {
				return fail('AI_MALFORMED', 'xai response body is not JSON', null);
			}
		} finally {
			clearTimeout(timer);
		}
	}

// SIGNATURE: generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>>
	async generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>> {
// STEP 1: purpose must be 'character_share' | 'close_summary' | 'expansion'; else AI_MALFORMED without a network call (caller bug, same as fake).
		if (!TEXT_PURPOSES.has(request.purpose)) {
			return fail('AI_MALFORMED', 'purpose does not fit this method', null);
		}
// STEP 2: send(request, false); pass errors through.
		const body = await this.send(request, false);
		if (!body.ok) {
			return body;
		}
// STEP 3: Return parseGeneratedText(body).
		return parseGeneratedText(body.value);
	}

// SIGNATURE: scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>>
	async scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>> {
// STEP 1: purpose must be 'quality_score'; else AI_MALFORMED.
		if (request.purpose !== 'quality_score') {
			return fail('AI_MALFORMED', 'purpose does not fit this method', null);
		}
// STEP 2: send(request, true); pass errors through.
		const body = await this.send(request, true);
		if (!body.ok) {
			return body;
		}
// STEP 3: Return parseQualityScore(body).
		return parseQualityScore(body.value);
	}

// SIGNATURE: extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>>
	async extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>> {
// STEP 1: purpose must be 'memory_extraction'; else AI_MALFORMED.
		if (request.purpose !== 'memory_extraction') {
			return fail('AI_MALFORMED', 'purpose does not fit this method', null);
		}
// STEP 2: send(request, true); pass errors through.
		const body = await this.send(request, true);
		if (!body.ok) {
			return body;
		}
// STEP 3: Return parseDraftNotes(body).
		return parseDraftNotes(body.value);
	}
}

// NOTE: No retries inside the adapter. Transient codes go back to the application, which releases the claim and returns BEAT_RETRYABLE.
