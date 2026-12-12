// FILE: src/application/submit-user-share.ts
// LAYER: 2 - Application
// PURPOSE: Record the person's spoken share at a share gate.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/safety.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/user-text-validator.ts, ../domain/safety-classifier.ts (no longer used directly; AUDIT X1), ../domain/safety-scan.ts (AUDIT X1: classify before validating), ../domain/beat-completion.ts, ../domain/crisis-transition.ts, ../domain/beat-resolver.ts, ../domain/beat-id.ts, ./commit-then-broadcast.ts, ./enter-crisis.ts (AUDIT W9: a crisis share that lost its gate still enters crisis), ../domain/transcript-context.ts and ../domain/character-share-prompt.ts (AUDIT R13-4: a share is read beside the name and mind text)
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'roomCopy' | 'crisis' | 'limits' | 'lease'>; record: MeetingRecord; intent: share intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: SHARE_TEXT_INVALID, WRONG_BEAT_KIND, STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Heavy routing (pendingHeavyAck) lives only in beat-completion (D21); this file passes the safety level and applies crisis entry only.

// SIGNATURE: submitUserShare(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>
// SIGNATURE: replayShare(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>> (AUDIT W9)

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord, MeetingState } from '../contracts/meeting';
import type { UserIntent } from '../contracts/intents';
import type { BeatOutcome, DraftEntry } from '../contracts/transcript';
import type { SafetyAssessment } from '../contracts/safety';
import type { Failure, Result } from '../contracts/result';
import type { CommitErrorCode, StorageErrorCode, WorkflowErrorCode } from '../contracts/errors';
import { trimShareText, validateShareText } from '../domain/user-text-validator';
import { classifyAnyLength, directionReading, louder } from '../domain/safety-scan';
import { formatLine } from '../domain/transcript-context';
import { userContextText } from '../domain/character-share-prompt';
import { completeBeat } from '../domain/beat-completion';
import { enterCrisis } from '../domain/crisis-transition';
import { resolveBeat } from '../domain/beat-resolver';
import { formatBeatId, skipBeatId } from '../domain/beat-id';
import { commitThenBroadcast } from './commit-then-broadcast';
import { enterCrisis as enterCrisisWorkflow } from './enter-crisis';

export type ShareDeps = Pick<
	WorkflowDeps,
	'meetings' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'roomCopy' | 'crisis' | 'limits' | 'lease'
>;
type ShareIntent = Extract<UserIntent, { type: 'share' }>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;
type SkipOutcomes = Parameters<typeof commitThenBroadcast>[1]['skipOutcomes'];
type EpochMs = MeetingRecord['createdAt'];
type BeatKind = NonNullable<MeetingState['activeBeat']>['kind'];
/** exit: return it; retry: redo STEPs 5-9 on this record; lost: another answer already settled the gate (AUDIT W9), reloaded record attached. */
type Settled =
	| { exit: Result<IntentValue, WorkflowErrorCode>; retry: null; lost: null }
	| { exit: null; retry: MeetingRecord; lost: null }
	| { exit: null; retry: null; lost: MeetingRecord };

