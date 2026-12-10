// FILE: tests/offline/memory-privacy.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the memory notes respect the person's privacy.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName memory_quotes_user, stay_with_support; FixtureScenarioName extract.happy, extract.empty, extract.quotes_user
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: Given a drafted note sharing verbatimRunWords consecutive words with a user share, Then it is dropped.
// STEP 2: Given a note containing intake mindText or the display name, Then it is dropped.
// STEP 3: Given a callback note whose aboutSlug is not one of the meeting's seated slugs, Then it is dropped (filterNotes receives seatedSlugs).
// STEP 4: Given more notes than maxNotesPerMeeting, Then only the cap is saved.
// STEP 5: Given saveMeetingNotes twice for one meeting, Then controls.memory.snapshot(viewerId) shows the notes saved once.
// STEP 6: Given maxNotesPerViewer reached, Then the least recently used notes drop first.
// STEP 7: Given forgetMemory, Then deletedCount equals the stored count and listMemory returns [].
// STEP 8: Given extraction fails, Then the meeting finishes with no notes and no error to the person.
// STEP 9: Given a Stay close, Then no extraction call is made and no note is saved.
// STEP 10: Given listMemory, Then each MemoryNoteView carries id, kind, aboutName, text and createdAt only (no ownerId, no meetingId) and at most the configured limit of notes.
// STEP 11: Given telemetry after close, Then no note text appears in any event.
