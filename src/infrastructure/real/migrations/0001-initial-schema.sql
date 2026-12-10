-- FILE: src/infrastructure/real/migrations/0001-initial-schema.sql
-- LAYER: 3 - Infrastructure (Real)
-- PURPOSE: Describe the first database schema the Postgres adapters use.
-- ALLOWED IMPORTS: none (SQL has no imports)
-- FORBIDDEN IMPORTS: none (SQL has no imports)
-- INPUTS: none (run once against an empty database by the migration runner; no parameters)
-- OUTPUTS: tables meetings, transcript_entries, beat_claims, memory_notes, memory_saves
-- STATUS: TRANSLATED
-- USED BY: postgres-meeting-store.ts, postgres-beat-commit.ts, postgres-memory-store.ts, postgres-row-codec.ts, postgres-state-codec.ts
-- RULE: Every jsonb column holds a contract value with schemaVersion 1. The codecs validate it on every read and every field is required.
-- OPEN DECISION: where the database lives (BLUEPRINT 7.3). Nothing here depends on the host.
-- NOTE: Plain PostgreSQL (13 or later); no extensions. Transaction control is left to the migration runner, which should run this file
--       as one transaction. Constraint names are explicit so a driver error's constraint_name is stable; the adapters map only SQLSTATEs.

-- STEP 1: Create TABLE meetings
--   id               uuid PRIMARY KEY
--   owner_id         uuid NOT NULL                    -- compared by the application; never filtered here
--   created_at       bigint NOT NULL CHECK (> 0)      -- EpochMs from ClockSeam, not now()
--   seed             text NOT NULL CHECK (64 lowercase hex)
--   intake           jsonb NOT NULL                   -- UserIntake; never sent to the browser. Holds mindText in plaintext.
--                                                     -- RETENTION: how long mindText is kept is an OPEN owner decision (BLUEPRINT 7.3 item 8).
--                                                     -- v1 has no purge job; mindText is never copied into another column, table, log or note.
--   roster           jsonb NOT NULL                   -- Roster
--   state            jsonb NOT NULL                   -- MeetingState, every field required (incl. closeReason, intakeSafetyLevel,
--                                                     -- expansionAttemptedEntryIds and all seven CrisisState fields)
--   version          integer NOT NULL CHECK (>= 0)    -- mirrors state.version; the compare-and-set column. 0 at insert, even for a
--                                                     -- meeting that starts in crisis at intake; +1 on every commit, never otherwise
--   last_activity_at bigint NOT NULL CHECK (> 0)      -- mirrors state.lastActivityAt, for a future abandonment sweep (open decision)
CREATE TABLE meetings (
	id               uuid    NOT NULL,
	owner_id         uuid    NOT NULL,
	created_at       bigint  NOT NULL,
	seed             text    NOT NULL,
	intake           jsonb   NOT NULL,
	roster           jsonb   NOT NULL,
	state            jsonb   NOT NULL,
	version          integer NOT NULL,
	last_activity_at bigint  NOT NULL,
	CONSTRAINT meetings_pkey PRIMARY KEY (id),
	CONSTRAINT meetings_created_at_check CHECK (created_at > 0),
	CONSTRAINT meetings_seed_check CHECK (seed ~ '^[0-9a-f]{64}$'),
	CONSTRAINT meetings_intake_check CHECK (jsonb_typeof(intake) = 'object'),
	CONSTRAINT meetings_roster_check CHECK (jsonb_typeof(roster) = 'object'),
	CONSTRAINT meetings_state_check CHECK (jsonb_typeof(state) = 'object'),
	CONSTRAINT meetings_version_check CHECK (version >= 0),
	CONSTRAINT meetings_last_activity_at_check CHECK (last_activity_at > 0)
);

-- STEP 2: Create INDEX meetings (owner_id)
CREATE INDEX meetings_owner_id_idx ON meetings (owner_id);

