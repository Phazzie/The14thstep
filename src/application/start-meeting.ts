// FILE: src/application/start-meeting.ts
// LAYER: 2 - Application
// PURPOSE: Create a meeting from a validated setup form.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/intake.ts, ../contracts/meeting.ts, ../contracts/safety.ts, ../contracts/ids.ts, ../contracts/result.ts, ../contracts/errors.ts, ../contracts/seams/telemetry.ts, ../contracts/seams/request-limits.ts (AUDIT R7-1), ../domain/intake-validator.ts, ../domain/safety-classifier.ts (no longer used directly; AUDIT X1), ../domain/safety-scan.ts (AUDIT X1: classify before validating), ../domain/roster-builder.ts, ../domain/plan-builder.ts, ../domain/meeting-factory.ts, ../domain/beat-resolver.ts, ../domain/introduction-composer.ts (AUDIT R12-2: the name is read inside its introduction line), ../domain/transcript-context.ts and ../domain/character-share-prompt.ts (AUDIT R13-2, R13-5: the name is read in the lines prompts hold)
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'memory' | 'random' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'limits' | 'intakeOptions' | 'roomCopy' | 'seedHash' | 'requestLimits'> ('memory' added 2026-12-11, AUDIT X4: the owner's forget generation; 'requestLimits' added 2026-12-12, AUDIT R7-1); viewerId: ViewerId; form: RawIntakeForm; requester: RequesterAddress (AUDIT R7-1)
// OUTPUTS: Promise<Result<StartMeetingValue, WorkflowErrorCode>>; ok({ issues, crisisSupport }) for form errors (no meeting created; crisisSupport added 2026-12-11, AUDIT X1); ok({ limitedForMs }) when the request limits refuse a valid, non-crisis start (added 2026-12-12, AUDIT R7-3); errors: ROSTER_INVALID, PLAN_INVALID, STATE_INVALID, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Intake crisis (D4) is built by meeting-factory at version 0; this file never calls crisis-transition and never changes the version.

// SIGNATURE: startMeeting(deps, viewerId, form, requester) -> Promise<Result<StartMeetingValue, WorkflowErrorCode>>

import type { StartMeetingValue, WorkflowDeps } from '../contracts/workflows';
import type { RawIntakeForm, UserIntake } from '../contracts/intake';
import type { MeetingRecord } from '../contracts/meeting';
import type { SafetyAssessment } from '../contracts/safety';
import type { ViewerId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import type { TelemetryEvent } from '../contracts/seams/telemetry';
import type { RequesterAddress } from '../contracts/seams/request-limits';
import { collapseName, trimMindText, validateIntake } from '../domain/intake-validator';
import { classifyAnyLength, directionReading, louder } from '../domain/safety-scan';
import { buildRoster } from '../domain/roster-builder';
import { buildPlan } from '../domain/plan-builder';
import { createMeetingRecord } from '../domain/meeting-factory';
import { resolveBeat } from '../domain/beat-resolver';
import { composeIntroduction } from '../domain/introduction-composer';
import { formatLine } from '../domain/transcript-context';
import { userContextLines, userContextText } from '../domain/character-share-prompt';

export type StartDeps = Pick<
	WorkflowDeps,
	'meetings' | 'memory' | 'random' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'safety' | 'limits' | 'intakeOptions' | 'roomCopy' | 'seedHash' | 'requestLimits'
>;
type ActionCounts = Readonly<Record<MeetingRecord['roster']['seats'][number]['slug'], number>>;

export async function startMeeting(deps: StartDeps, viewerId: ViewerId, form: RawIntakeForm, requester: RequesterAddress): Promise<Result<StartMeetingValue, WorkflowErrorCode>> {
// STEP 1: Read time once: now = deps.clock.now(). CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE. Every timestamp below, telemetry included, uses this one value.
	const clock = deps.clock.now();
	if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
// STEP 2: Validate the form with intake-validator.validateIntake(form, deps.limits, deps.intakeOptions, deps.roomCopy). On { issues } record telemetry 'intake_rejected' { issueCount, issueCodes joined with ',' } (never field values) and return ok({ issues }): no id drawn, nothing stored.
//         (Changed 2026-12-11, AUDIT X1) Safety comes first: STEP 4's classification now runs here, before validation, on the trimmed raw
//         mindText ('' when it is not a string) through safety-scan.classifyAnyLength (bounded work at any length). Then:
//           - every answer valid -> go on as before (the assessment is exactly classifySafety of the stored mindText);
//           - 'crisis' and every issue is on mindText (too long, invalid characters) -> validate again without the mindText, so the meeting
//             starts in crisis support exactly as a crisis intake does (meeting-factory at version 0) with mindText '' (the refused text is never stored);
//           - otherwise -> 'intake_rejected' as before, plus 'crisis_entered' { source: 'intake', ruleCount, ruleIds } with meetingId null when the
//             level is 'crisis', and return ok({ issues, crisisSupport: level is 'crisis' }) so the setup page shows the crisis resources.
//         (Changed 2026-12-11, AUDIT Y7) The trimmed raw displayName is classified the same way, and the louder of the two assessments is
//         used (crisis over heavy over normal), so a crisis line typed as a name is heard too.
//         (Changed 2026-12-11, AUDIT Z1) A name that classifies heavy or crisis is never used: it is replaced by deps.roomCopy.withheldName
//         before validation, so those words never reach the transcript, scripted lines or prompts (BLUEPRINT: non-normal intake text never
//         enters a prompt), and a refused crisis name (too long, braces) still starts the meeting in crisis support like a refused mindText.
//         (Changed 2026-12-11, AUDIT V3) Only the first safetyScanWindowChars characters of the name are classified: a name is refused far
//         below that, so a huge name costs one window of work, not ten.
//         (Changed 2026-12-11, AUDIT V1) When the level is crisis and every issue is on the name or mindText, the refused fields are dropped
//         (name -> withheldName, mindText -> '') so the meeting starts in crisis support; a person in crisis is never sent back to fix a name.
//         (Changed 2026-12-12, AUDIT R11-1) The name is collapsed exactly as intake-validator stores it before the window is cut, so spaces
//         can never push crisis words past the classified part while the stored name stays short enough to accept.
//         (Changed 2026-12-12, AUDIT R12-2, R12-3) The name is also read where it will stand: inside the introduction line ("I'm not safe")
//         and directly above the mind text in a prompt ("So tired of" / "living"). The second counts against the name only when it is
//         louder than the mind text alone, so a person whose mind text alone is crisis keeps their name.
//         (Changed 2026-12-12, AUDIT R13-2, R13-5) Both are read as prompts hold them: the introduction as its transcript line without the
//         room's clean-time phrase, and the name inside the real user-context lines, counted only when it makes those lines louder.
	const typedName = typeof form.displayName === 'string' ? collapseName(form.displayName).slice(0, deps.limits.safetyScanWindowChars) : String();
	//         (Changed 2026-12-12, AUDIT R16-1) Name and mind text are classified exactly as they will be stored (direction characters
	//         removed by collapseName and trimMindText); each as typed is also read in display order when it held direction characters.
	const mind = typeof form.mindText === 'string' ? trimMindText(form.mindText) : String();
	const mindAssessment = louder(classifyAnyLength(mind, deps.safety, deps.limits), directionReading(form.mindText, deps.safety, deps.limits));
	const nameAssessment = louder(assessName(deps, form, typedName, mind, mindAssessment), directionReading(form.displayName, deps.safety, deps.limits));
	const assessment: SafetyAssessment = louder(mindAssessment, nameAssessment);
	const crisis = assessment.level === 'crisis';
	const named: RawIntakeForm = nameAssessment.level === 'normal' ? form : { ...form, displayName: deps.roomCopy.withheldName };
	let validated = validateIntake(named, deps.limits, deps.intakeOptions, deps.roomCopy);
//         (Changed 2026-12-12, AUDIT R9-2) Every refused field is replaced, the clean time and mood choices too (blank or invalid ->
//         deps.intakeOptions.crisisFallback), so crisis words always start the meeting in crisis support, whatever else the form missed.
	if (!validated.ok && crisis) {
		const refused = new Set(validated.issues.map((issue) => issue.field));
		const fallback = deps.intakeOptions.crisisFallback;
		const kept: RawIntakeForm = {
			...named,
			...(refused.has('displayName') ? { displayName: deps.roomCopy.withheldName } : {}),
			...(refused.has('mindText') ? { mindText: undefined } : {}),
			...(refused.has('cleanTime') ? { cleanTime: fallback.cleanTime } : {}),
			...(refused.has('mood') ? { mood: fallback.mood } : {})
		};
		validated = validateIntake(kept, deps.limits, deps.intakeOptions, deps.roomCopy);
	}
	if (!validated.ok) {
		const issueCodes = validated.issues.map((issue) => issue.code).join();
		await deps.telemetry.record({ name: 'intake_rejected', at: now, meetingId: null, fields: { issueCount: validated.issues.length, issueCodes } });
		if (crisis) await deps.telemetry.record(crisisEntered(now, null, assessment));
		return { ok: true, value: { issues: validated.issues, crisisSupport: crisis } };
	}
	const intake = validated.intake;
//         (Added 2026-12-12, AUDIT R7-1 and R7-3) Request limit, only now: a refused form never counts, and a crisis intake is never limited
//         (a person in crisis always reaches support). Otherwise ask deps.requestLimits.allowMeetingStart(viewerId, requester): refused ->
//         ok({ limitedForMs: retryAfterMs }) with no id drawn and nothing stored; LIMITER_UNAVAILABLE -> go on (fail open).
	if (!crisis) {
		const decision = deps.requestLimits.allowMeetingStart(viewerId, requester);
		if (decision.ok && !decision.value.allowed) return { ok: true, value: { limitedForMs: decision.value.retryAfterMs } };
	}
// STEP 3: Draw the meeting id with deps.random.newId() and the seed with deps.random.newSeed(), both before any domain work. ENTROPY_UNAVAILABLE -> SERVICE_UNAVAILABLE. newSeed is called exactly once per meeting, here and nowhere else.
	const meetingId = deps.random.newId();
	const seed = deps.random.newSeed();
	if (!meetingId.ok || !seed.ok) return fail('SERVICE_UNAVAILABLE', null);
// STEP 4: Classify intake.mindText with safety-classifier.classifySafety(intake.mindText, deps.safety) ('' classifies 'normal'). The assessment carries rule ids only.
//         (Changed 2026-12-11, AUDIT X1) Done in STEP 2, before validation, so a refused mindText is classified too.
//         (Changed 2026-12-11, AUDIT X4) Also read the owner's forget generation with deps.memory.forgetGeneration(viewerId); any storage error
//         gives -1 (unknown: this meeting will store no notes) and never blocks the meeting, which may be someone in crisis.
	const generation = await deps.memory.forgetGeneration(viewerId);
	const forgetGeneration = generation.ok ? generation.value : -1;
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
		meetingId: meetingId.value, ownerId: viewerId, seed: seed.value, now, intake, roster: roster.value, plan: plan.value, intakeSafetyLevel: assessment.level,
		forgetGeneration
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
	const events: TelemetryEvent[] = [{
		name: 'meeting_started', at: now, meetingId: record.id,
		fields: { listeningOnly: intake.listeningOnly, crisisAtIntake: crisis, visitorCount: record.roster.visitorProfiles.length }
	}];
	if (crisis) events.push(crisisEntered(now, record.id, assessment));
	for (const event of events) await deps.telemetry.record(event);
// STEP 11: Return ok({ meetingId: record.id }). The meeting id is the only thing that travels in the URL.
	return { ok: true, value: { meetingId: record.id } };
}

/** STEP 10's 'crisis_entered' { source: 'intake', ruleCount, ruleIds joined with ',' }; meetingId null when no meeting could start (STEP 2). */
/** The louder of two assessments: crisis over heavy over normal; the first wins a tie. */
/** AUDIT R12-2, R12-3: the name alone, the name inside the introduction line, and the name beside the mind text. */
function assessName(deps: StartDeps, form: RawIntakeForm, name: string, mind: string, mindAssessment: SafetyAssessment): SafetyAssessment {
	const classify = (text: string) => classifyAnyLength(text, deps.safety, deps.limits);
	const options = deps.intakeOptions;
	// (Changed 2026-12-12, AUDIT R13-2) The introduction is read without its clean-time phrase, as its transcript line ("Sam: I'm Sam.
	// ..."): the fixed phrase is the room's words, so "I'm Cliff ... not clean right now" is never counted against the name.
	const introduced: UserIntake = { schemaVersion: 1, displayName: name, cleanTime: options.crisisFallback.cleanTime, mood: options.unsaidMood, mindText: String(), listeningOnly: false };
	const alone = louder(classify(name), classify(formatLine(name, composeIntroduction(introduced, deps.roomCopy))));
	// (Changed 2026-12-12, AUDIT R13-5) The name is read beside the mind text only when a prompt's user-context lines really put them
	// next to each other (clean time and mood both unsaid); the room's own phrases are never read with the name. It counts against the
	// name only when louder than the mind text alone.
	const option = options.cleanTimeOptions.find((entry) => entry.value === form.cleanTime);
	const mood = options.moodOptions.find((entry) => entry.value === form.mood);
	const spoken: UserIntake = { ...introduced, cleanTime: option === undefined ? options.crisisFallback.cleanTime : option.value, mood: mood === undefined ? options.unsaidMood : mood.value, mindText: mind };
	const shown = userContextLines(spoken, mindAssessment.level, deps.roomCopy, options).filter((line) => line.trim().length > 0);
	const adjacent = mind.length > 0 && shown[0] === name && shown[1] === mind;
	const beside = adjacent ? classify(userContextText([name, mind])) : alone;
	const raises = adjacent && beside.level !== mindAssessment.level && louder(beside, mindAssessment) === beside;
	return raises ? louder(alone, beside) : alone;
}

function crisisEntered(at: TelemetryEvent['at'], meetingId: TelemetryEvent['meetingId'], assessment: SafetyAssessment): TelemetryEvent {
	const ruleIds = assessment.matchedRuleIds;
	return { name: 'crisis_entered', at, meetingId, fields: { source: 'intake', ruleCount: ruleIds.length, ruleIds: ruleIds.join() } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
