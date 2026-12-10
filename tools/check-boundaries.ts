// FILE: tools/check-boundaries.ts
// LAYER: Tooling
// PURPOSE: Fail the build on any boundary rule from AGENTS.md.
// ALLOWED IMPORTS: node:fs, node:path, typescript (compiler API for parsing)
// FORBIDDEN IMPORTS: every src/ file as a module (it reads them as text and syntax trees only)
// INPUTS: the file tree under src/, tests/ and tools/
// OUTPUTS: exit code 0 when clean; 1 with one line per violation (file:line rule-id message)
// STATUS: AUDITED

// STEP 1: Walk src/ and classify each file into its layer by directory (contracts, domain, application, fakes, real, presentation, wiring); classify tests/ and tools/ separately.
// STEP 2: Parse every import; fail rule import.direction when a target layer is not allowed by BLUEPRINT Section 6.1; a browser file in presentation (anything not *.server.ts) importing src/wiring is a failure; any src/presentation file importing src/contracts/test-controls.ts is a failure.
// STEP 3: Rule bundle.no_fakes: follow static imports from src/wiring/hooks.server.ts, ignoring only a dynamic import of ./dev-wiring that sits inside an `if (import.meta.env.DEV)` branch; fail when that graph reaches src/infrastructure/fakes/*, src/wiring/test-wiring.ts, src/wiring/harness-loader.ts, src/wiring/dev-wiring.ts or src/contracts/test-controls.ts. Fail when any other file imports dev-wiring.ts, or when a src/ file other than dev-wiring.ts and harness-loader.ts imports test-wiring.ts.
// STEP 4: In domain and application: fail rule literal.string for string literals that are not error codes from errors.ts or discriminators declared in contracts; fail literal.digit for numeric literals other than 0, 1, -1.
// STEP 5: In domain and application: fail rule determinism for Date.now, new Date, Math.random, crypto, setTimeout, setInterval.
// STEP 6: In domain and application: fail rule no.new for any new expression except new Map / new Set; fail rule no.markup for HTML or Svelte markup in strings.
// STEP 7: Anywhere in src/ outside src/wiring/environment.ts: fail rule env.read for process.env, import.meta.env (except the DEV check in src/wiring/hooks.server.ts) or $env imports.
// STEP 8: Fail rule banned.filename for files named utils, helpers, common, misc, shared or lib, and rule banned.prompt for "include a physical action" or a sentence-count pattern inside src/wiring/content/prompt-copy.data.ts.
// STEP 9: Fail rule header.missing when a src/, tests/ or tools/ file (.ts, .js, .svelte and .sql alike) lacks FILE, LAYER, PURPOSE, ALLOWED IMPORTS, FORBIDDEN IMPORTS, INPUTS, OUTPUTS or STATUS, or has no numbered STEP comment; fail rule purpose.two_jobs when PURPOSE contains the word "and", "plus", "then" or "while".
// STEP 10: Fail rule step.removed when a TRANSLATED file has fewer STEP comments than its skeleton commit.
// STEP 11: Print every violation, then exit with the right code.
