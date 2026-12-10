// FILE: src/domain/meeting-factory.ts
// LAYER: 1 - Domain
// PURPOSE: Assemble a brand-new meeting record at state version 0.
// ALLOWED IMPORTS: ../contracts/meeting.ts, ../contracts/ids.ts, ../contracts/intake.ts, ../contracts/character.ts (Roster), ../contracts/beat.ts (PlannedStep), ../contracts/safety.ts (CrisisState, SafetyLevel), ../contracts/result.ts, ../contracts/errors.ts, ./crisis-transition.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: meetingId: MeetingId; ownerId: ViewerId; seed: MeetingSeed; now: EpochMs; intake: UserIntake; roster: Roster; plan: readonly PlannedStep[]; intakeSafetyLevel: SafetyLevel (safety-classifier.ts result for intake.mindText, from start-meeting)
// OUTPUTS: Result<MeetingRecord, 'STATE_INVALID'> with state.version 0, also when intake starts in crisis
// STATUS: AUDITED

// SIGNATURE: createMeetingRecord(input: { meetingId: MeetingId; ownerId: ViewerId; seed: MeetingSeed; now: EpochMs; intake: UserIntake; roster: Roster; plan: readonly PlannedStep[]; intakeSafetyLevel: SafetyLevel }): Result<MeetingRecord, Extract<DomainErrorCode, 'STATE_INVALID'>>

// STEP 1: plan must be non-empty, else STATE_INVALID.
// STEP 2: crisis = { active: false, trigger: null, resumeCursor: null, resourcesExpanded: false, intakeHandled: false, supportShown: false, supportCount: 0 }.
// STEP 3: state = { schemaVersion: 1, version: 0, status: 'active', phase: plan[0].phase, plan, cursor: 0, activeBeat: null, topic: null, gateOutcomes: [], lastCharacterSpeaker: null, lastNonChairSpeaker: null, hardQuestionAsked: false, pendingHeavyAck: null, crisis, summaryEntryId: null, closeReason: null, intakeSafetyLevel, expansionAttemptedEntryIds: [], lastActivityAt: now }.
// STEP 4: intakeSafetyLevel 'crisis': replace state with crisis-transition.enterCrisis(state, { source: 'intake' }, now). That function never changes version, so the record is still created at version 0 and the first beat the resolver serves is crisis_support. An err from it is returned as STATE_INVALID.
// STEP 5: intakeSafetyLevel 'heavy' sets no pendingHeavyAck (there is no share entry to acknowledge); it is stored so that every prompt builder leaves mindText out (only 'normal' lets mindText into a prompt).
// STEP 6: Return ok({ id: meetingId, ownerId, createdAt: now, seed, intake, roster, state }).
// STEP 7: activeBeat stays null: the first advance resolves and persists the first beat before anything is broadcast.
