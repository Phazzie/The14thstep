// FILE: src/application/expand-share.ts
// LAYER: 2 - Application
// PURPOSE: Add one tell-me-more expansion under a character share.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/intents.ts, ../contracts/transcript.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/beat-id.ts, ../domain/transcript-context.ts, ../domain/expansion-prompt.ts, ../domain/style-checker.ts, ../domain/quality-score-prompt.ts, ../domain/quality-gate.ts, ./beat-claim-guard.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'ai' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'quality' | 'style' | 'roomCopy' | 'crisis' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls'>; record: MeetingRecord; intent: expand_share intent; broadcast: BroadcastSeam
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: EXPANSION_NOT_ALLOWED, MEETING_FINISHED, PLAN_INVALID, BEAT_IN_PROGRESS, BEAT_RETRYABLE, STATE_CHANGED, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Owner decision 7.3 #4 may cut expansion from v1; if cut, delete this file and the expand_share intent together.

// SIGNATURE: expandShare(deps, record, intent, broadcast) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord, MeetingState } from '../contracts/meeting';
import type { UserIntent } from '../contracts/intents';
import type { BeatOutcome, DraftEntry, TranscriptEntry } from '../contracts/transcript';
import type { EntryId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { AiErrorCode, WorkflowErrorCode } from '../contracts/errors';
import { expansionClaimId } from '../domain/beat-id';
import { formatContext } from '../domain/transcript-context';
import { buildExpansionPrompt } from '../domain/expansion-prompt';
import { checkStyle } from '../domain/style-checker';
import { buildQualityScorePrompt } from '../domain/quality-score-prompt';
import { judgeShare } from '../domain/quality-gate';
import { claimSlowBeat } from './beat-claim-guard';
import { commitThenBroadcast } from './commit-then-broadcast';

export type ExpandDeps = Pick<
	WorkflowDeps,
	'meetings' | 'ai' | 'clock' | 'random' | 'telemetry' | 'catalog' | 'quality' | 'style' | 'roomCopy' | 'crisis' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls'
>;
type ExpandIntent = Extract<UserIntent, { type: 'expand_share' }>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;
type Profile = WorkflowDeps['catalog']['core'][number];
type QualityScore = NonNullable<TranscriptEntry['quality']>;
type SkipReason = Extract<BeatOutcome, { kind: 'character_skipped' }>['reason'];
type Interaction = NonNullable<TranscriptEntry['interaction']>;
type LoopEnd = { shipped: true; text: string; score: QualityScore } | { shipped: false; reason: SkipReason };

export async function expandShare(
	deps: ExpandDeps,
	record: MeetingRecord,
	intent: ExpandIntent,
	broadcast: BroadcastSeam
): Promise<Result<IntentValue, WorkflowErrorCode>> {
// STEP 1: Refuse with EXPANSION_NOT_ALLOWED when state.crisis.active, MEETING_FINISHED when status is 'finished'. When intent.entryId is already in state.expansionAttemptedEntryIds, return ok({ version: state.version, replayed: true }): its outcome was stored in the same commit, so the button stays spent.
	const refused = refusal(record.state, intent.entryId);
	if (refused !== null) return refused;
// STEP 2: Load the parent with deps.meetings.loadEntry(record.id, intent.entryId). NOT_FOUND -> EXPANSION_NOT_ALLOWED (never a hint that the id exists elsewhere). Its kind must be 'character_share', else EXPANSION_NOT_ALLOWED. Other storage errors: STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with its retryAfterMs, else SERVICE_UNAVAILABLE.
	const loadedParent = await deps.meetings.loadEntry(record.id, intent.entryId);
	if (!loadedParent.ok) {
		const { code, retryAfterMs } = loadedParent.error;
		if (code === 'NOT_FOUND') return fail('EXPANSION_NOT_ALLOWED', null);
		return code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE' ? fail('BEAT_RETRYABLE', retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
	}
	const parent = loadedParent.value;
	if (parent.kind !== 'character_share' || parent.speaker.kind !== 'character') return fail('EXPANSION_NOT_ALLOWED', null);
	const slug = parent.speaker.slug;
// STEP 3: Read now = deps.clock.now(). key = { meetingId: record.id, beatId: beat-id.expansionClaimId(parent.id) }; no other file formats this id. Claim with beat-claim-guard.claimSlowBeat(deps, key, now): 'completed' -> ok replayed (one expansion per entry, ever); 'in_progress' -> BEAT_IN_PROGRESS with its retryAfterMs; 'claimed' -> keep the token. A replay reloads the meeting first and returns the reloaded version (the record in hand may predate the commit that stored the outcome); if that reload fails it returns the version in hand. (Changed 2026-12-10, AUDIT Gate 3 A2)
	const clock = deps.clock.now();
	if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
	const key: ClaimKey = { meetingId: record.id, beatId: expansionClaimId(parent.id) };
	const claim = await claimSlowBeat(deps, key, now);
	if (!claim.ok) return claim;
	if (claim.value.status === 'completed') return ok(await currentVersion(deps.meetings, record), true);
	if (claim.value.status === 'in_progress') return fail('BEAT_IN_PROGRESS', claim.value.retryAfterMs);
	const token = claim.value.token;
	const release = async (code: WorkflowErrorCode, retryAfterMs: number | null): Promise<Result<never, WorkflowErrorCode>> => {
		await deps.meetings.releaseClaim(key, token);
		return fail(code, retryAfterMs);
	};
// STEP 4: Draw the expansion entry id with deps.random.newId() (ENTROPY_UNAVAILABLE -> release the claim, SERVICE_UNAVAILABLE). Load the speaker profile for the parent's speaker slug from deps.catalog.core or record.roster.visitorProfiles (missing -> release, PLAN_INVALID).
	const entryId = deps.random.newId();
	if (!entryId.ok) return release('SERVICE_UNAVAILABLE', null);
	const profile = deps.catalog.core.find((p) => p.slug === slug) ?? record.roster.visitorProfiles.find((p) => p.slug === slug);
	if (profile === undefined) return release('PLAN_INVALID', null);
// STEP 5: Context: deps.meetings.loadTranscript(record.id) (storage errors: release the claim, then map as STEP 2), then transcript-context.formatContext(entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: deps.limits.contextEntryCount, includeUserLines: true }, deps.promptCopy.roomSpeakerLabel); it drops crisisFlagged entries itself. A parent whose interaction is null (not a character_share) is EXPANSION_NOT_ALLOWED (release first).
	const transcript = await deps.meetings.loadTranscript(record.id);
	if (!transcript.ok) {
		const { code, retryAfterMs } = transcript.error;
		return code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE' ? release('BEAT_RETRYABLE', retryAfterMs) : release('SERVICE_UNAVAILABLE', null);
	}
	const contextLines = formatContext(
		transcript.value, record.roster, deps.catalog, record.intake.displayName,
		{ maxEntries: deps.limits.contextEntryCount, includeUserLines: true }, deps.promptCopy.roomSpeakerLabel
	);
	const interaction = parent.interaction;
	if (interaction === null) return release('EXPANSION_NOT_ALLOWED', null);
// STEP 6: Build with expansion-prompt.buildExpansionPrompt(profile, parent, contextLines, deps.promptCopy, deps.aiCalls). Candidate loop, at most deps.quality.maxCandidatesPerBeat times: deps.ai.generateText, style-checker.checkStyle(text, deps.style), when clean quality-score-prompt.buildQualityScorePrompt(profile, parent.interaction, text, deps.promptCopy, deps.aiCalls) scored with deps.ai.scoreShare, then quality-gate.judgeShare(score, violations, deps.quality). Stop at the first { ship: true }. Rejected text is never stored, logged or shown.
	const end = await candidateLoop(deps, buildExpansionPrompt(profile, parent, contextLines, deps.promptCopy, deps.aiCalls), profile, interaction);
// STEP 7: AI failure mapping: AI_TIMEOUT | AI_RATE_LIMITED | AI_UNAVAILABLE -> releaseClaim, telemetry 'beat_retryable' { code }, BEAT_RETRYABLE with the Failure's retryAfterMs (the parent stays expandable). AI_AUTH_FAILED | AI_BAD_REQUEST -> releaseClaim, telemetry, SERVICE_UNAVAILABLE. AI_REFUSED | AI_EMPTY | AI_MALFORMED -> stop with that skip reason; a scorer failure of a skip kind counts as AI_MALFORMED for that candidate and the loop continues.
	if (!end.ok) {
		const { code, retryAfterMs } = end.error;
		await deps.telemetry.record({ name: 'beat_retryable', at: now, meetingId: record.id, fields: { code } });
		const transient = code === 'AI_TIMEOUT' || code === 'AI_RATE_LIMITED' || code === 'AI_UNAVAILABLE';
		return transient ? release('BEAT_RETRYABLE', retryAfterMs) : release('SERVICE_UNAVAILABLE', null);
	}
// STEP 8: Outcome: shipped -> DraftEntry { id, meetingId: record.id, beatId: key.beatId, speaker: { kind: 'character', slug }, kind: 'expansion', text, interaction: parent.interaction, crisisFlagged: false, parentEntryId: parent.id, quality: score, createdAt: now } and outcome { kind: 'entries_added', entryIds: [id] }. Not shipped -> no entry and outcome { kind: 'character_skipped', slug, reason } ('QUALITY_REJECTED' when the gate refused every candidate).
	const loop = end.value;
	const newEntries: DraftEntry[] = [];
	const outcome: BeatOutcome = loop.shipped ? { kind: 'entries_added', entryIds: [entryId.value] } : { kind: 'character_skipped', slug, reason: loop.reason };
	if (loop.shipped) {
		newEntries.push({
			schemaVersion: 1, id: entryId.value, meetingId: record.id, beatId: key.beatId, speaker: { kind: 'character', slug }, kind: 'expansion',
			text: loop.text, interaction, crisisFlagged: false, parentEntryId: parent.id, quality: loop.score, createdAt: now
		});
	}
	let current = record;
	let version = record.state.version;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
// STEP 9: nextState (D29, both shipped and rejected) = state with parent.id appended to expansionAttemptedEntryIds and lastActivityAt = now; cursor, activeBeat and version do not move. The projector then sets canExpand false, and commit-then-broadcast emits entry_updated for the parent.
		const nextState: MeetingState = { ...state, expansionAttemptedEntryIds: [...state.expansionAttemptedEntryIds, parent.id], lastActivityAt: now };
// STEP 10: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries, skipOutcomes: [], recordOutcomeWithoutClaim: null, completeClaim: { key, token, outcome } }).
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState, newEntries, skipOutcomes: [],
			recordOutcomeWithoutClaim: null, completeClaim: { key, token, outcome }
		}, current, broadcast);
		if (committed.ok) {
			version = committed.value.state.version;
			break;
		}
