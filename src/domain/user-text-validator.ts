// FILE: src/domain/user-text-validator.ts
// LAYER: 1 - Domain
// PURPOSE: Validate one untrusted text field carried by a user intent.
// ALLOWED IMPORTS: ../contracts/result.ts, ../contracts/errors.ts (DomainErrorCode), ../contracts/config.ts (LimitsConfig, RoomCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: raw: unknown (the share text or the topic from the intent body); limits: LimitsConfig (maxShareInputChars); roomCopy: RoomCopyConfig (topicOptions)
// OUTPUTS: validateShareText -> Result<string, 'SHARE_TEXT_INVALID'>; validateTopic -> Result<string, 'TOPIC_INVALID'>
// STATUS: AUDITED

// SIGNATURE: validateShareText(raw: unknown, limits: LimitsConfig): Result<string, Extract<DomainErrorCode, 'SHARE_TEXT_INVALID'>>; validateTopic(raw: unknown, roomCopy: RoomCopyConfig): Result<string, Extract<DomainErrorCode, 'TOPIC_INVALID'>>

// STEP 1: validateShareText: if raw is not a string -> err SHARE_TEXT_INVALID.
// STEP 2: Normalize line endings to '\n', trim the ends, keep inner newlines (people write in paragraphs). Do not collapse inner whitespace; the person's words are stored as written.
// STEP 3: If the trimmed text is '' -> err SHARE_TEXT_INVALID. If its length > limits.maxShareInputChars -> err SHARE_TEXT_INVALID (reject, never truncate the person's words).
// STEP 4: Return ok(trimmed). The failure message is a fixed code-only message; the person's text is never put into Failure.message.
// STEP 5: validateTopic: if raw is not a string -> err TOPIC_INVALID. Compare against roomCopy.topicOptions with exact string equality (no trim, no case folding: the browser sends back an option it was given).
// STEP 6: No match -> err TOPIC_INVALID. Match -> ok(the configured option string), so the stored topic is always the config's own copy.
// STEP 7: retryAfterMs is always null on these failures.
