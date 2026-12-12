// FILE: src/domain/user-text-validator.ts
// LAYER: 1 - Domain
// PURPOSE: Validate one untrusted text field carried by a user intent.
// ALLOWED IMPORTS: ../contracts/result.ts, ../contracts/errors.ts (DomainErrorCode), ../contracts/config.ts (LimitsConfig, RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: raw: unknown (the share text or the topic from the intent body); limits: LimitsConfig (maxShareInputChars); roomCopy: RoomCopyConfig (topicOptions)
// OUTPUTS: validateShareText -> Result<string, 'SHARE_TEXT_INVALID'> (direction characters removed, AUDIT R15-2); withoutDirectionCharacters -> string; validateTopic -> Result<string, 'TOPIC_INVALID'>; trimShareText -> string (STEP 2's normalizing alone, so submit-user-share can classify the exact text it would store before any check; added 2026-12-11, AUDIT X1)
// STATUS: TRANSLATED

// SIGNATURE: validateShareText(raw: unknown, limits: LimitsConfig): Result<string, Extract<DomainErrorCode, 'SHARE_TEXT_INVALID'>>; validateTopic(raw: unknown, roomCopy: RoomCopyConfig): Result<string, Extract<DomainErrorCode, 'TOPIC_INVALID'>>
// SIGNATURE: trimShareText(raw: string): string

import type { Result } from '../contracts/result';
import type { DomainErrorCode } from '../contracts/errors';
import type { LimitsConfig, RoomCopyConfig } from '../contracts/config';

// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern): Postgres stores neither.
const UNSTORABLE = /[\u0000\p{Cs}]/u;

export function validateShareText(raw: unknown, limits: LimitsConfig): Result<string, Extract<DomainErrorCode, 'SHARE_TEXT_INVALID'>> {

// STEP 1: validateShareText: if raw is not a string -> err SHARE_TEXT_INVALID.
	if (typeof raw !== 'string') return fail('SHARE_TEXT_INVALID');
// STEP 2: Normalize line endings to '\n', trim the ends, keep inner newlines (people write in paragraphs). Do not collapse inner whitespace; the person's words are stored as written.
	// (Changed 2026-12-12, AUDIT R15-2, R16-1) Direction characters (Unicode Bidi_Control) are removed (in trimShareText) before the ends are
	// trimmed, so stored text always shows in the order it is written and read, and is exactly the text submit-user-share classified.
	const text = trimShareText(raw);
// STEP 3: If the trimmed text is '' -> err SHARE_TEXT_INVALID. If its length > limits.maxShareInputChars -> err SHARE_TEXT_INVALID (reject, never truncate the person's words).
//         Text holding U+0000 or a lone surrogate -> err SHARE_TEXT_INVALID too, because Postgres cannot store either and would refuse the commit on every retry. (Changed 2026-12-10, AUDIT Gate 4 G1)
	if (text.length === 0 || text.length > limits.maxShareInputChars) return fail('SHARE_TEXT_INVALID');
	if (UNSTORABLE.test(text)) return fail('SHARE_TEXT_INVALID');
//         (Changed 2026-12-11, AUDIT X1) These checks no longer come first: submit-user-share classifies trimShareText(raw) for safety before calling this, so a crisis line in a share refused here as too long or invalid still starts crisis support (the refused text is never stored).
// STEP 4: Return ok(trimmed). The failure message is a fixed code-only message; the person's text is never put into Failure.message.
	return { ok: true, value: text };
}
// STEP 5: validateTopic: if raw is not a string -> err TOPIC_INVALID. Compare against roomCopy.topicOptions with exact string equality (no trim, no case folding: the browser sends back an option it was given).
export function validateTopic(raw: unknown, roomCopy: RoomCopyConfig): Result<string, Extract<DomainErrorCode, 'TOPIC_INVALID'>> {
	if (typeof raw !== 'string') return fail('TOPIC_INVALID');
	const option = roomCopy.topicOptions.find((candidate) => candidate === raw);
// STEP 6: No match -> err TOPIC_INVALID. Match -> ok(the configured option string), so the stored topic is always the config's own copy.
	if (option === undefined) return fail('TOPIC_INVALID');
	return { ok: true, value: option };
}
/** (Added 2026-12-12, AUDIT R15-2) The text with every direction mark, embedding, override and isolate character removed. */
export function withoutDirectionCharacters(text: string): string {
	return text.replace(/\p{Bidi_Control}/gu, String());
}
/** STEP 2's normalizing alone: line endings to '\n', ends trimmed. Exported so the safety check reads exactly the text this validator would accept. */
export function trimShareText(raw: string): string {
	return withoutDirectionCharacters(raw.replace(/\r\n?/gu, '\n')).trim(); // (Changed 2026-12-12, AUDIT R16-1: direction characters removed)
}
// STEP 7: retryAfterMs is always null on these failures.
function fail<E extends Extract<DomainErrorCode, 'SHARE_TEXT_INVALID' | 'TOPIC_INVALID'>>(code: E): Result<string, E> {
	return { ok: false, error: { code, message: code, retryAfterMs: null } };
}
