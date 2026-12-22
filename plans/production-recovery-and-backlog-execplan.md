# Restore Production Reliability And Mine The Next Safe Backlog Slices

This ExecPlan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This document must be maintained in accordance with [PLANS.md](../PLANS.md).

Start with [STATUS.md](../STATUS.md). March observations are historical. Verify the deployment target before acting. This track covers #71 and the core character identity prerequisite in #79.

## Purpose / Big Picture

Guests and members should each be able to join a meeting, hear the room, return to it and keep their history private. Verify a private preview before switching the live site.

The plan is intentionally ordered around user-visible recovery first, then merge hygiene, then backlog throughput. The site being healthy matters more than new features. After production is healthy, the work should continue in small decision-gated slices so local work, GitHub, and Vercel remain synchronized.

This plan also assumes a high-agency implementation style. The executing agent should be decisive, should not stop for routine ambiguity, and should prefer the clean root-cause fix over timid symptom-patching. The only acceptable reason to pause is a true external blocker such as missing credentials, destructive irreversible risk, or the need for a user-owned production secret that cannot be inferred safely.

## Progress

- [x] (2026-12-22 06:54Z) Tested returning visitors, voice persistence, private callbacks, and attendance locally under #79 and #71.
- [x] (2026-12-22 23:26Z) Installed the seven-script baseline on a dedicated empty database and applied the identity migration. The old project was left alone.
- [x] (2026-12-22 23:31Z) Implemented IDENTITY-A and IDENTITY-B in #102. Verified migration replay, six unique core profiles, immutable keys, and the adapter on disposable PostgreSQL with a test HTTP transport.
- [x] (2026-12-22 23:34Z) Reviewed identity consumers for IDENTITY-C. A missing cast member now stops six tested dependent write paths before persistence. Verified three new indexes, all six tables and synthetic meeting rollback on the hosted database.
- [ ] Run the app probes against the Supabase Data API, the HTTP interface used by the deployed server. Verify access in a private preview under #71 and resolve the live samples under #91.

- [x] (2026-03-18 09:50Z) Distinguished the intended web project from an older project attached to the same repository.
- [x] (2026-03-18 09:50Z) Merged the Clerk session-cookie hotfix as PR `#68` / commit `b7bcdd8`, which fixed the member-session issue where Clerk suffixed cookies such as `__session_*` were ignored by the server.
- [x] (2026-03-18 09:50Z) Confirmed the user rotated the xAI key and that Vercel reported a fresh successful production deployment after the rotation.
- [x] (2026-03-18 09:50Z) Reproduced the remaining live failure: landing page loads, but guest bootstrap still returns `503` on production.
- [x] (2026-03-18 09:50Z) Matched the unavailable database host and connection settings to the previous tenant. Its shared pooler still resolved.
- [x] (2026-03-18 09:50Z) Opened PR `#69` (`fix(auth): harden Clerk session cookie selection`) to address the review follow-up where multiple Clerk session cookies should be tried in order instead of failing on the first stale token.
- [x] (2026-03-18 20:10Z) Confirmed that all three production Postgres URLs (`POSTGRES_URL`, `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`) fail with `Tenant or user not found`, so the direct pooler path is not a viable unattended recovery target.
- [x] (2026-03-18 20:12Z) Confirmed Supabase CLI is not installed on this machine and there is no saved Supabase auth/config, so a fresh Supabase reprovision cannot be completed autonomously from the current environment.
- [x] (2026-03-18 20:45Z) Landed the bounded issue `#10` hardening slice on branch `codex/narrative-context-hardening-2026-03-18` and opened draft PR `#70` (`fix(core): harden narrative context fallback handling`).
- [x] (2026-03-18 20:50Z) Commented a concrete prompt-surface inventory onto issue `#17`, including grouped runtime surfaces and the smallest safe follow-up slices.
- [x] (2026-03-18 20:53Z) Opened issue `#71` to track production database backend reprovisioning as the current external blocker.
- [x] (2026-09-14 09:54Z) Added an executable three-slice plan for #79: a uniquely versioned migration and real local probe, a read-only adapter mapping, and focused identity verification before #81 database work.
- [ ] Connect the private preview to the replacement database and test both identity types before promotion.
- [ ] Land the minimum production recovery change or env update, redeploy, and verify both guest and member meeting start on the real public site.
- [ ] Merge or close PR `#69` after the production recovery decision is made so auth work does not linger as half-finished local state.
- [ ] Review and ship or revise draft PR `#70` after a trustworthy narrow test/build pass is available.
- [ ] After production is stable, turn the issue `#17` inventory into the next 2-3 prompt-writing slices instead of one giant rewrite.

