// FILE: src/application/choose-topic.ts
// LAYER: 2 - Application
// PURPOSE: Record the chosen topic at the topic beat.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/user-text-validator.ts, ../domain/beat-completion.ts, ../domain/beat-resolver.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; intent: choose_topic intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: TOPIC_INVALID, WRONG_BEAT_KIND, STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: chooseTopic(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

// STEP 1: Confirm activeBeat.kind is 'topic_choice', else WRONG_BEAT_KIND.
// STEP 2: Validate intent.topic with user-text-validator.validateTopic(intent.topic, deps.roomCopy): an exact match of one configured option, else TOPIC_INVALID. No free text becomes a topic.
// STEP 3: Read now = deps.clock.now() (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE).
// STEP 4: Outcome { kind: 'topic_chosen', topic }. Compute nextState with beat-completion.completeBeat(state, beat, outcome, [], null, now, deps.flow), which sets state.topic and advances the cursor; version is left unchanged.
// STEP 5: Next-beat rule (D7): latestText = the text of the entry named by nextState's last meaningful GateOutcomeFact (deps.meetings.loadEntry; none, or a crisisFlagged entry, -> null). Call beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses); set nextState.activeBeat = beat and nextState.cursor = beat.cursor; turn each skippedConditionCursors entry c into skipOutcomes { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } }. loadEntry STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE, any other storage code -> SERVICE_UNAVAILABLE.
// STEP 6: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [], skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
// STEP 7: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'topic_choice' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo STEPs 4-6 on the reloaded record, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY -> reload and return ok replayed.
// STEP 8: Return ok({ version: committed.state.version, replayed: false }).