export async function submitUserShare(
	deps: ShareDeps,
	record: MeetingRecord,
	intent: ShareIntent,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const first = record.state.activeBeat;
// STEP 1: Confirm activeBeat is a user_gate with gate 'share' and autoPass false; otherwise WRONG_BEAT_KIND (a listening-only person never opens the composer). beat.id is the expected beat for the retry rule; a double submit carries the same id and replays in handle-intent.
	if (first === null || first.kind !== 'user_gate' || first.gate !== 'share' || first.autoPass) return fail('WRONG_BEAT_KIND', null);
	if (first.id !== intent.expectedBeatId) return fail('STALE_BEAT', null);
	const key: ClaimKey = { meetingId: record.id, beatId: first.id };
// STEP 2: Validate intent.text with user-text-validator.validateShareText(intent.text, deps.limits). SHARE_TEXT_INVALID returns before any id or time is drawn.
//         (Changed 2026-12-11, AUDIT X1) Safety comes first: STEP 4's classification now runs here, before validation, on
//         trimShareText(intent.text) through safety-scan.classifyAnyLength (bounded work at any length; '' when intent.text is not a string).
//         Text refused as SHARE_TEXT_INVALID (too long, U+0000, lone surrogate) that classified 'crisis' still enters crisis through
//         rejectedCrisisShare: nothing is stored, no id is drawn, and the gate stays open for after Resume.
	const assessment = assess(deps, record, intent.text);
	const validated = validateShareText(intent.text, deps.limits);
	if (!validated.ok) return assessment.level === 'crisis' ? rejectedCrisisShare(deps, record, assessment, broadcast) : fail(validated.error.code, null);
	const text = validated.value;
// STEP 3: Read now = deps.clock.now() and draw the entry id with deps.random.newId() (CLOCK_UNAVAILABLE | ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
	const clock = deps.clock.now();
	const id = deps.random.newId();
	if (!clock.ok || !id.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
// STEP 4: Classify the trimmed text with safety-classifier.classifySafety(text, deps.safety). The assessment carries rule ids only.
//         (Changed 2026-12-11, AUDIT X1) Done in STEP 2 before validation; for accepted text the result is exactly classifySafety(text).
	const crisis = assessment.level === 'crisis';
	let current = record;
	let version = record.state.version;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
		const beat = state.activeBeat ?? first;
// STEP 5: Build one DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'user' }, kind: 'user_share', text, crisisFlagged: assessment.level === 'crisis', interaction: null, parentEntryId: null, quality: null, createdAt: now } and outcome { kind: 'entries_added', entryIds: [id] }. The text is persisted before any crisis routing so the trigger can point at it; a flagged share is dropped from every later prompt (D12).
		const draft: DraftEntry = {
			schemaVersion: 1, id: id.value, meetingId: record.id, beatId: first.id, speaker: { kind: 'user' }, kind: 'user_share', text,
			crisisFlagged: crisis, interaction: null, parentEntryId: null, quality: null, createdAt: now
		};
		const outcome: BeatOutcome = { kind: 'entries_added', entryIds: [id.value] };
// STEP 6: Compute nextState with beat-completion.completeBeat(state, beat, outcome, [draft], assessment.level, now, deps.flow). It records the GateOutcomeFact and sets pendingHeavyAck when the level is 'heavy'; version unchanged.
		const completed = completeBeat(state, beat, outcome, [draft], assessment.level, now, deps.flow);
		if (!completed.ok) return fail(completed.error.code, null);
		let nextState = completed.value;
// STEP 7: Crisis: when assessment.level is 'crisis', nextState = crisis-transition.enterCrisis(nextState, { source: 'user_share', entryId: id }, now). Every crisis field takes exactly the meaning in contracts/safety.ts (resumeCursor = the gate's cursor + 1); version unchanged. This request holds no beat claim, so it has none to release.
		if (crisis) {
			const entered = enterCrisis(nextState, { source: 'user_share', entryId: id.value }, now);
			if (!entered.ok) return fail(entered.error.code, null);
			nextState = entered.value;
		}
// STEP 8: Next-beat rule (D7): latestText = the text of the entry named by nextState's last meaningful GateOutcomeFact (this commit's draft when it is that entry, else deps.meetings.loadEntry; none, or a crisisFlagged entry, -> null). Call beat-resolver.resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses) (crisis_support, heavy_ack, or the planned step); set nextState.activeBeat = next and nextState.cursor = next.cursor; turn each skippedConditionCursors entry c into skipOutcomes { key: { meetingId: record.id, beatId: beat-id.skipBeatId(c, nextState.plan[c].condition) }, outcome: { kind: 'condition_skipped' } }. loadEntry STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE, any other storage code -> SERVICE_UNAVAILABLE.
		const next = await withNextBeat(deps, current, nextState, draft);
		if (!next.ok) return next;
// STEP 9: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [draft], skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key: { meetingId: record.id, beatId: beat.id }, outcome } }).
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState: next.value.nextState, newEntries: [draft],
			skipOutcomes: next.value.skipOutcomes, completeClaim: null, recordOutcomeWithoutClaim: { key, outcome }
		}, current, broadcast);
		if (committed.ok) {
			version = committed.value.state.version;
			break;
		}