## Surprises & Discoveries

The old seat backfill assigned zero to every participant. A two-seat SQL restore reproduced error 23505. The legacy preflight passes on repeated runs. The shares table also has two separate foreign keys to characters.

The March investigation identified two hosting targets and a failed database connection. The original guest request returned 503 even after the cookie fix. All three connection variants pointed at an unavailable tenant. Recheck configuration at release time.

The original adapter inserted missing profiles by name. Two cold reads could race. A visitor could share a name with the cast. The identity migration now seeds the cast, and the server reads validated slug and UUID pairs. A regression test showed a missing cast member could leave a visitor share saved despite the request returning an error. The write preflight prevented all six attempted writes.

SQL tests on the replacement passed. The hosting account denied the environment listing request. A browser run with test adapters and a direct SQL session do not exercise the deployed server's connection. The real HTTP probes remain open.

- Observation: the planned private, identity, and beat migrations need different leading numeric versions.
  Evidence: Supabase parses the digits before the first underscore as the migration version. Descriptive suffixes such as `_000004_` and `_000005_` do not order files that share the same leading date.

## Decision Log

On December 22, 2026 we made this decision. Keep the shipped migrations unchanged. Use the legacy preflight only on older restores, apply two additive migrations, and select the speaker by its named foreign key.

On December 22, 2026 we chose a clean replacement database with a migration-owned cast. Preserve prior UUIDs and reject ambiguous records. Since a name can change or belong to a visitor, the adapter uses the permanent core_slug instead. The following decisions record earlier incident history.

- Decision: Treat production recovery as a database-path problem, not an auth/UI problem.
  Rationale: The Clerk cookie bug is already merged and deployed. The remaining production `503` persists after that fix and after xAI rotation, so continuing to tweak auth or prompts would be drift.
  Date/Author: 2026-03-18 / Codex

- Decision: Use the repo root for all future Vercel environment inspection and mutation.
  Rationale: The nested `app/.vercel/project.json` still points to the retired `the14thstep` project and will mislead any future environment work.
  Date/Author: 2026-03-18 / Codex

- Decision: Prefer restoring a valid backend reference over a large adapter rewrite.
  Rationale: Swapping the database seam from Supabase REST to direct Postgres can be done cleanly, but it is still a meaningful architectural change. The least-debt fix is to restore a valid existing backend if one is available.
  Date/Author: 2026-03-18 / Codex

- Decision: If no valid Supabase REST project can be restored from available credentials and local context, implement a clean Postgres-backed `DatabasePort` adapter rather than patching around the dead REST host.
  Rationale: The direct Postgres pooler host still resolves, and the current code already separates database access behind `DatabasePort`. A real adapter is acceptable; ad hoc route-level SQL would be debt.
  Date/Author: 2026-03-18 / Codex

- Decision: Do not continue building a Postgres-backed production adapter against the currently configured production credentials.
  Rationale: The live Postgres URLs are not merely using the wrong transport; they all fail with `Tenant or user not found`, so there is no actual database target to restore against. Building the adapter now would create speculative code without an operational backend.
  Date/Author: 2026-03-18 / Codex

- Decision: Treat production recovery as externally blocked pending a newly provisioned database target, and use the blocked time to mine bounded backlog work that does not overlap the database outage.
  Rationale: The remaining work that can be done autonomously with high confidence is code hardening and diagnosis on slices that do not depend on the dead backend.
  Date/Author: 2026-03-18 / Codex

- Decision: Convert backlog work into durable artifacts while production is blocked: a real PR for issue `#10`, an issue comment inventory for issue `#17`, and a first-class outage issue for the missing backend.
  Rationale: This keeps momentum without pretending the live outage is fixed, and it prevents the blocked time from collapsing into undocumented local analysis.
  Date/Author: 2026-03-18 / Codex

- Decision: Keep backlog mining strictly secondary to production recovery.
  Rationale: The site is currently broken for real users, so backlog work should only begin after guest/member start flows are verified live.
  Date/Author: 2026-03-18 / Codex

- Decision: give core characters an explicit immutable `core_slug`, seed them in `20261222231942_durable_core_character_identity.sql`, and make `loadCharacterMaps` read-only.
  Rationale: memory, callbacks, shares, and participant rows all depend on one stable UUID per domain character. A unique slug and migration-owned seed remove the race; rejecting uninspected historical duplicates avoids inventing a destructive merge policy before the affected rows and foreign-key references can be examined.
  Date/Author: 2026-09-14 / Codex

