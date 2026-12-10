// FILE: src/domain/beat-resolver.ts
// LAYER: 1 - Domain
// PURPOSE: Resolve the step at the cursor into the one beat the room shows next.
// ALLOWED IMPORTS: ../contracts/beat.ts, ../contracts/meeting.ts, ../contracts/character.ts, ../contracts/config.ts (MeetingFlowConfig, PauseConfig), ../contracts/result.ts, ../contracts/errors.ts, ./beat-id.ts, ./condition-evaluator.ts, ./speaker-rule-resolver.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: record: MeetingRecord; latestMeaningfulUserText: string | null (caller loads it from the entry of the last GateOutcomeFact with meaningful true; crisis-classified shares are never meaningful); flow: MeetingFlowConfig; pauses: PauseConfig
// OUTPUTS: Result<{ beat: Beat; skippedConditionCursors: readonly number[] }, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>
// STATUS: AUDITED
// NOTE: Planned size ~140 executable lines; crisis and heavy-ack branches stay here because they decide which beat id is current.

// SIGNATURE: resolveBeat(record: MeetingRecord, latestMeaningfulUserText: string | null, flow: MeetingFlowConfig, pauses: PauseConfig): Result<{ beat: Beat; skippedConditionCursors: readonly number[] }, Extract<DomainErrorCode, 'CURSOR_OUT_OF_RANGE' | 'STATE_INVALID'>>

// STEP 1: Validate: state.schemaVersion is 1, else STATE_INVALID; 0 <= cursor <= plan.length, else CURSOR_OUT_OF_RANGE. status 'in_crisis' must match crisis.active true, and status 'finished' must match cursor === plan.length; any other pairing is STATE_INVALID.
// STEP 2: Crisis first: if state.crisis.active, ignore the planned step. resumeCursor must be an integer 0..plan.length - 1 and trigger non-null, else STATE_INVALID. supportShown false -> Beat crisis_support { trigger } with id beat-id.crisisSupportId(resumeCursor, supportCount). supportShown true -> Beat crisis_choice { trigger } with id beat-id.crisisChoiceId(resumeCursor, supportCount). cursor on the beat = resumeCursor; phase = plan[resumeCursor].phase (the interrupted step's phase).
// STEP 3: Finished: if cursor === plan.length, return the 'finished' beat with id beat-id.formatBeatId(plan.length, 'finished', 'room') and phase 'finished', whatever the status. The resolver never returns MEETING_FINISHED; only intent-guard.ts does, for intents that arrive after status 'finished'.
// STEP 4: Heavy acknowledgment interrupt: if state.pendingHeavyAck is set, its cursor must equal state.cursor (else STATE_INVALID). Return character_share { slug: flow.chairSlug, interaction: 'heavy_ack' } at that cursor with id beat-id.heavyAckId(cursor, entryId). The planned step at this cursor waits until the ack completes or is skipped.
// STEP 5: Conditional steps: starting at state.cursor, while plan[c] is a 'conditional', evaluate it with condition-evaluator.ts. True -> resolve its `then` step at cursor c. False -> append c to skippedConditionCursors and look at c + 1. If c reaches plan.length, return the finished beat of STEP 3 with the skips so far.
// STEP 6: Skips are durable through the caller, never re-evaluated: the caller turns each skipped cursor c into { key: { meetingId, beatId: beat-id.skipBeatId(c, plan[c].condition) }, outcome: { kind: 'condition_skipped' } } in CommitBeatInput.skipOutcomes, and sets nextState.cursor = beat.cursor in the same commit that persists the beat.
// STEP 7: Map the step at cursor c to a beat whose cursor is c. room_line -> Beat room_line { lineKey, subjectSlug }. character_action -> Beat character_action { slug, actionIndex }. topic_choice -> Beat topic_choice. close_meeting -> Beat close_meeting. Ids from beat-id.formatBeatId with the subject rules in beat-id.ts STEP 2.
// STEP 8: character_share -> resolve the speaker with speaker-rule-resolver.ts. nextPlannedSpeaker = the slug of the first character_share step after c (looking through a conditional's `then`) when that step uses a 'slug' rule, else null. Beat { kind: 'character_share', slug, interaction }.
// STEP 9: user_gate -> Beat { gate, promptKey, passAllowed: gate === 'share', autoPass: gate === 'share' && intake.listeningOnly }. The introduction gate never auto-passes and never allows pass.
// STEP 10: pauseAfterMs: pauses.afterRoomLineMs[lineKey] when the beat is a room_line and the key is present; otherwise pauses.afterBeatMs[beat.kind]. No literal durations here.
// STEP 11: phase on a plan beat = that planned step's phase.
// STEP 12: Determinism and idempotency: the result depends only on the stored record and the stored latest user text, so two requests for the same cursor build the same BeatId. The browser never decides a speaker or order.
// STEP 13: This function never mutates the record; the caller persists the returned beat in state.activeBeat before any broadcast.
