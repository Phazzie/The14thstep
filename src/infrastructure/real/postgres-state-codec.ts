// FILE: src/infrastructure/real/postgres-state-codec.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Validate the MeetingState value held in the meetings.state jsonb column at the border.
// IMPLEMENTS: no seam; a border check used by postgres-row-codec.ts (on every meeting read) and postgres-beat-commit.ts (on every nextState before BEGIN)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./uuid-shape.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (pure parsing)
// INPUTS: value: unknown (the parsed jsonb)
// OUTPUTS: decodeMeetingState(value): Result<MeetingState, 'CORRUPT_RECORD'>
// STATUS: AUDITED
// RULE: Every MeetingState field is required. A missing, extra-typed or malformed field = CORRUPT_RECORD whose message names the field path,
//       never its value. No field has a default; the codec never coerces, rounds or repairs. Semantic rules beyond shape and the ranges the
//       contracts state belong to domain (STATE_INVALID), not here.
// ENUMS: one local readonly list per contract union (MeetingStatus, MeetingPhase, Interaction, RoomLineKey, GatePromptKey, ConditionKey,
//        Beat kind, SafetyLevel, closeReason), each typed with `satisfies readonly Union[]` so a new contract member fails to compile here.
//        A CharacterSlug is a CoreCharacterSlug or a string starting 'visitor-' with at least one more character.

// SIGNATURE: decodeMeetingState(value: unknown): Result<MeetingState, 'CORRUPT_RECORD'>
// STEP 1: Require a non-null object with schemaVersion exactly 1.
// STEP 2: version integer >= 0; status one of 'active' | 'in_crisis' | 'finished'; phase a known MeetingPhase.
// STEP 3: plan: array; decode each element with decodePlannedStep. cursor: integer 0..plan.length.
// STEP 4: activeBeat: null, or decodeBeat.
// STEP 5: topic: string or null. hardQuestionAsked: boolean.
// STEP 6: gateOutcomes: array, each { cursor integer >= 0, outcome 'spoken' | 'passed' | 'auto_passed', entryId UUID v4 when spoken else null,
//         meaningful boolean, false unless spoken }, strictly ascending by cursor.
// STEP 7: lastCharacterSpeaker and lastNonChairSpeaker: CharacterSlug or null.
// STEP 8: pendingHeavyAck: null, or { entryId UUID v4, cursor integer >= 0 }.
// STEP 9: crisis: decodeCrisisState.
// STEP 10: summaryEntryId: UUID v4 or null. closeReason: 'plan_completed' | 'stayed_with_support' | null.
//          intakeSafetyLevel: 'normal' | 'heavy' | 'crisis'.
// STEP 11: expansionAttemptedEntryIds: array of UUID v4 strings with no duplicates.
// STEP 12: lastActivityAt: integer > 0.
// STEP 13: Return ok with a new object built from the checked values only (unknown extra keys are not carried over, so a round trip is exact).

// SIGNATURE: decodePlannedStep(value: unknown, depth: 0 | 1): Result<PlannedStep, 'CORRUPT_RECORD'>   (private)
// STEP 1: Require an object with a known phase and step one of room_line | character_share | character_action | user_gate | topic_choice |
//         conditional | close_meeting.
// STEP 2: room_line: lineKey a known RoomLineKey; subjectSlug CharacterSlug or null.
// STEP 3: character_share: interaction a known Interaction; speaker { by:'slug', slug } | { by:'parallel_story_or', fallback } |
//         { by:'last_non_chair_speaker', fallback }, every slug a CharacterSlug.
// STEP 4: character_action: slug CharacterSlug; actionIndex integer >= 0.
// STEP 5: user_gate: gate 'introduction' | 'share'; promptKey a known GatePromptKey. topic_choice: phase must be 'topic'.
//         close_meeting: phase must be 'closing'.
// STEP 6: conditional: only at depth 0; condition a known ConditionKey; then decoded at depth 1 (a nested conditional = CORRUPT_RECORD).

// SIGNATURE: decodeBeat(value: unknown): Result<Beat, 'CORRUPT_RECORD'>   (private)
// STEP 1: Require id non-empty string, cursor integer >= 0, a known phase, pauseAfterMs integer >= 0, and kind one of the nine Beat kinds.
// STEP 2: character_share: slug CharacterSlug, interaction known. room_line: lineKey known, subjectSlug CharacterSlug or null.
//         character_action: slug, actionIndex integer >= 0.
// STEP 3: user_gate: gate 'introduction' | 'share', promptKey known, passAllowed boolean, autoPass boolean.
// STEP 4: crisis_support and crisis_choice: trigger decoded with decodeCrisisTrigger (null not allowed).
// STEP 5: topic_choice, close_meeting, finished: no further fields.

// SIGNATURE: decodeCrisisState(value: unknown): Result<CrisisState, 'CORRUPT_RECORD'>   (private)
// STEP 1: Require active boolean, trigger null or decodeCrisisTrigger, resumeCursor integer >= 0 or null, resourcesExpanded boolean,
//         intakeHandled boolean, supportShown boolean, supportCount integer >= 0. All seven fields, with the meanings in contracts/safety.ts.

// SIGNATURE: decodeCrisisTrigger(value: unknown): Result<CrisisTrigger, 'CORRUPT_RECORD'>   (private)
// STEP 1: { source:'intake' } | { source:'help_request' } | { source:'user_share', entryId UUID v4 } exactly; anything else = CORRUPT_RECORD.
