<!--
FILE: src/presentation/components/TopicPicker.svelte
LAYER: 4 - Presentation
PURPOSE: Offer the topic options.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: topicOptions (readonly string[]), inFlight (boolean); callback onChoose(topic)
OUTPUTS: A list of topic buttons; calls onChoose with the exact option string
STATUS: AUDITED

STEP 1: Render one button per topicOptions entry, in order, as a radio-style group with a visible label.
STEP 2: Send the option string exactly as received (no trimming or rewording); the server requires an exact match.
STEP 3: Disable all buttons while inFlight is true.
STEP 4: Move focus to the first option when the picker opens.
-->
