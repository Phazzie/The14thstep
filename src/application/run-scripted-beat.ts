// FILE: src/application/run-scripted-beat.ts
// LAYER: 2 - Application
// PURPOSE: Turn a room line or action beat into transcript entries without a model.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/transcript.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/room-line-renderer.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'random' | 'catalog' | 'roomCopy'>; record: MeetingRecord; beat: room_line | character_action Beat; now: EpochMs
// OUTPUTS: Result<{ outcome: BeatOutcome; draftEntries: DraftEntry[] }, WorkflowErrorCode>; errors: PLAN_INVALID, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED

// SIGNATURE: runScriptedBeat(deps, record, beat, now) -> Result<ScriptedBeatRun, WorkflowErrorCode>

import type { WorkflowDeps } from '../contracts/workflows';
import type { MeetingRecord } from '../contracts/meeting';
import type { Beat } from '../contracts/beat';
import type { BeatOutcome, DraftEntry, EntryKind, Speaker } from '../contracts/transcript';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import { renderRoomLine } from '../domain/room-line-renderer';

type EpochMs = MeetingRecord['createdAt'];
type CharacterProfile = WorkflowDeps['catalog']['core'][number];
type CharacterSlug = Extract<Beat, { kind: 'character_action' }>['slug'];
export type ScriptedBeatDeps = Pick<WorkflowDeps, 'random' | 'catalog' | 'roomCopy'>;
export type ScriptedBeat = Extract<Beat, { kind: 'room_line' | 'character_action' }>;
export interface ScriptedBeatRun {
	outcome: BeatOutcome;
	draftEntries: DraftEntry[];
}

export function runScriptedBeat(deps: ScriptedBeatDeps, record: MeetingRecord, beat: ScriptedBeat, now: EpochMs): Result<ScriptedBeatRun, WorkflowErrorCode> {
// STEP 1: Draw the entry id with deps.random.newId() (ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE).
	const id = deps.random.newId();
	if (!id.ok) return fail('SERVICE_UNAVAILABLE');
	let speaker: Speaker;
	let kind: EntryKind;
	let text: string;
// STEP 2: room_line: render with room-line-renderer.renderRoomLine(beat.lineKey, subjectName, record.intake.displayName, deps.roomCopy), where subjectName is the seated character's name (deps.catalog.core or record.roster.visitorProfiles) when beat.subjectSlug is set, else null. Speaker { kind: 'room' }, kind 'room_line'.
	if (beat.kind === 'room_line') {
		const subjectName = beat.subjectSlug === null ? null : profileOf(beat.subjectSlug, record, deps)?.name ?? null;
		text = renderRoomLine(beat.lineKey, subjectName, record.intake.displayName, deps.roomCopy);
		speaker = { kind: 'room' };
		kind = 'room_line';
	} else {
// STEP 3: character_action: read the profile's actionLines[beat.actionIndex] (profile from deps.catalog.core or record.roster.visitorProfiles); a missing profile or an index out of range is PLAN_INVALID (bad content data). Speaker { kind: 'character', slug: beat.slug }, kind 'action'.
		const line = profileOf(beat.slug, record, deps)?.actionLines[beat.actionIndex];
		if (line === undefined) return fail('PLAN_INVALID');
		text = line;
		speaker = { kind: 'character', slug: beat.slug };
		kind = 'action';
	}
// STEP 4: Build the one DraftEntry { id, meetingId: record.id, beatId: beat.id, speaker, kind, text, crisisFlagged: false, interaction: null, parentEntryId: null, quality: null, createdAt: now }. Return outcome { kind: 'entries_added', entryIds: [id] } with it. The caller commits with recordOutcomeWithoutClaim, because scripted beats are fast and deterministic and a replay finds the stored outcome.
	const draft: DraftEntry = {
		schemaVersion: 1, id: id.value, meetingId: record.id, beatId: beat.id, speaker, kind, text, crisisFlagged: false,
		interaction: null, parentEntryId: null, quality: null, createdAt: now
	};
	return { ok: true, value: { outcome: { kind: 'entries_added', entryIds: [id.value] }, draftEntries: [draft] } };
}
// STEP 5: This file reads no clock and publishes nothing; now arrives from the caller.
// No clock read and no publish here: now arrives from the caller, and advance-room commits.

function profileOf(slug: CharacterSlug, record: MeetingRecord, deps: ScriptedBeatDeps): CharacterProfile | undefined {
	return deps.catalog.core.find((profile) => profile.slug === slug) ?? record.roster.visitorProfiles.find((profile) => profile.slug === slug);
}

function fail(code: WorkflowErrorCode): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs: null } };
}
