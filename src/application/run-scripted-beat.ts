// FILE: src/application/run-scripted-beat.ts
// LAYER: 2 - Application
// PURPOSE: Turn a room line or action beat into transcript entries without a model.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/room-line-renderer.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'random' | 'catalog' | 'roomCopy'>; record: MeetingRecord; beat: room_line | character_action Beat; now: EpochMs
// OUTPUTS: Result<{ outcome: BeatOutcome; draftEntries: DraftEntry[] }, WorkflowErrorCode>; errors: PLAN_INVALID, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: runScriptedBeat(deps, record, beat, now) -> Result<ScriptedBeatRun, WorkflowErrorCode>

// STEP 1: Draw the entry id with deps.random.newId() (ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
// STEP 2: room_line: render with room-line-renderer.renderRoomLine(beat.lineKey, subjectName, record.intake.displayName, deps.roomCopy), where subjectName is the seated character's name (deps.catalog.core or record.roster.visitorProfiles) when beat.subjectSlug is set, else null. Speaker { kind: 'room' }, kind 'room_line'.
// STEP 3: character_action: read the profile's actionLines[beat.actionIndex] (profile from deps.catalog.core or record.roster.visitorProfiles); a missing profile or an index out of range is PLAN_INVALID (bad content data). Speaker { kind: 'character', slug: beat.slug }, kind 'action'.
// STEP 4: Build the one DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker, kind, text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now }. Return outcome { kind: 'entries_added', entryIds: [id] } with it. The caller commits with recordOutcomeWithoutClaim, because scripted beats are fast and deterministic and a replay finds the stored outcome.
// STEP 5: This file reads no clock and publishes nothing; now arrives from the caller.
