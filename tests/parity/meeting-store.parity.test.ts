// FILE: tests/parity/meeting-store.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the Postgres meeting store behaves exactly like the in-memory store.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: TEST_DATABASE_URL (real side, via the test runner's env), a fresh schema per run; FakeStoreControls (failNext, corruptMeeting, snapshot) on the fake side
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.
// The Postgres side loads its adapter lazily and only when TEST_DATABASE_URL is set; each run gets a fresh schema (postgres-schema.ts).

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PlannedStep } from '../../src/contracts/beat';
import type { MeetingRecord, MeetingState } from '../../src/contracts/meeting';
import type { CommitBeatInput, MeetingStoreSeam } from '../../src/contracts/seams/meeting-store';
import type { BeatOutcome, DraftEntry, EntryKind } from '../../src/contracts/transcript';
import { InMemoryMeetingStore } from '../../src/infrastructure/fakes/in-memory-meeting-store';
import { openSchema, PG_SKIP_REASON, type ParitySchema } from './postgres-schema';

const RETRY = 1000;
const T0 = 1_800_000_000_000;
const LEASE = 30_000;
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
let counter = 0;
const uuid = (): string => `abcdef00-0000-4000-8000-${(counter += 1).toString(16).padStart(12, '0')}`;
const code = (r: { ok: boolean; error?: { code: string } }): string => (r.ok ? 'ok' : (r.error as { code: string }).code);
const value = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
	if (!r.ok) throw new Error(`expected ok, got ${r.error.code}`);
	return r.value;
};

const PLAN: PlannedStep[] = [
	{ step: 'room_line', phase: 'opening', lineKey: 'empty_chair', subjectSlug: null },
	{ step: 'character_share', phase: 'opening', speaker: { by: 'slug', slug: 'marcus' }, interaction: 'opening' },
	{ step: 'user_gate', phase: 'introductions', gate: 'introduction', promptKey: 'introduce' },
	{ step: 'conditional', phase: 'introductions', condition: 'user_is_newcomer', then: { step: 'room_line', phase: 'introductions', lineKey: 'newcomer_nod', subjectSlug: null } },
	{ step: 'topic_choice', phase: 'topic' },
	{ step: 'close_meeting', phase: 'closing' }
];

function state(version: number, crisis = false): MeetingState {
	return {
		schemaVersion: 1, version, status: crisis ? 'in_crisis' : 'active', phase: 'opening', plan: PLAN, cursor: 0,
		activeBeat: crisis ? { id: '0:crisis_support:1', cursor: 0, phase: 'opening', pauseAfterMs: 0, kind: 'crisis_support', trigger: { source: 'intake' } }
			: { id: '0:empty_chair', cursor: 0, phase: 'opening', pauseAfterMs: 1200, kind: 'room_line', lineKey: 'empty_chair', subjectSlug: null },
		topic: null, gateOutcomes: [], lastCharacterSpeaker: null, lastNonChairSpeaker: null, hardQuestionAsked: false, pendingHeavyAck: null,
		crisis: { active: crisis, trigger: crisis ? { source: 'intake' } : null, resumeCursor: crisis ? 0 : null, resourcesExpanded: crisis, intakeHandled: false, supportShown: false, supportCount: 0 },
		summaryEntryId: null, closeReason: null, intakeSafetyLevel: crisis ? 'crisis' : 'normal', expansionAttemptedEntryIds: [], lastActivityAt: T0 + version
	};
}

const record = (id: string, crisis = false): MeetingRecord => ({
	id, ownerId: OWNER, createdAt: T0, seed: 'ab'.repeat(32), forgetGeneration: 0, // forgetGeneration added 2026-12-11, AUDIT X4
	intake: { schemaVersion: 1, displayName: 'Sam', cleanTime: 'under_year', mood: 'numb', mindText: crisis ? 'scripted crisis test text' : '', listeningOnly: false },
	roster: { schemaVersion: 1, seats: [{ slug: 'marcus', seatOrder: 0, role: 'chair' }, { slug: 'heather', seatOrder: 1, role: 'member' }], visitorProfiles: [], speakingOrder: ['heather'] },
	state: state(0, crisis)
});

