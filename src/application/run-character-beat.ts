// FILE: src/application/run-character-beat.ts
// LAYER: 2 - Application
// PURPOSE: Produce one quality-gated character share under a beat claim.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/quality.ts, ../contracts/prompt.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/transcript-context.ts, ../domain/character-share-prompt.ts, ../domain/quality-score-prompt.ts, ../domain/style-checker.ts, ../domain/quality-gate.ts, ./beat-claim-guard.ts, ./load-memory-context.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'memory' | 'ai' | 'random' | 'telemetry' | 'catalog' | 'quality' | 'style' | 'roomCopy' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls' | 'intakeOptions'>; record: MeetingRecord; beat: character_share Beat; now: EpochMs (read once by the caller)
// OUTPUTS: Promise<Result<CharacterBeatRun, WorkflowErrorCode>> where CharacterBeatRun = { outcome: BeatOutcome; draftEntries: DraftEntry[]; claimToken: LeaseToken | null; usedNoteIds: NoteId[]; replayed: boolean }; errors: BEAT_IN_PROGRESS, BEAT_RETRYABLE, PLAN_INVALID, MEETING_NOT_FOUND, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Telemetry fields hold codes, slugs and counts only; never prompt text, candidate text or scores tied to text.
// NOTE: The claim lease covers the whole loop: boot rejects leaseMs <= maxCandidatesPerBeat * aiCallsPerCandidate * xAI timeoutMs + leaseMarginMs (D17).

// SIGNATURE: runCharacterBeat(deps, record, beat, now) -> Promise<Result<CharacterBeatRun, WorkflowErrorCode>>

