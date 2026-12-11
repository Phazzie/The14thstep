// FILE: src/infrastructure/fakes/in-memory-meeting-store.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Hold every meeting record in process memory under the exact rules of the Postgres store.
// IMPLEMENTS: MeetingStoreSeam (src/contracts/seams/meeting-store.ts); FakeStoreControls (src/contracts/test-controls.ts)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./record-shape-check.ts (fake-only codec shape rules; added 2026-12-10, AUDIT Gate 3 F1)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: constructor options { initialRecords?: MeetingRecord[]; initialEntries?: TranscriptEntry[]; retryAfterMs: number }.
//         retryAfterMs (milliseconds >= 1) goes on injected STORAGE_TIMEOUT / STORAGE_UNAVAILABLE failures; test-wiring passes
//         PostgresAdapterConfig.defaultRetryAfterMs, so fake and real carry the same value (never 0).
// OUTPUTS: a MeetingStoreSeam object; controls exactly as FakeStoreControls: failNext(method, code), corruptMeeting(meetingId), snapshot(meetingId)
// STATUS: TRANSLATED
// PARITY: tests/parity/meeting-store.parity.test.ts runs the same cases against this file and postgres-meeting-store.ts.
//         Every rule here matches the Postgres adapter exactly, including the order of the commit checks (C1..C11 below).
// STATE (private): records Map<MeetingId, MeetingRecord>; entries Map<MeetingId, TranscriptEntry[]>;
//                  claims Map<`${meetingId}|${beatId}`, { token: LeaseToken; expiresAt: EpochMs }>;
//                  outcomes Map<`${meetingId}|${beatId}`, BeatOutcome>; entryKeys Set<`${meetingId}|${beatId}|${kind}`>;
//                  pendingFailures Map<method name, StorageErrorCode>; corrupted Set<MeetingId>.
// COPY RULE: every value going in and every value coming out is deep-copied (structuredClone), so callers can never mutate stored state.
// ID RULE: a meetingId or entryId that is not a lowercase UUID v4 is NOT_FOUND (Postgres checks the shape before any uuid cast).
//          The fake keeps its own copy of the UUID v4 pattern because it may import nothing outside contracts.

import type { EntryId, EpochMs, LeaseToken, MeetingId } from '../../contracts/ids';
import type { BeatClaimResult, ClaimKey, MeetingRecord } from '../../contracts/meeting';
import type { BeatOutcome, TranscriptEntry } from '../../contracts/transcript';
import type { Result } from '../../contracts/result';
import type { StorageErrorCode } from '../../contracts/errors';
import type { ClaimBeatInput, CommitBeatInput, CommitBeatValue, MeetingStoreSeam } from '../../contracts/seams/meeting-store';
import type { FakeStoreControls } from '../../contracts/test-controls';
import { isEntryShape, isMeetingRecordShape, isMeetingStateShape, isOutcomeShape } from './record-shape-check';

export interface InMemoryMeetingStoreOptions {
	initialRecords?: readonly MeetingRecord[];
	initialEntries?: readonly TranscriptEntry[];
	retryAfterMs: number;
}

// Same pattern as src/infrastructure/real/uuid-shape.ts; fakes may not import it, so they keep their own copy.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** One beat_claims lease. A released lease keeps its row with token and expiry null, as Postgres does (see releaseClaim). */
interface ClaimRow {
	token: LeaseToken | null;
	expiresAt: EpochMs | null;
}

function isUuid(value: unknown): value is string {
	return typeof value === 'string' && UUID_V4.test(value);
}

function keyOf(key: ClaimKey): string {
	return `${key.meetingId}|${key.beatId}`;
}

function fail<T>(code: StorageErrorCode, message: string, retryAfterMs: number | null = null): Result<T, StorageErrorCode> {
	return { ok: false, error: { code, message, retryAfterMs } };
}

/** Run work that deep-copies caller values; a value structuredClone cannot copy is one the row codec would reject too. */
function guarded<T>(work: () => Result<T, StorageErrorCode>): Result<T, StorageErrorCode> {
	try {
		return work();
	} catch {
		return fail('CORRUPT_RECORD', 'value is not storable');
	}
}