// STEP 11: VERSION_CONFLICT (D9): record telemetry 'version_conflict' { beatKind: 'expansion' }, reload with deps.meetings.loadMeeting and re-check STEP 1 on the reloaded state (crisis or finished -> releaseClaim, then that error; already attempted -> ok replayed). Otherwise keep the same outcome, entry and token (never re-claim, never call the model again), rebuild STEP 9 from the reloaded state and commit again, at most deps.lease.maxCommitRetries times, then releaseClaim and STATE_CHANGED. CLAIM_LOST -> BEAT_IN_PROGRESS with deps.lease.inProgressRetryAfterMs. DUPLICATE_ENTRY -> ok replayed. Any other failed exit releases the claim first.
		const { code, retryAfterMs } = committed.error;
		if (code === 'CLAIM_LOST') return fail('BEAT_IN_PROGRESS', deps.lease.inProgressRetryAfterMs);
		if (code === 'DUPLICATE_ENTRY') return ok(state.version, true);
		if (code !== 'VERSION_CONFLICT') return release(code, retryAfterMs);
		await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: record.id, fields: { beatKind: 'expansion' } });
		const loaded = await deps.meetings.loadMeeting(record.id);
		if (!loaded.ok) {
			const transient = loaded.error.code === 'STORAGE_TIMEOUT' || loaded.error.code === 'STORAGE_UNAVAILABLE';
			return transient ? release('BEAT_RETRYABLE', loaded.error.retryAfterMs) : release('SERVICE_UNAVAILABLE', null);
		}
		const again = refusal(loaded.value.state, parent.id);
		if (again !== null && again.ok) return again;
		if (again !== null) return release(again.error.code, null);
		if (attempt >= deps.lease.maxCommitRetries) return release('STATE_CHANGED', null);
		current = loaded.value;
	}
