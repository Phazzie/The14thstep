<!--
FILE: src/presentation/components/CrisisChoice.svelte
LAYER: 4 - Presentation
PURPOSE: Offer resume or stay after crisis support.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: choice (CrisisChoiceView from RoomSnapshot.crisisChoice: promptText, resumeLabel, stayLabel), inFlight (boolean); callbacks onResume(), onStay()
OUTPUTS: The scripted question with two buttons
STATUS: AUDITED

STEP 1: Render choice.promptText as plain text.
STEP 2: Render a button labelled choice.resumeLabel -> onResume() and a button labelled choice.stayLabel -> onStay(). All copy comes from the snapshot (CrisisScriptConfig, owner-reviewed); this component holds no copy. Neither button is styled as the default.
STEP 3: Disable both while inFlight is true.
STEP 4: Move focus to the prompt when the choice opens.
-->
