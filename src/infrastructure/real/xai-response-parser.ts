// FILE: src/infrastructure/real/xai-response-parser.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Validate raw xAI response bodies at the border before they become contract values.
// IMPLEMENTS: no seam; a border helper used only by xai-ai.ts (and by tests/parity/ai.parity.test.ts against captured fixtures)
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (pure parsing)
// INPUTS: the parsed JSON body as unknown
// OUTPUTS: parseGeneratedText, parseQualityScore, parseDraftNotes → Result<contract value, AiErrorCode>
// STATUS: TRANSLATED
// RULE: Required fields fail closed (AI_MALFORMED). Optional metadata (usage, id, model, system_fingerprint) is ignored, never required.
//       The parser never repairs content: no rounding, clamping, truncating or invented text.

import type { Result } from '../../contracts/result';
import type { AiErrorCode } from '../../contracts/errors';
import type { GeneratedText } from '../../contracts/seams/ai';
import type { QualityScore } from '../../contracts/quality';
import type { DraftNote } from '../../contracts/memory';

const SCORE_MIN = 0; // QualityScore: integers 0..10 (src/contracts/quality.ts).
const SCORE_MAX = 10;
const DOTS_ONLY = /^[.…]+$/; // '.' and the ellipsis character '…'; the same placeholder rule fixture-ai.ts applies.
// One fence around the whole content: an opening ``` (optionally tagged json) and a closing ``` at the very end.
const FENCED = /^```(?:json)?[ \t]*\r?\n?([\s\S]*?)\r?\n?[ \t]*```$/i;
const CONTENT_FILTER = 'content_filter';
const LENGTH = 'length'; // finish_reason when the model hit maxOutputTokens mid-answer (AUDIT W7).
// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern): Postgres stores neither. (AUDIT Gate 4 G1)
const UNSTORABLE = /[\u0000\p{Cs}]/u;

function fail<T>(code: AiErrorCode, message: string): Result<T, AiErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs: null } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScore(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= SCORE_MIN && value <= SCORE_MAX;
}

// SIGNATURE: readContent(body: unknown): Result<string, AiErrorCode>   (private)
function readContent(body: unknown): Result<string, AiErrorCode> {
// STEP 1: Require body.choices to be a non-empty array; else AI_MALFORMED.
	if (!isRecord(body) || !Array.isArray(body.choices) || body.choices.length === 0) {
		return fail('AI_MALFORMED', 'body has no choices');
	}
	const choice: unknown = body.choices[0];
	if (!isRecord(choice)) {
		return fail('AI_MALFORMED', 'first choice is not an object');
	}
// STEP 2: Read choices[0].message. A non-empty `refusal` string, or finish_reason 'content_filter', → AI_REFUSED.
	if (choice.finish_reason === CONTENT_FILTER) {
		return fail('AI_REFUSED', 'finish_reason content_filter');
	}
	const message = choice.message;
	if (!isRecord(message)) {
		return fail('AI_MALFORMED', 'first choice has no message object');
	}
	if (typeof message.refusal === 'string' && message.refusal.trim() !== '') {
		return fail('AI_REFUSED', 'message carries a refusal');
	}
// STEP 3: content must be a string; null or missing → AI_EMPTY; non-string → AI_MALFORMED.
	const content = message.content;
	if (content === null || content === undefined) {
		return fail('AI_EMPTY', 'message content is null or missing');
	}
	if (typeof content !== 'string') {
		return fail('AI_MALFORMED', 'message content is not a string');
	}
// STEP 4: Trim. '' → AI_EMPTY. finish_reason 'length' with content is still returned (the style checker and maxShareChars decide later).
//         Content holding U+0000 or a lone surrogate → AI_MALFORMED: it is rejected, never stripped (the parser does not repair content),
//         because Postgres cannot store it and the beat would fail on every retry. (Changed 2026-12-10, AUDIT Gate 4 G1)
//         (Changed 2026-12-11, AUDIT W7) finish_reason 'length' is now AI_MALFORMED, not returned: the text was cut off mid-thought, and BLUEPRINT
//         0.5 skips the character for AI_MALFORMED (a close summary falls back to closeSummaryFallback; extraction saves no notes). A cut JSON
//         score or note list fails the same way instead of being parsed by luck.
	const trimmed = content.trim();
	if (trimmed === '') {
		return fail('AI_EMPTY', 'message content is blank');
	}
	if (choice.finish_reason === LENGTH) {
		return fail('AI_MALFORMED', 'finish_reason length: the answer was cut off');
	}
	if (UNSTORABLE.test(trimmed)) {
		return fail('AI_MALFORMED', 'message content holds a NUL or a lone surrogate');
	}
// STEP 5: Return ok(trimmed content).
	return { ok: true, value: trimmed };
}

