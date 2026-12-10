<!--
FILE: src/presentation/components/EntryCard.svelte
LAYER: 4 - Presentation
PURPOSE: Render one transcript entry.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: entry (EntryView), expanding (boolean), onExpand (entryId) => void
OUTPUTS: One entry: speaker label, text, optional "tell me more" button
STATUS: AUDITED

STEP 1: Render speakerLabel (empty for room lines, which render in the room-line style instead).
STEP 2: Render text as plain text only (Svelte text binding, never {@html}). For kinds crisis_script and room_line, split text on '\n' and render each part as its own line (one crisis_script entry holds every responder line of a support beat; the Stay close is one room_line entry of joined lines).
STEP 3: Style by kind, one style per EntryKind: character_share, user_share, room_line, action, crisis_script, expansion, closing_summary.
STEP 4: Show a "tell me more" button only when entry.canExpand is true; disable it while expanding is true (double-click guard); call onExpand(entry.id).
-->
