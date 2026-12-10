# DONE.md — when the 14th Step rebuild counts as finished

Written 2026-12-10 at the start of Gate 3 (translation). The build is done only when every line below is true
and has evidence next to it (a command and its output, a screenshot, or an AUDIT.md entry). "I think it works"
is not evidence. Nothing here is ticked from memory.

## 1. Every file is real code

- [ ] Every file under `src/`, `tests/`, `tools/` is translated: STATUS reads `TESTED` (or `TRANSLATED` for files
      that are only exercised by the browser walk-through, with that walk-through as their test).
- [ ] No `TODO`, no placeholder return, no `not implemented`, no empty `catch` anywhere.
      Evidence: `grep -rnE "TODO|not implemented|catch \{\s*\}" src tests tools` prints nothing.
- [ ] Every STEP comment from the skeleton commit is still present (check:boundaries rule step.removed).

## 2. Every check passes

- [ ] `package.json` exists per BLUEPRINT Section 5; `npm install` succeeds.
- [ ] `npm run check` (TypeScript + Svelte) — 0 errors.
- [ ] `npm run check:boundaries` — 0 violations.
- [ ] `npm run check:lines` — no file over 250 executable lines; tracker.json line counts refreshed.
- [ ] `npm run test:offline` — all pass.
- [ ] `npm run test:parity` — all pass. Postgres side against a real local Postgres in this sandbox. xAI side
      against the recorded fixtures until an API key exists (the live run waits for Trizzy).

## 3. It builds and starts

- [ ] `npm run build` succeeds.
- [ ] The built app starts and serves the setup page.

## 4. A real browser walks every path (headless, dev harness + fixture AI), with screenshots

- [ ] Normal path: setup → introductions → topic → three rounds with shares → closing reflection → finished.
- [ ] Listening only: introduction still asked, every share gate auto-passes, composer never opens.
- [ ] Crisis at intake: crisis support shown, scripted copy only, banner visible.
- [ ] Crisis mid-meeting (a share and the help button): banner always shown, scripted copy only, resume returns to
      the same place, stay ends the meeting gently.
- [ ] Double-clicked advance and two tabs on one meeting: no beat runs twice, no share appears twice.
- [ ] A stranger opening someone else's meeting sees exactly what a missing meeting shows.
- [ ] Memory page lists notes (paraphrased, none of the person's words); delete-all empties it.

## 5. Self-critique, on a schedule

- [ ] After each layer: a fresh reviewer that did not write the code reads it blind (first describes what the code
      does, then compares to the STEP comments, AGENTS.md and the contracts). Findings go in AUDIT.md.
      Every critical and major finding fixed before the next layer starts.
- [ ] At the end: a hostile review of the whole app, repeated until one full round finds no critical or major problem.
- [ ] 2-strike rule held: no file got a third debugging patch; resets are logged in AUDIT.md.

## 6. Records are current

- [ ] tracker.json rows match the files (status, line counts).
- [ ] Tracker page republished to the same link.

## Not part of done (needs Trizzy)

- xAI API key as a secret, then the live writing-quality run of the parity tests.
- Where the database lives (picks the SvelteKit adapter; adapter-node is used until then).
- Sign-in beyond the single-owner cookie.
- Final wording of the crisis script, the two choice buttons and the Stay closing lines.
- Which GitHub repo to push the rebuild branch to. Nothing is pushed or deployed until he says so.
