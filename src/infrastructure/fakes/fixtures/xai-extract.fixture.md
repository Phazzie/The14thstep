# xai-extract.fixture.md

STATUS: AUDITED (placeholder content; each case heading names its FixtureScenarioName from src/contracts/test-controls.ts)

PLACEHOLDER — capture from the live API in Phase 0 step 2; no real response recorded yet.

Endpoint: `POST {XaiAdapterConfig.baseUrl}/chat/completions`, JSON response requested (`PromptCopyConfig.memoryInstruction` asks for
`{"notes": [{"kind": "theme"|"callback", "aboutSlug": string|null, "text": string}]}` and forbids quoting the user).
Used by: `AiSeam.extractNotes` (purpose `memory_extraction`).

## Case 1 — happy (`extract.happy`)

- Request: a finished test-persona meeting context from `memory-extraction-prompt.ts` (no user lines in it, per that prompt's rules).
- Capture: status 200, raw body.
- Expected contract result: `{ ok: true, value: DraftNote[] }` with 1..n drafts, each `kind` valid, `text` non-empty.

## Case 2 — edge, no notes (`extract.empty`)

- Request: a meeting where the persona only passed.
- Expected contract result: `{ ok: true, value: [] }`. `{"notes": []}` is a valid success, not `AI_EMPTY`.

## Case 3 — failure, quotes the user or bad shape (`extract.quotes_user`)

- Request: a transcript where the persona says a distinctive sentence; capture whether the model copies it.
- Expected contract result at the adapter: shape-valid drafts are returned as success (the adapter does not judge content);
  `src/domain/memory-note-filter.ts` must then drop any draft sharing `LimitsConfig.verbatimRunWords` consecutive words with a user share.
  A body with a missing `notes` key, an unknown `kind`, or non-string `text` → `AI_MALFORMED`.
