// FILE: src/application/enter-crisis.ts
// LAYER: 2 - Application
// PURPOSE: Move the meeting into crisis support when the person asks for help.
// ALLOWED IMPORTS: ../contracts/workflows.ts, ../contracts/meeting.ts, ../contracts/safety.ts, ../contracts/result.ts, ../contracts/errors.ts, ../domain/crisis-transition.ts, ../domain/beat-resolver.ts, ./commit-then-broadcast.ts
// FORBIDDEN IMPORTS: src/infrastructure/*, src/presentation/*, src/wiring/*, every npm or node package, Date, Math.random, crypto, setTimeout, process.env
// INPUTS: deps: Pick<WorkflowDeps, 'meetings' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>; record: MeetingRecord; trigger: CrisisTrigger ({ source: 'help_request' }); broadcast: BroadcastSeam; report: CrisisReport | null (optional; what the crisis_entered telemetry names when a classified share, not a press, started this; added 2026-12-11, AUDIT X7)
// OUTPUTS: Promise<Result<IntentValue, WorkflowErrorCode>>; errors: MEETING_FINISHED, STATE_CHANGED, BEAT_RETRYABLE, SERVICE_UNAVAILABLE
// STATUS: TRANSLATED
// NOTE: Share-triggered crisis is applied inside submit-user-share.ts and intake crisis inside meeting-factory (via start-meeting.ts), through the same crisis-transition.enterCrisis rule; this file serves the help request.

// SIGNATURE: enterCrisis(deps, record, trigger, broadcast, report = null) -> Promise<Result<IntentValue, WorkflowErrorCode>>

import type { IntentValue, WorkflowDeps } from '../contracts/workflows';
import type { MeetingRecord } from '../contracts/meeting';
import type { CrisisTrigger } from '../contracts/safety';
import type { Result } from '../contracts/result';
import type { WorkflowErrorCode } from '../contracts/errors';
import { enterCrisis as enterCrisisState } from '../domain/crisis-transition';
import { resolveBeat } from '../domain/beat-resolver';
import { commitThenBroadcast } from './commit-then-broadcast';

export type EnterCrisisDeps = Pick<WorkflowDeps, 'meetings' | 'clock' | 'telemetry' | 'catalog' | 'flow' | 'pauses' | 'roomCopy' | 'crisis' | 'lease'>;
type BroadcastSeam = typeof commitThenBroadcast extends (deps: never, input: never, record: never, broadcast: infer Seam) => unknown ? Seam : never;
/** Telemetry for a crisis a classified share started (its text never stored): the source that classified it and the matched rule ids. AUDIT X7. */
export interface CrisisReport { source: string; ruleIds: readonly string[] }

