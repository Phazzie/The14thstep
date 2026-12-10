<!--
FILE: src/presentation/routes/dev/harness/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Render named scenarios against the fakes in development.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; ../../../harness/scenario-catalog.ts (names only)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: scenarioNames (readonly string[]), selected (string | null), snapshot (RoomSnapshot | null)
OUTPUTS: A scenario picker plus the same room components rendering the selected snapshot
STATUS: AUDITED

STEP 1: Render a clear "DEVELOPMENT HARNESS - fake data" banner at the top.
STEP 2: Render a list of scenario links (?scenario=<name>) from scenarioNames, each with its catalog description.
STEP 3: When a snapshot is present, render MeetingCircle, Transcript and the composer control (Composer, TopicPicker, CrisisChoice from snapshot.crisisChoice, ReflectionPanel) exactly as the meeting page does, and write snapshot.crisisPanel into the layout's crisis panel store, so every visual state can be checked without a model or database.
STEP 4: Never call the intent route from here; every control is read-only (callbacks are no-ops) in the harness.
-->
