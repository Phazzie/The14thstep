<!--
FILE: src/presentation/components/SetupForm.svelte
LAYER: 4 - Presentation
PURPOSE: Collect the person's intake answers.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: cleanTimeOptions, moodOptions ({ value, label }[]), issues (readonly IntakeIssue[]), submitting (boolean)
OUTPUTS: Form fields named exactly as RawIntakeForm: displayName, cleanTime, mood, mindText, listeningOnly, inside the parent page's POST form
STATUS: AUDITED

STEP 1: Render a labelled text input named displayName with autocomplete="off". No client length cap: no input limit reaches the browser in v1, so the server's IntakeIssue TOO_LONG is the only length check.
STEP 2: Render clean time (name cleanTime) as a radio group built from cleanTimeOptions; no free text.
STEP 3: Render mood (name mood) as a radio group built from moodOptions.
STEP 4: Render mindText as an optional textarea.
STEP 5: Render listeningOnly as a checkbox with a one-line explanation: you will still introduce yourself; the room will not ask you to share.
STEP 6: Show each IntakeIssue next to its field (IntakeIssue.field is a RawIntakeForm key), tied with aria-describedby; set aria-invalid on that field.
STEP 7: Disable the submit button while submitting is true, so a double press cannot start two meetings.
STEP 8: Hold no state that leaves the form: no localStorage, no URL params.
-->
