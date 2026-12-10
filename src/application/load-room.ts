// FILE: src/application/load-room.ts
// LAYER: 2 - Application
// PURPOSE: Return the room snapshot for the meeting's owner.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/snapshot.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/snapshot-projector.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'catalog' | 'roomCopy' | 'crisis'>; viewerId: ViewerId; meetingId: MeetingId
// OUTPUTS: Promise<Result<RoomSnapshot, WorkflowErrorCode>>; errors: MEETING_NOT_FOUND, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: AUDITED

// SIGNATURE: loadRoom(deps, viewerId, meetingId) -> Promise<Result<RoomSnapshot, WorkflowErrorCode>>

// STEP 1: Load the record with deps.meetings.loadMeeting(meetingId). Storage errors map as: NOT_FOUND -> MEETING_NOT_FOUND; STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; CORRUPT_RECORD and any other code -> SERVICE_UNAVAILABLE.
// STEP 2: Owner check: if record.ownerId !== viewerId return MEETING_NOT_FOUND, identical in code and message to a missing meeting, so ownership is never leaked.
// STEP 3: Load the transcript with deps.meetings.loadTranscript(meetingId), mapping errors the same way.
// STEP 4: Project with snapshot-projector.projectSnapshot(record, transcript, deps.catalog, deps.roomCopy, deps.crisis). The projector alone decides what the browser may see (no intake text beyond displayName and listeningOnly, no archetypeLabel, no rejected text; crisisChoice copy from deps.crisis).
// STEP 5: Return ok(snapshot). This workflow is read-only: no clock, no ids, no commit, no broadcast.