// STEP 10: VERSION_CONFLICT (D8): record telemetry 'version_conflict' { beatKind: 'user_gate' }, reload with deps.meetings.loadMeeting; a stored outcome for beat.id -> ok({ version: reloaded version, replayed: true }); reloaded activeBeat?.id !== beat.id -> STALE_BEAT (the browser keeps the text until intent_settled); otherwise keep the validated text, entry id and assessment, redo STEPs 5-9 on the reloaded record, at most deps.lease.maxCommitRetries times, then STATE_CHANGED. DUPLICATE_ENTRY -> reload and return ok replayed.
//          (Changed 2026-12-11, AUDIT W9) A replay here means another answer settled this gate first, so this share was never stored: when
//          this share classified 'crisis', settleLostShare enters crisis anyway (unless the stored answer was itself a crisis share; since AUDIT R11-2, the same words), instead
//          of a plain replay that would drop the disclosure.
		const settled = await settleFailure(deps, committed.error, key, first.kind, now, attempt);
		if (settled.exit !== null) return settled.exit;
		if (settled.lost !== null) return settleLostShare(deps, settled.lost, key, assessment, text, broadcast);
		current = settled.retry;
	}
// STEP 11: Telemetry with at = now: 'crisis_entered' { source: 'user_share', ruleCount, ruleIds joined with ',' } when crisis, otherwise 'beat_completed' { beatKind: 'user_gate', level }. Never the text. Return ok({ version: committed.state.version, replayed: false }).
	const ruleIds = assessment.matchedRuleIds;
	await deps.telemetry.record(
		crisis
			? { name: 'crisis_entered', at: now, meetingId: record.id, fields: { source: 'user_share', ruleCount: ruleIds.length, ruleIds: ruleIds.join() } }
			: { name: 'beat_completed', at: now, meetingId: record.id, fields: { beatKind: first.kind, level: assessment.level } }
	);
	return ok(version, false);
}

/** VERSION_CONFLICT reloads (stored outcome replays, a moved beat is STALE_BEAT); DUPLICATE_ENTRY replays; anything else exits. */
async function settleFailure(
	deps: ShareDeps,
	failure: Failure<CommitErrorCode>,
	key: ClaimKey,
	beatKind: BeatKind,
	now: EpochMs,
	attempt: number
): Promise<Settled> {
	const { code, retryAfterMs } = failure;
	const exit = (result: Result<IntentValue, WorkflowErrorCode>): Settled => ({ exit: result, retry: null, lost: null });
	if (code !== 'VERSION_CONFLICT' && code !== 'DUPLICATE_ENTRY') return exit(fail(code === 'CLAIM_LOST' ? 'SERVICE_UNAVAILABLE' : code, retryAfterMs));
	if (code === 'VERSION_CONFLICT') {
		await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: key.meetingId, fields: { beatKind } });
	}
	const loaded = await deps.meetings.loadMeeting(key.meetingId);
	if (!loaded.ok) return exit(storageFailure(loaded.error));
	const stored = await deps.meetings.loadOutcome(key);
	if (!stored.ok) return exit(storageFailure(stored.error));
	if (stored.value !== null || code === 'DUPLICATE_ENTRY') return { exit: null, retry: null, lost: loaded.value };
	if (loaded.value.state.activeBeat?.id !== key.beatId) return exit(fail('STALE_BEAT', null));
	if (attempt >= deps.lease.maxCommitRetries) return exit(fail('STATE_CHANGED', null));
	return { exit: null, retry: loaded.value, lost: null };
}

