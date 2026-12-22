# Supabase Migration Rollout Notes

## M18 phase-state migration (`20260221_000002_add_meeting_phase_state.sql`)

### Why this note exists

This migration adds:

- `meetings.phase_state` (`jsonb`)
- `shares.voice_candidate_metadata` (`jsonb`)
- indexes including `idx_shares_voice_candidate` on `shares`

The index statements are standard `DROP INDEX` / `CREATE INDEX` operations, which can take stronger locks on `public.shares` than desired during a live production rollout.

### Decision (post-ship hardening issue `#16`)

Default rollout strategy for this migration is:

1. Apply the migration during a low-traffic window / maintenance window.
2. Verify completion before restoring normal traffic.

We are **not** rewriting the committed migration to use `CONCURRENTLY` in-place because:

- PostgreSQL forbids `CREATE INDEX CONCURRENTLY` / `DROP INDEX CONCURRENTLY` inside transaction blocks.
- Migration runners commonly wrap migration files in transactions.
- Changing an already-shipped migration file is riskier than documenting a safe rollout procedure.

### If live traffic makes locking risk unacceptable

Use a split/manual strategy instead of editing the committed migration:

1. Run the non-index parts of the migration (or a split copy) in the normal migration path.
2. Run index changes as manual SQL outside a transaction using a DB console/session:
   - `DROP INDEX CONCURRENTLY IF EXISTS idx_shares_voice_candidate;`
   - `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_shares_voice_candidate ON public.shares (((voice_candidate_metadata->>'voiceConsistency')::int));`
3. Record the exact commands and timing in release evidence / deployment notes.

### Rollout checks (recommended)

- Before applying: confirm expected traffic window and rollback owner
- During apply: monitor active locks / query activity if available
- After apply:
  - verify `meetings.phase_state` and `shares.voice_candidate_metadata` columns exist
  - verify `idx_meetings_phase` and `idx_shares_voice_candidate` indexes exist
  - run a smoke flow (`share` -> `user-share` -> `close`) and confirm no migration-related errors

### Reminder

This file documents **operational rollout guidance**. It does not replace environment-specific DB migration commands (`supabase db push`, SQL editor, CI migration step, etc.).

## Returning visitors and completed attendance

Use a disposable restore first. These changes depend on the private intake and ownership work in #97. Check that the target is a dedicated application database before applying that earlier migration. It changes privileges across the public schema.

For a **legacy database still before the March 19 roster migration**, test `app/supabase/preflight/legacy_seat_order.sql` on the restored copy immediately before that migration. The old default assigned every existing seat zero, which violates its unique index when a room has multiple occupants. The preflight preserves known seats and adds missing positions in deterministic order. The original seat order cannot be recovered from an older schema. Resolve conflicting non-null seats before continuing. Skip this step for new installations or databases that already have the index.

Apply the December 22 migrations in order before rolling out the adapter. The participant migration stores how many times a visitor had appeared and whether they were already a regular when seated. The attendance migration counts completed meetings and refreshes the profile on corrections or removal. Schedule the backfill and index creation during a quiet window.

Run `app/supabase/tests/completed_attendance.sql` as `service_role` on the disposable database. The March 5 Clerk migration normally removes the foreign key to `auth.users`. If a legacy restore still has that key, start the test as a fixture role with permission to insert `auth.users(id)` and switch to `service_role`. The test seeds two temporary auth identities only when that key exists, switches to `service_role` for the application writes and rolls back all test rows. Confirm that the second guest cannot load the first room or see its callbacks.

For recovery, roll back the application first. Leave the additive fields in place. If the trigger causes trouble, pause writes and have the database operator remove only the `completed_attendance` trigger on `public.meetings`, then reconcile counts from completed meetings after repair. Never change the ownership policies to restore access.

## Durable core identities

On a fresh, dedicated project apply the migrations in filename order, starting with the initial schema. Skip the legacy seat repair. Use an isolated project because the private intake migration changes permissions across the public schema. Keep traffic disabled until those protections and the cast are in place.

The identity migration is `20261222231942_durable_core_character_identity.sql`. This supersedes the proposed September filename in the recovery plan. It installs the six canonical characters once, after the attendance changes. The subsequent index migration covers foreign keys for callback origins, parent callbacks and targeted shares. Keep the existing indexes on a new database until it has seen representative traffic.

On an existing database, first check for ambiguous profiles on a disposable copy. The migration stops on contradictions, duplicate matches or an unknown core character. Preserve the original UUID and references when investigating. Never combine a visitor and a core character on name alone. The old `seed-characters.ts` command now verifies identities without writing.

Run the following from the app directory after installing dependencies and syncing SvelteKit.

- Run `npm run --silent probe:supabase-core-character-identity -- --local-sql` to emit a replay test. Execute the output only on a disposable PostgreSQL database with the schema installed and stop on the first SQL error. The test checks uniqueness, immutability and replay inside a transaction that rolls back.
- Exercise the deployed Data API with `npm run probe:supabase-core-character-identity` using local server credentials. Two independent reads must resolve all six core characters without creating a single row. This is separate from the SQL tests.
- Run `tests/completed_attendance.sql` on an isolated stack, then check guest history, returning visitors, callbacks and a second user through the server. Verify browser roles cannot read any of the six tables directly.

For an environment initialized through a hosted baseline, compare the recorded SQL with these files before any later CLI push. A baseline may group the first seven scripts under one hosted version. Do not blindly replay historical files or assume local version numbers already match.