- Decision: split #79 into `IDENTITY-A`, `IDENTITY-B`, and `IDENTITY-C` and finish them before `BEAT-F` in the server-owned meeting plan.
  Rationale: the migration and real local probe must prove the database invariant before the adapter trusts it, while the final slice checks every runtime caller and governance reference without mixing in meeting-beat behavior.
  Date/Author: 2026-09-14 / Codex

## Outcomes & Retrospective

Seven migrations ran on local PostgreSQL through PGlite. A synthetic 31-meeting run exercised a handoff, stale and retired states, a significant return, a linked variant and a second guest. The Supabase transport and dialogue were simulated. From app run `npm run verify:composition` and `npm run test:e2e`. Use `node --env-file-if-exists=.env.local --import tsx probes/rosterHistoryProbe.ts` with a dedicated test identity after a completed visit. The workspace has no live Supabase URL, service credential, probe account or xAI key. The local stream probe passed. Keep the freshness gate in place.

All nine repository migrations applied to an empty local database. The hosted baseline groups seven scripts, followed by identity and index migrations. Tests as the service role passed the attendance, callback and identity assertions. No test meetings, user profiles, visitor profiles or shares remained. The app still needs a live provider test, a reviewed preview and a release decision.

## Context and Orientation

The SvelteKit app lives in app/. Confirm the web project and source revision in the hosting dashboard. Multiple projects can report checks on the same revision.

The user-visible entry point is `app/src/routes/+page.svelte` and `app/src/routes/+page.server.ts`. Guests click `Continue as Guest`; members use Clerk sign-in/sign-up. The server creates request-scoped seams in `app/src/hooks.server.ts`. Those seams include:

- `auth`, implemented in `app/src/lib/server/seams/auth/adapter.ts`
- `database`, implemented in `app/src/lib/server/seams/database/adapter.ts`
- `grokAi`, implemented in `app/src/lib/server/seams/grok-ai/adapter.ts`

The earlier incident and PRs #68 and #69 concerned cookie selection and an unreachable database. Check current access, app configuration and database health independently. No old credentials are needed for a clean installation.

The phrase "decision-gated promotion" means: prove a change locally, push a small PR, handle review, merge, and only then begin the next slice. This repository already uses that workflow and it should continue.

The permanent cast in app/src/lib/core/characters.ts consists of Marcus, Heather, Meechie, Gemini, Gypsy and Chrystal. Each has one short identifier (slug) and one database UUID. The server validates both directions in app/src/lib/server/seams/database/adapter.ts. Visitors keep their own UUIDs even when a name matches.

The phrase "subagent" means a separate smaller agent thread used in parallel for bounded work. In this plan, subagents are used for exploration, log collection, and non-overlapping backlog slices; the main agent remains the final integrator.

This plan uses three review phrases in a precise way:

- A "root-cause review" means asking whether the proposed fix attacks the actual failure source or only a surface symptom.
- A "harsh but fair critique" means deliberately arguing against the chosen fix as if reviewing it for regressions, shortcuts, or architecture drift.
- An "architecture review" means checking whether the change belongs at the seam, adapter, route, or UI layer, and rejecting fixes that solve the bug in the wrong layer.

## Plan of Work

The work is divided into two large phases: recover production first, then mine safe backlog slices.

IDENTITY-A is implemented. The migration in app/supabase/migrations/20261222231942_durable_core_character_identity.sql installs six core profiles and protects UUIDs and slugs. It stops on conflicting records. The follow-up 20261222232945_index_callback_and_share_references.sql covers three foreign keys. See app/supabase/migrations/README.md before applying changes.

IDENTITY-B is implemented. The loadCharacterMaps function reads six slug and UUID pairs. It rejects missing or duplicate identities. The old seed command now only verifies the cast. Adapter tests exercise shares, returning visitors, callbacks and participant reads.

For IDENTITY-C, the local source review is complete. Run the HTTP check in app/probes/coreCharacterIdentityProbe.mjs against a configured test stack before closing #79. The new app requires the schema first. Verify #97 and #101 are present in the release candidate. Test the approved revision on a private preview before public promotion.

Only after production recovery, except for explicitly unblocked local prerequisites such as #79, should backlog mining begin. Each backlog slice must repeat the same discipline: diagnose first, enumerate at least two candidate fixes or approaches, write a harsh but fair critique of the leading option, then implement the smallest root-cause fix that survives critique. The first implementation slice should be issue `#10`, which is bounded and code-oriented: harden narrative-context generator error handling and fallback cache behavior. The second slice should be issue `#17`, but only as an analysis/inventory pass first. That pass should identify every prompt surface and propose a minimal follow-up change list; it should not rewrite all prompt logic in one go. Issues `#7` and `#8` remain product-decision-heavy and should stay deferred unless the restored live behavior provides enough evidence to settle them.