export class InMemoryMeetingStore implements MeetingStoreSeam, FakeStoreControls {
	private readonly records = new Map<MeetingId, MeetingRecord>();
	private readonly entries = new Map<MeetingId, TranscriptEntry[]>();
	private readonly claims = new Map<string, ClaimRow>();
	private readonly outcomes = new Map<string, BeatOutcome>();
	private readonly entryKeys = new Set<string>();
	private readonly entryIds = new Set<EntryId>(); // transcript_entries.id is a primary key across every meeting.
	private readonly pendingFailures = new Map<string, StorageErrorCode>();
	private readonly corrupted = new Set<MeetingId>();
	private readonly retryAfterMs: number;

	constructor(options: InMemoryMeetingStoreOptions) {
		this.retryAfterMs = options.retryAfterMs;
		for (const record of options.initialRecords ?? []) {
			this.records.set(record.id, structuredClone(record));
			this.entries.set(record.id, []);
		}
		for (const entry of options.initialEntries ?? []) {
			const list = this.entries.get(entry.meetingId) ?? [];
			list.push(structuredClone(entry));
			this.entries.set(entry.meetingId, list);
			this.entryKeys.add(`${entry.meetingId}|${entry.beatId}|${entry.kind}`);
			this.entryIds.add(entry.id);
		}
	}

