// FILE: src/application/pass-user-gate.ts
// LAYER: 2 - Application
// PURPOSE: Record a pass (or listening-only auto pass) at a share gate.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/beat-completion.ts, ../domain/beat-resolver.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; mode: 'passed' | 'auto_passed'; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: PASS_NOT_ALLOWED, WRONG_BEAT_KIND, STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: passUserGate(deps, record, mode, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

// STEP 1: Confirm activeBeat is a user_gate. gate 'introduction' -> PASS_NOT_ALLOWED. mode 'auto_passed' requires beat.autoPass true; mode 'passed' requires passAllowed true; otherwise WRONG_BEAT_KIND. The expected beat for the retry rule is this activeBeat's id.
// STEP 2: Read now = deps.clock.now() (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE). No ids are needed: a pass writes no entry.
// STEP 3: Outcome { kind: 'user_passed' }. Compute nextState with beat-completion.completeBeat(state, beat, outcome, [], null, now, deps.flow); it records GateOutcomeFact { outcome: beat.autoPass ? 'auto_passed' : 'passed', entryId: null, meaningful: false } and leaves version unchanged.
// STEP 4: Next-beat rule (D7): latestText = the text of the entry named by nextState's last meaningful GateOutcomeFact (deps.meetings.loadEntry; none, or a crisisFlagged entry, -> null). Call beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses); set nextState.activeBeat = beat and nextState.cursor = beat.cursor; turn each skippedConditionCursors entry c into skipOutcomes { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } }. loadEntry STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE, any other storage code -> SERVICE_UNAVAILABLE.
// STEP 5: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [], skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
// STEP 6: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'user_gate' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo STEPs 1-5 on the reloaded record, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY -> reload and return ok replayed.
// STEP 7: Return ok({ version: committed.state.version, replayed: false }).