const generated = (kind: EntryKind): boolean => kind === 'character_share' || kind === 'expansion';
const draft = (meetingId: string, beatId: string, kind: EntryKind, over: Partial<DraftEntry> = {}): DraftEntry => ({
	schemaVersion: 1, id: uuid(), meetingId, beatId, kind, text: `${kind} line`, createdAt: T0 + 5,
	speaker: generated(kind) || kind === 'action' ? { kind: 'character', slug: 'marcus' } : kind === 'user_share' ? { kind: 'user' } : { kind: 'room' },
	crisisFlagged: kind === 'crisis_script', parentEntryId: null, interaction: generated(kind) ? 'opening' : null,
	quality: generated(kind) ? { authenticity: 8, voiceConsistency: 7, therapySpeakDetected: false } : null, ...over
});

const commitInput = (meetingId: string, expectedVersion: number, over: Partial<CommitBeatInput> = {}): CommitBeatInput => ({
	meetingId, expectedVersion, nextState: state(expectedVersion + 1), newEntries: [], completeClaim: null, recordOutcomeWithoutClaim: null, skipOutcomes: [], ...over
});

/** One side under test: its store, how a stored meeting is made unreadable, and the fake's controls (null on the real side). */
interface Side {
	store: MeetingStoreSeam;
	corrupt(meetingId: string, path: string): Promise<void>;
	fake: InMemoryMeetingStore | null;
}

let schema: ParitySchema | null = null;
let realStore: (MeetingStoreSeam & { close(): Promise<unknown> }) | null = null;
beforeAll(async () => {
	if (PG_SKIP_REASON !== null) return;
	schema = await openSchema();
	const { PostgresMeetingStore } = await import('../../src/infrastructure/real/postgres-meeting-store');
	realStore = new PostgresMeetingStore({ connectionString: schema.connectionString, statementTimeoutMs: 5000, defaultRetryAfterMs: RETRY, connectTimeoutSeconds: 10, idleTimeoutSeconds: 30, maxConnections: 10, schemaRecheckMs: 30000 });
});
afterAll(async () => {
	await realStore?.close();
	await schema?.drop();
});

const sides = [
	{ name: 'fake', skip: null as string | null, make(): Side {
		const fake = new InMemoryMeetingStore({ retryAfterMs: RETRY });
		return { store: fake, fake, corrupt: async (id) => fake.corruptMeeting(id) };
	} },
	{ name: 'real', skip: PG_SKIP_REASON, make(): Side {
		const run = (schema as ParitySchema).run;
		return { store: realStore as MeetingStoreSeam, fake: null, corrupt: async (id, path) => { await run(`UPDATE meetings SET state = state #- '{${path}}' WHERE id = '${id}'`); } };
	} }
];

