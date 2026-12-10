// FILE: src/presentation/client/snapshot-store.ts
// LAYER: 4 - Presentation
// PURPOSE: Keep the browser's copy of the room snapshot current.
// ALLOWED IMPORTS: src/contracts/* (types only); svelte/store
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: initial RoomSnapshot; RoomEvent values from intent-client; resync () => Promise<RoomSnapshot> (SvelteKit invalidate of the meeting page load)
// OUTPUTS: a readable store of RoomSnapshot; apply(event); resync(); lastFailure (readable: the code of the latest workflow_failed event, or null)
// STATUS: AUDITED
// RULE: One commit emits several events that share one version (contracts/snapshot.ts). The store applies every event with version >= its current version and skips only an exact (type, version) pair it already applied.

// STEP 1: Start from the server snapshot. current version = snapshot.version; the applied set of (type, version) pairs starts empty.
// STEP 2: For an event with a version: drop it when version < current version, or when its (type, version) pair is already in the applied set (a duplicate or a replay).
// STEP 3: If the event's version is greater than current version + 1, a commit was missed: call resync() and apply nothing until the fresh snapshot arrives.
// STEP 4: Otherwise apply it (STEPs 5 to 9), add its (type, version) pair to the applied set, and set current version to the event's version. Forget pairs whose version is below the new current version.
// STEP 5: entries_committed: append entries in sequence order, ignoring any id already present.
// STEP 6: entry_updated: replace the entry with the same id in place (e.g. canExpand turned false after an expansion attempt). An unknown id triggers resync().
// STEP 7: beat_changed: replace activeBeat, composer, gatePromptText, topicOptions and crisisChoice; derive speakingSlug from the beat only (the slug of a character_share or character_action beat, else null).
// STEP 8: crisis_changed: replace crisisPanel; never set expanded back to false once true.
// STEP 9: meeting_finished: set summaryText and composer 'reflection'. activeBeat changes only through beat_changed.
// STEP 10: intent_settled is handled by intent-client and never reaches the store. workflow_failed (no version) changes nothing in the snapshot; set lastFailure to its code. STATE_CHANGED triggers resync().
// STEP 11: resync() replaces the whole snapshot with the server's, sets current version to its version, clears the applied set, then resumes applying events at or above that version.
