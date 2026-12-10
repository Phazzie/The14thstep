// FILE: src/application/handle-intent.ts
// LAYER: 2 - Application
// PURPOSE: Route one owner-checked intent to its workflow.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/intents.ts, ../contracts/meeting.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/broadcast.ts, ../domain/intent-guard.ts, ./advance-room.ts, ./submit-introduction.ts, ./submit-user-share.ts, ./pass-user-gate.ts, ./choose-topic.ts, ./enter-crisis.ts, ./resolve-crisis-choice.ts, ./expand-share.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: WorkflowDeps (passed on to the routed workflow, each of which narrows it with its own Pick); viewerId: ViewerId; meetingId: MeetingId; intent: UserIntent; broadcast: BroadcastSeam (per request)
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: MEETING_NOT_FOUND, STALE_BEAT, WRONG_BEAT_KIND, PASS_NOT_ALLOWED, MEETING_FINISHED, NOT_IN_CRISIS, EXPANSION_NOT_ALLOWED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE, plus whatever the routed workflow returns
// STATUS: AUDITED
// NOTE: Every routed workflow receives the record loaded in STEP 1; each re-loads only after a VERSION_CONFLICT.

// SIGNATURE: handleIntent(deps, viewerId, meetingId, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

// STEP 1: Load the record with deps.meetings.loadMeeting(meetingId). Storage errors map as: NOT_FOUND -> MEETING_NOT_FOUND; STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; CORRUPT_RECORD and any other code -> SERVICE_UNAVAILABLE.
// STEP 2: Owner check: record.ownerId !== viewerId -> MEETING_NOT_FOUND, same as missing. Nothing else runs for a stranger, not even the intent guard.
// STEP 3: Replay check before the guard: when the intent carries an expectedBeatId that is NOT the active beat's id, ask deps.meetings.loadOutcome({ meetingId, beatId: expectedBeatId }). A stored outcome means a double click, a second tab or a lost response: return ok({ version: record.state.version, replayed: true }) and run nothing. This is how a repeat Stay press replays its stored stayed_with_support outcome after the meeting finished. Storage errors map as in STEP 1.
// STEP 4: Guard with intent-guard.guardIntent(intent, record.state). STALE_BEAT, WRONG_BEAT_KIND, PASS_NOT_ALLOWED, MEETING_FINISHED (the only place it is returned, for intents arriving after status 'finished'), NOT_IN_CRISIS and EXPANSION_NOT_ALLOWED are returned unchanged.
// STEP 5: Route by intent.type: advance -> advanceRoom; introduce -> submitIntroduction; share -> submitUserShare; pass -> passUserGate with mode 'passed'; choose_topic -> chooseTopic; ask_for_help -> enterCrisis with trigger { source: 'help_request' } (it carries no key; enter-crisis replays while crisis is already active); resume_meeting | stay_with_support -> resolveCrisisChoice; expand_share -> expandShare. Hand each the already-loaded record so it does not reload.
// STEP 6: On any error from the routed workflow, publish nothing here. commit-then-broadcast owns publishing; the route surfaces a failure as a workflow_failed event built from the returned Failure (code, retryAfterMs, beatId) with no text.
// STEP 7: Return the routed workflow's Result unchanged. This file never commits and never reads the clock.