export async function enterCrisis(
	deps: EnterCrisisDeps,
	record: MeetingRecord,
	trigger: CrisisTrigger,
	broadcast: BroadcastSeam,
	report: CrisisReport | null = null
): Promise<Result<IntentValue, WorkflowErrorCode>> {
// STEP 1: Status 'finished' never reaches here (intent-guard returns MEETING_FINISHED). ask_for_help carries no key and is otherwise always allowed.
	// intent-guard already refused a finished meeting with MEETING_FINISHED; enterCrisisState re-checks it.
// STEP 2: Idempotent without a key: if state.crisis.active is already true, return ok({ version: state.version, replayed: true }) with no commit. A double click enters crisis once; a second press never stacks support or moves resumeCursor. After a resume crisis.active is false again, so a later press enters crisis anew (supportCount keeps counting, so its beat ids are new).
	if (record.state.crisis.active) return ok(record.state.version, true);
// STEP 3: Read now = deps.clock.now() (CLOCK_UNAVAILABLE -> SERVICE_UNAVAILABLE).
	const clock = deps.clock.now();
	if (!clock.ok) return fail('SERVICE_UNAVAILABLE', null);
	const now = clock.value;
	let current = record;
	let version = record.state.version;
	for (let attempt = 0; ; attempt += 1) {
		const state = current.state;
// STEP 4: Compute nextState with crisis-transition.enterCrisis(state, trigger, now). Every crisis field takes exactly the meaning in contracts/safety.ts (for a help request resumeCursor is the interrupted active beat's cursor); this file sets none of them itself, and the version is left unchanged.
		const entered = enterCrisisState(state, trigger, now);
		if (!entered.ok) return fail(entered.error.code, null);
		let nextState = entered.value;
// STEP 5: In-flight claims: this request holds no claim, so it has none to release. A character_share or close_meeting claim held by another request stays with that request: its commit then fails VERSION_CONFLICT, its reload sees a different active beat, and it returns STALE_BEAT after releasing its own claim (advance-room STEP 11), so nothing generated during crisis appears and the interrupted beat can be claimed again after resume.
//         (Changed 2026-12-11, AUDIT W2) The beat id after resume is the same as before, so a reload alone cannot tell the old worker apart. Storage therefore releases every live lease in this commit (and in every commit while crisis is active): the old worker's retried commit fails CLAIM_LOST and it answers BEAT_IN_PROGRESS, never committing its pre-crisis text.
		// This request holds no claim; a claim held by another request is released by that request when its commit fails.
// STEP 6: Resolve the crisis_support beat with beat-resolver.resolveBeat({ ...record, state: nextState }, null, deps.flow, deps.pauses) and set nextState.activeBeat = beat and nextState.cursor = beat.cursor. Crisis beats skip no conditions; a non-empty skippedConditionCursors or a beat other than crisis_support is STATE_INVALID. No BeatOutcome is recorded because the interrupted beat did not finish.
		const resolved = resolveBeat({ ...current, state: nextState }, null, deps.flow, deps.pauses);
		if (!resolved.ok) return fail(resolved.error.code, null);
		const support = resolved.value.beat;
		if (support.kind !== 'crisis_support' || resolved.value.skippedConditionCursors.length !== 0) return fail('STATE_INVALID', null);
		nextState = { ...nextState, activeBeat: support, cursor: support.cursor, phase: support.phase };
// STEP 7: Commit with commitThenBroadcast({ expectedVersion: state.version, nextState, newEntries: [], skipOutcomes: [], completeClaim: null, recordOutcomeWithoutClaim: null }); it publishes crisis_changed and beat_changed.
		const committed = await commitThenBroadcast(deps, {
			meetingId: record.id, expectedVersion: state.version, nextState, newEntries: [], skipOutcomes: [], completeClaim: null, recordOutcomeWithoutClaim: null
		}, current, broadcast);
		if (committed.ok) {
			version = committed.value.state.version;
			break;
		}
// STEP 8: VERSION_CONFLICT: record telemetry 'version_conflict' { beatKind: 'crisis_support' }, reload with deps.meetings.loadMeeting and re-run from STEP 2 (a reloaded crisis.active true -> ok replayed), at most deps.lease.maxCommitRetries times, then STATE_CHANGED. Other commit errors return as commit-then-broadcast mapped them. The reload and the crisis.active check come before the retry limit, so a racing double press replays even when maxCommitRetries is 0. (Changed 2026-12-10, AUDIT Gate 3 A3)
		const { code, retryAfterMs } = committed.error;
		if (code !== 'VERSION_CONFLICT') return fail(code === 'CLAIM_LOST' || code === 'DUPLICATE_ENTRY' ? 'SERVICE_UNAVAILABLE' : code, retryAfterMs);
		await deps.telemetry.record({ name: 'version_conflict', at: now, meetingId: record.id, fields: { beatKind: support.kind } });
		const reloaded = await deps.meetings.loadMeeting(record.id);
		if (!reloaded.ok) {
			const transient = reloaded.error.code === 'STORAGE_TIMEOUT' || reloaded.error.code === 'STORAGE_UNAVAILABLE';
			if (reloaded.error.code === 'NOT_FOUND') return fail('MEETING_NOT_FOUND', null);
			return transient ? fail('BEAT_RETRYABLE', reloaded.error.retryAfterMs) : fail('SERVICE_UNAVAILABLE', null);
		}
		if (reloaded.value.state.crisis.active) return ok(reloaded.value.state.version, true);
		if (attempt >= deps.lease.maxCommitRetries) return fail('STATE_CHANGED', null);
		current = reloaded.value;
	}
// STEP 9: Telemetry 'crisis_entered' { source: 'help_request', ruleCount: 0, ruleIds: '' } with at = now. Return ok({ version: committed.state.version, replayed: false }).
//         (Changed 2026-12-11, AUDIT X7) With a report (a crisis share that lost its gate, or one refused as too long or invalid), the event names report.source ('user_share'), ruleCount = report.ruleIds.length and the ids joined with ',', while the stored trigger stays help_request (no stored share holds those words).
	const source = report === null ? trigger.source : report.source;
	const ruleIds = report === null ? [] : report.ruleIds;
	await deps.telemetry.record({ name: 'crisis_entered', at: now, meetingId: record.id, fields: { source, ruleCount: ruleIds.length, ruleIds: ruleIds.join() } });
	return ok(version, false);
}

function ok(version: number, replayed: boolean): Result<IntentValue, WorkflowErrorCode> {
	return { ok: true, value: { version, replayed } };
}

function fail(code: WorkflowErrorCode, retryAfterMs: number | null): Result<never, WorkflowErrorCode> {
	return { ok: false, error: { code, message: code, retryAfterMs } };
}
