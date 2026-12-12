// FILE: tests/offline/meeting-driver.ts
// LAYER: Tests - Offline
// PURPOSE: Drive a meeting through the fakes for the offline workflow tests.
// ALLOWED IMPORTS: src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), src/application/start-meeting.ts, src/application/handle-intent.ts, src/application/load-room.ts, src/infrastructure/fakes/*
// FORBIDDEN IMPORTS: vitest; src/infrastructure/real/*; process.env; network
// INPUTS: TestServices from createTestServices, or WorkflowDeps built here on fresh fakes with chosen fixture cases
// OUTPUTS: boot, start, send, stored, defaultIntent, drive, entries, roomOf, fakeDeps, scored, startDeps, sendDeps, storedDeps, roomDeps, driveDeps, shared constants
// STATUS: TRANSLATED

import type { Beat } from '../../src/contracts/beat';
import type { UserIntent } from '../../src/contracts/intents';
import type { MeetingRecord } from '../../src/contracts/meeting';
import type { RoomSnapshot } from '../../src/contracts/snapshot';
import type { BroadcastSeam } from '../../src/contracts/seams/broadcast';
import type { TestServices } from '../../src/contracts/test-controls';
import type { WorkflowDeps } from '../../src/contracts/workflows';
import type { MeetingId } from '../../src/contracts/ids';
import { buildTestConfig, createTestServices, TEST_SHARE_TEXT, TEST_VIEWER_ID, type ConfigOverrides, type TestOverrides } from '../../src/wiring/test-wiring';
import { startMeeting } from '../../src/application/start-meeting';
import { handleIntent } from '../../src/application/handle-intent';
import { loadRoom } from '../../src/application/load-room';
import { InMemoryMeetingStore } from '../../src/infrastructure/fakes/in-memory-meeting-store';
import { InMemoryMemoryStore } from '../../src/infrastructure/fakes/in-memory-memory-store';
import { FixtureAi, type FixtureAiOptions } from '../../src/infrastructure/fakes/fixture-ai';
import { FixedClock } from '../../src/infrastructure/fakes/fixed-clock';
import { SequenceRandom } from '../../src/infrastructure/fakes/sequence-random';
import { RecordingTelemetry } from '../../src/infrastructure/fakes/recording-telemetry';
import { OpenRequestLimits } from '../../src/infrastructure/fakes/open-request-limits'; // AUDIT R7-1

export const config = buildTestConfig();
export const STRANGER = '22222222-2222-4222-8222-222222222222';
export const MISSING_ID = '99999999-9999-4999-8999-999999999999';
export const FORM = { displayName: 'Sam', cleanTime: 'under_year', mood: 'numb', mindText: '', listeningOnly: undefined };
export const GENERATED = 'Ninety days in and I still check the lock on my car twice before I come inside. Some nights that is all I got.';
export const NOTE = { kind: 'theme' as const, aboutSlug: null, text: 'Driving routes and the places the room avoids' };
export const quiet: BroadcastSeam = { publish: async () => ({ ok: true, value: undefined }) };
export type Answer = (beat: Beat | null) => UserIntent | null;
export type FakeDeps = WorkflowDeps & { meetings: InMemoryMeetingStore; memory: InMemoryMemoryStore; ai: FixtureAi; telemetry: RecordingTelemetry; clock: FixedClock };

// STEP 1: boot(overrides) builds TestServices with createTestServices and throws with the BootErrorCode when wiring refuses the setup.
export function boot(overrides: TestOverrides = {}): TestServices {
	const built = createTestServices(overrides);
	if (!built.ok) throw new Error(`test setup rejected: ${built.error.code} ${built.error.message}`);
	return built.value;
}
// STEP 2: start(services, form) posts FORM merged with the given fields for TEST_VIEWER_ID and returns the new meeting id; form issues throw.
export async function start(s: TestServices, form: Record<string, unknown> = {}): Promise<MeetingId> {
	const started = await s.actions.startMeeting(TEST_VIEWER_ID, { ...FORM, ...form });
	if (!started.ok || !('meetingId' in started.value)) throw new Error('startMeeting did not create a meeting');
	return started.value.meetingId;
}
// STEP 3: send(...) runs one intent for TEST_VIEWER_ID on a fresh recording stream unless a broadcast is given; stored(...) reads the fake store's copy.
export const send = (s: TestServices, id: string, intent: UserIntent, broadcast: BroadcastSeam = s.makeBroadcast().broadcast) =>
	s.actions.handleIntent(TEST_VIEWER_ID, id, intent, broadcast);