-- STEP 3: Create TABLE transcript_entries
--   id              uuid PRIMARY KEY
--   meeting_id      uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE
--   beat_id         text NOT NULL
--   sequence        integer NOT NULL CHECK (>= 1)
--   speaker         jsonb NOT NULL                    -- { kind: 'character', slug } | { kind: 'user' } | { kind: 'room' } (contract field `kind`)
--   kind            text NOT NULL CHECK (in the seven EntryKinds: character_share, user_share, room_line, action, crisis_script,
--                                        expansion, closing_summary)
--   interaction     text NULL                         -- the Interaction a character_share answered; an expansion copies its parent's;
--                                                     -- null for every other kind. Value list checked by the row codec
--   text            text NOT NULL CHECK (length > 0)  -- crisis_script: every responder line of one support beat joined by '\n' in ONE row
--   crisis_flagged  boolean NOT NULL                  -- true for every crisis_script row and for a user_share classified crisis
--   parent_entry_id uuid NULL REFERENCES transcript_entries(id)   -- set only for kind 'expansion'
--   quality         jsonb NULL
--   created_at      bigint NOT NULL CHECK (> 0)
--   schema_version  smallint NOT NULL CHECK (= 1)     -- no DEFAULT: the codec always writes it, so a missing value fails closed
CREATE TABLE transcript_entries (
	id              uuid     NOT NULL,
	meeting_id      uuid     NOT NULL,
	beat_id         text     NOT NULL,
	sequence        integer  NOT NULL,
	speaker         jsonb    NOT NULL,
	kind            text     NOT NULL,
	interaction     text     NULL,
	text            text     NOT NULL,
	crisis_flagged  boolean  NOT NULL,
	parent_entry_id uuid     NULL,
	quality         jsonb    NULL,
	created_at      bigint   NOT NULL,
	schema_version  smallint NOT NULL,
	CONSTRAINT transcript_entries_pkey PRIMARY KEY (id),
	-- Not deferrable: the commit inserts one row per statement in array order, so an expansion's parent must already be stored, be an
	-- earlier row of the same commit, or be the row itself (the same rule the in-memory fake applies; a breach is 23503).
	CONSTRAINT transcript_entries_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
	CONSTRAINT transcript_entries_parent_entry_id_fkey FOREIGN KEY (parent_entry_id) REFERENCES transcript_entries (id),
	CONSTRAINT transcript_entries_beat_id_check CHECK (length(beat_id) > 0),
	CONSTRAINT transcript_entries_sequence_check CHECK (sequence >= 1),
	CONSTRAINT transcript_entries_speaker_check CHECK (jsonb_typeof(speaker) = 'object'),
	CONSTRAINT transcript_entries_kind_check CHECK (kind IN (
		'character_share', 'user_share', 'room_line', 'action', 'crisis_script', 'expansion', 'closing_summary')),
	CONSTRAINT transcript_entries_text_check CHECK (length(text) > 0),
	CONSTRAINT transcript_entries_quality_check CHECK (quality IS NULL OR jsonb_typeof(quality) = 'object'),
	CONSTRAINT transcript_entries_created_at_check CHECK (created_at > 0),
	CONSTRAINT transcript_entries_schema_version_check CHECK (schema_version = 1)
);

-- STEP 4: Add constraints to transcript_entries
--   UNIQUE (meeting_id, sequence)                     -- dense ordering
--   UNIQUE (meeting_id, beat_id, kind)                -- idempotency: one entry of each kind per beat. A multi-line crisis script is one row,
--                                                     -- so this key holds without a line index
--   CHECK ((kind = 'expansion') = (parent_entry_id IS NOT NULL))
--   CHECK ((kind IN ('character_share', 'expansion')) = (interaction IS NOT NULL))
--   CHECK (kind <> 'crisis_script' OR crisis_flagged)
--   CHECK (NOT crisis_flagged OR kind IN ('user_share', 'crisis_script'))
ALTER TABLE transcript_entries
	ADD CONSTRAINT transcript_entries_meeting_sequence_key UNIQUE (meeting_id, sequence),
	ADD CONSTRAINT transcript_entries_meeting_beat_kind_key UNIQUE (meeting_id, beat_id, kind),
	ADD CONSTRAINT transcript_entries_parent_check CHECK ((kind = 'expansion') = (parent_entry_id IS NOT NULL)),
	ADD CONSTRAINT transcript_entries_interaction_check CHECK ((kind IN ('character_share', 'expansion')) = (interaction IS NOT NULL)),
	ADD CONSTRAINT transcript_entries_crisis_script_flag_check CHECK (kind <> 'crisis_script' OR crisis_flagged),
	ADD CONSTRAINT transcript_entries_crisis_flag_kind_check CHECK (NOT crisis_flagged OR kind IN ('user_share', 'crisis_script'));

