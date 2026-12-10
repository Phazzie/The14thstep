// FILE: src/presentation/client/advance-loop.ts
// LAYER: 4 - Presentation
// PURPOSE: Pace the room by requesting each next beat.
// ALLOWED IMPORTS: src/contracts/* (types only); ./intent-client.ts, ./snapshot-store.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: store (snapshot-store), client (intent-client), tuning (ClientTuningConfig from the meeting page load: maxPauseMs, reducedMotionMaxPauseMs, maxRetryAfterMs, defaultRetryAfterMs, maxAutoRetries), matchMedia('(prefers-reduced-motion: reduce)'), document.visibilityState; timers live here only (client side)
// OUTPUTS: start(), stop(); a readable status ('running' | 'waiting_for_person' | 'quiet' | 'stopped_error'); sends only { type: 'advance' } intents, never a user intent
// STATUS: AUDITED

// STEP 1: Run one loop at a time; start() is a no-op while running. stop() cancels any pending timer and lets an in-flight request settle without starting another.
// STEP 2: Read the active beat from the store. Wait (status waiting_for_person) when the beat is a user_gate with autoPass false, topic_choice, crisis_choice, or finished: the person acts next, or the meeting is over. Restart when the store's activeBeat id changes.
// STEP 3: For a user_gate with autoPass true, send advance once for that beat id. Remember the id so the same auto-pass beat is never sent twice; a lost reply resyncs instead of resending blindly.
// STEP 4: For every other beat, wait min(beat.pauseAfterMs, tuning.maxPauseMs), or min(beat.pauseAfterMs, tuning.reducedMotionMaxPauseMs) when the browser prefers reduced motion. The pause is cosmetic; the server never sleeps. Skip the wait for a beat already rendered before a resync.
// STEP 5: Send { type: 'advance', expectedBeatId: beat.id } (null only when activeBeat is null). Never send a second advance for the same beat id while one is in flight.
// STEP 6: Reply 'settled': reset the retry counter and go back to STEP 2 (the store already applied the events).
// STEP 7: Reply 'failed' with BEAT_RETRYABLE or BEAT_IN_PROGRESS: wait min(retryAfterMs ?? tuning.defaultRetryAfterMs, tuning.maxRetryAfterMs), then retry the same beat id. Count consecutive retries; past tuning.maxAutoRetries set status 'quiet' (the page shows a calm "the room is quiet for a moment" line with a Continue button that calls start()).
// STEP 8: Reply 'failed' with STALE_BEAT or STATE_CHANGED: call store.resync(), then continue from the fresh active beat.
// STEP 9: Reply 'failed' with MEETING_NOT_FOUND, SERVICE_UNAVAILABLE or MEETING_FINISHED, or reply 'rejected' (a 400, 403, 413 or 415 the client cannot fix by retrying): stop with status 'stopped_error'. The page shows a plain message with a link home. Never loop on these.
// STEP 10: Reply 'transport_error': resync, then continue; it counts toward the same maxAutoRetries cap as STEP 7.
// STEP 11: Pause while document.visibilityState is 'hidden'; on return, resync, then continue.