/** STEP 2-3 of the JSON parsers: strip exactly one surrounding fence, then JSON.parse in a guarded block. */
function parseJsonContent(content: string): Result<unknown, AiErrorCode> {
	const fenced = FENCED.exec(content);
	const inner = fenced === null ? content : (fenced[1] ?? '');
	try {
		return { ok: true, value: JSON.parse(inner) as unknown };
	} catch {
		return fail('AI_MALFORMED', 'content is not one JSON value');
	}
}

// SIGNATURE: parseGeneratedText(body: unknown): Result<GeneratedText, AiErrorCode>
export function parseGeneratedText(body: unknown): Result<GeneratedText, AiErrorCode> {
// STEP 1: readContent; pass its error through.
	const content = readContent(body);
	if (!content.ok) {
		return content;
	}
// STEP 2: Reject placeholder output: content made only of dots/ellipsis characters → AI_EMPTY (never ship '...').
	if (DOTS_ONLY.test(content.value)) {
		return fail('AI_EMPTY', 'content is only placeholder dots');
	}
// STEP 3: Return ok { text }.
	return { ok: true, value: { text: content.value } };
}

// SIGNATURE: parseQualityScore(body: unknown): Result<QualityScore, AiErrorCode>
export function parseQualityScore(body: unknown): Result<QualityScore, AiErrorCode> {
// STEP 1: readContent; pass its error through.
	const content = readContent(body);
	if (!content.ok) {
		return content;
	}
// STEP 2: Strip exactly one surrounding ```json ... ``` (or ``` ... ```) fence if present; nothing else is stripped.
// STEP 3: JSON.parse inside a guarded block; parse failure → AI_MALFORMED.
	const parsed = parseJsonContent(content.value);
	if (!parsed.ok) {
		return parsed;
	}
// STEP 4: Require an object with authenticity and voiceConsistency as integers 0..10 (Number.isInteger) and therapySpeakDetected boolean.
//         Strings, floats, out-of-range, missing keys → AI_MALFORMED. Extra keys are ignored.
	const score = parsed.value;
	if (!isRecord(score) || !isScore(score.authenticity) || !isScore(score.voiceConsistency) || typeof score.therapySpeakDetected !== 'boolean') {
		return fail('AI_MALFORMED', 'score is not integers 0..10 with a boolean');
	}
// STEP 5: Return ok { authenticity, voiceConsistency, therapySpeakDetected }.
	return { ok: true, value: { authenticity: score.authenticity, voiceConsistency: score.voiceConsistency, therapySpeakDetected: score.therapySpeakDetected } };
}

// SIGNATURE: parseDraftNotes(body: unknown): Result<readonly DraftNote[], AiErrorCode>
export function parseDraftNotes(body: unknown): Result<readonly DraftNote[], AiErrorCode> {
// STEP 1: readContent; pass its error through. STEP 2: strip one fence; JSON.parse; failure → AI_MALFORMED.
	const content = readContent(body);
	if (!content.ok) {
		return content;
	}
	const parsed = parseJsonContent(content.value);
	if (!parsed.ok) {
		return parsed;
	}
// STEP 3: Require { notes: array }. Each element: kind 'theme'|'callback', aboutSlug string|null, text string non-empty after trim.
//         One bad element → AI_MALFORMED for the whole body (no silent dropping). [] → ok([]).
//         A text or aboutSlug that JSON-decodes to U+0000 or a lone surrogate (a \u escape) is a bad element → AI_MALFORMED. (Changed 2026-12-10, AUDIT Gate 4 G1)
	if (!isRecord(parsed.value) || !Array.isArray(parsed.value.notes)) {
		return fail('AI_MALFORMED', 'body is not an object with a notes array');
	}
	const drafts: DraftNote[] = [];
	for (const item of parsed.value.notes as readonly unknown[]) {
		if (!isRecord(item) || (item.kind !== 'theme' && item.kind !== 'callback')) {
			return fail('AI_MALFORMED', 'note has an unknown kind');
		}
		const aboutSlug = item.aboutSlug;
		const storable = typeof item.text === 'string' && !UNSTORABLE.test(item.text) && (typeof aboutSlug !== 'string' || !UNSTORABLE.test(aboutSlug));
		if (!(aboutSlug === null || typeof aboutSlug === 'string') || typeof item.text !== 'string' || item.text.trim() === '' || !storable) {
			return fail('AI_MALFORMED', 'note has a bad aboutSlug or empty text');
		}
// STEP 4: Return ok(drafts with trimmed text). Content judgement (quoting the user) belongs to src/domain/memory-note-filter.ts, not here.
		// The slug is only shape-checked here; memory-note-filter.ts decides whether it names a seated character.
		drafts.push({ kind: item.kind, aboutSlug: aboutSlug as DraftNote['aboutSlug'], text: item.text.trim() });
	}
	return { ok: true, value: drafts };
}
