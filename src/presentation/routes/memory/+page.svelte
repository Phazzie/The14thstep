<!--
FILE: src/presentation/routes/memory/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Show what the room remembers about the person.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; $app/forms (enhance)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: notes (readonly MemoryNoteView[]: id, kind, aboutName, text, createdAt); form: { deletedCount } | null
OUTPUTS: The memory page: note list, delete-all form, confirmation
STATUS: AUDITED

STEP 1: Render a heading and one plain sentence saying these are paraphrased themes and callbacks, never the person's own words. This is page chrome written in this file; the load returns no copy.
STEP 2: List each note with its kind and aboutName (the character it is about; nothing when null). Show nothing else about the meeting it came from.
STEP 3: Render an empty state when there are no notes.
STEP 4: Render one "forget everything" form posting to ?/forget, with a confirm step (a second button press, not a browser dialog).
STEP 5: Disable the button while the request is in flight (double-submit guard).
STEP 6: After success, announce "{deletedCount} notes deleted" in a polite live region and show the empty state.
-->
