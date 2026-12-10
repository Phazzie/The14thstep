# AGENTS.md — The 14th Step (clean rebuild)

Read this file, then `BLUEPRINT.md`, before touching anything. This file is the law. `BLUEPRINT.md` is the map.
`tracker.json` says how far each file has got.

## What this app is

The 14th Step simulates walking into a recovery meeting that is already happening. A person answers four questions
(name, clean time, mood, what's on their mind), chooses whether to just listen, and joins. The room runs itself:
six core characters and one visitor share in a locked order, and the room asks the person to speak only where a
real meeting would. The people using it are in recovery, sometimes at 3am, sometimes in crisis. Writing quality is
the product, and the crisis path is scripted, never improvised by a model.

## 1. Repository constitution: the six layers

| Layer | Directory | Job | May import |
|---|---|---|---|
| 0 Contracts | `src/contracts/` | Types, config slices, error unions, seam interfaces | nothing |
| 1 Domain | `src/domain/` | Pure rules: plan, beats, safety, style, quality gate, prompts | `src/contracts/` only |
| 2 Application | `src/application/` | Workflows that call domain rules and seams in order | `src/contracts/`, `src/domain/` |
| 3 Infrastructure | `src/infrastructure/fakes/`, `src/infrastructure/real/` | Seam plugs: in-memory fakes and production adapters | `src/contracts/` + external packages |
| 4 Presentation | `src/presentation/` | SvelteKit routes, components, browser client | `src/contracts/` + bound actions from `src/wiring/` |
| 5 Composition root | `src/wiring/` | Env, content data, config slices, adapter wiring | everything |

Dependencies point inward toward `src/contracts/`. A seam is the only way core logic touches the outside world.
SvelteKit is told where things live in `svelte.config.js`: routes in `src/presentation/routes`, the server hook in
`src/wiring/hooks.server.ts`.

## 2. Import rules

- Domain imports only from `src/contracts/`.
- Application imports only from `src/contracts/` and `src/domain/`.
- Infrastructure imports only from `src/contracts/` plus its own vendor packages.
- Presentation imports `src/contracts/` types, its own files, and the bound `RoomActions` from `src/wiring/app-wiring.ts`
  (server files only). Browser code never imports `src/wiring/`.
- Only `src/wiring/` reads `process.env` or `$env/*`.
- Tests import whatever they test plus `src/wiring/test-wiring.ts`.

## 3. Code limits

- 250 executable lines per file at most. Comments do not count. Approaching 200 is a split signal.
- One responsibility per file, stated in one sentence without "and". Files named `utils`, `helpers`, `common`, `misc`,
  `shared` or `lib` are banned.
- Zero literals in `src/domain/` and `src/application/`: no URLs, paths, keys, prompt text, copy, durations, or
  numbers 2–9. They arrive in config slices built in `src/wiring/`. Allowed literals there: the uppercase codes in
  `src/contracts/errors.ts`, discriminator strings declared in contracts (e.g. `'character_share'`), 0, 1 and -1.
- Determinism: no `Date.now()`, `new Date()`, `Math.random()`, `crypto.*` or `setTimeout` in domain or application.
  Time comes from `ClockSeam`; ids and the meeting seed from `RandomSeam`; every in-meeting choice derives from the
  stored seed through `src/domain/seeded-choice.ts`.
- Explicit results: every seam method and workflow returns `{ ok: true, value } | { ok: false, error }`. No throws across a
  boundary, no empty `catch`.
- Persist before broadcast: a beat is saved in `MeetingState.activeBeat` before any browser sees it, and an entry is
  committed before any event about it is published. Only `src/application/commit-then-broadcast.ts` publishes.
- Perimeter validation: real adapters validate every row and response at the border (`postgres-row-codec.ts`,
  `xai-response-parser.ts`, `intent-client.ts`, the intent route). Required fields fail closed; optional metadata falls
  back to safe defaults.
- Fail fast on boot: `src/wiring/environment.ts` halts startup with a named error if any required variable is missing.

## 4. Product rules that are never negotiable

These carry over from the old repo's hard constraints and the owner's 2026-10-23 locks.

- The beat order in `BLUEPRINT.md` Section 0.4 is locked. Changing it needs the owner's explicit go.
- Six core characters plus one visitor per meeting (v1 default; BLUEPRINT 7.3 item 10). The roster is fixed at creation and never reshuffled.
- A character's slug is its only identity. There is no character UUID anywhere.
- `voiceExamples` is a required three-tuple of real lines. Never optional, never placeholder text.
- Never add "exactly N sentences" (in digits or words, including forms like "one-sentence") to any generation prompt.
- Never add "include a physical action" to any generation prompt.
- Never pass `archetypeLabel` to any prompt.
- Omit empty prompt sections entirely, heading included. Never render "SECTION: none".
- A generated share ships only if authenticity >= 6 AND voice consistency >= 6 AND the style check is clean. Otherwise the
  character is skipped for that beat. Never lower the bar to fill silence. Never show rejected text, even partly.
- The crisis response is scripted copy from `src/wiring/content/crisis-script.data.ts`. A model never writes it.
  The crisis banner (988, 741741, SAMHSA 1-800-662-4357, 911) is always rendered.
- No therapy-speak. The blocklist lives in `src/wiring/content/style-rules.data.ts`.
- Intake answers live on the server. They never travel in a URL. Every meeting load and action checks the owner and
  answers a stranger exactly as it answers a missing meeting.
- Memory notes are paraphrased themes and callbacks. They never contain the person's own words or their intake text,
  and the person can delete all of them.
- No admin panel in v1. Characters are data in code, changed by editing a file and running the tests.

Evaluating a generated share: cut the last sentence. If it hits harder, the sentence was filler. A share fails if it
ends with a lesson, names an emotion, or could have been said by any character in any meeting.

## 5. Comment-first rules

- Every file is born as a comment-only skeleton: the header (FILE, LAYER, PURPOSE, ALLOWED IMPORTS, FORBIDDEN IMPORTS,
  INPUTS, OUTPUTS, STATUS) and numbered `// STEP n:` lines. Only `src/contracts/` may hold type definitions at Gate 2.
- Code is written directly beneath each STEP comment. STEP comments are permanent. Never delete them.
- To change behavior: edit `BLUEPRINT.md` and the STEP comments first, then regenerate the code under them.
- A file's STATUS line moves SKELETON → AUDITED → TRANSLATED → TESTED, and `tracker.json` moves with it.
- No `// TODO`, no placeholder returns, no `throw new Error('not implemented')` in translated code.

## 6. The 2-strike rule

Never apply a third debugging patch to one file.

1. Fault attribution: did the code disobey its STEP comments (implementation fault), or obey them and still fail
   (specification or contract fault)?
2. Reset the file to its skeleton with `git checkout <skeleton-commit> -- <file>`.
3. Tighten the ambiguous STEP comment, or fix the contract upstream, and regenerate the whole file in one pass.

Audit a broken file blind: describe what the raw code does first, then compare it to the STEP comments.

## 7. Verification commands

Run from the repository root once `package.json` exists (its scripts are specified in `BLUEPRINT.md` Section 5):

- `npm run check:boundaries` — `tools/check-boundaries.ts`: import direction, literals, digits 2–9, `new `, markup, env reads.
- `npm run check:lines` — `tools/count-executable-lines.ts`: the 250-line ceiling; refreshes `tracker.json` line counts.
- `npm run test:offline` — `tests/offline/**`: the whole meeting in memory against the fakes and fixtures.
- `npm run test:parity` — `tests/parity/**`: the same suite against fakes and real adapters.
- `npm run check` — TypeScript and Svelte type checks.

## 8. Working agreements

- Work on the rebuild branch only. Nothing merges to `main` without the owner's go.
- One agent per layer directory at a time (see `BLUEPRINT.md` Section 6.2 for the five-agent split).
- A change that needs a file or contract outside its slice stops and says why. It never quietly widens.
- The old repo (`app/`) is reference, not source. Do not copy its files or structure.
