<!--
FILE: src/presentation/routes/+layout.svelte
LAYER: 4 - Presentation
PURPOSE: Frame every page with the always-visible crisis line.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; ./+layout.server.ts data (through the data prop, not an import)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data.collapsedCrisisPanel (CrisisPanelView) from ./+layout.server.ts; the live crisis panel store from client/crisis-panel-context.ts; children (slot)
OUTPUTS: The page frame: skip link, CrisisBanner, main landmark holding the child page (error pages included)
STATUS: AUDITED

STEP 1: Create the crisis panel store with provideCrisisPanel() before any child renders.
STEP 2: Render a "skip to main content" link as the first focusable element.
STEP 3: Render CrisisBanner on every page, before the child page: with the live panel when the store holds one (the meeting page writes its snapshot's crisisPanel there), otherwise with data.collapsedCrisisPanel. Never hard-coded here, never generated. The root +error page renders inside this layout, so the banner shows on 404, 500 and 503 too.
STEP 4: Render the child page inside one <main> landmark.
STEP 5: Respect prefers-reduced-motion globally: no transitions longer than the CSS token for reduced motion.
STEP 6: Render nothing that reads intake answers.
-->
