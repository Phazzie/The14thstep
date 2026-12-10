# xai-generate.fixture.md

STATUS: AUDITED (placeholder content; each case heading names its FixtureScenarioName from src/contracts/test-controls.ts)

PLACEHOLDER — capture from the live API in Phase 0 step 2; no real response recorded yet.

Endpoint: `POST {XaiAdapterConfig.baseUrl}/chat/completions` (OpenAI-compatible chat format, assumed from the old app's adapter).
Used by: `AiSeam.generateText` for purposes `character_share`, `close_summary`, `expansion`.
Consumers: `src/infrastructure/real/xai-response-parser.ts` (real) and `src/infrastructure/fakes/fixture-ai.ts` (fake).

How to capture: send each request below with the real key, save the raw status line, the `Retry-After` header if any, and the raw JSON
body verbatim into a fenced block under the case. Strip the `Authorization` header. Never paste a real person's text into a fixture;
use the scripted test persona "Dana, two weeks, anxious".

## Case 1 — happy (`generate.happy`)

- Request: purpose `character_share`, a marcus `opening` prompt built by `character-share-prompt.ts` for the test persona.
- Capture: status 200, full body (`choices[0].message.content`, `choices[0].finish_reason`, `usage`).
- Expected contract result: `{ ok: true, value: { text: <content trimmed> } }`.

## Case 2 — edge, refusal or empty (`generate.refusal`)

- Request A: a prompt that the provider declines (capture whatever the provider actually returns for a content refusal:
  `finish_reason` value, any `refusal` field, or a 200 with empty content).
- Request B: `maxOutputTokens` 1 so the body comes back with near-empty content.
- Capture: status and raw body for both.
- Expected contract result: refusal → `AI_REFUSED`; empty or whitespace-only content → `AI_EMPTY`. Never success with '...'.

## Case 3 — failure, rate limit and timeout (`generate.rate_limited`; the timeout capture is extra evidence for the parser)

- Request A: burst requests until a 429 arrives. Capture status 429, the `Retry-After` header value, and the body.
- Request B: set `timeoutMs` to 1 in a scratch adapter config so the abort fires.
- Expected contract result: A → `AI_RATE_LIMITED` with `retryAfterMs` = header seconds × 1000, or `XaiAdapterConfig.defaultRetryAfterMs`
  when the header is missing or not a number. B → `AI_TIMEOUT` with `retryAfterMs` = `defaultRetryAfterMs`.

Also record once, if safe to provoke: 401 with a deliberately wrong key (→ `AI_AUTH_FAILED`), 400 with an unknown model id
(→ `AI_BAD_REQUEST`, retryAfterMs null; the application surfaces it as `SERVICE_UNAVAILABLE`, never as a skip), and any 5xx seen (→ `AI_UNAVAILABLE`).
