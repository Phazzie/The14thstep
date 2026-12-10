<!--
FILE: src/presentation/components/Transcript.svelte
LAYER: 4 - Presentation
PURPOSE: List the committed transcript entries.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; ./EntryCard.svelte
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: entries (readonly EntryView[]), onExpand (entryId) => void, expandingIds (set of entry ids with an expansion request in flight)
OUTPUTS: An ordered list of EntryCard, expansions nested under their parent
STATUS: AUDITED

STEP 1: Render entries in sequence order. Place an entry with parentEntryId directly under its parent.
STEP 2: Render each with EntryCard. Pass the entry (canExpand included) and whether an expansion request is in flight for it.
STEP 3: Keep the list in an aria-live="polite" region owned by the page so each new entry is announced once; do not re-announce on resync or when entry_updated replaces an entry.
STEP 4: Scroll the newest entry into view unless the person has scrolled up; use instant scroll under prefers-reduced-motion.
STEP 5: Render only what EntryView carries. Rejected or skipped generations never reach this list because the server never commits them.
-->
