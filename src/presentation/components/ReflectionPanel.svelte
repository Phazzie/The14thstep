<!--
FILE: src/presentation/components/ReflectionPanel.svelte
LAYER: 4 - Presentation
PURPOSE: Show the closing reflection.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: summaryText (string | null)
OUTPUTS: The closing panel: summary text when present, a link to /memory, a link to start over
STATUS: AUDITED

STEP 1: Render summaryText as plain text when present. When null (a Stay close, which has no summary) render nothing in its place; the scripted closing lines are already in the transcript.
STEP 2: Render a link to /memory ("What the room remembers").
STEP 3: Render a link back to / to start a new meeting.
STEP 4: Move focus to the panel heading when it opens.
-->
