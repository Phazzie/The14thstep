-- FILE: src/infrastructure/real/migrations/0003-forget-generation.sql
-- LAYER: 3 - Infrastructure (Real)
-- PURPOSE: Decide "was this meeting started before the owner's last forget?" by a counter, not by comparing clock times.
-- ALLOWED IMPORTS: none (SQL has no imports)
-- FORBIDDEN IMPORTS: none (SQL has no imports)
-- INPUTS: none (applied after 0002-memory-forgets.sql by tools/migrate.ts, in one transaction; no parameters)
-- OUTPUTS: column memory_forgets.generation; column meetings.forget_generation
-- STATUS: TRANSLATED
-- USED BY: postgres-memory-store.ts (forgetGeneration reads it, deleteAllNotes adds 1, saveMeetingNotes compares under the per-owner advisory
--          lock); postgres-meeting-store.ts and postgres-row-codec.ts (meetings.forget_generation = MeetingRecord.forgetGeneration)
-- NOTE: Added 2026-12-11 (AUDIT X4). The W3 rule compared meetings.created_at with memory_forgets.forgotten_at, two app-clock readings that
--       may come from different servers. A per-owner counter has no clock: a meeting stamped with generation g stores notes only while the
--       owner's generation is still g.

-- STEP 1: ALTER TABLE memory_forgets ADD generation integer NOT NULL DEFAULT 1 CHECK (>= 1)
--   Every existing row stands for at least one "forget everything", so it starts at 1 (an owner with no row is generation 0).
ALTER TABLE memory_forgets ADD COLUMN generation integer NOT NULL DEFAULT 1;
ALTER TABLE memory_forgets ADD CONSTRAINT memory_forgets_generation_check CHECK (generation >= 1);

-- STEP 2: ALTER TABLE meetings ADD forget_generation integer NOT NULL DEFAULT 0 CHECK (>= -1)
--   -1 = unknown at creation (the meeting never stores notes). Existing meetings start at 0.
ALTER TABLE meetings ADD COLUMN forget_generation integer NOT NULL DEFAULT 0;
ALTER TABLE meetings ADD CONSTRAINT meetings_forget_generation_check CHECK (forget_generation >= -1);

-- STEP 3: Carry the W3 answer over for existing meetings: a meeting created after its owner's forgotten_at belongs to generation 1, so it
--   may still store notes; one created at or before it stays at 0 and so stores none, exactly as W3 decided.
UPDATE meetings m SET forget_generation = 1
	FROM memory_forgets f
	WHERE f.owner_id = m.owner_id AND m.created_at > f.forgotten_at;
