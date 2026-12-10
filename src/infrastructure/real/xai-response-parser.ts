// FILE: src/infrastructure/real/xai-response-parser.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Validate raw xAI response bodies at the border before they become contract values.
// IMPLEMENTS: no seam; a border helper used only by xai-ai.ts (and by tests/parity/ai.parity.test.ts against captured fixtures)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (pure parsing)
// INPUTS: the parsed JSON body as unknown
// OUTPUTS: parseGeneratedText, parseQualityScore, parseDraftNotes → Result<contract value, AiErrorCode>
// STATUS: AUDITED
// RULE: Required fields fail closed (AI_MALFORMED). Optional metadata (usage, id, model, system_fingerprint) is ignored, never required.
//       The parser never repairs content: no rounding, clamping, truncating or invented text.

// SIGNATURE: readContent(body: unknown): Result<string, AiErrorCode>   (private)
// STEP 1: Require body.choices to be a non-empty array; else AI_MALFORMED.
// STEP 2: Read choices[0].message. A non-empty `refusal` string, or finish_reason 'content_filter', → AI_REFUSED.
// STEP 3: content must be a string; null or missing → AI_EMPTY; non-string → AI_MALFORMED.
// STEP 4: Trim. '' → AI_EMPTY. finish_reason 'length' with content is still returned (the style checker and maxShareChars decide later).
// STEP 5: Return ok(trimmed content).

// SIGNATURE: parseGeneratedText(body: unknown): Result<GeneratedText, AiErrorCode>
// STEP 1: readContent; pass its error through.
// STEP 2: Reject placeholder output: content made only of dots/ellipsis characters → AI_EMPTY (never ship '...').
// STEP 3: Return ok { text }.

// SIGNATURE: parseQualityScore(body: unknown): Result<QualityScore, AiErrorCode>
// STEP 1: readContent; pass its error through.
// STEP 2: Strip exactly one surrounding ```json ... ``` (or ``` ... ```) fence if present; nothing else is stripped.
// STEP 3: JSON.parse inside a guarded block; parse failure → AI_MALFORMED.
// STEP 4: Require an object with authenticity and voiceConsistency as integers 0..10 (Number.isInteger) and therapySpeakDetected boolean.
//         Strings, floats, out-of-range, missing keys → AI_MALFORMED. Extra keys are ignored.
// STEP 5: Return ok { authenticity, voiceConsistency, therapySpeakDetected }.

// SIGNATURE: parseDraftNotes(body: unknown): Result<readonly DraftNote[], AiErrorCode>
// STEP 1: readContent; pass its error through. STEP 2: strip one fence; JSON.parse; failure → AI_MALFORMED.
// STEP 3: Require { notes: array }. Each element: kind 'theme'|'callback', aboutSlug string|null, text string non-empty after trim.
//         One bad element → AI_MALFORMED for the whole body (no silent dropping). [] → ok([]).
// STEP 4: Return ok(drafts with trimmed text). Content judgement (quoting the user) belongs to src/domain/memory-note-filter.ts, not here.