/**
 * AUDIT W9: handle-intent's replay path for a share whose gate already holds an outcome. The text is validated and classified BEFORE the
 * replay answer, so a crisis disclosure that lost the race to another tab (or a pass) still enters crisis. Invalid text simply replays.
 */
export async function replayShare(
	deps: ShareDeps,
	record: MeetingRecord,
	intent: ShareIntent,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	// (Changed 2026-12-12, AUDIT R9-1) The words are read only where their answer can change anything: the meeting is not finished, crisis
	// is not already active (enter-crisis would replay), and the expected beat names a share gate of this meeting that was answered (a
	// share can only lose its gate to another answer there). Anything else replays at once, so replaying an old beat id costs no scan.
	const state = record.state;
	const lostShareGate = state.gateOutcomes.some((fact) => formatBeatId(fact.cursor, 'user_gate', SHARE_GATE) === intent.expectedBeatId);
	if (state.status === 'finished' || state.crisis.active || !lostShareGate) return ok(state.version, true);
	// (Changed 2026-12-11, AUDIT X1) Classified whatever its length or characters: invalid text that classifies 'crisis' enters crisis too.
	const words = typeof intent.text === 'string' ? trimShareText(intent.text) : String();
	return settleLostShare(deps, record, { meetingId: record.id, beatId: intent.expectedBeatId }, assess(deps, record, intent.text), words, broadcast);
}

/** The gate subject of a share gate's beat id (contracts/ids.ts: user_gate -> gate). */
const SHARE_GATE = 'share';

/**
 * AUDIT X1: the safety assessment of a share's raw text, before (and whatever) validation says; '' (normal) when it is not a string.
 * (Changed 2026-12-12, AUDIT R13-4) The share is also read where prompts place it: after the person's name in its transcript line
 * ("So tired of: living") and below their mind text when that text reaches prompts. The loudest reading wins.
 */
function assess(deps: ShareDeps, record: MeetingRecord, raw: unknown): SafetyAssessment {
	const classify = (text: string) => classifyAnyLength(text, deps.safety, deps.limits);
	const text = typeof raw === 'string' ? trimShareText(raw) : String();
	// (Changed 2026-12-12, AUDIT R16-1) text is exactly what would be stored (direction characters removed); the text as typed is read
	// in display order on top when it held any.
	const own = louder(classify(text), directionReading(raw, deps.safety, deps.limits));
	if (own.level === 'crisis' || text.length === 0) return own;
	const intake = record.intake;
	const named = louder(own, classify(formatLine(intake.displayName, text)));
	const mindShown = intake.mindText.length > 0 && record.state.intakeSafetyLevel === 'normal';
	return mindShown ? louder(named, classify(userContextText([intake.mindText, text]))) : named;
}

/**
 * AUDIT X1: a share refused by validation (too long, invalid characters) whose text classified 'crisis'. Nothing is stored; crisis begins
 * through enter-crisis (trigger help_request, so Resume returns to this same open gate), telemetry naming user_share and the rule ids.
 * A finished meeting answers SHARE_TEXT_INVALID as before (the helpline banner stays on screen).
 */
function rejectedCrisisShare(deps: ShareDeps, record: MeetingRecord, assessment: SafetyAssessment, broadcast: BroadcastSeam): Promise<Result<IntentValue, WorkflowErrorCode>> {
	if (record.state.status === 'finished') return Promise.resolve(fail('SHARE_TEXT_INVALID', null));
	return enterCrisisWorkflow(deps, record, { source: 'help_request' }, broadcast, { source: 'user_share', ruleIds: assessment.matchedRuleIds });
}

/**
 * AUDIT W9: this share lost its gate to another answer and was never stored. Not crisis -> ok replayed. Crisis -> enter crisis through
 * enter-crisis (trigger help_request, since no stored share holds these words; telemetry source user_share since AUDIT X7), which itself replays while crisis is already active.
 * Idempotent per key: when the stored answer at this gate is itself a crisis-flagged share, that share already entered crisis, so a
 * repeat of the same request replays instead of entering crisis a second time. A finished meeting replays (the helpline banner stays on screen).
 */
