// FILE: src/application/start-meeting.ts
// LAYER: 2 - Application
// PURPOSE: Create a meeting from a validated setup form.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/intake.ts, ../contracts/meeting.ts, ../contracts/safety.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/telemetry.ts, ../domain/intake-validator.ts, ../domain/safety-classifier.ts, ../domain/roster-builder.ts, ../domain/plan-builder.ts, ../domain/meeting-factory.ts, ../domain/beat-resolver.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'random' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'limits' | 'intakeOptions' | 'roomCopy' | 'seedHash'>; viewerId: ViewerId; form: RawIntakeForm
// OUTPUTS: Promise<Result<StartMeetingValue, WorkflowErrorCode>>; ok({ issues }) for form errors (no meeting created); errors: ROSTER_INVALID, PLAN_INVALID, STATE_INVALID, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Intake crisis (D4) is built by meeting-factory at version 0; this file never calls crisis-transition and never changes the version.

// SIGNATURE: startMeeting(deps, viewerId, form) -> Promise<Result<StartMeetingValue, WorkflowErrorCode>>

import type { StartMeetingValue, WorkflowDeps } from '../contracts/workflows';
import type { RawIntakeForm } from '../contracts/intake';
import type { MeetingRecord } from '../contracts/meeting';
import type { SafetyAssessment } from '../contracts/safety';
import type { ViewerId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import type { TelemetryEvent } from '../contracts/seams/telemetry';
import { validateIntake } from '../domain/intake-validator';
import { classifySafety } from '../domain/safety-classifier';
import { buildRoster } from '../domain/roster-builder';
import { buildPlan } from '../domain/plan-builder';
import { createMeetingRecord } from '../domain/meeting-factory';
import { resolveBeat } from '../domain/beat-resolver';

export type StartDeps = Pick<
	WorkflowDeps,
	'meetings' | 'random' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'limits' | 'intakeOptions' | 'roomCopy' | 'seedHash'
>;
type ActionCounts = Readonly<Record<MeetingRecord['roster']['seats'][number]['slug'], number>>;

export async function startMeeting(deps: StartDeps, viewerId: ViewerId, form: RawIntakeForm): Promise<Result<StartMeetingValue, WorkflowErrorCode>> {
// STEP 1: Read time once: now = deps.clock.now(). CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE. Every timestamp below, telemetry included, uses this one value.
	const clock = deps.clock.now();
	if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
// STEP 2: Validate the form with intake-validator.validateIntake(form, deps.limits, deps.intakeOptions, deps.roomCopy). On { issues } record telemetry 'intake_rejected' { issueCount, issueCodes joined with ',' } (never field values) and return ok({ issues }): no id drawn, nothing stored.
	const validated = validateIntake(form, deps.limits, deps.intakeOptions, deps.roomCopy);
	if (!validated.ok) {
		const issueCodes = validated.issues.map((issue) => issue.code).join();
		await deps.telemetry.record({ name: 'intake_rejected', at: now, meetingId: null, fields: { issueCount: validated.issues.length, issueCodes } });
		return { ok: true, value: { issues: validated.issues } };
	}
	const intake = validated.intake;
// STEP 3: Draw the meeting id with deps.random.newId() and the seed with deps.random.newSeed(), both before any domain work. ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE. newSeed is called exactly once per meeting, here and nowhere else.
	const meetingId = deps.random.newId();
	const seed = deps.random.newSeed();
	if (!meetingId.ok || !seed.ok) return fail('SERVICE_UNAVAILABLE', null);
// STEP 4: Classify intake.mindText with safety-classifier.classifySafety(intake.mindText, deps.safety) ('' classifies 'normal'). The assessment carries rule ids only.
	const assessment: SafetyAssessment = classifySafety(intake.mindText, deps.safety);
// STEP 5: Build the roster with roster-builder.buildRoster(deps.catalog, deps.flow, seed, deps.seedHash). ROSTER_INVALID is returned unchanged; it means bad content data, not bad input.
	const roster = buildRoster(deps.catalog, deps.flow, seed.value, deps.seedHash);
	if (!roster.ok) return fail(roster.error.code, null);
// STEP 6: Build the plan with plan-builder.buildPlan(roster, seed, intake.listeningOnly, deps.flow, actionCounts, deps.seedHash), where actionCounts maps every seated slug to its profile's actionLines.length (deps.catalog.core or roster.visitorProfiles). PLAN_INVALID is returned unchanged. The plan is written here once and never again.
	const profiles = [...deps.catalog.core, ...roster.value.visitorProfiles];
	// Object.fromEntries widens the keys to string; every key is a seated CharacterSlug.
	const actionCounts = Object.fromEntries(
		roster.value.seats.map((seat) => [seat.slug, profiles.find((profile) => profile.slug === seat.slug)?.actionLines.length ?? 0])
	) as ActionCounts;
	const plan = buildPlan(roster.value, seed.value, intake.listeningOnly, deps.flow, actionCounts, deps.seedHash);
	if (!plan.ok) return fail(plan.error.code, null);
// STEP 7: Assemble the record with meeting-factory.createMeetingRecord({ meetingId, ownerId: viewerId, seed, now, intake, roster, plan, intakeSafetyLevel: assessment.level }); its STATE_INVALID error is returned unchanged. state.version is 0 in every case; when the level is 'crisis' the factory applies crisis-transition.enterCrisis({ source: 'intake' }) inside itself (D4), so the record is already in crisis at version 0. 'heavy' at intake changes nothing in v1 except keeping mindText out of prompts.
	const created = createMeetingRecord({
		meetingId: meetingId.value, ownerId: viewerId, seed: seed.value, now, intake, roster: roster.value, plan: plan.value, intakeSafetyLevel: assessment.level
	});
	if (!created.ok) return fail(created.error.code, null);
// STEP 8: Resolve the first beat with beat-resolver.resolveBeat(record, null, deps.flow, deps.pauses) (crisis_support for an intake crisis) and set record.state.activeBeat = beat and record.state.cursor = beat.cursor, so the first page load already has a persisted beat. createMeeting stores no skip rows, so a non-empty skippedConditionCursors here is PLAN_INVALID (a plan never opens on a conditional).
	const resolved = resolveBeat(created.value, null, deps.flow, deps.pauses);
	if (!resolved.ok) return fail(resolved.error.code, null);
	const first = resolved.value.beat;
	if (resolved.value.skippedConditionCursors.length !== 0) return fail('PLAN_INVALID', null);
	const record: MeetingRecord = { ...created.value, state: { ...created.value.state, activeBeat: first, cursor: first.cursor, phase: first.phase } };
// STEP 9: Persist with deps.meetings.createMeeting(record). DUPLICATE_ENTRY (id collision) -> SERVICE_UNAVAILABLE; STORAGE_TIMEOUT | STORAGE_UNAVAILABLE -> BEAT_RETRYABLE with the storage Failure's retryAfterMs; CORRUPT_RECORD and any other code -> SERVICE_UNAVAILABLE.
	const stored = await deps.meetings.createMeeting(record);
	if (!stored.ok) {
		const { code, retryAfterMs } = stored.error;
		return code === 'STORAGE_TIMEOUT' || code === 'STORAGE_UNAVAILABLE' ? fail('BEAT_RETRYABLE', retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
	}
// STEP 10: Record telemetry 'meeting_started' { listeningOnly, crisisAtIntake, visitorCount }, and when the level is 'crisis' also 'crisis_entered' { source: 'intake', ruleCount, ruleIds joined with ',' }. Ignore TELEMETRY_DROPPED. Never log name, mood, clean time or mind text.
	const crisis = assessment.level === 'crisis';
	const events: TelemetryEvent[] = [{
		name: 'meeting_started', at: now, meetingId: record.id,
		fields: { listeningOnly: intake.listeningOnly, crisisAtIntake: crisis, visitorCount: record.roster.visitorProfiles.length }
	}];
	if (crisis) {
		const ruleIds = assessment.matchedRuleIds;
		events.push({ name: 'crisis_entered', at: now, meetingId: record.id, fields: { source: 'intake', ruleCount: ruleIds.length, ruleIds: ruleIds.join() } });
	}
	for (const event of events) await deps.telemetry.record(event);
// STEP 11: Return ok({ meetingId: record.id }). The meeting id is the only thing that travels in the URL.
	return { ok: true, value: { meetingId: record.id } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