import type { WorkflowDeps } from '../contracts/workflows';
import type { ClaimKey, MeetingRecord } from '../contracts/meeting';
import type { Beat } from '../contracts/beat';
import type { BeatOutcome, DraftEntry, TranscriptEntry } from '../contracts/transcript';
import type { QualityScore, SkipReason } from '../contracts/quality';
import type { PromptRequest } from '../contracts/prompt';
import type { EpochMs, LeaseToken, NoteId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { AiErrorCode, WorkflowErrorCode } from '../contracts/errors';
import { formatContext } from '../domain/transcript-context';
import { buildCharacterSharePrompt, selectPromptNotes } from '../domain/character-share-prompt';
import { buildQualityScorePrompt } from '../domain/quality-score-prompt';
import { checkStyle } from '../domain/style-checker';
import { judgeShare } from '../domain/quality-gate';
import { claimSlowBeat } from './beat-claim-guard';
import { loadMemoryContext } from './load-memory-context';

export type CharacterBeatDeps = Pick<
	WorkflowDeps,
	'meetings' | 'memory' | 'ai' | 'random' | 'telemetry' | 'catalog' | 'quality' | 'style' | 'roomCopy' | 'promptCopy' | 'limits' | 'lease' | 'aiCalls' | 'intakeOptions'
>;
export type CharacterShareBeat = Extract<Beat, { kind: 'character_share' }>;
export interface CharacterBeatRun {
	outcome: BeatOutcome;
	draftEntries: DraftEntry[];
	claimToken: LeaseToken | null;
	usedNoteIds: NoteId[];
	replayed: boolean;
}
type Profile = WorkflowDeps['catalog']['core'][number];
/** One candidate loop's end: a shipped text with its score, or the skip reason. */
type LoopEnd = { shipped: true; text: string; score: QualityScore } | { shipped: false; reason: SkipReason };
/** AUDIT X3: the loop stopped before a model call because a crisis began (or began and ended) after this run loaded the meeting. */
type ClaimDead = { shipped: false; reason: null };

export async function runCharacterBeat(
	deps: CharacterBeatDeps,
	record: MeetingRecord,
	beat: CharacterShareBeat,
	now: EpochMs
): Promise<Result<CharacterBeatRun, WorkflowErrorCode>> {
	const state = record.state;
	const key: ClaimKey = { meetingId: record.id, beatId: beat.id };
// STEP 1: Claim with beat-claim-guard.claimSlowBeat(deps, { meetingId: record.id, beatId: beat.id }, now). 'completed' -> return its stored outcome with replayed true, no entries and no token (nothing runs twice). 'in_progress' -> BEAT_IN_PROGRESS with its retryAfterMs. 'claimed' -> keep the token. From here on every error exit calls deps.meetings.releaseClaim(key, token) first and ignores its result.
	const claim = await claimSlowBeat(deps, key, now);
	if (!claim.ok) return claim;
	if (claim.value.status === 'completed') {
		return { ok: true, value: { outcome: claim.value.outcome, draftEntries: [], claimToken: null, usedNoteIds: [], replayed: true } };
	}
	if (claim.value.status === 'in_progress') return fail('BEAT_IN_PROGRESS', claim.value.retryAfterMs);
	const token = claim.value.token;
	const release = async (code: WorkflowErrorCode, retryAfterMs: number | null): Promise<Result<never, WorkflowErrorCode>> => {
		await deps.meetings.releaseClaim(key, token);
		return fail(code, retryAfterMs);
	};
// STEP 2: Draw the entry id with deps.random.newId() before any model call (ENTROPY_UNAVAILABLE -> release, SERVICE_UNAVAILABLE).
	const entryId = deps.random.newId();
	if (!entryId.ok) return release('SERVICE_UNAVAILABLE', null);
// STEP 3: Load the speaker profile by beat.slug from deps.catalog.core or record.roster.visitorProfiles. A missing slug is PLAN_INVALID (release first).
	const profile = deps.catalog.core.find((p) => p.slug === beat.slug) ?? record.roster.visitorProfiles.find((p) => p.slug === beat.slug);
	if (profile === undefined) return release('PLAN_INVALID', null);
// STEP 4: Load the transcript with deps.meetings.loadTranscript(record.id) (STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> release, BEAT_RETRYABLE with its retryAfterMs; other codes -> release, SERVICE_UNAVAILABLE). contextLines = transcript-context.formatContext(entries, record.roster, deps.catalog, record.intake.displayName, { maxEntries: deps.limits.contextEntryCount, includeUserLines: true }, deps.promptCopy.roomSpeakerLabel); it drops every crisisFlagged entry.
	const transcript = await deps.meetings.loadTranscript(record.id);
	if (!transcript.ok) {
		const { code, retryAfterMs } = transcript.error;
		return code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE' ? release('BEAT_RETRYABLE', retryAfterMs) : release('SERVICE_UNAVAILABLE', null);
	}
	const entries = transcript.value;
	const contextLines = formatContext(
		entries, record.roster, deps.catalog, record.intake.displayName,
		{ maxEntries: deps.limits.contextEntryCount, includeUserLines: true }, deps.promptCopy.roomSpeakerLabel
	);
// STEP 5: The share this beat answers (D18), taken from the loaded entries: interaction 'heavy_ack' -> the entry with id state.pendingHeavyAck.entryId; 'reflect_back' | 'hard_question' | 'question' -> the entry named by the last GateOutcomeFact with meaningful true; any other interaction -> none. A missing or crisisFlagged entry gives null; crisis text never reaches a prompt.
	const answered = answeredShareText(record, beat, entries);
// STEP 6: Memory: notes = loadMemoryContext(deps, record.ownerId) (at most limits.maxNotesInPrompt; a failure means no memory section, never a failed beat). usedNoteIds = their ids. (Changed 2026-12-10, AUDIT Gate 3 T7) Filter before the cap: when limits.maxNotesInPrompt > 0, load the viewer's notes through loadMemoryContext with its prompt cap widened to limits.maxNotesPerViewer, then notes = character-share-prompt.selectPromptNotes(loaded, profile.slug, limits.maxNotesInPrompt) (aboutSlug null or this speaker, then capped). usedNoteIds = the ids of exactly those notes, which are exactly the notes the builder places in the prompt.
	const widened = { memory: deps.memory, limits: { ...deps.limits, maxNotesInPrompt: deps.limits.maxNotesPerViewer } };
	const memory = deps.limits.maxNotesInPrompt > 0 ? await loadMemoryContext(widened, record.ownerId) : null;
	const notes = memory !== null && memory.ok ? selectPromptNotes(memory.value, profile.slug, deps.limits.maxNotesInPrompt) : [];
	const usedNoteIds = notes.map((note) => note.id);
// STEP 7: Intake for the prompt (D12): pass record.intake with intakeSafetyLevel = state.intakeSafetyLevel; the builder leaves mindText out unless the level is 'normal', so heavy or crisis intake text never reaches a model.
	const intakeSafetyLevel = state.intakeSafetyLevel;
// STEP 8: Build the request with character-share-prompt.buildCharacterSharePrompt({ profile, interaction: beat.interaction, contextLines, intake: record.intake, intakeSafetyLevel: state.intakeSafetyLevel, topic: state.topic, notes, heavyAckEntryText (STEP 5 text for heavy_ack, else null), answeredShareText (STEP 5 text for reflect_back / hard_question / question, else null) }, deps.promptCopy, deps.aiCalls, deps.roomCopy, deps.intakeOptions). The prompt never carries archetypeLabel, a fixed sentence count or 'include a physical action'; empty sections are omitted by prompt-sections.
	const heavy = beat.interaction === 'heavy_ack';
	const request = buildCharacterSharePrompt(
		{
			profile, interaction: beat.interaction, contextLines, intake: record.intake, intakeSafetyLevel, topic: state.topic, notes,
			heavyAckEntryText: heavy ? answered : null, answeredShareText: heavy ? null : answered
		},
		deps.promptCopy, deps.aiCalls, deps.roomCopy, deps.intakeOptions
	);
// STEP 9: Candidate loop, at most deps.quality.maxCandidatesPerBeat times: deps.ai.generateText(request); style-checker.checkStyle(text, deps.style); when clean, quality-score-prompt.buildQualityScorePrompt(profile, beat.interaction, text, deps.promptCopy, deps.aiCalls) scored with deps.ai.scoreShare; then quality-gate.judgeShare(score or null, violations, deps.quality). Stop at the first { ship: true }. Rejected text is discarded and never stored, logged or shown.
//         (Changed 2026-12-11, AUDIT X3) Before each generateText, reload the meeting with deps.meetings.loadMeeting(record.id). When it is
//         now in crisis, its status changed, or crisis.supportCount differs from record's (a crisis began and was resumed meanwhile), storage
//         has already released this claim (AUDIT W2), so stop before the model call: release, BEAT_IN_PROGRESS with
//         deps.lease.inProgressRetryAfterMs (the commit would have failed CLAIM_LOST anyway). A failed reload is ignored: the commit still
//         refuses a dead claim. This costs one read per candidate and saves a model call nobody could see.
	const end = await candidateLoop(deps, request, profile, beat, () => claimStillLive(deps, record));
// STEP 10: AI failure mapping inside the loop: AI_TIMEOUT | AI_RATE_LIMITED | AI_UNAVAILABLE -> release, telemetry 'beat_retryable' { code }, BEAT_RETRYABLE with the Failure's retryAfterMs. AI_AUTH_FAILED | AI_BAD_REQUEST -> release, telemetry 'beat_retryable' { code }, SERVICE_UNAVAILABLE (never a skip reason). AI_REFUSED | AI_EMPTY | AI_MALFORMED from generateText -> stop the loop with skip reason equal to that code. A scorer failure of a skip kind counts as AI_MALFORMED for that candidate and the loop continues.
	if (!end.ok) {
		const { code, retryAfterMs } = end.error;
		await deps.telemetry.record({ name: 'beat_retryable', at: now, meetingId: record.id, fields: { code } });
		return isTransient(code) ? release('BEAT_RETRYABLE', retryAfterMs) : release('SERVICE_UNAVAILABLE', null);
	}
// STEP 11: Outcome: shipped -> one DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker: { kind: 'character', slug: beat.slug }, kind: 'character_share', text, interaction: beat.interaction, crisisFlagged: false, parentEntryId: null, quality: score, createdAt: now } and outcome { kind: 'entries_added', entryIds: [id] }. Not shipped -> outcome { kind: 'character_skipped', slug: beat.slug, reason } ('QUALITY_REJECTED' when the gate refused every candidate), no entries, telemetry 'character_skipped' { slug, reason }.
	const loop = end.value;
	if (!loop.shipped && loop.reason === null) return release('BEAT_IN_PROGRESS', deps.lease.inProgressRetryAfterMs); // AUDIT X3, STEP 9
	if (!loop.shipped) {
		await deps.telemetry.record({ name: 'character_skipped', at: now, meetingId: record.id, fields: { slug: beat.slug, reason: loop.reason } });
		const outcome: BeatOutcome = { kind: 'character_skipped', slug: beat.slug, reason: loop.reason };
		return { ok: true, value: { outcome, draftEntries: [], claimToken: token, usedNoteIds, replayed: false } };
	}
	const draft: DraftEntry = {
		schemaVersion: 1, id: entryId.value, meetingId: record.id, beatId: beat.id, speaker: { kind: 'character', slug: beat.slug },
		kind: 'character_share', text: loop.text, interaction: beat.interaction, crisisFlagged: false, parentEntryId: null, quality: loop.score, createdAt: now
	};
// STEP 12: Return ok({ outcome, draftEntries, claimToken: token, usedNoteIds, replayed: false }). The caller (advance-room) commits with completeClaim { key, token, outcome }, keeps the token and outcome across a VERSION_CONFLICT retry, releases the claim on its final failure, and marks usedNoteIds with deps.memory.markNotesUsed only after its commit succeeded.
	const outcome: BeatOutcome = { kind: 'entries_added', entryIds: [entryId.value] };
	return { ok: true, value: { outcome, draftEntries: [draft], claimToken: token, usedNoteIds, replayed: false } };
}

/** STEP 5: the user share this beat answers, from the loaded entries; null when absent or crisis-flagged. */
function answeredShareText(record: MeetingRecord, beat: CharacterShareBeat, entries: readonly TranscriptEntry[]): string | null {
	const state = record.state;
	let entryId: string | null = null;
	if (beat.interaction === 'heavy_ack') entryId = state.pendingHeavyAck?.entryId ?? null;
	if (beat.interaction === 'reflect_back' || beat.interaction === 'hard_question' || beat.interaction === 'question') {
		entryId = [...state.gateOutcomes].reverse().find((fact) => fact.meaningful)?.entryId ?? null;
	}
	const entry = entryId === null ? undefined : entries.find((candidate) => candidate.id === entryId);
	return entry === undefined || entry.crisisFlagged ? null : entry.text;
}

/** STEPs 9-10: generate, style-check, score and judge up to maxCandidatesPerBeat candidates. An error is a transient or fatal AI code. */
async function candidateLoop(
	deps: CharacterBeatDeps,
	request: PromptRequest,
	profile: Profile,
	beat: CharacterShareBeat,
	stillLive: () => Promise<boolean>
): Promise<Result<LoopEnd | ClaimDead, AiErrorCode>> {
	let reason: SkipReason = 'QUALITY_REJECTED';
	for (let candidate = 0; candidate < deps.quality.maxCandidatesPerBeat; candidate += 1) {
		if (!(await stillLive())) return { ok: true, value: { shipped: false, reason: null } };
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
			const scored = await deps.ai.scoreShare(buildQualityScorePrompt(profile, beat.interaction, text, deps.promptCopy, deps.aiCalls));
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

/** STEP 9 (AUDIT X3): false only when a fresh read shows crisis began, or began and ended, since record was loaded. */
async function claimStillLive(deps: CharacterBeatDeps, record: MeetingRecord): Promise<boolean> {
	const latest = await deps.meetings.loadMeeting(record.id);
	if (!latest.ok) return true;
	const now = latest.value.state;
	return !now.crisis.active && now.status === record.state.status && now.crisis.supportCount === record.state.crisis.supportCount;
}

function isSkipKind(code: AiErrorCode): code is Extract<AiErrorCode, SkipReason> {
	return code === 'AI_REFUSED' || code === 'AI_EMPTY' || code === 'AI_MALFORMED';
}

function isTransient(code: AiErrorCode): boolean {
	return code === 'AI_TIMEOUT' || code === 'AI_RATE_LIMITED' || code === 'AI_UNAVAILABLE';
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