async function settleLostShare(
	deps: ShareDeps,
	record: MeetingRecord,
	key: ClaimKey,
	assessment: SafetyAssessment,
	text: string,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
	const replayed = ok(record.state.version, true);
	if (assessment.level !== 'crisis' || record.state.status === 'finished') return replayed;
	const stored = await deps.meetings.loadOutcome(key);
	if (!stored.ok) return storageFailure(stored.error);
	const winnerId = stored.value !== null && stored.value.kind === 'entries_added' ? stored.value.entryIds[0] : undefined;
	if (winnerId !== undefined) {
		const winner = await deps.meetings.loadEntry(record.id, winnerId);
		if (!winner.ok) return storageFailure(winner.error);
		// (Changed 2026-12-12, AUDIT R11-2) Only the same words are a repeat: a different crisis disclosure from a second tab after Resume
		// enters crisis again instead of replaying.
		if (winner.value.crisisFlagged && winner.value.text === text) return replayed;
	}
	// (Changed 2026-12-11, AUDIT X7) Telemetry names the classifier's source (user_share) and its rule ids; the stored trigger stays help_request.
	return enterCrisisWorkflow(deps, record, { source: 'help_request' }, broadcast, { source: 'user_share', ruleIds: assessment.matchedRuleIds });
}

/** The next-beat rule (D7): resolve the beat at nextState's cursor and turn every skipped conditional into a skip outcome. */
async function withNextBeat(
	deps: ShareDeps,
	record: MeetingRecord,
	nextState: MeetingState,
	draft: DraftEntry
): Promise<Result<{ nextState: MeetingState; skipOutcomes: SkipOutcomes }, WorkflowErrorCode>> {
	const fact = [...nextState.gateOutcomes].reverse().find((candidate) => candidate.meaningful);
	let latestText: string | null = null;
	if (fact !== undefined && fact.entryId === draft.id) latestText = draft.crisisFlagged ? null : draft.text;
	else if (fact !== undefined && fact.entryId !== null) {
		const entry = await deps.meetings.loadEntry(record.id, fact.entryId);
		if (!entry.ok) return transientOrFatal(entry.error);
		latestText = entry.value.crisisFlagged ? null : entry.value.text;
	}
	const resolved = resolveBeat({ ...record, state: nextState }, latestText, deps.flow, deps.pauses);
	if (!resolved.ok) return fail(resolved.error.code, null);
	const { beat, skippedConditionCursors } = resolved.value;
	const skipOutcomes: SkipOutcomes[number][] = [];
	for (const cursor of skippedConditionCursors) {
		const step = nextState.plan[cursor];
		if (step === undefined || step.step !== 'conditional') return fail('STATE_INVALID', null);
		skipOutcomes.push({ key: { meetingId: record.id, beatId: skipBeatId(cursor, step.condition) }, outcome: { kind: 'condition_skipped' } });
	}
	return { ok: true, value: { nextState: { ...nextState, activeBeat: beat, cursor: beat.cursor, phase: beat.phase }, skipOutcomes } };
}

function storageFailure(error: Failure<StorageErrorCode>): Result<never, WorkflowErrorCode> {
	return error.code === 'NOT_FOUND' ? fail('MEETING_NOT_FOUND', null) : transientOrFatal(error);
}

function transientOrFatal(error: Failure<StorageErrorCode>): Result<never, WorkflowErrorCode> {
	const transient = error.code === 'STORAGE_TIMEOUT' || error.code === 'STORAGE_UNAVAILABLE';
	return transient ? fail('BEAT_RETRYABLE', error.retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
}

function ok(version: number, replayed: boolean): Result<IntentValue, WorkflowErrorCode> {
	return { ok: true, value: { version, replayed } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
