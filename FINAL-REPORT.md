# 14th Step rebuild: final report (2026-12-12)

## Where it stands against DONE.md

1. Every file is TESTED, and no TODO is left. Met.
2. check, check:boundaries, check:lines, test:offline (213 pass) and test:parity (145 pass on real local Postgres; 5 need the xAI key)
   all pass. Met, apart from the 5 tests that need the key.
3. The build succeeds and the app starts. Met.
4. Headless end-to-end run with screenshots: not done. Downloading a headless browser was refused here, so it needs your approval.
   61 live checks against the running app (drive 43, edges 18) cover the same seven paths without pictures.
5. Hostile reviews: 28 rounds. Every layer but one came back clean. The exception is the crisis word list: every round from 14 to 28
   still finds critical gaps, and each round's fixes open new ones. A word list can't tell "i overdosed 20 minutes ago" from
   "i overdosed 20 minutes from the er back in 2016" well enough to reach zero. Not met; this needs your choice below.
6. tracker.json and the tracker page are current. This report lists the 7.2 assumptions and 7.3 defaults. Met.

## The decision that matters most: crisis detection

- Word list alone: free, instant, works with no key. It still misses some real crises (misspellings like "0d'd", rare people
  words, a person and a sign far apart) and raises false alarms on past overdose stories told with a distance or a month.
- Word list plus an xAI check on shares the list flags or nearly flags: costs a model call per such share and needs the key.
  It can read meaning, which the list can't (a routine pill count versus an overdose, a past story versus tonight).

## What needs you

- The xAI API key, set as a secret where the app runs (never in chat).
- Where the database lives (Supabase, Neon, Vercel Postgres or other).
- Sign-in beyond the one-owner cookie (accounts, magic link or none).
- Which GitHub repo to push to. Nothing has been pushed or deployed.
- Final wording of the crisis script, its two buttons and the Stay closing lines (crisis-script.data.ts is an unapproved draft).
- Approval to download a headless browser here, for the screenshot walk.
- Behind a proxy: ORIGIN, ADDRESS_HEADER and XFF_DEPTH must be set, or everyone shares one address's request limit.
- Request-limit numbers; an edge rate limit and BODY_SIZE_LIMIT at the proxy; a per-meeting cap on repeated help and Resume;
  an overall cap on meetings per hour.
- The "Gypsy" character name; what "Forget all notes" should delete; the withheld name "Friend".
- Known false alarms you may want to judge: names like Odin or OD, lowercase "odd"/"oded", mg doses, single-digit counts.
- Retention of meeting rows and intake text; roll-forward-only deploys; npm audit findings; static-file and 403 headers.
- Owner calls left open in AUDIT: R6-4, R6-5, R6-7, R9-3 (Resume wait wording), R17-4, R21-17 (normalizer leet versus phrase forms),
  W8.

## 7.2 assumptions relied on

- SvelteKit and TypeScript on one Postgres database, with xAI behind the AI seam.
- One owner per meeting by a signed cookie; no accounts in v1.
- One beat per HTTP request; the pause between beats is cosmetic.
- Seeded chances: greet 50, crosstalk 40, action 30 per 100; pauses in flow-tuning.data.ts.
- A meaningful share is 24 or more characters; the hard question needs two.
- Memory notes are capped and never hold the person's words.

## 7.3 defaults chosen (each is yours to change)

- Stay here with support ends the meeting gently, with no summary or memory.
- One visitor, so six seats each speak once across three rounds.
- The lease is 100 seconds.
- adapter-node.
- Intake text retention is left open; Forget deletes memory notes only, and the page says so.
- Safety scan windows: 10.
- Request limits: 6 starts per hour per person, 20 per address; 120 intents per minute per person, 300 per address; help, Stay,
  Resume and shares are never limited.
- A crisis intake with a blank or refused answer uses "I'd rather not say".
- The locked beat sequence is built as written (AUDIT Gate 3 P1).
