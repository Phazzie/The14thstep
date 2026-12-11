-- FILE: src/infrastructure/real/migrations/0002-memory-forgets.sql
-- LAYER: 3 - Infrastructure (Real)
-- PURPOSE: Record when each viewer last asked the room to forget every memory note.
-- ALLOWED IMPORTS: none (SQL has no imports)
-- FORBIDDEN IMPORTS: none (SQL has no imports)
-- INPUTS: none (applied after 0001-initial-schema.sql by tools/migrate.ts, in one transaction; no parameters)
-- OUTPUTS: table memory_forgets
-- STATUS: TRANSLATED
-- USED BY: postgres-memory-store.ts (deleteAllNotes writes it; saveMeetingNotes reads it under the per-owner advisory lock)
-- NOTE: Added 2026-12-11 (AUDIT W3). A meeting created at or before an owner's forgotten_at stores no notes when it closes later, so
--       "forget everything" in one tab is not undone by a meeting that finishes in another tab afterwards.

-- STEP 1: Create TABLE memory_forgets
--   owner_id     uuid PRIMARY KEY                    -- one row per viewer who ever pressed "forget everything"
--   forgotten_at bigint NOT NULL CHECK (> 0)         -- EpochMs from ClockSeam (the latest delete wins), never now()
CREATE TABLE memory_forgets (
	owner_id     uuid   NOT NULL,
	forgotten_at bigint NOT NULL,
	CONSTRAINT memory_forgets_pkey PRIMARY KEY (owner_id),
	CONSTRAINT memory_forgets_forgotten_at_check CHECK (forgotten_at > 0)
);