export function stored(s: TestServices, id: string): MeetingRecord {
	const record = s.controls.meetings.snapshot(id);
	if (record === null) throw new Error('meeting missing from the fake store');
	return record;
}
// STEP 4: defaultIntent(beat) answers a beat the way a person at the happy path would: introduce, share TEST_SHARE_TEXT, pick the first topic, otherwise advance.
export function defaultIntent(beat: Beat | null): UserIntent {
	if (beat === null) return { type: 'advance', expectedBeatId: null };
	if (beat.kind === 'user_gate' && beat.gate === 'introduction') return { type: 'introduce', expectedBeatId: beat.id };
	if (beat.kind === 'user_gate' && !beat.autoPass) return { type: 'share', expectedBeatId: beat.id, text: TEST_SHARE_TEXT };
	if (beat.kind === 'topic_choice') return { type: 'choose_topic', expectedBeatId: beat.id, topic: config.core.roomCopy.topicOptions[0] };
	if (beat.kind === 'crisis_choice') return { type: 'resume_meeting', expectedBeatId: beat.id };
	return { type: 'advance', expectedBeatId: beat.id };
}
// STEP 5: drive(...) answers each active beat (answer() first, else defaultIntent) until stop(record) holds, at most 400 intents; any failed intent throws. Returns the beats served.
export async function drive(s: TestServices, id: string, stop: (r: MeetingRecord) => boolean, answer: Answer = () => null): Promise<Beat[]> {
	const served: Beat[] = [];
	for (let count = 0; count < 400; count += 1) {
		const record = stored(s, id);
		if (stop(record)) return served;
		const beat = record.state.activeBeat;
		if (beat !== null) served.push(beat);
		const result = await send(s, id, answer(beat) ?? defaultIntent(beat));
		if (!result.ok) throw new Error(`intent failed at ${beat?.id ?? 'null'}: ${result.error.code}`);
	}
	throw new Error('the meeting never reached the stop point');
}
export const finished = (r: MeetingRecord): boolean => r.state.status === 'finished';
export const isShareGate = (beat: Beat | null, key?: string): boolean =>
	beat?.kind === 'user_gate' && beat.gate === 'share' && (key === undefined || beat.promptKey === key);
// STEP 6: roomOf(...) loads the room snapshot for TEST_VIEWER_ID (a failure throws); entries(...) returns its entries.
export async function roomOf(s: TestServices, id: string): Promise<RoomSnapshot> {
	const room = await s.actions.loadRoom(TEST_VIEWER_ID, id);
	if (!room.ok) throw new Error(room.error.code);
	return room.value;
}
export const entries = async (s: TestServices, id: string) => (await roomOf(s, id)).entries;
export const scored = (authenticity: number, voiceConsistency = 9, therapySpeakDetected = false) =>
	({ ok: true as const, value: { authenticity, voiceConsistency, therapySpeakDetected } });
// STEP 7: fakeDeps(cases, extra) builds WorkflowDeps on fresh fakes: one happy generate, score and extract case unless the given cases replace them, for results test-wiring's fixtures never produce.
export function fakeDeps(cases: FixtureAiOptions['cases'], extra: ConfigOverrides = {}): FakeDeps {
	const core = buildTestConfig(extra).core;
	const retryAfterMs = config.postgres.defaultRetryAfterMs;
	return {
		...core,
		requestLimits: new OpenRequestLimits(), // AUDIT R7-1: the limit tests build their own counting deps.
		meetings: new InMemoryMeetingStore({ retryAfterMs }),
		memory: new InMemoryMemoryStore({ maxNotesPerViewer: core.limits.maxNotesPerViewer, retryAfterMs }),
		ai: new FixtureAi({ cases: { 'generate.happy': [{ ok: true, value: { text: GENERATED } }], 'score.happy': [scored(8, 8)], 'extract.happy': [{ ok: true, value: [NOTE] }], ...cases } }),
		clock: new FixedClock({ startAt: 1800000000000 }),
		random: new SequenceRandom(),
		telemetry: new RecordingTelemetry({ dropAll: false })
	};
}
// STEP 8: startDeps/sendDeps/roomDeps/driveDeps do what start/send/roomOf/drive do, straight on the application workflows with a quiet broadcast.
export async function startDeps(deps: FakeDeps, form: Record<string, unknown> = {}): Promise<MeetingId> {
	const started = await startMeeting(deps, TEST_VIEWER_ID, { ...FORM, ...form }, null);
	if (!started.ok || !('meetingId' in started.value)) throw new Error('startMeeting did not create a meeting');
	return started.value.meetingId;
}
export const sendDeps = (deps: FakeDeps, id: string, intent: UserIntent, broadcast: BroadcastSeam = quiet) => handleIntent(deps, TEST_VIEWER_ID, id, intent, broadcast, null);
export function storedDeps(deps: FakeDeps, id: string): MeetingRecord {
	const record = deps.meetings.snapshot(id);
	if (record === null) throw new Error('meeting missing from the fake store');
	return record;
}
export async function roomDeps(deps: FakeDeps, id: string): Promise<RoomSnapshot> {
	const room = await loadRoom(deps, TEST_VIEWER_ID, id);
	if (!room.ok) throw new Error(room.error.code);
	return room.value;
}
export async function driveDeps(deps: FakeDeps, id: string, stop: (r: MeetingRecord) => boolean, answer: Answer = () => null): Promise<MeetingRecord> {
	for (let count = 0; count < 400; count += 1) {
		const record = storedDeps(deps, id);
		if (stop(record)) return record;
		const result = await sendDeps(deps, id, answer(record.state.activeBeat) ?? defaultIntent(record.state.activeBeat));
		if (!result.ok) throw new Error(`intent failed at ${record.state.activeBeat?.id ?? 'null'}: ${result.error.code}`);
	}
	throw new Error('the meeting never reached the stop point');
}
