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
