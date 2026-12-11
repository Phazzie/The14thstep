// FILE: tests/parity/memory-store.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the Postgres memory store behaves exactly like the in-memory store.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: TEST_DATABASE_URL (real side, via the test runner's env)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.
// The Postgres side loads its adapter lazily and only when TEST_DATABASE_URL is set; each run gets a fresh schema (postgres-schema.ts).

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MemoryNote } from '../../src/contracts/memory';
import type { MemoryStoreSeam } from '../../src/contracts/seams/memory-store';
import { InMemoryMemoryStore } from '../../src/infrastructure/fakes/in-memory-memory-store';
import { openSchema, PG_SKIP_REASON, type ParitySchema } from './postgres-schema';

const RETRY = 1000;
const CAP = 4;
const T0 = 1_800_000_000_000;
/** meetingCreatedAt for every seeded meeting (AUDIT W3): before T0, and no test forgets before it unless the case says so. */
// (Changed 2026-12-11, AUDIT X4) The fourth argument is now the meeting's forget generation: every owner here is fresh (generation 0),
// and no test forgets before a seeded save unless the case says so.
const STARTED = 0;
let counter = 0;
const uuid = (): string => `fedcba00-0000-4000-8000-${(counter += 1).toString(16).padStart(12, '0')}`;
const code = (r: { ok: boolean; error?: { code: string } }): string => (r.ok ? 'ok' : (r.error as { code: string }).code);
const value = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
	if (!r.ok) throw new Error(`expected ok, got ${r.error.code}`);
	return r.value;
};

const note = (ownerId: string, meetingId: string, createdAt: number, over: Partial<MemoryNote> = {}): MemoryNote => ({
	schemaVersion: 1, id: uuid(), ownerId, meetingId, kind: 'theme', aboutSlug: null, text: `theme from ${createdAt - T0}`, createdAt, timesUsed: 0, lastUsedAt: null, ...over
});
/** Saves `count` notes for a new meeting, created one second apart starting at `from`. */
async function seed(store: MemoryStoreSeam, ownerId: string, count: number, from = T0): Promise<MemoryNote[]> {
	const meetingId = uuid();
	const notes = Array.from({ length: count }, (_, i) => note(ownerId, meetingId, from + i * 1000));
	expect(value(await store.saveMeetingNotes(ownerId, meetingId, notes, STARTED))).toBe(count);
	return notes;
}
const all = async (store: MemoryStoreSeam, ownerId: string) => value(await store.listNotes(ownerId, 100));
const newestFirst = (notes: readonly MemoryNote[]) => [...notes].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));

let schema: ParitySchema | null = null;
let realStore: MemoryStoreSeam | null = null;
beforeAll(async () => {
	if (PG_SKIP_REASON !== null) return;
	schema = await openSchema();
	const { PostgresMemoryStore } = await import('../../src/infrastructure/real/postgres-memory-store');
	realStore = new PostgresMemoryStore({ connectionString: schema.connectionString, statementTimeoutMs: 5000, defaultRetryAfterMs: RETRY, connectTimeoutSeconds: 10, idleTimeoutSeconds: 30, maxConnections: 10, schemaRecheckMs: 30000 }, CAP);
});
afterAll(async () => {
	await schema?.drop();
});

const sides = [
	{ name: 'fake', skip: null as string | null, make: () => { const fake = new InMemoryMemoryStore({ maxNotesPerViewer: CAP, retryAfterMs: RETRY }); return { store: fake as MemoryStoreSeam, fake }; } },
	{ name: 'real', skip: PG_SKIP_REASON, make: () => ({ store: realStore as MemoryStoreSeam, fake: null as InMemoryMemoryStore | null }) }
];

