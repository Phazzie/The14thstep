<!--
FILE: src/presentation/routes/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Show the setup form.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; $app/forms (enhance)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts load: cleanTimeOptions, moodOptions (labels from IntakeOptionsConfig); form: ActionData with issues (readonly IntakeIssue[]) or null
OUTPUTS: The setup page: heading, SetupForm, field errors
STATUS: AUDITED

STEP 1: Render the page heading and one short welcome line. This is page chrome written in this file, not scripted room or crisis copy.
STEP 2: Render SetupForm with the option lists from page data and any IntakeIssue[] returned by the form action.
STEP 3: Submit with method="POST" to the default action only, using enhance. Never encode any answer in a query string or route param.
STEP 4: While the submission is in flight, pass submitting=true to SetupForm so the button is disabled (double-submit guard).
STEP 5: On returned issues, move focus to the first field with an issue and announce the count in a polite live region.
-->
