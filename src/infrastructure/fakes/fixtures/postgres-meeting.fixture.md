# postgres-meeting.fixture.md

STATUS: AUDITED (placeholder content; storage cases for tests/parity, not FixtureScenarioName cases)

PLACEHOLDER — capture from the live API in Phase 0 step 2; no real response recorded yet.

Target: a scratch Postgres database built from `src/infrastructure/real/migrations/0001-initial-schema.sql`, reached with
`TEST_DATABASE_URL`. Used by `postgres-meeting-store.ts`, `postgres-beat-commit.ts`, `postgres-row-codec.ts`, `postgres-state-codec.ts`.
What to capture: the raw rows returned by each query (as JSON, column names as stored), the Postgres error `code` (SQLSTATE) for each
failure, and the elapsed time. These rows become the codec's test inputs.

## Case 1 — happy commit

- Steps: createMeeting (version 0) → claimBeat (now=1000, leaseMs=30000) → commitBeat with expectedVersion 0, nextState.version 1,
  two DraftEntries, completeClaim with the granted token.
- Capture: the `meetings` row before and after, both `transcript_entries` rows (sequences 1 and 2), the `beat_claims` row after.
- Expected contract result: `{ ok: true, value: { state: version 1, entries: [seq 1, seq 2] } }`; loadOutcome returns the stored outcome;
  a second claimBeat returns `{ status: 'completed' }`.

## Case 2 — edge (version conflict)

- Steps: two commits with expectedVersion 0 against the same meeting, the second after the first succeeds.
- Capture: the SQLSTATE or the zero-row update result of the second.
- Expected contract result: second commit → `VERSION_CONFLICT`; no entries, state or outcome written by it.

## Case 3 — failure (expired lease takeover)

- Steps: worker A claims at now=1000 with leaseMs=30000; worker B claims at now=31000 (takes over, new token); A commits with its token.
- Capture: the `beat_claims` row after B's claim; A's commit result.
- Expected contract result: B gets `{ status: 'claimed' }`; A's commit → `CLAIM_LOST` and writes nothing; B's commit succeeds.

## Case 4 — edge (skipped conditionals)

- Steps: commitBeat with expectedVersion 1, nextState.version 2, nextState.cursor moved to the resolved beat's cursor, and two
  `skipOutcomes` keyed by `beat-id.skipBeatId`; then the same skip keys again in a later commit.
- Expected contract result: both skip rows stored as `{ kind: 'condition_skipped' }`; the repeat is a no-op, never `DUPLICATE_ENTRY`;
  loadOutcome on a skip key returns the skip outcome.

## Case 5 — edge (crisis at intake, multi-line crisis script)

- Steps: createMeeting with a state already in crisis (status `in_crisis`, crisis.active true) at version 0; commit one crisis support beat
  whose single `crisis_script` entry holds three responder lines joined by `\n`, crisisFlagged true.
- Expected contract result: createMeeting → ok at version 0; the commit → one entry, no `DUPLICATE_ENTRY`; createMeeting with version 1 →
  `CORRUPT_RECORD`; a commit whose nextState.version is not expectedVersion + 1 → `CORRUPT_RECORD`.

Also capture once: a row with a hand-corrupted `state` JSON column and a row missing one MeetingState field (each → `CORRUPT_RECORD`
from the codec, no default filled in), a duplicate `(meeting_id, beat_id, kind)` insert (SQLSTATE 23505 → `DUPLICATE_ENTRY`), a statement
timeout (SQLSTATE 57014 → `STORAGE_TIMEOUT`, retryAfterMs = `PostgresAdapterConfig.defaultRetryAfterMs`), a refused connection
(→ `STORAGE_UNAVAILABLE`, same retryAfterMs), and loadMeeting with a malformed id such as `not-a-uuid` (→ `NOT_FOUND`, no query sent).
