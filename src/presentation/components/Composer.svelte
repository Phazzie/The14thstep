<!--
FILE: src/presentation/components/Composer.svelte
LAYER: 4 - Presentation
PURPOSE: Collect the person's answer at a user gate.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: mode ('introduce' | 'share'), beat (the active user_gate Beat), gatePromptText, listeningOnly, inFlight (boolean), lastReply (the latest IntentReply for this gate, or null); callbacks onIntroduce(), onShare(text), onPass()
OUTPUTS: The gate control; calls exactly one callback per press
STATUS: AUDITED

STEP 1: If listeningOnly is true and mode is share, render nothing: the server auto-passes share gates and the composer never opens.
STEP 2: Show gatePromptText from the snapshot as the label (copy lives on the server).
STEP 3: mode introduce: render one "Introduce me" button (the server composes the line from intake; no text box). Never render a pass button here (beat.passAllowed is false).
STEP 4: mode share: render a labelled textarea and a Share button (no client length cap: no input limit reaches the browser in v1; the server answers an over-long share with SHARE_TEXT_INVALID and the text stays); render Pass only when beat.passAllowed is true.
STEP 5: Disable every button while inFlight is true, and disable Share while the trimmed text is empty (the server still validates).
STEP 6: Keep the typed text until the server confirms it: clear it only when lastReply is settled for this share. On failed (STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, any 409), rejected or transport_error, keep the text so the person can send it again.
STEP 7: Move focus to the composer when it opens at a gate; return focus to the transcript end after a settled reply.
STEP 8: Hold the text in component state only; never write it to localStorage, sessionStorage or the URL.
-->
