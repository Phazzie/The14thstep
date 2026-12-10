// FILE: src/application/submit-introduction.ts
// LAYER: 2 - Application
// PURPOSE: Record the person's introduction at the introduction gate.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/introduction-composer.ts, ../domain/beat-completion.ts, ../domain/beat-resolver.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; intent: introduce intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: WRONG_BEAT_KIND, STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: submitIntroduction(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

// STEP 1: Confirm activeBeat is a user_gate with gate 'introduction' (intent-guard already checked expectedBeatId; re-check kind here and return WRONG_BEAT_KIND otherwise).
// STEP 2: Read now = deps.clock.now() and draw the entry id with deps.random.newId() before building anything (CLOCK_UNAVAILABLE | ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
// STEP 3: Compose the line with introduction-composer.composeIntroduction(record.intake, deps.roomCopy). The browser sends no text; the line comes from stored intake. Listening-only people introduce too.
// STEP 4: Build one DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'user' }, kind: 'user_share', text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now } and outcome { kind: 'entries_added', entryIds: [id] }.
// STEP 5: Compute nextState with beat-completion.completeBeat(state, beat, outcome, [draft], null, now, deps.flow). beat-completion decides meaningfulness from the gate kind, so an introduction is never meaningful (D21); version unchanged.
// STEP 6: Next-beat rule (D7): latestText = the text of the entry named by nextState's last meaningful GateOutcomeFact (deps.meetings.loadEntry; none, or a crisisFlagged entry, -> null). Call beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses); set nextState.activeBeat = next and nextState.cursor = next.cursor; turn each skippedConditionCursors entry c into skipOutcomes { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } }. loadEntry STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE, any other storage code -> SERVICE_UNAVAILABLE.
// STEP 7: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [draft], skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
// STEP 8: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'user_gate' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT; otherwise redo STEPs 1-7 on the reloaded record with the same entry id, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY (a racing double submit stored first) -> reload and return ok({ version: reloaded version, replayed: true }).
// STEP 9: Return ok({ version: committed.state.version, replayed: false }).
