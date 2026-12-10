// FILE: src/presentation/client/crisis-panel-context.ts
// LAYER: 4 - Presentation
// PURPOSE: Share the live crisis panel of the open page with the root layout.
// ALLOWED IMPORTS: src/contracts/* (types only); svelte (setContext, getContext); svelte/store (writable)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: none
// OUTPUTS: provideCrisisPanel(): Writable<CrisisPanelView | null> (called once by +layout.svelte); useCrisisPanel(): Writable<CrisisPanelView | null> (called by a page that holds a live panel)
// STATUS: AUDITED
// NOTE: Svelte context flows from parent to child, so the layout creates the store and a child page writes into it.

// STEP 1: Declare one private context key for the crisis panel store.
// STEP 2: provideCrisisPanel(): create a writable store holding null and register it under the key with setContext. Return it.
// STEP 3: useCrisisPanel(): return the store registered under the key with getContext. The root layout always provides it, so a page never sees it missing.
// STEP 4: A page writes its live CrisisPanelView into the store and writes null back when it is destroyed, so the layout falls back to the collapsed panel on every other page.
