// FILE: src/application/enter-crisis.ts
// LAYER: 2 - Application
// PURPOSE: Move the meeting into crisis support when the person asks for help.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/safety.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/crisis-transition.ts, ../domain/beat-resolver.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; trigger: CrisisTrigger ({ source: 'help_request' }); broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: MEETING_FINISHED, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED
// NOTE: Share-triggered crisis is applied inside submit-user-share.ts and intake crisis inside meeting-factory (via start-meeting.ts), through the same crisis-transition.enterCrisis rule; this file serves the help request.

// SIGNATURE: enterCrisis(deps, record, trigger, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

// STEP 1: Status 'finished' never reaches here (intent-guard returns MEETING_FINISHED). ask_for_help carries no key and is otherwise always allowed.
// STEP 2: Idempotent without a key: if state.crisis.active is already true, return ok({ version: state.version, replayed: true }) with no commit. A double click enters crisis once; a second press never stacks support or moves resumeCursor. After a resume crisis.active is false again, so a later press enters crisis anew (supportCount keeps counting, so its beat ids are new).
// STEP 3: Read now = deps.clock.now() (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE).
// STEP 4: Compute nextState with crisis-transition.enterCrisis(state, trigger, now). Every crisis field takes exactly the meaning in contracts/safety.ts (for a help request resumeCursor is the interrupted active beat's cursor); this file sets none of them itself, and the version is left unchanged.
// STEP 5: In-flight claims: this request holds no claim, so it has none to release. A character_share or close_meeting claim held by another request stays with that request: its commit then fails VERSION_CONFLICT, its reload sees a different active beat, and it returns STALE_BEAT after releasing its own claim (advance-room STEP 11), so nothing generated during crisis appears and the interrupted beat can be claimed again after resume.
// STEP 6: Resolve the crisis_support beat with beat-resolver.resolveBeat({ ...record, state: nextState }, null, deps.flow, deps.pauses) and set nextState.activeBeat = beat and nextState.cursor = beat.cursor. Crisis beats skip no conditions; a non-empty skippedConditionCursors or a beat other than crisis_support is STATE_INVALID. No BeatOutcome is recorded because the interrupted beat did not finish.
// STEP 7: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [], skipOutcomes: [], completeClaim: null, recordOutcomeWithoutClaim: null }); it publishes crisis_changed and beat_changed.
// STEP 8: VERSION_CONFLICT: record telemetry 'version_conflict' { beatKind: 'crisis_support' }, reload with deps.meetings.loadMeeting and re-run from STEP 2 (a reloaded crisis.active true -> ok replayed), at most deps.lease.maxCommitRetries times, then STATE_CHANGED. Other commit errors return as commit-then-broadcast mapped them.
// STEP 9: Telemetry 'crisis_entered' { source: 'help_request', ruleCount: 0, ruleIds: '' } with at = now. Return ok({ version: committed.state.version, replayed: false }).
