// FILE: src/infrastructure/real/postgres-row-codec.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Convert database rows to contract values at the border, failing closed on any malformed column.
// IMPLEMENTS: no seam; a border helper used only by postgres-meeting-store.ts, postgres-beat-commit.ts and postgres-memory-store.ts
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-state-codec.ts, ./uuid-shape.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (pure parsing)
// INPUTS: raw rows as unknown (objects returned by the postgres driver); contract values to encode
// OUTPUTS: decodeMeetingRow, decodeEntryRow, decodeOutcomeJson, decodeNoteRow → Result<contract value, 'CORRUPT_RECORD'>;
//          encodeMeetingRow, encodeEntryRow, encodeOutcomeJson, encodeNoteRow → plain column objects for INSERT/UPDATE
// STATUS: AUDITED
// RULE: Every contract field is required. A missing or malformed column or field = CORRUPT_RECORD whose message names the column or field
//       path, never its value. Nothing defaults, nothing is coerced. schemaVersion other than 1 = CORRUPT_RECORD until a migration step is
//       added here and noted in BLUEPRINT 0. Unknown extra keys inside jsonb are not carried over, so decode(encode(x)) equals x exactly.
// ENUMS: local readonly lists per contract union (EntryKind, Interaction, SeatRole, CleanTimeChoice, MoodChoice, SkipReason, BeatOutcome kind,
//        MemoryNoteKind), each typed with `satisfies readonly Union[]` so a new contract member fails to compile here.
// INTEGERS: bigint columns (created_at, last_used_at, last_activity_at) may arrive as number, bigint or numeric string; each must parse to a
//           safe integer, else CORRUPT_RECORD.

// SIGNATURE: decodeMeetingRow(row: unknown): Result<MeetingRecord, 'CORRUPT_RECORD'>
// STEP 1: Require a non-null object with columns id, owner_id, created_at, seed, intake, roster, state, version, last_activity_at.
// STEP 2: id and owner_id: lowercase UUID v4 (uuid-shape). seed: 64 lowercase hex. created_at: integer > 0.
// STEP 3: intake: schemaVersion 1; displayName string of length >= 1; cleanTime a known CleanTimeChoice; mood a known MoodChoice
//         (unknown values are CORRUPT_RECORD, never coerced); mindText string ('' allowed); listeningOnly boolean.
// STEP 4: roster: schemaVersion 1; seats array of { slug CharacterSlug, seatOrder integer >= 0 strictly ascending, role chair|reader|member|visitor },
//         slugs unique, exactly one chair at seatOrder 0; visitorProfiles array, each a full CharacterProfile (every field of
//         contracts/character.ts present with its type, tier 'visitor', voiceExamples exactly three non-empty strings, actionLines a string
//         array) whose slug is a visitor seat; speakingOrder an array that holds every non-chair seat slug exactly once.
// STEP 5: state: decodeMeetingState (postgres-state-codec.ts); its failure passes through.
// STEP 6: The version column must equal state.version and last_activity_at must equal state.lastActivityAt; a mismatch = CORRUPT_RECORD.
// STEP 7: Return ok(MeetingRecord) built from the checked values only.

// SIGNATURE: decodeEntryRow(row: unknown): Result<TranscriptEntry, 'CORRUPT_RECORD'>
// STEP 1: Require id, meeting_id, beat_id, sequence, speaker (jsonb), kind, interaction, text, crisis_flagged, parent_entry_id,
//         quality (jsonb|null), created_at, schema_version.
// STEP 2: id and meeting_id UUID v4; beat_id non-empty string; sequence integer >= 1; schema_version 1; created_at integer > 0.
// STEP 3: kind one of the seven EntryKinds ('character_share', 'user_share', 'room_line', 'action', 'crisis_script', 'expansion',
//         'closing_summary'); text string of length >= 1 ('crisis_script' text may hold '\n' between responder lines; it is not split here).
// STEP 4: crisis_flagged boolean; must be true for kind 'crisis_script' and false for every kind other than 'user_share' and 'crisis_script'.
// STEP 5: parent_entry_id UUID v4 when kind = 'expansion', else null.
// STEP 6: speaker exactly { kind:'character', slug: CharacterSlug } | { kind:'user' } | { kind:'room' } (the contract field is `kind`).
// STEP 7: quality: null, or { authenticity integer 0..10, voiceConsistency integer 0..10, therapySpeakDetected boolean }.
// STEP 8: interaction: a known Interaction (local list typed `satisfies readonly Interaction[]`) when kind is 'character_share' or
//         'expansion'; null for every other kind. Anything else = CORRUPT_RECORD.
// STEP 9: Return ok(TranscriptEntry) with crisisFlagged taken from crisis_flagged and interaction from interaction.

// SIGNATURE: decodeOutcomeJson(value: unknown): Result<BeatOutcome, 'CORRUPT_RECORD'>
// STEP 1: Require an object whose kind is one of the EIGHT BeatOutcome kinds; an unknown kind = CORRUPT_RECORD.
// STEP 2: Check that kind's fields exactly:
//         entries_added: entryIds non-empty array of UUID v4. character_skipped: slug CharacterSlug, reason a known SkipReason.
//         user_passed: none. topic_chosen: topic string of length >= 1. condition_skipped: none. crisis_resumed: none.
//         stayed_with_support: none. meeting_closed: summaryEntryId UUID v4 or null, notesSaved integer >= 0.
// STEP 3: Return ok(BeatOutcome) built from the checked fields only.

// SIGNATURE: decodeNoteRow(row: unknown): Result<MemoryNote, 'CORRUPT_RECORD'>
// STEP 1: Require id, owner_id, meeting_id (all UUID v4), kind theme|callback, about_slug CharacterSlug or null, text string of length >= 1,
//         created_at integer > 0, times_used integer >= 0, last_used_at integer > 0 or null, schema_version 1.
// STEP 2: Return ok(MemoryNote).

// SIGNATURE: encodeMeetingRow / encodeEntryRow / encodeOutcomeJson / encodeNoteRow (contract value → column object)
// STEP 1: Map camelCase fields to snake_case columns: meetings gets version = state.version and last_activity_at = state.lastActivityAt;
//         transcript_entries gets crisis_flagged = entry.crisisFlagged and interaction = entry.interaction; jsonb columns get the plain contract object (the driver serialises it).
// STEP 2: Never add, rename or drop a field beyond the column mapping. The parity suite round-trips one value of every contract variant
//         (each EntryKind, each Speaker kind, all eight BeatOutcome kinds, each Beat and PlannedStep variant, a crisis state, a stay close)
//         and asserts decode(encode(x)) deep-equals x.
