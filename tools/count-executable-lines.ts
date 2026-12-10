// FILE: tools/count-executable-lines.ts
// LAYER: Tooling
// PURPOSE: Enforce the 250-executable-line ceiling for every file.
// ALLOWED IMPORTS: node:fs, node:path, typescript (compiler API for comment-aware tokenizing)
// FORBIDDEN IMPORTS: every src/ file as a module
// INPUTS: the file tree under src/, tests/ and tools/; the repo-root tracker.json
// OUTPUTS: tracker.json with refreshed executableLines; exit code 1 when any file is over 250 executable lines
// STATUS: AUDITED

// STEP 1: List every .ts, .js, .svelte and .sql file in src/, tests/ and tools/, plus svelte.config.js.
// STEP 2: Strip comments (line, block, SQL -- and Svelte/HTML comments), blank lines and lines holding only braces or brackets; count what remains as executable lines.
// STEP 3: For .svelte files count only the script block and template logic, not plain markup text.
// STEP 4: Read tracker.json; for each tracked file set executableLines to the count; add any new file with status skeleton and flag files missing from disk.
// STEP 5: Mark a file over 200 lines with warning split_signal and over 250 with error over_ceiling.
// STEP 6: Write tracker.json back with a refreshed updatedAt and per-layer totals, keeping key order stable so diffs stay small. Never change a file's status field; that moves only by hand with its STATUS line.
// STEP 7: Print a table of the ten largest files; exit 1 if any file is over 250.