for (const side of sides) {
	describe.skipIf(side.skip !== null)(`meeting store parity (${side.name})${side.skip === null ? '' : ` [skipped: ${side.skip}]`}`, () => {
		let s: Side;
		let id: string;
		beforeEach(async () => {
			s = side.make();
			id = uuid();
			value(await s.store.createMeeting(record(id)));
		});
		const claim = (beatId: string, now: number, newToken = uuid()) => s.store.claimBeat({ meetingId: id, beatId, now, leaseMs: LEASE, newToken });

// STEP 1: Given a new record at version 0, When createMeeting runs, Then loadMeeting returns it deeply equal; a second create with the same id is DUPLICATE_ENTRY. This holds for a record created in crisis (status in_crisis, crisis.active true) at version 0 too (D4).
		it('STEP 1: create then load is deeply equal, a second create is DUPLICATE_ENTRY, and a crisis record at version 0 round-trips', async () => {
			expect(value(await s.store.loadMeeting(id))).toEqual(record(id));
			expect(code(await s.store.createMeeting(record(id)))).toBe('DUPLICATE_ENTRY');
			const crisisId = uuid();
			expect(value(await s.store.createMeeting(record(crisisId, true)))).toEqual(record(crisisId, true));
			expect(value(await s.store.loadMeeting(crisisId))).toEqual(record(crisisId, true));
			expect(value(await s.store.loadTranscript(crisisId))).toEqual([]);
		});

// STEP 2: Given no row, Then loadMeeting is NOT_FOUND; given a meetingId that is not a lowercase UUID v4, Then NOT_FOUND on both sides, never STORAGE_UNAVAILABLE (D35).
		it('STEP 2: a missing or malformed meetingId is NOT_FOUND', async () => {
			for (const missing of [uuid(), 'not-a-uuid', id.toUpperCase(), '']) expect(code(await s.store.loadMeeting(missing))).toBe('NOT_FOUND');
		});

// STEP 3: Given a commit with expectedVersion equal to the stored version and nextState.version = expectedVersion + 1, Then the stored version is that value and entries get dense sequences in array order.
		it('STEP 3: a commit at the stored version stores expectedVersion + 1 and numbers entries densely in array order', async () => {
			const first = [draft(id, '0:empty_chair', 'room_line'), draft(id, '1:marcus', 'character_share'), draft(id, '1:marcus', 'action')];
			const one = value(await s.store.commitBeat(commitInput(id, 0, { newEntries: first })));
			expect(one.state.version).toBe(1);
			expect(one.entries.map((e) => [e.id, e.sequence])).toEqual(first.map((d, i) => [d.id, i + 1]));
			const second = [draft(id, '2:intro', 'user_share')];
			expect(value(await s.store.commitBeat(commitInput(id, 1, { newEntries: second }))).entries[0]?.sequence).toBe(4);
			expect(value(await s.store.loadMeeting(id)).state).toEqual(state(2));
			expect(value(await s.store.loadTranscript(id)).map((e) => e.sequence)).toEqual([1, 2, 3, 4]);
		});

// STEP 4: Given nextState.version other than expectedVersion + 1, Then CORRUPT_RECORD and nothing is written.
		it('STEP 4: nextState.version other than expectedVersion + 1 is CORRUPT_RECORD and writes nothing', async () => {
			const input = commitInput(id, 0, { nextState: state(2), newEntries: [draft(id, '0:empty_chair', 'room_line')] });
			expect(code(await s.store.commitBeat(input))).toBe('CORRUPT_RECORD');
			expect(code(await s.store.commitBeat(commitInput(id, 0, { nextState: state(0) })))).toBe('CORRUPT_RECORD');
			expect(value(await s.store.loadMeeting(id))).toEqual(record(id));
			expect(value(await s.store.loadTranscript(id))).toEqual([]);
		});

// STEP 5: Given a stale expectedVersion, Then VERSION_CONFLICT and nothing is written (entries, state and outcome unchanged).
		it('STEP 5: a stale expectedVersion is VERSION_CONFLICT and leaves entries, state and outcome unchanged', async () => {
			value(await s.store.commitBeat(commitInput(id, 0, { newEntries: [draft(id, '0:empty_chair', 'room_line')] })));
			const key = { meetingId: id, beatId: '1:marcus' };
			const stale = commitInput(id, 0, { newEntries: [draft(id, '1:marcus', 'character_share')], recordOutcomeWithoutClaim: { key, outcome: { kind: 'user_passed' } } });
			expect(code(await s.store.commitBeat(stale))).toBe('VERSION_CONFLICT');
			expect(value(await s.store.loadMeeting(id)).state).toEqual(state(1));
			expect(value(await s.store.loadTranscript(id))).toHaveLength(1);
			expect(value(await s.store.loadOutcome(key))).toBeNull();
		});

// STEP 6: Given claimBeat on a fresh key, Then claimed with a token and expiresAt = now + leaseMs.
		it('STEP 6: claimBeat on a fresh key grants the new token until now + leaseMs', async () => {
			const token = uuid();
			expect(value(await claim('1:marcus', T0, token))).toEqual({ status: 'claimed', token, expiresAt: T0 + LEASE });
		});

// STEP 7: Given a live claim, Then a second claimBeat is in_progress with retryAfterMs equal to time left.
		it('STEP 7: a live claim answers in_progress with the time left', async () => {
			value(await claim('1:marcus', T0));
			expect(value(await claim('1:marcus', T0 + 1000))).toEqual({ status: 'in_progress', retryAfterMs: LEASE - 1000 });
			expect(value(await claim('1:marcus', T0 + LEASE - 1))).toEqual({ status: 'in_progress', retryAfterMs: 1 });
		});

// STEP 8: Given an expired claim, Then claimBeat grants a new token and the old token's commit is CLAIM_LOST.
		it('STEP 8: an expired claim is taken over, and the old token then commits CLAIM_LOST', async () => {
			const key = { meetingId: id, beatId: '1:marcus' };
			const old = value(await claim('1:marcus', T0)) as { token: string };
			const fresh = uuid();
			expect(value(await claim('1:marcus', T0 + LEASE, fresh))).toEqual({ status: 'claimed', token: fresh, expiresAt: T0 + 2 * LEASE });
			const outcome: BeatOutcome = { kind: 'user_passed' };
			expect(code(await s.store.commitBeat(commitInput(id, 0, { completeClaim: { key, token: old.token, outcome } })))).toBe('CLAIM_LOST');
			expect(value(await s.store.loadMeeting(id)).state.version).toBe(0);
			expect(code(await s.store.commitBeat(commitInput(id, 0, { completeClaim: { key, token: fresh, outcome } })))).toBe('ok');
		});

// STEP 9: Given a completed claim, Then claimBeat and loadOutcome return the stored outcome.
		it('STEP 9: a completed claim returns the stored outcome from claimBeat and loadOutcome', async () => {
			const key = { meetingId: id, beatId: '1:marcus' };
			const token = (value(await claim('1:marcus', T0)) as { token: string }).token;
			const entry = draft(id, '1:marcus', 'character_share');
			const outcome: BeatOutcome = { kind: 'entries_added', entryIds: [entry.id] };
			value(await s.store.commitBeat(commitInput(id, 0, { newEntries: [entry], completeClaim: { key, token, outcome } })));
			expect(value(await claim('1:marcus', T0 + 2 * LEASE))).toEqual({ status: 'completed', outcome });
			expect(value(await s.store.loadOutcome(key))).toEqual(outcome);
		});

// STEP 10: Given releaseClaim with a stale token, Then success with no change.
		it('STEP 10: releaseClaim with a stale token succeeds and changes nothing; the current token frees the beat', async () => {
			const key = { meetingId: id, beatId: '1:marcus' };
			const token = (value(await claim('1:marcus', T0)) as { token: string }).token;
			expect(value(await s.store.releaseClaim(key, uuid()))).toBeUndefined();
			expect(value(await claim('1:marcus', T0 + 10))).toEqual({ status: 'in_progress', retryAfterMs: LEASE - 10 });
			value(await s.store.releaseClaim(key, token));
			expect((value(await claim('1:marcus', T0 + 20)) as { status: string }).status).toBe('claimed');
		});

// STEP 11: Given recordOutcomeWithoutClaim, Then loadOutcome returns it and a repeat commit for that key is DUPLICATE_ENTRY.
		it('STEP 11: recordOutcomeWithoutClaim is loadable and a repeat commit for that key is DUPLICATE_ENTRY', async () => {
			const key = { meetingId: id, beatId: '4:topic' };
			const outcome: BeatOutcome = { kind: 'topic_chosen', topic: 'fear' };
			value(await s.store.commitBeat(commitInput(id, 0, { recordOutcomeWithoutClaim: { key, outcome } })));
			expect(value(await s.store.loadOutcome(key))).toEqual(outcome);
			expect(code(await s.store.commitBeat(commitInput(id, 1, { recordOutcomeWithoutClaim: { key, outcome: { kind: 'user_passed' } } })))).toBe('DUPLICATE_ENTRY');
			expect(value(await s.store.loadOutcome(key))).toEqual(outcome);
		});

// STEP 12: Given skipOutcomes with two skip ids (D7), Then both outcomes are stored as condition_skipped in the same transaction, and a later commit naming an already-stored skip id is a no-op, not DUPLICATE_ENTRY.
		it('STEP 12: two skip ids are stored as condition_skipped, and naming a stored skip id again is a no-op', async () => {
			const skips = ['3:skip', '5:skip'].map((beatId) => ({ key: { meetingId: id, beatId }, outcome: { kind: 'condition_skipped' as const } }));
			value(await s.store.commitBeat(commitInput(id, 0, { skipOutcomes: skips })));
			for (const skip of skips) expect(value(await s.store.loadOutcome(skip.key))).toEqual({ kind: 'condition_skipped' });
			const again = commitInput(id, 1, { skipOutcomes: [skips[0] as (typeof skips)[number]], recordOutcomeWithoutClaim: { key: { meetingId: id, beatId: '6:close' }, outcome: { kind: 'crisis_resumed' } } });
			expect(value(await s.store.commitBeat(again)).state.version).toBe(2);
			expect(value(await s.store.loadOutcome(skips[0]?.key as { meetingId: string; beatId: string }))).toEqual({ kind: 'condition_skipped' });
		});

// STEP 13: Round trip (D16): Given one stored outcome of each of the eight BeatOutcome kinds, one entry of each EntryKind (crisis_script holding '\n'-joined lines, closing_summary), each Speaker kind (character with slug, user, room), crisisFlagged both true and false, and interaction set (character_share, expansion) and null (every other kind), Then load returns each deeply equal on both sides.
		it('STEP 13: every outcome kind, entry kind, speaker kind, crisis flag and interaction value round-trips', async () => {
			const share = draft(id, 'b:share', 'character_share');
			const summary = draft(id, 'b:close', 'closing_summary');
			const drafts = [share, draft(id, 'b:user', 'user_share', { crisisFlagged: true, text: 'scripted flagged line' }), draft(id, 'b:user2', 'user_share'),
				draft(id, 'b:room', 'room_line'), draft(id, 'b:act', 'action'), draft(id, 'b:crisis', 'crisis_script', { text: 'line one\nline two\nline three' }),
				draft(id, 'b:exp', 'expansion', { parentEntryId: share.id, interaction: 'crosstalk' }), summary];
			const outcomes: BeatOutcome[] = [{ kind: 'entries_added', entryIds: [share.id, summary.id] }, { kind: 'character_skipped', slug: 'heather', reason: 'QUALITY_REJECTED' },
				{ kind: 'user_passed' }, { kind: 'topic_chosen', topic: 'fear' }, { kind: 'condition_skipped' }, { kind: 'crisis_resumed' }, { kind: 'stayed_with_support' },
				{ kind: 'meeting_closed', summaryEntryId: summary.id, notesSaved: 2 }];
			const rich: MeetingState = { ...state(8), topic: 'fear', gateOutcomes: [{ cursor: 2, outcome: 'spoken', entryId: share.id, meaningful: true }],
				pendingHeavyAck: { entryId: share.id, cursor: 3 }, expansionAttemptedEntryIds: [share.id], summaryEntryId: summary.id, closeReason: 'plan_completed' };
			for (const [i, outcome] of outcomes.entries()) {
				const input = commitInput(id, i, { newEntries: i === 0 ? drafts : [], nextState: i === 7 ? rich : state(i + 1), recordOutcomeWithoutClaim: { key: { meetingId: id, beatId: `o:${i}` }, outcome } });
				value(await s.store.commitBeat(input));
			}
			const stored = drafts.map((d, i) => ({ ...d, sequence: i + 1 }));
			expect(value(await s.store.loadTranscript(id))).toEqual(stored);
			for (const entry of stored) expect(value(await s.store.loadEntry(id, entry.id))).toEqual(entry);
			for (const [i, outcome] of outcomes.entries()) expect(value(await s.store.loadOutcome({ meetingId: id, beatId: `o:${i}` }))).toEqual(outcome);
			expect(value(await s.store.loadMeeting(id)).state).toEqual(rich);
		});

// STEP 14: Fail-closed decoding (D36): Given a real row missing or malforming any one MeetingState field (closeReason, intakeSafetyLevel, expansionAttemptedEntryIds, every crisis field, gateOutcomes, pendingHeavyAck, lastActivityAt, each plan element), or an entry row missing crisisFlagged, Then CORRUPT_RECORD; the fake reaches the same result through controls.corruptMeeting(meetingId).
		const BROKEN = ['closeReason', 'intakeSafetyLevel', 'expansionAttemptedEntryIds', 'crisis,active', 'crisis,trigger', 'crisis,resumeCursor',
			'crisis,resourcesExpanded', 'crisis,intakeHandled', 'crisis,supportShown', 'crisis,supportCount', 'gateOutcomes', 'pendingHeavyAck',
			'lastActivityAt', ...PLAN.map((_, i) => `plan,${i},phase`), 'plan,3,then,lineKey'];
		it('STEP 14: a stored meeting missing any one decoded field is CORRUPT_RECORD (the fake through corruptMeeting)', async () => {
			for (const path of BROKEN) {
				const broken = uuid();
				value(await s.store.createMeeting(record(broken)));
				await s.corrupt(broken, path);
				expect(`${path}: ${code(await s.store.loadMeeting(broken))}`).toBe(`${path}: CORRUPT_RECORD`);
			}
		});

		it.skipIf(side.name !== 'real')('STEP 14: an entry row missing crisisFlagged is CORRUPT_RECORD (real side only; the fake cannot hold such a row)', async () => {
			if (schema === null) throw new Error('schema not open');
			const entry = draft(id, '0:empty_chair', 'room_line');
			value(await s.store.commitBeat(commitInput(id, 0, { newEntries: [entry] })));
			await schema.run(`ALTER TABLE transcript_entries ALTER COLUMN crisis_flagged DROP NOT NULL; UPDATE transcript_entries SET crisis_flagged = NULL WHERE id = '${entry.id}'`);
			expect(code(await s.store.loadTranscript(id))).toBe('CORRUPT_RECORD');
			expect(code(await s.store.loadEntry(id, entry.id))).toBe('CORRUPT_RECORD');
			await schema.run(`UPDATE transcript_entries SET crisis_flagged = false WHERE id = '${entry.id}'; ALTER TABLE transcript_entries ALTER COLUMN crisis_flagged SET NOT NULL`);
		});

// STEP 15: Given loadEntry for an entry in another meeting, Then NOT_FOUND.
		it('STEP 15: loadEntry for an entry of another meeting is NOT_FOUND', async () => {
			const entry = draft(id, '0:empty_chair', 'room_line');
			value(await s.store.commitBeat(commitInput(id, 0, { newEntries: [entry] })));
			const other = uuid();
			value(await s.store.createMeeting(record(other)));
			expect(value(await s.store.loadEntry(id, entry.id))).toEqual({ ...entry, sequence: 1 });
			expect(code(await s.store.loadEntry(other, entry.id))).toBe('NOT_FOUND');
			expect(code(await s.store.loadEntry(id, 'not-a-uuid'))).toBe('NOT_FOUND');
		});

// STEP 16: Given controls.failNext('commitBeat', code) on the fake, Then the next commit returns that code and writes nothing; controls.snapshot(meetingId) shows the unchanged record.
		it.skipIf(side.name !== 'fake')('STEP 16: an injected commit failure returns its code and writes nothing (fake controls only)', async () => {
			if (s.fake === null) throw new Error('fake controls missing');
			s.fake.failNext('commitBeat', 'STORAGE_TIMEOUT');
			const result = await s.store.commitBeat(commitInput(id, 0, { newEntries: [draft(id, '0:empty_chair', 'room_line')] }));
			expect(result).toEqual({ ok: false, error: { code: 'STORAGE_TIMEOUT', message: 'injected', retryAfterMs: RETRY } });
			expect(s.fake.snapshot(id)).toEqual(record(id));
			expect(value(await s.store.loadTranscript(id))).toEqual([]);
			expect(code(await s.store.commitBeat(commitInput(id, 0)))).toBe('ok');
		});

// STEP 17: Given text Postgres cannot store (U+0000 or a lone surrogate) in an intake field, an entry's text or beatId, or nextState.topic, Then createMeeting and commitBeat are CORRUPT_RECORD on both sides and nothing is written (never a retryable STORAGE_UNAVAILABLE). (Added 2026-12-10, AUDIT Gate 4 G1)
		it('STEP 17: NUL or a lone surrogate in stored text is CORRUPT_RECORD on both sides and writes nothing', async () => {
			for (const bad of ['a\u0000b', 'a\ud800b', 'a\udc00b']) {
				const fresh = uuid();
				const base = record(fresh);
				expect(code(await s.store.createMeeting({ ...base, intake: { ...base.intake, displayName: bad } }))).toBe('CORRUPT_RECORD');
				expect(code(await s.store.createMeeting({ ...base, intake: { ...base.intake, mindText: bad } }))).toBe('CORRUPT_RECORD');
				expect(code(await s.store.loadMeeting(fresh))).toBe('NOT_FOUND');
				expect(code(await s.store.commitBeat(commitInput(id, 0, { newEntries: [draft(id, '2:intro', 'user_share', { text: bad })] })))).toBe('CORRUPT_RECORD');
				expect(code(await s.store.commitBeat(commitInput(id, 0, { newEntries: [draft(id, bad, 'room_line')] })))).toBe('CORRUPT_RECORD');
				expect(code(await s.store.commitBeat(commitInput(id, 0, { nextState: { ...state(1), topic: bad } })))).toBe('CORRUPT_RECORD');
			}
			expect(value(await s.store.loadMeeting(id))).toEqual(record(id));
			expect(value(await s.store.loadTranscript(id))).toEqual([]);
			// Text with a well-formed surrogate pair (an emoji) is storable and round-trips.
			const emoji = draft(id, '2:intro', 'user_share', { text: 'still here \u{1F642}' });
			expect(value(await s.store.commitBeat(commitInput(id, 0, { newEntries: [emoji] }))).entries[0]?.text).toBe(emoji.text);
		});

// STEP 18: Given claimBeat with a newToken that is not a lowercase UUID v4, Then CORRUPT_RECORD on both sides and nothing is claimed (a malformed meetingId is still NOT_FOUND first); a well-formed token then claims normally. (Added 2026-12-10, AUDIT Gate 4 G3)
		it('STEP 18: a malformed newToken is CORRUPT_RECORD and claims nothing', async () => {
			for (const token of ['not-a-uuid', uuid().toUpperCase(), '', 'abcdef00-0000-1000-8000-000000000001']) {
				expect(code(await claim('0:empty_chair', T0, token))).toBe('CORRUPT_RECORD');
			}
			expect(code(await s.store.claimBeat({ meetingId: 'not-a-uuid', beatId: '0:empty_chair', now: T0, leaseMs: LEASE, newToken: 'bad' }))).toBe('NOT_FOUND');
			const token = uuid();
			expect(value(await claim('0:empty_chair', T0, token))).toEqual({ status: 'claimed', token, expiresAt: T0 + LEASE });
		});

// STEP 19: Given a live claim, When a commit stores a state in crisis, or leaves crisis, Then every live lease of the meeting is released:
//          the old token then commits CLAIM_LOST and the beat can be claimed again at once. A commit outside crisis keeps leases.
//          (Added 2026-12-11, AUDIT W2)
		it('STEP 19: entering or leaving crisis releases every live lease of the meeting', async () => {
			const key = { meetingId: id, beatId: '1:marcus' };
			const outcome: BeatOutcome = { kind: 'user_passed' };
			const before = (value(await claim('1:marcus', T0)) as { token: string }).token;
			value(await s.store.commitBeat(commitInput(id, 0, { nextState: state(1, true) })));
			expect(code(await s.store.commitBeat(commitInput(id, 1, { completeClaim: { key, token: before, outcome } })))).toBe('CLAIM_LOST');
			const during = uuid();
			expect(value(await claim('1:marcus', T0 + 1, during))).toEqual({ status: 'claimed', token: during, expiresAt: T0 + 1 + LEASE });
			value(await s.store.commitBeat(commitInput(id, 1)));
			expect(code(await s.store.commitBeat(commitInput(id, 2, { completeClaim: { key, token: during, outcome } })))).toBe('CLAIM_LOST');
			const after = uuid();
			expect(value(await claim('1:marcus', T0 + 2, after))).toEqual({ status: 'claimed', token: after, expiresAt: T0 + 2 + LEASE });
			value(await s.store.commitBeat(commitInput(id, 2)));
			expect(code(await s.store.commitBeat(commitInput(id, 3, { completeClaim: { key, token: after, outcome } })))).toBe('ok');
			expect(value(await s.store.loadOutcome(key))).toEqual(outcome);
		});
	});
}
