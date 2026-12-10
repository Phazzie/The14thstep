<!--
FILE: src/presentation/routes/meeting/[meetingId]/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Render the live meeting room.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: snapshot (RoomSnapshot), clientTuning (ClientTuningConfig)
OUTPUTS: The room view: MeetingCircle, Transcript, one composer control, the "I need help" control; the live crisis panel written to the layout's store
STATUS: AUDITED

STEP 1: Create one snapshot store from the server snapshot (client/snapshot-store.ts). All rendering reads the store; nothing reads a client timer to decide who speaks.
STEP 2: Create one intent client for this meeting id (client/intent-client.ts) and one advance loop (client/advance-loop.ts) bound to the store, the client and data.clientTuning.
STEP 3: Render MeetingCircle with seats and speakingSlug from the store.
STEP 4: Render Transcript with entries from the store, inside an aria-live="polite" region so each newly committed entry is announced once.
STEP 5: Render exactly one control from composer mode: introduce/share -> Composer; topic -> TopicPicker; crisis_choice -> CrisisChoice with the store's crisisChoice; reflection -> ReflectionPanel; waiting -> no control (a quiet "the room is talking" status line only).
STEP 6: Track one inFlight flag per control and pass the latest IntentReply to Composer, so its text clears only after intent_settled.
STEP 7: Always render the "I need help" control while the meeting is not finished; it sends { type: 'ask_for_help' } through the intent client and is disabled while that request is in flight. A repeat press while crisis is active is replayed by the server, so no client key is needed.
STEP 8: Write the store's crisisPanel into useCrisisPanel() on every change (expanded once true; never collapses again), and write null back on destroy, so the layout's banner shows the live panel.
STEP 9: Start the advance loop on mount; stop it on destroy and when the page is hidden, then resume on visibility (the server state is the truth; nothing is lost while hidden). Show the loop's 'quiet' status with a Continue button and its 'stopped_error' status with a plain message and a link home.
STEP 10: Never render archetype labels, intake mood, clean-time choice or mind text: the snapshot does not carry them and this page must not ask for them.
STEP 11: On a workflow_failed STATE_CHANGED or a version gap, let the store resync (it calls loadRoom through invalidate); show no error text for a resync.
-->
