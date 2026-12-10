// FILE: src/application/run-crisis-beat.ts
// LAYER: 2 - Application
// PURPOSE: Commit the scripted crisis support lines.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/crisis-copy-renderer.ts, ../domain/crisis-transition.ts, ../domain/beat-resolver.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; beat: crisis_support Beat; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: NOT_IN_CRISIS, STALE_BEAT, STATE_INVALID, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED
// NOTE: beat-completion is not used here (D2): it refuses crisis beats. crisis-transition.markSupportShown is the only state change.

// SIGNATURE: runCrisisBeat(deps, record, beat, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

// STEP 1: Confirm state.crisis.active is true and state.crisis.supportShown is false, else NOT_IN_CRISIS. beat.id is the expected beat for the retry rule.
// STEP 2: Read now = deps.clock.now() and draw ONE entry id with deps.random.newId(), both before building the entry (CLOCK_UNAVAILABLE | ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
// STEP 3: Render with text = crisis-copy-renderer.renderSupportText(record.intake.displayName, deps.crisis), already joined by the renderer. Text comes only from the owner-reviewed script; no model is called anywhere on this path.
// STEP 4: Build ONE DraftEntry (D3) { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'character', slug: deps.crisis.responderSlug }, kind: 'crisis_script', text (every responder line of this support beat, in script order), crisisFlagged: true, interaction: null, parentEntryId: null, quality: null, createdAt: now }. The presentation splits the text back into lines. Outcome { kind: 'entries_added', entryIds: [id] }.
// STEP 5: nextState = crisis-transition.markSupportShown(state, now) (D2): supportShown true, supportCount + 1, intakeHandled true when trigger.source is 'intake', exactly as contracts/safety.ts defines them; version unchanged.
// STEP 6: Resolve crisis_choice with beat-resolver.resolveBeat({ ...record, state: nextState }, null, deps.flow, deps.pauses) and set nextState.activeBeat = choice and nextState.cursor = choice.cursor. A beat other than crisis_choice, or any skipped cursor, is STATE_INVALID.
// STEP 7: Commit once with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [entry], skipOutcomes: [], completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
// STEP 8: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'crisis_support' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo STEPs 1-7 on the reloaded record with the same entry id, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY -> reload and return ok replayed.
// STEP 9: Return ok({ version: committed.state.version, replayed: false }).
