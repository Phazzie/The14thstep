// FILE: src/infrastructure/real/xai-ai.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Send prompt requests to the xAI chat completions API over HTTPS.
// IMPLEMENTS: AiSeam (src/contracts/seams/ai.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./xai-response-parser.ts, global fetch + AbortController (no SDK package)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, openai / xai SDKs
// INPUTS: constructor (config: XaiAdapterConfig) — baseUrl, model, apiKey (secret), timeoutMs, defaultRetryAfterMs
// OUTPUTS: an AiSeam object
// STATUS: AUDITED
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

// SIGNATURE: send(request: PromptRequest, wantsJson: boolean): Promise<Result<unknown, AiErrorCode>>   (private)
// STEP 1: Build the body: { model, messages: [{ role:'system', content: request.system }, { role:'user', content: request.user }],
//         max_tokens: request.maxOutputTokens, temperature: request.temperature, response_format: { type:'json_object' } only when wantsJson }.
//         request.purpose is never sent to the model.
// STEP 2: Start an AbortController timer for timeoutMs; POST `${baseUrl}/chat/completions` with Authorization: Bearer apiKey.
// STEP 3: Map a rejected fetch: abort → AI_TIMEOUT; anything else → AI_UNAVAILABLE.
// STEP 4: Non-2xx → mapHttpFailure (read Retry-After for 429 only). Always clear the timer.
// STEP 5: Parse the body as JSON in a guarded block; failure → AI_MALFORMED. Return ok(body).

// SIGNATURE: generateText(request: PromptRequest): Promise<Result<GeneratedText, AiErrorCode>>
// STEP 1: purpose must be 'character_share' | 'close_summary' | 'expansion'; else AI_MALFORMED without a network call (caller bug, same as fake).
// STEP 2: send(request, false); pass errors through.
// STEP 3: Return parseGeneratedText(body).

// SIGNATURE: scoreShare(request: PromptRequest): Promise<Result<QualityScore, AiErrorCode>>
// STEP 1: purpose must be 'quality_score'; else AI_MALFORMED.
// STEP 2: send(request, true); pass errors through.
// STEP 3: Return parseQualityScore(body).

// SIGNATURE: extractNotes(request: PromptRequest): Promise<Result<readonly DraftNote[], AiErrorCode>>
// STEP 1: purpose must be 'memory_extraction'; else AI_MALFORMED.
// STEP 2: send(request, true); pass errors through.
// STEP 3: Return parseDraftNotes(body).

// NOTE: No retries inside the adapter. Transient codes go back to the application, which releases the claim and returns BEAT_RETRYABLE.
