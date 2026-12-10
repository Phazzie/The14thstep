// FILE: tests/offline/snapshot-store.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the client store applies each room event exactly once.
// ALLOWED IMPORTS: vitest, src/contracts/*, the file under test (src/presentation/client/snapshot-store.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: a sample RoomSnapshot at version v; RoomEvent sequences; a resync stub that records its calls
// OUTPUTS: pass/fail per case
// STATUS: AUDITED

// STEP 1: One commit (D5): Given entries_committed, beat_changed, crisis_changed and meeting_finished all at version v + 1, When applied in order, Then every one changes the snapshot and the version is v + 1.
// STEP 2: Duplicates: Given the same (type, version) event twice, Then the second is skipped; given an event below the current version, Then it is skipped.
// STEP 3: Gap: Given an event at version v + 2, Then resync is called once and nothing is applied.
// STEP 4: entry_updated: Given an entry_updated for a known entry id, Then that entry is replaced in place; for an unknown id, Then resync is called.
// STEP 5: beat_changed: Given a crisis_choice beat with crisisChoice, Then composer and crisisChoice are replaced together and speakingSlug is null; given a character_share beat, Then speakingSlug is its slug.
// STEP 6: Monotonic panel: Given crisis_changed with expanded true and then expanded false, Then the stored panel stays expanded.
// STEP 7: workflow_failed: Given a workflow_failed event, Then the snapshot is unchanged and lastFailure holds its code; for STATE_CHANGED resync is called.
// STEP 8: Resync: Given resync returns a snapshot at version w, Then the store holds it, the applied set is cleared, and an event at version w is applied.