-- STEP 5: Create TABLE beat_claims
--   meeting_id       uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE
--   beat_id          text NOT NULL                    -- any BeatId from beat-id.ts: plan beats, crisis beats, `${cursor}:skip:${conditionKey}`
--                                                     -- skip ids and `expand:${parentEntryId}` expansion ids
--   lease_token      uuid NULL
--   lease_expires_at bigint NULL                      -- caller-supplied now + leaseMs
--   outcome          jsonb NULL                       -- BeatOutcome (one of eight kinds) once terminal; never cleared. Skip rows are
--                                                     -- inserted with { kind: 'condition_skipped' } and no lease
--   PRIMARY KEY (meeting_id, beat_id)
--   CHECK (outcome IS NULL OR lease_token IS NULL)    -- a completed beat holds no lease
--   CHECK ((lease_token IS NULL) = (lease_expires_at IS NULL))
CREATE TABLE beat_claims (
	meeting_id       uuid   NOT NULL,
	beat_id          text   NOT NULL,
	lease_token      uuid   NULL,
	lease_expires_at bigint NULL,
	outcome          jsonb  NULL,
	CONSTRAINT beat_claims_pkey PRIMARY KEY (meeting_id, beat_id),
	CONSTRAINT beat_claims_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
	CONSTRAINT beat_claims_outcome_check CHECK (outcome IS NULL OR jsonb_typeof(outcome) = 'object'),
	CONSTRAINT beat_claims_completed_no_lease_check CHECK (outcome IS NULL OR lease_token IS NULL),
	CONSTRAINT beat_claims_lease_pair_check CHECK ((lease_token IS NULL) = (lease_expires_at IS NULL))
);

-- STEP 6: Create TABLE memory_notes
--   id             uuid PRIMARY KEY
--   owner_id       uuid NOT NULL
--   meeting_id     uuid NOT NULL                      -- no FK: notes outlive a deleted meeting
--   kind           text NOT NULL CHECK (in ('theme','callback'))
--   about_slug     text NULL
--   text           text NOT NULL CHECK (length > 0)   -- a paraphrase; never the person's own words or their intake text
--   created_at     bigint NOT NULL CHECK (> 0)
--   times_used     integer NOT NULL CHECK (>= 0)
--   last_used_at   bigint NULL
--   schema_version smallint NOT NULL CHECK (= 1)
CREATE TABLE memory_notes (
	id             uuid     NOT NULL,
	owner_id       uuid     NOT NULL,
	meeting_id     uuid     NOT NULL,
	kind           text     NOT NULL,
	about_slug     text     NULL,
	text           text     NOT NULL,
	created_at     bigint   NOT NULL,
	times_used     integer  NOT NULL,
	last_used_at   bigint   NULL,
	schema_version smallint NOT NULL,
	CONSTRAINT memory_notes_pkey PRIMARY KEY (id),
	CONSTRAINT memory_notes_kind_check CHECK (kind IN ('theme', 'callback')),
	CONSTRAINT memory_notes_text_check CHECK (length(text) > 0),
	CONSTRAINT memory_notes_created_at_check CHECK (created_at > 0),
	CONSTRAINT memory_notes_times_used_check CHECK (times_used >= 0),
	CONSTRAINT memory_notes_schema_version_check CHECK (schema_version = 1)
	-- last_used_at has no CHECK on purpose: markNotesUsed stores the caller's EpochMs as given, exactly as the in-memory fake does.
);

-- STEP 7: Create INDEX memory_notes (owner_id, created_at DESC, id)
CREATE INDEX memory_notes_owner_created_idx ON memory_notes (owner_id, created_at DESC, id);

-- STEP 8: Create TABLE memory_saves                  -- idempotency marker for saveMeetingNotes; kept after deleteAllNotes
--   owner_id    uuid NOT NULL
--   meeting_id  uuid NOT NULL
--   saved_count integer NOT NULL CHECK (>= 0)
--   PRIMARY KEY (owner_id, meeting_id)
CREATE TABLE memory_saves (
	owner_id    uuid    NOT NULL,
	meeting_id  uuid    NOT NULL,
	saved_count integer NOT NULL,
	CONSTRAINT memory_saves_pkey PRIMARY KEY (owner_id, meeting_id),
	CONSTRAINT memory_saves_saved_count_check CHECK (saved_count >= 0)
);