// STEP 12: Telemetry 'beat_completed' { beatKind: 'expansion', shipped } with at = now. Return ok({ version: committed.state.version, replayed: false }).
	await deps.telemetry.record({ name: 'beat_completed', at: now, meetingId: record.id, fields: { beatKind: 'expansion', shipped: loop.shipped } });
	return ok(version, false);
}

/** STEP 1 checks: crisis or finished refuse; an entry already attempted replays. */
function refusal(state: MeetingState, entryId: EntryId): Result<IntentValue, WorkflowErrorCode> | null {
	if (state.crisis.active) return fail('EXPANSION_NOT_ALLOWED', null);
	if (state.status === 'finished') return fail('MEETING_FINISHED', null);
	if (state.expansionAttemptedEntryIds.includes(entryId)) return ok(state.version, true);
	return null;
}

/** STEP 6-7: generate, style-check, score and judge up to maxCandidatesPerBeat candidates. An error is a transient or fatal AI code. */
async function candidateLoop(
	deps: ExpandDeps,
	request: ReturnType<typeof buildExpansionPrompt>,
	profile: Profile,
	interaction: Interaction
): Promise<Result<LoopEnd, AiErrorCode>> {
	let reason: SkipReason = 'QUALITY_REJECTED';
	for (let candidate = 0; candidate < deps.quality.maxCandidatesPerBeat; candidate += 1) {
		const generated = await deps.ai.generateText(request);
		if (!generated.ok) {
			const code = generated.error.code;
			if (isSkipKind(code)) return { ok: true, value: { shipped: false, reason: code } };
			return { ok: false, error: generated.error };
		}
		const text = generated.value.text;
		const violations = checkStyle(text, deps.style);
		let score: QualityScore | null = null;
		if (violations.length === 0) {
			const scored = await deps.ai.scoreShare(buildQualityScorePrompt(profile, interaction, text, deps.promptCopy, deps.aiCalls));
			if (!scored.ok && !isSkipKind(scored.error.code)) return { ok: false, error: scored.error };
			if (!scored.ok) {
				reason = 'AI_MALFORMED';
				continue;
			}
			score = scored.value;
		}
		const verdict = judgeShare(score, violations, deps.quality);
		if (verdict.ship) return { ok: true, value: { shipped: true, text, score: verdict.score } };
		reason = verdict.reason;
	}
	return { ok: true, value: { shipped: false, reason } };
}

function isSkipKind(code: AiErrorCode): code is Extract<AiErrorCode, SkipReason> {
	return code === 'AI_REFUSED' || code === 'AI_EMPTY' || code === 'AI_MALFORMED';
}

function ok(version: number, replayed: boolean): Result<IntentValue, WorkflowErrorCode> {
	return { ok: true, value: { version, replayed } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}

async function currentVersion(meetings: { loadMeeting: (id: MeetingRecord['id']) => Promise<Result<MeetingRecord, string>> }, record: MeetingRecord): Promise<number> {
	const loaded = await meetings.loadMeeting(record.id);
	return loaded.ok ? loaded.value.state.version : record.state.version;
}
