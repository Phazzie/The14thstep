# STATUS

The one page that says what we are building and where it stands. Read this first.

Last updated: 2026-12-22

## What this app is

The 14th Step is a recovery meeting simulator. Someone opens it, answers four
questions, and joins a meeting that is already happening. The room runs itself.
It asks them to speak only where a real meeting would ask.

The people using it are in recovery, sometimes at 3am, sometimes in crisis.
Writing quality is not decoration here. It is the product.

## Where things stand

A dedicated replacement database passed its SQL checks with synthetic data.
All six application tables deny direct browser access. The identity migration
installs the six original characters once, with stable IDs. The replacement
has not been promoted. See #71, #79 and the migration rollout notes.

Before release, verify the actual deployed app through the service API,
including guest and member access, two separate histories, a complete
meeting, a return visit and generated dialogue. Check the deployment target
and CI on the exact revision that will serve traffic.

## Start here

1. This file.
2. `AGENTS.md`, for the rules that are not negotiable.
3. The epic you are working in, below.
4. The live ExecPlan mapped to that epic in the table below.
5. `reference/original-artifact.jsx` if you need to feel how the original ran.

## The work

Each epic is a GitHub issue. Its tasks are sub-issues, and GitHub tracks what is
done. This table says what each epic is, why it exists, and which live ExecPlan
governs work in that track.

| Epic | What it is | Why it matters | Live ExecPlan |
|---|---|---|---|
| [#77](https://github.com/Phazzie/The14thstep/issues/77) | The server should run the meeting, not the browser | The script lives in a Svelte component and drifts from the server's phase machine. Refresh duplicates the transcript. | [`server-owned-meeting-beats-execplan.md`](plans/server-owned-meeting-beats-execplan.md) |
| [#78](https://github.com/Phazzie/The14thstep/issues/78) | Stop leaking what people tell the room | Intake answers ride in the URL. No route checks who owns a meeting. | [`private-meeting-access-execplan.md`](plans/private-meeting-access-execplan.md) |
| [#71](https://github.com/Phazzie/The14thstep/issues/71) | Restore the production backend | The site is down. Nothing ships until there is a database. | [`production-recovery-and-backlog-execplan.md`](plans/production-recovery-and-backlog-execplan.md) |
| [#79](https://github.com/Phazzie/The14thstep/issues/79) | Make character identity durable | A character's row can split in two and their memory fragments silently. | [`production-recovery-and-backlog-execplan.md`](plans/production-recovery-and-backlog-execplan.md) |
| [#80](https://github.com/Phazzie/The14thstep/issues/80) | Remove the dead weight | Unwired modules and thousand-line files slow every other change. | [`production-recovery-and-backlog-execplan.md`](plans/production-recovery-and-backlog-execplan.md) |

[`the-14th-step-execplan.md`](plans/the-14th-step-execplan.md) preserves the
cross-track product architecture and earlier milestone record. It is reference
for decisions that span tracks, not the automatic execution plan for an epic.

The private intake changes in #97 and continuity changes in #101 are
dependencies for the identity work. Confirm they have reached the release
branch before switching the application. The room-led scheduler in #100
is a separate rehearsal and has no automatic production cutover.

## Order of the remaining work

Start with [#84](https://github.com/Phazzie/The14thstep/issues/84) if you want
the highest value per hour. It is small, and the exposure is happening now.

Start with [#81](https://github.com/Phazzie/The14thstep/issues/81) if you want
the change everything else gets easier after. Finish #84 and #85 first so the
new meeting endpoint inherits one ownership gate and a default-deny direct
database boundary. Finish [#79](https://github.com/Phazzie/The14thstep/issues/79)
before #81's database-backed slices so every core character slug resolves to
one migration-seeded UUID instead of a row created by a racing read. Its recovery
plan defines `IDENTITY-A` through `IDENTITY-C`: the uniquely versioned local
migration and real probe, the read-only adapter conversion, and the final source
and integration audit. Ambiguous historical duplicates stop migration until a
separately reviewed data repair exists.
Promote #81 through its database creation fence: use `draining` only while a
dual-protocol bridge deploys, then activate stamped version-1 creation after
every serving instance can keep older rooms on the frozen legacy renderer.
Legacy rooms finish or enter a server-clocked 24-hour abandoned state without
blocking new joins; rollback uses the same bridge in the opposite direction.

## Blocked

- #71 needs a verified preview connection and app-level access checks before
  changing the live site's configuration.
- #91 requires live, valid Grok success and fault captures and a measured
  database API response. Passing SQL checks do not refresh those samples.
- Check each hosting integration independently. A successful app preview
  can coexist with failed deployments for other projects.

## Older open issues

[#6](https://github.com/Phazzie/The14thstep/issues/6),
[#8](https://github.com/Phazzie/The14thstep/issues/8),
[#10](https://github.com/Phazzie/The14thstep/issues/10) and
[#17](https://github.com/Phazzie/The14thstep/issues/17) predate these epics.
They are still real. Fold each into an epic or close it when you next touch the
area it covers.

## How this repo stays legible

Four files are append-only and always current: `CHANGELOG.md`,
`decision-log.md`, `LESSONS_LEARNED.md`, `DEFERRED.md`.

There is **one live execplan per track**, in `plans/`. When a plan is finished
or abandoned it moves to `archive/`.

A plan that exists only on an unmerged branch does not exist. Nobody starting
from `main` can see it. That is how this project lost six months: the plan
describing the current goal sat on an unmerged branch from March until
September while twenty stale documents held the root directory.

`archive/` is history. Read it for context, never for direction. Paths inside
archived documents describe the layout as it was when they were written.