## Autonomous Execution, Review, And Quality Gates

This section is the operating spine of the plan. The main agent should follow it for production recovery and for every later backlog slice.

Start every slice with a diagnosis memo written into this plan. That memo must explain the problem in plain language, list the evidence, and name at least two plausible fixes. One of those fixes may be "do nothing yet" if the evidence is too weak. Then write a harsh but fair critique of the most tempting fix. The critique must actively look for symptom-patching, wrong-layer changes, regressions, hidden coupling, and merge-risk. If the critique exposes a fatal weakness, revise the plan before changing code.

After diagnosis and critique, do an architecture review. The architecture review must answer which layer owns the problem in this repository. In this codebase the allowed strong layers are seams, adapters, core logic, route handlers, and UI. Fixes should land in the highest-leverage correct layer. For example, a dead database transport belongs in a database adapter, not in a route-level conditional. A session-cookie parsing bug belongs in auth/session helpers, not in every route.

Once the architecture layer is chosen, the main agent should make a decisive call and proceed. "Decisive" here means choosing a path and executing it fully, not continuing to hedge after the evidence is strong. The agent should still be brave enough to choose a bigger but cleaner fix when the smaller one is obviously wrong. Avoid the false virtue of minimalism when minimalism would preserve the bug.

Subagents should be used in parallel but with disjoint scopes. One explorer should gather live evidence. Another explorer should challenge assumptions or inspect schema/runtime details. Workers should only edit disjoint code areas. The main agent owns the final diff, the final test selection, the final PR, and the final merge decision.

Before every PR, run a merge-readiness review. That review must ask:

- Does this change fix the root cause or just hide it?
- Does it reduce architectural debt, preserve it, or increase it?
- Are the tests proving the real behavior, or only proving the code moved?
- Is there a smaller or cleaner seam-level change that would have been better?
- What is the most likely regression, and how was it checked?

After every merge, update this plan's `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` sections immediately. Then re-base the next step on the new `main`, not on stale local residue.

## Concrete Steps

Work from the repository root unless a step explicitly says `app/`.

Use Node 24 in app/. Apply migrations to a disposable database and run the SQL tests described in supabase/migrations/README.md. Supply server credentials through a private environment and use a test profile for the memory check. Never print configuration values. In PowerShell run the following commands.

    npm.cmd ci
    npm.cmd run probe:auth
    npm.cmd run probe:supabase-memory
    npm.cmd run probe:grok-contract
    npm.cmd run verify:fixtures
    npm.cmd run probe:supabase-core-character-identity
    npm.cmd run test:unit -- --run src/lib/server/seams/database/adapter.spec.ts
    npm.cmd run verify:contracts
    npm.cmd run verify:composition
    npm.cmd run check
    rg -n "missingProfiles|\.from\('characters'\).*\.insert|\.eq\('intro_style'|\.in\('name'" src/lib/server/seams/database/adapter.ts

Check for six distinct identities and zero writes from the read-only probe. A missing or malformed mapping must stop dependent writes. Run npm run test:unit -- --run, npm run build and npm run test:e2e. Report simulated HTTP runs separately from real API runs.

Use the hosting dashboard to confirm the intended revision, server-only credentials and rollback deployment. Check every required CI job and remaining review. First run the following on an isolated preview. Repeat on the live site only after release criteria pass.

    1. Open the verified deployment.
    2. Click Continue as Guest
    3. Complete the 4-step setup flow
    4. Submit Join Meeting
    5. Observe redirect to /meeting/<id>
    6. Wait up to 20 seconds and observe room content appearing

For member verification, repeat with a real test account or a newly created one. A valid result is not only successful login; it is successful meeting start.

After local verification but before PR, run one red-team pass through a subagent or separate review thread. That review should inspect only the proposed diff and should be instructed to find the strongest reason the fix should not ship. Address immediate findings before opening the PR.

Once production is healthy, continue with the first backlog slice:

    # Use the repository root.
    gh issue view 10

Implement only the narrative-context hardening work in a fresh branch from updated `main`, verify it, open a PR, and merge it before starting the next issue.

Then do the issue `#17` analysis slice:

    # Use the repository root.
    gh issue view 17

Produce a prompt-surface inventory, a recommendation, and either a PR with documentation-only guidance or a follow-up issue expansion if code changes are not yet justified.

## Validation and Acceptance

Production recovery is accepted only if all of the following are true:

