# postgres-memory.fixture.md

STATUS: AUDITED (placeholder content; storage cases for tests/parity, not FixtureScenarioName cases)

PLACEHOLDER — capture from the live API in Phase 0 step 2; no real response recorded yet.

Target: the same scratch database. Used by `postgres-memory-store.ts` and `postgres-row-codec.ts`.

## Case 1 — happy save

- Steps: saveMeetingNotes(owner A, meeting 1, 3 notes) → listNotes(owner A, 10).
- Capture: the three `memory_notes` rows, the `memory_saves` row, the list result order.
- Expected contract result: save → `ok(3)`; list → 3 notes newest-first (createdAt desc, id asc).

## Case 2 — edge (duplicate meeting save)

- Steps: call saveMeetingNotes(owner A, meeting 1, different notes) a second time.
- Expected contract result: `ok(3)` (the stored count), and no rows added or replaced.

## Case 3 — failure (delete-all, then stale save)

- Steps: deleteAllNotes(owner A) → listNotes(owner A, 10) → retry saveMeetingNotes(owner A, meeting 1, ...).
- Capture: the delete count, the empty list, and the retry result.
- Expected contract result: delete → `ok(3)`; list → `ok([])`; retry → `ok(3)` with no rows written (the save marker survives deletion,
  so a late retry never brings deleted notes back). Second deleteAllNotes → `ok(0)`.
