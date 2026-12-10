// FILE: src/application/save-meeting-memory.ts
// LAYER: 2 - Application
// PURPOSE: Save the paraphrased memory notes one finished meeting leaves behind.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/transcript.ts, ../contracts/memory.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/transcript-context.ts, ../domain/memory-extraction-prompt.ts, ../domain/memory-note-filter.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'memory' | 'ai' | 'random' | 'catalog' | 'promptCopy' | 'limits' | 'aiCalls' | 'intakeOptions'>; record: MeetingRecord (the meeting being closed); entries: readonly TranscriptEntry[] (its whole transcript, already loaded by close-meeting); now: EpochMs
// OUTPUTS: Promise<Result<{ notesSaved: number; notesRejected: number }, WorkflowErrorCode>>; never fails the caller: every problem returns ok({ notesSaved: 0, notesRejected }) (both integers >= 0)
// STATUS: AUDITED
// NOTE: Called only by close-meeting.ts, before its final commit (D19). The Stay close never calls it.

// SIGNATURE: saveMeetingMemory(deps, record, entries, now) -> Promise<Result<{ notesSaved: number; notesRejected: number }, WorkflowErrorCode>>

// STEP 1: Memory off: if deps.limits.maxNotesPerViewer is 0 or deps.limits.maxNotesPerMeeting is 0, return ok({ notesSaved: 0, notesRejected: 0 }) with no model call and no storage call.
// STEP 2: Character context (D19): character and room lines only, no user lines, every crisisFlagged entry dropped, room lines labelled deps.promptCopy.roomSpeakerLabel. characterLines = transcript-context.formatContext(entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: null, includeUserLines: false }, deps.promptCopy.roomSpeakerLabel); it drops crisisFlagged entries itself. The person's own words never enter this prompt.
// STEP 3: Theme hints (not the person's words): the chosen topic when state.topic is set, plus the label of intake.mood from deps.intakeOptions.moodOptions. seatedSlugs = the slug of every seat in record.roster.seats, in seat order. mindText is never read here.
// STEP 4: Build with memory-extraction-prompt.buildMemoryExtractionPrompt({ characterLines, userThemeHints, seatedSlugs }, deps.promptCopy, deps.aiCalls, deps.limits). The prompt asks for the JSON shape {"notes":[...]} that the AI adapter's parser requires; both sides use that one shape.
// STEP 5: Call deps.ai.extractNotes(request). Any AI error -> return ok({ notesSaved: 0, notesRejected: 0 }); the close goes on.
// STEP 6: Filter with memory-note-filter.filterNotes(drafts, userTexts, record.intake, seatedSlugs, deps.limits), where userTexts = the text of every 'user_share' entry in entries (crisis-flagged ones included, so the filter is never weaker). notesRejected = drafts.length - accepted.length. Rejected text is never logged or stored.
// STEP 7: Draw one note id per accepted note with deps.random.newId() (ENTROPY_UNAVAILABLE -> return ok({ notesSaved: 0, notesRejected })). Build each MemoryNote { schemaVersion: 1, id, ownerId: record.ownerId, meetingId: record.id, kind, aboutSlug, text, createdAt: now, timesUsed: 0, lastUsedAt: null }.
// STEP 8: When no note was accepted return ok({ notesSaved: 0, notesRejected }) without a storage call. Otherwise call deps.memory.saveMeetingNotes(record.ownerId, record.id, notes); it is idempotent per (ownerId, meetingId), so a retried close returns the stored count. Any storage error -> notesSaved 0.
// STEP 9: Return ok({ notesSaved, notesRejected }).