- The correct site loads with guest and member entry points.
- A guest can click `Continue as Guest`, complete setup, submit `Join Meeting`, and reach a meeting URL without a `503`.
- A member can sign in or sign up and also reach a meeting URL without bootstrap failure.
- After reaching `/meeting/<id>`, the room continues into actual content. The meeting does not stall before AI output.
- Logs show no bootstrap 503s for these test flows. The database adapter passes contract tests and the production build succeeds. A completed meeting counts once after retry. A second user cannot read the first user's meeting or trigger its callbacks.

Backlog mining is accepted only if each slice is shipped as its own PR and leaves `main` deployable after merge.

Core character identity #79 is accepted only when the real local Supabase probe and focused adapter tests prove all of the following: the migration versions are unique and ordered private then identity then beats; exactly the six `CORE_CHARACTERS` slugs each resolve to one UUID; core names are case-insensitively unique; an existing slug cannot change; a duplicate or unknown historical core row stops migration rather than being silently merged; `loadCharacterMaps` and every representative character read execute no insert; a missing or duplicate mapping returns `CONTRACT_VIOLATION`; and existing share, participant, callback, and lifecycle adapter behavior still maps domain slugs and database UUIDs consistently. The hosted-data preflight remains required before eventual production application.

No slice is accepted if the only proof is unit tests. Each production-facing slice must include one human-verifiable behavior check or a real runtime log check that demonstrates the user-visible improvement.

## Idempotence and Recovery

Do not reset the replacement database or remove the prior project. Compare the hosted migration records with the actual schema before a CLI push. If a step fails, stop before switching traffic. Retain the last known working release and its configuration together. If a switch regresses, restore that pair and recheck both access paths. Never print keys or include provider identifiers in the repository.

If review feedback identifies a real wrong-layer fix, do not defend the existing patch out of sunk-cost loyalty. Rewrite or replace it while the slice is still small. This plan explicitly prefers correctness and clean architecture over preserving already-written code.

The identity migration is repeat-safe after success: nullable-column creation, known-row assignment, missing-row inserts, constraints, indexes, and trigger creation use guarded or replacement forms. It deliberately aborts before mutation when candidate identities are ambiguous. Do not delete duplicate character rows or rewrite their foreign keys without first capturing the actual referencing rows and reviewing a deterministic repair; retry the same migration only after that separate repair leaves one candidate per slug.

## Artifacts and Notes

Local application results on December 22 include 550 tests and five browser checks. Type checking had eight prior warnings. SQL tests use rollback transactions. The previous samples for model success, model rejection and database latency require new measurements. See #91. Inspect pending deployments directly before release.

## Interfaces and Dependencies

The app uses a server-only Supabase client. The identity migration changes the mapping inside the adapter without changing the public database contract.

The #79 migration is `app/supabase/migrations/20261222231942_durable_core_character_identity.sql`. It adds `characters.core_slug text`, constrained to the six current `CORE_CHARACTERS` slugs for seeded rows and null for non-core rows. A unique constraint owns slug identity, a partial unique index on `lower(name)` protects core names, and a trigger rejects changing a non-null slug. `loadCharacterMaps` remains internal to `app/src/lib/server/seams/database/adapter.ts`; it becomes a pure read of the six canonical slug/UUID pairs and returns the existing `SeamResult` error shape without adding a new public `DatabasePort` method.

Keep database validation, application implementation and independent review separate. The coordinator owns the integrated test and release decision.
After production recovery is complete, subagent usage for backlog mining should be:

- One worker on issue `#10` implementation.
- One explorer on issue `#17` prompt-surface inventory and recommendation.
- The main agent keeps integration ownership and merge-readiness checks.

## Revision Note

2026-03-18 / Codex: Created this plan after confirming that the merged Clerk auth fix is live, the xAI key has been rotated, and the remaining production outage is tied to the stale Supabase project ref still configured in the real `app` Vercel project. Revised the plan the same day to add explicit root-cause review, harsh-critique loops, architecture review gates, red-team review before PRs, and a higher-agency standard for decisive implementation.

2026-09-14 / Codex: Added the missing executable #79 prerequisite mapped here by `STATUS.md`. The new `IDENTITY-A` through `IDENTITY-C` slices define the unique migration version, duplicate stop condition, real local probe, read-only adapter conversion, focused acceptance commands, and the exact merge gate before server-owned meeting persistence begins.

December 22, 2026 revision. Recorded the owner-scoped continuity checks and the remaining hosted verification because earlier tests covered a single visit.

December 22, 2026 revision. Reconciled the replacement schema with the December identity and index migrations. Retired obsolete recovery commands and removed environment-specific references. Direct SQL and local adapter results are recorded separately from pending Data API and production checks.
