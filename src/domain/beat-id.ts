// FILE: src/domain/beat-id.ts
// LAYER: 1 - Domain
// PURPOSE: Format the stable beat id for one moment of one meeting.
// ALLOWED IMPORTS: ../contracts/ids.ts (BeatId, EntryId), ../contracts/beat.ts (BeatKind, ConditionKey)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: cursor: number (integer >= 0); kind: a plan BeatKind; subject: string (slug, line key, gate, or 'room'); supportCount: number (CrisisState.supportCount); entryId: EntryId; condition: ConditionKey
// OUTPUTS: BeatId strings in the exact formats documented in contracts/ids.ts
// STATUS: AUDITED

// SIGNATURE: formatBeatId(cursor: number, kind: Exclude<BeatKind, 'crisis_support' | 'crisis_choice'>, subject: string): BeatId; crisisSupportId(resumeCursor: number, supportCount: number): BeatId; crisisChoiceId(resumeCursor: number, supportCount: number): BeatId; heavyAckId(cursor: number, entryId: EntryId): BeatId; skipBeatId(cursor: number, condition: ConditionKey): BeatId; expansionClaimId(parentEntryId: EntryId): BeatId

// STEP 1: formatBeatId joins cursor, kind and subject with ':' as `${cursor}:${kind}:${subject}`. The ':' separator and the 'heavy_ack', 'skip' and 'expand' markers are format discriminators declared in contracts/ids.ts, not tunable copy.
// STEP 2: Subject by plan beat kind (the caller passes it): character_share -> slug; room_line -> lineKey, plus ':' + subjectSlug for greet_character so two greetings never collide; character_action -> slug; user_gate -> gate; topic_choice / close_meeting / finished -> 'room'. The finished beat is formatBeatId(plan.length, 'finished', 'room').
// STEP 3: crisisSupportId returns `${resumeCursor}:crisis_support:${supportCount + 1}` (the count markSupportShown will set). crisisChoiceId returns `${resumeCursor}:crisis_choice:${supportCount}` (the count after support was shown). So a support beat and its choice share one number, and a second crisis in the same meeting gets new ids that are never replayed as the first (contracts/safety.ts).
// STEP 4: heavyAckId returns `${cursor}:heavy_ack:${entryId}`, where cursor is PendingHeavyAck.cursor and entryId is the heavy user share.
// STEP 5: skipBeatId returns `${cursor}:skip:${condition}`, the key of the condition_skipped outcome a caller puts in CommitBeatInput.skipOutcomes. The kind segment is exactly 'skip'.
// STEP 6: expansionClaimId returns `expand:${parentEntryId}`, the claim key and entry beatId used by expand-share.ts.
// STEP 7: Ownership: contracts/ids.ts says every BeatId is built only by this file. Every file that needs a BeatId (beat-resolver.ts, application workflows, tests) calls these functions; nothing else formats one. check-boundaries can flag any other ':'-joined id.
// STEP 8: Pure string assembly; cannot fail. Inputs are validated contract values.