	/** Consume the injected failure for one method, if any. */
	private injected<T>(method: string): Result<T, StorageErrorCode> | null {
		const code = this.pendingFailures.get(method);
		if (code === undefined) {
			return null;
		}
		this.pendingFailures.delete(method);
		const transient = code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE';
		return fail(code, 'injected', transient ? this.retryAfterMs : null);
	}

// SIGNATURE: failNext(method: string, code: StorageErrorCode): void   (FakeStoreControls)
	failNext(method: string, code: StorageErrorCode): void {
// STEP 1: Store code under the method name. The next call to that method returns { ok:false, error:{ code, message: 'injected', retryAfterMs } }
//         without changing state, then the entry is removed. retryAfterMs = the constructor retryAfterMs for STORAGE_TIMEOUT and
//         STORAGE_UNAVAILABLE, null for every other code. An unknown method name is stored and never consumed.
		this.pendingFailures.set(method, code);
	}

// SIGNATURE: corruptMeeting(meetingId: MeetingId): void   (FakeStoreControls)
	corruptMeeting(meetingId: MeetingId): void {
// STEP 1: Add meetingId to corrupted. The next loadMeeting of that id returns CORRUPT_RECORD (as the row codec would), then the mark is removed.
		this.corrupted.add(meetingId);
	}

// SIGNATURE: snapshot(meetingId: MeetingId): MeetingRecord | null   (FakeStoreControls)
	snapshot(meetingId: MeetingId): MeetingRecord | null {
// STEP 1: Return a deep copy of records[meetingId], or null when absent. Read only; never consumes an injected failure or a corrupt mark.
		const record = this.records.get(meetingId);
		return record === undefined ? null : structuredClone(record);
	}


// SIGNATURE: createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>>
	async createMeeting(record: MeetingRecord): Promise<Result<MeetingRecord, StorageErrorCode>> {
// STEP 1: If an injected failure is pending for createMeeting, consume it and return it.
		const injected = this.injected<MeetingRecord>('createMeeting');
		if (injected !== null) {
			return injected;
		}
		return guarded(() => {
// STEP 2: If record.id is not a lowercase UUID v4, return CORRUPT_RECORD (the Postgres codec rejects the same record before INSERT).
			if (!isUuid(record.id)) {
				return fail('CORRUPT_RECORD', 'meetings.id is not a UUID v4');
			}
// STEP 3: If record.state.version is not exactly 0, return CORRUPT_RECORD. Version 0 is valid whatever the status, including a meeting
//         that meeting-factory built already in crisis at intake (status 'in_crisis', crisis.active true). createMeeting never bumps it.
			if (record.state.version !== 0) {
				return fail('CORRUPT_RECORD', 'state.version must be 0 at creation');
			}
// STEP 4: If record.state.schemaVersion is not 1, return CORRUPT_RECORD.
//         Then the whole record must pass the decodeMeetingRow rules (record-shape-check.ts), as postgres-meeting-store createMeeting
//         STEP 3 checks before INSERT; any breach = CORRUPT_RECORD. (Changed 2026-12-10, AUDIT Gate 3 F1)
			if (record.state.schemaVersion !== 1) {
				return fail('CORRUPT_RECORD', 'state.schemaVersion must be 1');
			}
			if (!isMeetingRecordShape(record)) {
				return fail('CORRUPT_RECORD', 'record failed the meetings row shape');
			}
// STEP 5: If records already has record.id, return DUPLICATE_ENTRY and change nothing.
			if (this.records.has(record.id)) {
				return fail('DUPLICATE_ENTRY', 'meetings.id already exists');
			}
// STEP 6: Store a deep copy of record; set entries[record.id] = [].
			const stored = structuredClone(record);
			this.records.set(record.id, stored);
			this.entries.set(record.id, []);
// STEP 7: Return ok with a deep copy of the stored record.
			return { ok: true, value: structuredClone(stored) };
		});
	}

// SIGNATURE: loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>>
	async loadMeeting(meetingId: MeetingId): Promise<Result<MeetingRecord, StorageErrorCode>> {
// STEP 1: Consume any injected failure for loadMeeting.
		const injected = this.injected<MeetingRecord>('loadMeeting');
		if (injected !== null) {
			return injected;
		}
// STEP 2: A meetingId that is not a lowercase UUID v4 = NOT_FOUND.
// STEP 3: Look up records[meetingId]; absent = NOT_FOUND. No owner filter here; the application layer compares ownerId.
		const record = isUuid(meetingId) ? this.records.get(meetingId) : undefined;
		if (record === undefined) {
			return fail('NOT_FOUND', 'no meetings row');
		}
// STEP 4: If meetingId is in corrupted, remove it and return CORRUPT_RECORD.
		if (this.corrupted.delete(meetingId)) {
			return fail('CORRUPT_RECORD', 'meetings row failed decoding (injected)');
		}
// STEP 5: Return ok with a deep copy.
//         A stored record that fails the decodeMeetingRow rules (only possible for initialRecords) = CORRUPT_RECORD, as Postgres decodes
//         every row it reads. (Changed 2026-12-10, AUDIT Gate 3 F1)
		if (!isMeetingRecordShape(record)) {
			return fail('CORRUPT_RECORD', 'meetings row failed decoding');
		}
		return { ok: true, value: structuredClone(record) };
	}

// SIGNATURE: loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>>
	async loadTranscript(meetingId: MeetingId): Promise<Result<readonly TranscriptEntry[], StorageErrorCode>> {
// STEP 1: Consume any injected failure for loadTranscript.
		const injected = this.injected<readonly TranscriptEntry[]>('loadTranscript');
		if (injected !== null) {
			return injected;
		}
// STEP 2: A malformed meetingId, or one records does not hold, = NOT_FOUND (Postgres checks the meetings row first).
		if (!isUuid(meetingId) || !this.records.has(meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
// STEP 3: Return ok with a deep copy of entries[meetingId] sorted ascending by sequence ([] for a new meeting).
//         If any stored entry fails the decodeEntryRow rules (only possible for initialEntries), the whole call is CORRUPT_RECORD,
//         as postgres-meeting-store loadTranscript STEP 4 says. (Changed 2026-12-10, AUDIT Gate 3 F1)
		const list = [...(this.entries.get(meetingId) ?? [])].sort((a, b) => a.sequence - b.sequence);
		if (!list.every(isEntryShape)) {
			return fail('CORRUPT_RECORD', 'a transcript_entries row failed decoding');
		}
		return { ok: true, value: structuredClone(list) };
	}

// SIGNATURE: loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>>
	async loadEntry(meetingId: MeetingId, entryId: EntryId): Promise<Result<TranscriptEntry, StorageErrorCode>> {
// STEP 1: Consume any injected failure for loadEntry.
		const injected = this.injected<TranscriptEntry>('loadEntry');
		if (injected !== null) {
			return injected;
		}
// STEP 2: A malformed meetingId or entryId = NOT_FOUND.
		if (!isUuid(meetingId) || !isUuid(entryId)) {
			return fail('NOT_FOUND', 'no transcript_entries row');
		}
// STEP 3: Find the entry with id === entryId inside entries[meetingId] only. Absent, or present under another meeting = NOT_FOUND.
		const entry = (this.entries.get(meetingId) ?? []).find((candidate) => candidate.id === entryId);
		if (entry === undefined) {
			return fail('NOT_FOUND', 'no transcript_entries row');
		}
// STEP 4: Return ok with a deep copy.
//         An entry that fails the decodeEntryRow rules (only possible for initialEntries) = CORRUPT_RECORD. (Changed 2026-12-10, AUDIT Gate 3 F1)
		if (!isEntryShape(entry)) {
			return fail('CORRUPT_RECORD', 'transcript_entries row failed decoding');
		}
		return { ok: true, value: structuredClone(entry) };
	}

// SIGNATURE: loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>>
	async loadOutcome(key: ClaimKey): Promise<Result<BeatOutcome | null, StorageErrorCode>> {
// STEP 1: Consume any injected failure for loadOutcome.
		const injected = this.injected<BeatOutcome | null>('loadOutcome');
		if (injected !== null) {
			return injected;
		}
// STEP 2: A malformed key.meetingId returns ok(null), as Postgres does without a query.
		if (!isUuid(key.meetingId)) {
			return { ok: true, value: null };
		}
// STEP 3: Return ok with a deep copy of outcomes[key] (skip outcomes included), or ok(null) when the beat never completed.
//         A stored outcome that fails the decodeOutcomeJson rules = CORRUPT_RECORD: Postgres stores any outcome but decodes it on every
//         read (postgres-meeting-store loadOutcome STEP 3). (Changed 2026-12-10, AUDIT Gate 3 F2)
		const outcome = this.outcomes.get(keyOf(key));
		if (outcome !== undefined && !isOutcomeShape(outcome)) {
			return fail('CORRUPT_RECORD', 'beat_claims.outcome failed decoding');
		}
		return { ok: true, value: outcome === undefined ? null : structuredClone(outcome) };
	}

// SIGNATURE: claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>>
	async claimBeat(input: ClaimBeatInput): Promise<Result<BeatClaimResult, StorageErrorCode>> {
// STEP 1: Consume any injected failure for claimBeat.
		const injected = this.injected<BeatClaimResult>('claimBeat');
		if (injected !== null) {
			return injected;
		}
// STEP 2: A malformed input.meetingId, or one records does not hold, = NOT_FOUND.
//         Between those two checks, an input.newToken that is not a lowercase UUID v4 = CORRUPT_RECORD (retryAfterMs null) and grants
//         nothing: beat_claims.lease_token is a uuid column, and postgres-meeting-store claimBeat STEP 1 refuses the same token with the
//         same code before any query. Before this change the fake granted a malformed token. (Changed 2026-12-10, AUDIT Gate 4 G3)
		if (!isUuid(input.meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
		if (!isUuid(input.newToken)) {
			return fail('CORRUPT_RECORD', 'lease token is not a UUID v4');
		}
		if (!this.records.has(input.meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
// STEP 3: If outcomes has the key, return ok { status:'completed', outcome } and grant nothing.
//         A stored outcome that fails the decodeOutcomeJson rules = CORRUPT_RECORD (claimBeat STEP 4 there returns the decoded outcome).
//         (Changed 2026-12-10, AUDIT Gate 3 F2)
		const key = keyOf(input);
		const outcome = this.outcomes.get(key);
		if (outcome !== undefined && !isOutcomeShape(outcome)) {
			return fail('CORRUPT_RECORD', 'beat_claims.outcome failed decoding');
		}
		if (outcome !== undefined) {
			return { ok: true, value: { status: 'completed', outcome: structuredClone(outcome) } };
		}
// STEP 4: If claims has the key AND claim.expiresAt > input.now, return ok { status:'in_progress', retryAfterMs: claim.expiresAt - input.now }.
//         Time comes ONLY from input.now. The fake never reads a clock for lease decisions.
		const claim = this.claims.get(key);
		if (claim !== undefined && claim.expiresAt !== null && claim.expiresAt > input.now) {
			return { ok: true, value: { status: 'in_progress', retryAfterMs: claim.expiresAt - input.now } };
		}
// STEP 5: Otherwise (no claim, or an expired one: expiresAt <= input.now) write { token: input.newToken, expiresAt: input.now + input.leaseMs }.
//         Taking over an expired lease replaces the old token, so the old worker's commit later fails CLAIM_LOST. A worker that keeps
//         its own token across a VERSION_CONFLICT reload and commits again with it is unaffected; only a takeover changes the token.
		const expiresAt = input.now + input.leaseMs;
		this.claims.set(key, { token: input.newToken, expiresAt });
// STEP 6: Return ok { status:'claimed', token: input.newToken, expiresAt }.
		return { ok: true, value: { status: 'claimed', token: input.newToken, expiresAt } };
	}

// SIGNATURE: releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>>
	async releaseClaim(key: ClaimKey, token: LeaseToken): Promise<Result<void, StorageErrorCode>> {
// STEP 1: Consume any injected failure for releaseClaim.
		const injected = this.injected<void>('releaseClaim');
		if (injected !== null) {
			return injected;
		}
// STEP 2: If claims[key] exists AND its token === token exactly, delete it.
		// GAP: Postgres releases by setting lease_token and lease_expires_at to NULL and keeps the beat_claims row, so a later
		// skip outcome or recordOutcomeWithoutClaim on that key hits ON CONFLICT. The fake keeps a token-less row to match it exactly;
		// to claimBeat, commitBeat and releaseClaim a token-less row behaves as if it were deleted.
		const claim = this.claims.get(keyOf(key));
		if (isUuid(key.meetingId) && claim !== undefined && claim.token !== null && claim.token === token) {
			this.claims.set(keyOf(key), { token: null, expiresAt: null });
		}
// STEP 3: In every other case (malformed id, no claim, different token, outcome already stored) change nothing. Return ok. Idempotent by design.
		return { ok: true, value: undefined };
	}

// SIGNATURE: commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>>
// NOTE: All checks run before any write, in this exact order (postgres-beat-commit.ts uses the same C-numbers). If any check fails,
//       nothing changes (the fake's version of one transaction).
	async commitBeat(input: CommitBeatInput): Promise<Result<CommitBeatValue, StorageErrorCode>> {
// STEP 1 (C1): Consume any injected failure for commitBeat.
		const injected = this.injected<CommitBeatValue>('commitBeat');
		if (injected !== null) {
			return injected;
		}
		return guarded(() => this.commitChecked(input));
	}

	/** commitBeat STEPs 2-15, run inside guarded() so a value that cannot be copied fails as CORRUPT_RECORD before anything is written. */
	private commitChecked(input: CommitBeatInput): Result<CommitBeatValue, StorageErrorCode> {
		const { meetingId, nextState, newEntries, completeClaim, recordOutcomeWithoutClaim, skipOutcomes } = input;
// STEP 2 (C2): A malformed input.meetingId = NOT_FOUND.
		if (!isUuid(meetingId)) {
			return fail('NOT_FOUND', 'no meetings row');
		}
// STEP 3 (C3): If both completeClaim and recordOutcomeWithoutClaim are non-null, return CORRUPT_RECORD (mutually exclusive by contract).
		if (completeClaim !== null && recordOutcomeWithoutClaim !== null) {
			return fail('CORRUPT_RECORD', 'completeClaim and recordOutcomeWithoutClaim are mutually exclusive');
		}
// STEP 4 (C4): Version rule: if input.nextState.version !== input.expectedVersion + 1, return CORRUPT_RECORD.
		if (nextState.version !== input.expectedVersion + 1) {
			return fail('CORRUPT_RECORD', 'nextState.version must be expectedVersion + 1');
		}
// STEP 5 (C5): Key rule: every newEntries[i].meetingId, completeClaim.key.meetingId, recordOutcomeWithoutClaim.key.meetingId and
//              skipOutcomes[i].key.meetingId must equal input.meetingId; every skipOutcomes[i].outcome.kind must be 'condition_skipped';
//              no skip key may equal the outcome key. Any breach = CORRUPT_RECORD.
		const outcomeKey = completeClaim?.key ?? recordOutcomeWithoutClaim?.key ?? null;
		const keysOk = newEntries.every((draft) => draft.meetingId === meetingId)
			&& (outcomeKey === null || outcomeKey.meetingId === meetingId)
			&& skipOutcomes.every((skip) => skip.key.meetingId === meetingId && skip.outcome.kind === 'condition_skipped'
				&& (outcomeKey === null || skip.key.beatId !== outcomeKey.beatId));
		if (!keysOk) {
			return fail('CORRUPT_RECORD', 'a key does not belong to this commit');
		}
// STEP 6 (C6): Shape rule (the subset of the Postgres codecs the parity suite exercises): nextState.schemaVersion must be 1 and
//              nextState.cursor an integer 0..nextState.plan.length; each draft needs schemaVersion 1, a known EntryKind, text.length >= 1,
//              parentEntryId non-null exactly when kind = 'expansion', interaction a known Interaction exactly when kind is
//              'character_share' or 'expansion' (null for every other kind), crisisFlagged true for every 'crisis_script' entry, and
//              crisisFlagged false for every kind other than 'user_share' and 'crisis_script'. Any breach = CORRUPT_RECORD.
//              The fake now runs the full rules, as postgres-beat-commit STEP 5 does: decodeMeetingState for nextState and decodeEntryRow
//              for each draft with a placeholder sequence of 1 (record-shape-check.ts). (Changed 2026-12-10, AUDIT Gate 3 F1)
		if (!isMeetingStateShape(nextState) || !newEntries.every((draft) => isEntryShape({ ...draft, sequence: 1 }))) {
			return fail('CORRUPT_RECORD', 'nextState or a draft entry failed the row shape');
		}
// STEP 7 (C7): Load records[input.meetingId]; absent = NOT_FOUND.
		const record = this.records.get(meetingId);
		if (record === undefined) {
			return fail('NOT_FOUND', 'no meetings row');
		}
// STEP 8 (C8): Version compare-and-set: if stored state.version !== input.expectedVersion, return VERSION_CONFLICT.
		if (record.state.version !== input.expectedVersion) {
			return fail('VERSION_CONFLICT', 'stored version differs from expectedVersion');
		}
// STEP 9 (C9): If completeClaim is set: claims[completeClaim.key] must exist with token === completeClaim.token exactly; otherwise CLAIM_LOST.
//              Expiry is NOT re-checked here; only token equality decides, matching Postgres (a takeover is what changes the token).
		if (completeClaim !== null) {
			const claim = this.claims.get(keyOf(completeClaim.key));
			if (claim === undefined || claim.token === null || claim.token !== completeClaim.token) {
				return fail('CLAIM_LOST', 'lease token is not current');
			}
		}
// STEP 10 (C10): Pick the outcome key (completeClaim.key or recordOutcomeWithoutClaim.key). If outcomes already has it, return DUPLICATE_ENTRY.
//                A repeated Stay press therefore never writes twice; the application replays the stored stayed_with_support outcome.
		// recordOutcomeWithoutClaim also collides with any beat_claims row (Postgres INSERT ... ON CONFLICT DO NOTHING returns zero rows).
		if (outcomeKey !== null && (this.outcomes.has(keyOf(outcomeKey)) || (recordOutcomeWithoutClaim !== null && this.claims.has(keyOf(outcomeKey))))) {
			return fail('DUPLICATE_ENTRY', 'beat outcome already stored');
		}
// STEP 11 (C11): For each draft in newEntries: if entryKeys has `${meetingId}|${beatId}|${kind}` (or the batch repeats one), return DUPLICATE_ENTRY.
//                A crisis support beat writes ONE crisis_script entry whose text holds every responder line joined by '\n', so a
//                multi-line script never collides with itself; the uniqueness key stays (meetingId, beatId, kind).
//                Then the foreign key parent_entry_id REFERENCES transcript_entries(id): an expansion whose parent is neither stored (in any
//                meeting) nor an earlier draft of this batch (or itself) raises 23503, which mapDbError STEP 6 turns into STORAGE_UNAVAILABLE
//                with retryAfterMs; nothing is written. (Changed 2026-12-10, AUDIT Gate 3 F2)
		const batchKeys = new Set(newEntries.map((draft) => `${meetingId}|${draft.beatId}|${draft.kind}`));
		const batchIds = new Set(newEntries.map((draft) => draft.id));
		const collides = batchKeys.size !== newEntries.length || batchIds.size !== newEntries.length
			|| [...batchKeys].some((key) => this.entryKeys.has(key)) || [...batchIds].some((id) => this.entryIds.has(id));
		if (collides) {
			return fail('DUPLICATE_ENTRY', 'transcript entry already exists');
		}
		const orphan = newEntries.some((draft, index) => draft.parentEntryId !== null && draft.parentEntryId !== draft.id
			&& !this.entryIds.has(draft.parentEntryId) && !newEntries.slice(0, index).some((earlier) => earlier.id === draft.parentEntryId));
		if (orphan) {
			return fail('STORAGE_UNAVAILABLE', '23503 on transcript_entries', this.retryAfterMs);
		}
// STEP 12: Assign dense sequences: next = (highest existing sequence or 0) + 1, then +1 per draft in array order.
		const existing = this.entries.get(meetingId) ?? [];
		const highest = existing.reduce((max, entry) => Math.max(max, entry.sequence), 0);
		// Every copy is made here, before the first write, so a copy failure (guarded) can never leave a half-written commit.
		const added: TranscriptEntry[] = newEntries.map((draft, index) => ({ ...structuredClone(draft), sequence: highest + 1 + index }));
		const storedState = structuredClone(nextState);
		const storedOutcome = structuredClone(completeClaim?.outcome ?? recordOutcomeWithoutClaim?.outcome ?? null);
		const result: CommitBeatValue = { state: structuredClone(storedState), entries: structuredClone(added) };
// STEP 13: Write (all at once): append entries (crisisFlagged and interaction stored exactly as given), add entryKeys, replace record.state with a deep copy
//          of nextState, store the outcome, and delete the claim when completeClaim was used.
//          (Changed 2026-12-11, AUDIT W2) When the stored state or nextState has crisis.active true, also release every live lease of this
//          meeting (token and expiry set to null, the row kept), as postgres-beat-commit STEP 12 does, so a worker that claimed before the crisis
//          can never commit after it: its completeClaim then fails CLAIM_LOST.
		const revokeLeases = record.state.crisis.active || nextState.crisis.active;
		this.entries.set(meetingId, [...existing, ...added]);
		added.forEach((entry) => {
			this.entryKeys.add(`${meetingId}|${entry.beatId}|${entry.kind}`);
			this.entryIds.add(entry.id);
		});
		record.state = storedState;
		if (outcomeKey !== null && storedOutcome !== null) {
			this.outcomes.set(keyOf(outcomeKey), storedOutcome);
		}
		if (completeClaim !== null) {
			this.claims.delete(keyOf(completeClaim.key));
		}
		for (const [key, claim] of this.claims) {
			if (revokeLeases && claim.token !== null && key.startsWith(`${meetingId}|`)) this.claims.set(key, { token: null, expiresAt: null });
		}
// STEP 14: In the same write, store { kind:'condition_skipped' } for every skipOutcomes[i] whose key is in neither outcomes nor claims.
//          A key already present, or repeated within the list, is a no-op, never DUPLICATE_ENTRY (contract rule; Postgres uses ON CONFLICT DO NOTHING).
		for (const skip of skipOutcomes) {
			const key = keyOf(skip.key);
			if (!this.outcomes.has(key) && !this.claims.has(key)) {
				this.outcomes.set(key, { kind: 'condition_skipped' });
			}
		}
// STEP 15: Return ok { state: deep copy of stored state, entries: deep copies of the new entries in order }.
		return { ok: true, value: result };
	}
}