for (const side of sides) {
	describe.skipIf(side.skip !== null)(`memory store parity (${side.name})${side.skip === null ? '' : ` [skipped: ${side.skip}]`}`, () => {
// STEP 1: Given saved notes, Then listNotes(ownerId, limit) returns them for that owner only, newest first, at most limit; limit 0 returns [].
		it('STEP 1: listNotes returns only the owner\'s notes, newest first, at most limit; limit 0 is []', async () => {
			const { store } = side.make();
			const owner = uuid();
			const other = uuid();
			const mine = [...(await seed(store, owner, 2, T0)), ...(await seed(store, owner, 1, T0 + 500))];
			await seed(store, other, 2, T0 + 10_000);
			expect(await all(store, owner)).toEqual(newestFirst(mine));
			expect(value(await store.listNotes(owner, 2))).toEqual(newestFirst(mine).slice(0, 2));
			expect(value(await store.listNotes(owner, 0))).toEqual([]);
			expect(value(await store.listNotes(uuid(), 5))).toEqual([]);
		});

// STEP 2: Given saveMeetingNotes twice for one meeting, Then the second is a no-op success returning the stored count (the fake side checks controls.snapshot(viewerId)).
		it('STEP 2: a second save for the same meeting is a no-op that returns the stored count', async () => {
			const { store, fake } = side.make();
			const owner = uuid();
			const meetingId = uuid();
			const first = [note(owner, meetingId, T0), note(owner, meetingId, T0 + 1)];
			expect(value(await store.saveMeetingNotes(owner, meetingId, first, STARTED))).toBe(2);
			const retry = [note(owner, meetingId, T0 + 2), note(owner, meetingId, T0 + 3), note(owner, meetingId, T0 + 4)];
			expect(value(await store.saveMeetingNotes(owner, meetingId, retry, STARTED))).toBe(2);
			expect(await all(store, owner)).toEqual(newestFirst(first));
			if (fake !== null) expect(fake.snapshot(owner)).toEqual(newestFirst(first));
		});

// STEP 3: Given markNotesUsed, Then timesUsed rises and lastUsedAt equals the given time; unknown ids are ignored.
		it('STEP 3: markNotesUsed raises timesUsed and sets lastUsedAt; unknown and foreign ids are ignored', async () => {
			const { store } = side.make();
			const owner = uuid();
			const [a, b] = (await seed(store, owner, 2)) as [MemoryNote, MemoryNote];
			const foreign = (await seed(store, uuid(), 1))[0] as MemoryNote;
			value(await store.markNotesUsed(owner, [a.id, uuid(), foreign.id], T0 + 60_000));
			value(await store.markNotesUsed(owner, [a.id], T0 + 90_000));
			const after = await all(store, owner);
			expect(after.find((n) => n.id === a.id)).toEqual({ ...a, timesUsed: 2, lastUsedAt: T0 + 90_000 });
			expect(after.find((n) => n.id === b.id)).toEqual(b);
			expect(await all(store, foreign.ownerId)).toEqual([foreign]);
		});

// STEP 4: Given deleteAllNotes, Then the count is returned and the owner has none; other owners keep theirs.
		it('STEP 4: deleteAllNotes returns the count and leaves other owners alone; a repeat returns 0', async () => {
			const { store } = side.make();
			const owner = uuid();
			const other = uuid();
			await seed(store, owner, 3);
			const kept = await seed(store, other, 2);
			expect(value(await store.deleteAllNotes(owner, T0 + 1_000_000))).toBe(3);
			expect(await all(store, owner)).toEqual([]);
			expect(await all(store, other)).toEqual(newestFirst(kept));
			expect(value(await store.deleteAllNotes(owner, T0 + 1_000_000))).toBe(0);
		});

// STEP 5: Given the per-viewer cap, Then both sides drop the same notes.
		it('STEP 5: over the cap, the notes with the oldest COALESCE(lastUsedAt, createdAt) are dropped', async () => {
			const { store } = side.make();
			const owner = uuid();
			const [old0, old1, old2] = (await seed(store, owner, 3, T0)) as [MemoryNote, MemoryNote, MemoryNote];
			value(await store.markNotesUsed(owner, [old0.id], T0 + 50_000));
			const later = await seed(store, owner, 3, T0 + 20_000);
			const left = (await all(store, owner)).map((n) => n.id).sort();
			expect(left).toHaveLength(CAP);
			expect(left).toEqual([old0.id, ...later.map((n) => n.id)].sort());
			expect(left).not.toContain(old1.id);
			expect(left).not.toContain(old2.id);
		});

// STEP 6: Given a note whose text or aboutSlug holds U+0000 or a lone surrogate, Then saveMeetingNotes is CORRUPT_RECORD on both sides and nothing is stored. (Added 2026-12-10, AUDIT Gate 4 G1)
		it('STEP 6: NUL or a lone surrogate in a note is CORRUPT_RECORD and stores nothing', async () => {
			const { store } = side.make();
			const owner = uuid();
			for (const bad of ['a\u0000b', 'a\ud800b', 'a\udc00b']) {
				const meetingId = uuid();
				const notes = [note(owner, meetingId, T0), note(owner, meetingId, T0 + 1, { text: bad })];
				expect(code(await store.saveMeetingNotes(owner, meetingId, notes, STARTED))).toBe('CORRUPT_RECORD');
				const slugged = [note(owner, meetingId, T0, { aboutSlug: `visitor-${bad}` as MemoryNote['aboutSlug'] })];
				expect(code(await store.saveMeetingNotes(owner, meetingId, slugged, STARTED))).toBe('CORRUPT_RECORD');
			}
			expect(await all(store, owner)).toEqual([]);
		});

// STEP 7: Given several saveMeetingNotes calls for one owner and different meetings running at the same time, Then the owner ends with exactly maxNotesPerViewer notes, the newest ones, on both sides (the Postgres side serializes them with a per-owner advisory lock). (Added 2026-12-10, AUDIT Gate 4 G2)
		it('STEP 7: concurrent saves for one owner never leave the owner over the cap', async () => {
			const { store } = side.make();
			for (let round = 0; round < 3; round += 1) {
				const owner = uuid();
				const batches = Array.from({ length: 5 }, (_, b) => {
					const meetingId = uuid();
					return { meetingId, notes: [note(owner, meetingId, T0 + b * 10 + 1), note(owner, meetingId, T0 + b * 10 + 2)] };
				});
				const results = await Promise.all(batches.map((b) => store.saveMeetingNotes(owner, b.meetingId, b.notes, STARTED)));
				expect(results.map((r) => code(r))).toEqual(batches.map(() => 'ok'));
				const newest = newestFirst(batches.flatMap((b) => b.notes)).slice(0, CAP).map((n) => n.id).sort();
				expect((await all(store, owner)).map((n) => n.id).sort()).toEqual(newest);
			}
		});

// STEP 8: Given deleteAllNotes(owner, at), Then a meeting created at or before at stores nothing when it is saved later (ok(0), and 0 again on a
//         retry), a meeting created after at stores as usual, other owners are untouched, and a non-positive at is CORRUPT_RECORD. (Added 2026-12-11, AUDIT W3)
//         (Changed 2026-12-11, AUDIT X4) Read "created at or before at" as "stamped with an older forget generation": forgetGeneration(owner)
//         counts deleteAllNotes calls, and saveMeetingNotes stores only when the meeting's generation still equals it.
		it('STEP 8: notes from a meeting that started before "forget" are never stored', async () => {
			// (Changed 2026-12-11, AUDIT X4) Generations, not times: forgetGeneration counts deleteAllNotes calls (0, then 1, then 2), a meeting
			// stamped with an older generation stores nothing (ok(0), and 0 again on a retry) whatever the clocks say, and -1 (unknown) never stores.
			const { store, fake } = side.make();
			const owner = uuid();
			const other = uuid();
			expect(value(await store.forgetGeneration(owner))).toBe(0);
			expect(value(await store.deleteAllNotes(owner, T0 + 100))).toBe(0);
			expect(value(await store.forgetGeneration(owner))).toBe(1);
			expect(value(await store.deleteAllNotes(owner, T0))).toBe(0); // An earlier clock reading still counts as a newer forget.
			expect(value(await store.forgetGeneration(owner))).toBe(2);
			const early = uuid();
			const earlyNotes = [note(owner, early, T0 + 200), note(owner, early, T0 + 201)];
			expect(value(await store.saveMeetingNotes(owner, early, earlyNotes, 1))).toBe(0);
			expect(value(await store.saveMeetingNotes(owner, early, earlyNotes, 1))).toBe(0);
			const unknown = uuid();
			expect(value(await store.saveMeetingNotes(owner, unknown, [note(owner, unknown, T0 + 202)], -1))).toBe(0);
			const late = uuid();
			const lateNotes = [note(owner, late, T0 + 300)];
			expect(value(await store.saveMeetingNotes(owner, late, lateNotes, 2))).toBe(1);
			expect(await all(store, owner)).toEqual(lateNotes);
			const theirs = uuid();
			const theirNotes = [note(other, theirs, T0 + 400)];
			expect(value(await store.saveMeetingNotes(other, theirs, theirNotes, 0))).toBe(1);
			expect(value(await store.forgetGeneration(other))).toBe(0);
			expect(value(await store.forgetGeneration('not-a-uuid'))).toBe(0);
			expect(code(await store.deleteAllNotes(owner, 0))).toBe('CORRUPT_RECORD');
			expect(code(await store.saveMeetingNotes(owner, uuid(), lateNotes, -2))).toBe('CORRUPT_RECORD');
			expect(code(await store.saveMeetingNotes(owner, uuid(), lateNotes, 1.5))).toBe('CORRUPT_RECORD');
			if (fake !== null) expect(fake.snapshot(owner)).toEqual(lateNotes);
		});

// STEP 9: Given a save for a meeting that started before the forget and the forget itself running at the same time, Then the owner ends with
//         no notes whichever runs first (the Postgres side serializes both with the per-owner advisory lock). (Added 2026-12-11, AUDIT W3)
		it('STEP 9: a racing save of an earlier meeting and a forget leave no notes in either order', async () => {
			const { store } = side.make();
			for (let round = 0; round < 3; round += 1) {
				const owner = uuid();
				const meetingId = uuid();
				const notes = [note(owner, meetingId, T0 + 20), note(owner, meetingId, T0 + 21)];
				const forget = () => store.deleteAllNotes(owner, T0 + 10);
				const save = () => store.saveMeetingNotes(owner, meetingId, notes, 0); // generation 0: stamped before the forget (AUDIT X4)
				const results = round % 2 === 0 ? await Promise.all([save(), forget()]) : await Promise.all([forget(), save()]);
				expect(results.map((r) => code(r))).toEqual(['ok', 'ok']);
				expect(await all(store, owner)).toEqual([]);
			}
		});
	});
}
