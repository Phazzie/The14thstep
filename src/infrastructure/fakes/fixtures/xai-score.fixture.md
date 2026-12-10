# xai-score.fixture.md

STATUS: AUDITED (placeholder content; each case heading names its FixtureScenarioName from src/contracts/test-controls.ts)

PLACEHOLDER — capture from the live API in Phase 0 step 2; no real response recorded yet.

Endpoint: `POST {XaiAdapterConfig.baseUrl}/chat/completions`, JSON response requested (the scoring rubric in `PromptCopyConfig.scoringRubric`
asks for `{"authenticity": int, "voiceConsistency": int, "therapySpeakDetected": bool}`).
Used by: `AiSeam.scoreShare` (purpose `quality_score`).

How to capture: same as `xai-generate.fixture.md`. Save the raw body; the parser reads `choices[0].message.content` and parses it as JSON.

## Case 1 — happy (`score.happy`)

- Request: score a known-good marcus line taken from `characters.data.ts` voice examples.
- Capture: status 200, raw body.
- Expected contract result: `{ ok: true, value: { authenticity: 0..10, voiceConsistency: 0..10, therapySpeakDetected: false } }`.

## Case 2 — edge, out of range or wrong type (`score.out_of_range`)

- Request: score a deliberately therapy-speak line; also run until (or hand-craft from a real body) a reply with a score like `7.5`,
  `11`, or `"8"`.
- Capture: raw bodies.
- Expected contract result: valid integers → success with `therapySpeakDetected: true` for the therapy-speak line;
  a non-integer, a string, or a value outside 0..10 → `AI_MALFORMED`. The parser never rounds or clamps.

## Case 3 — failure, malformed JSON (`score.malformed`)

- Request: a reply whose content is prose around the JSON, or JSON wrapped in a code fence (capture what the model actually does).
- Expected contract result: the parser accepts exactly one JSON object after stripping one surrounding ```json fence; anything else
  (extra prose, missing key, extra nesting) → `AI_MALFORMED`.
