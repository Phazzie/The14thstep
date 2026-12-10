// FILE: src/application/start-meeting.ts
// LAYER: 2 - Application
// PURPOSE: Create a meeting from a validated setup form.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/intake.ts, ../contracts/meeting.ts, ../contracts/safety.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/telemetry.ts, ../domain/intake-validator.ts, ../domain/safety-classifier.ts, ../domain/roster-builder.ts, ../domain/plan-builder.ts, ../domain/meeting-factory.ts, ../domain/beat-resolver.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'random' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'limits' | 'intakeOptions' | 'roomCopy' | 'seedHash'>; viewerId: ViewerId; form: RawIntakeForm
// OUTPUTS: Promise<Result<StartMeetingValue, WorkflowErrorCode>>; ok({ issues }) for form errors (no meeting created); errors: ROSTER_INVALID, PLAN_INVALID, STATE_INVALID, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED
// NOTE: Intake crisis (D4) is built by meeting-factory at version 0; this file never calls crisis-transition and never changes the version.

// SIGNATURE: startMeeting(deps, viewerId, form) -> Promise<Result<StartMeetingValue, WorkflowErrorCode>>

// STEP 1: Read time once: now = deps.clock.now(). CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE. Every timestamp below, telemetry included, uses this one value.
// STEP 2: Validate the form with intake-validator.validateIntake(form, deps.limits, deps.intakeOptions, deps.roomCopy). On { issues } record telemetry 'intake_rejected' { issueCount, issueCodes joined with ',' } (never field values) and return ok({ issues }): no id drawn, nothing stored.
// STEP 3: Draw the meeting id with deps.random.newId() and the seed with deps.random.newSeed(), both before any domain work. ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE. newSeed is called exactly once per meeting, here and nowhere else.
// STEP 4: Classify intake.mindText with safety-classifier.classifySafety(intake.mindText, deps.safety) ('' classifies 'normal'). The assessment carries rule ids only.
// STEP 5: Build the roster with roster-builder.buildRoster(deps.catalog, deps.flow, seed, deps.seedHash). ROSTER_INVALID is returned unchanged; it means bad content data, not bad input.
// STEP 6: Build the plan with plan-builder.buildPlan(roster, seed, intake.listeningOnly, deps.flow, actionCounts, deps.seedHash), where actionCounts maps every seated slug to its profile's actionLines.length (deps.catalog.core or roster.visitorProfiles). PLAN_INVALID is returned unchanged. The plan is written here once and never again.
// STEP 7: Assemble the record with meeting-factory.createMeetingRecord({ meetingId, ownerId: viewerId, seed, now, intake, roster, plan, intakeSafetyLevel: assessment.level }); its STATE_INVALID error is returned unchanged. state.version is 0 in every case; when the level is 'crisis' the factory applies crisis-transition.enterCrisis({ source: 'intake' }) inside itself (D4), so the record is already in crisis at version 0. 'heavy' at intake changes nothing in v1 except keeping mindText out of prompts.
// STEP 8: Resolve the first beat with beat-resolver.resolveBeat(record, null, deps.flow, deps.pauses) (crisis_support for an intake crisis) and set record.state.activeBeat = beat and record.state.cursor = beat.cursor, so the first page load already has a persisted beat. createMeeting stores no skip rows, so a non-empty skippedConditionCursors here is PLAN_INVALID (a plan never opens on a conditional).
// STEP 9: Persist with deps.meetings.createMeeting(record). DUPLICATE_ENTRY (id collision) -> SERVICE_UNAVAILABLE; STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; CORRUPT_RECORD and any other code -> SERVICE_UNAVAILABLE.
// STEP 10: Record telemetry 'meeting_started' { listeningOnly, crisisAtIntake, visitorCount }, and when the level is 'crisis' also 'crisis_entered' { source: 'intake', ruleCount, ruleIds joined with ',' }. Ignore TELEMETRY_DROPPED. Never log name, mood, clean time or mind text.
// STEP 11: Return ok({ meetingId: record.id }). The meeting id is the only thing that travels in the URL.
