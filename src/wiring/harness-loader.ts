// FILE: src/wiring/harness-loader.ts
// LAYER: 5 - Composition root
// PURPOSE: Drive fresh fakes to one named meeting scenario for the dev harness.
// ALLOWED IMPORTS: src/contracts/* (HarnessLoader, MeetingScenarioName, FixtureScenarioName, RoomSnapshot, UserIntent), src/wiring/test-wiring.ts
// FORBIDDEN IMPORTS: src/presentation/*; src/infrastructure/real/*; src/wiring/app-wiring.ts
// INPUTS: scenario (untrusted string) per load call
// OUTPUTS: createHarnessLoader(): HarnessLoader, whose load(scenario) returns Promise<RoomSnapshot | null>
// STATUS: TRANSLATED

// SIGNATURE: createHarnessLoader(): HarnessLoader

import type { BuiltConfig, HarnessLoader } from '../contracts/boot';
import type { Beat, BeatKind } from '../contracts/beat';
import type { AiErrorCode, WorkflowErrorCode } from '../contracts/errors';
import type { MeetingId } from '../contracts/ids';
import type { UserIntent } from '../contracts/intents';
import type { CleanTimeChoice, MoodChoice } from '../contracts/intake';
import type { MeetingRecord } from '../contracts/meeting';
import type { PromptPurpose } from '../contracts/prompt';
import type { RoomSnapshot } from '../contracts/snapshot';
import type { FixtureScenarioName, MeetingScenarioName, TestServices } from '../contracts/test-controls';
import { buildTestConfig, createTestServices, TEST_SHARE_TEXT, TEST_VIEWER_ID } from './test-wiring';

/** Where a scenario stops: before a beat ('start' = right after startMeeting), after one intent, or at an expected failure. */
type Stop = { at: BeatKind | 'start' | 'share_gate' | 'heavy_ack' } | { after: 'expand_share' } | { failure: WorkflowErrorCode };

interface ScenarioRow {
	fixtures?: Partial<Record<PromptPurpose, FixtureScenarioName>>;
	failNext?: { purpose: PromptPurpose; code: AiErrorCode };
	listeningOnly?: boolean;
	cleanTime?: CleanTimeChoice;
	mind?: 'heavy' | 'crisis'; // Intake mind text: the first configured phrase of that kind. Absent = none.
	share?: 'heavy' | 'crisis' | 'pass'; // How share gates are answered. Absent = TEST_SHARE_TEXT.
	helpAt?: BeatKind; // Send ask_for_help once, when this beat kind is active.
	crisisChoice?: 'resume_meeting' | 'stay_with_support';
	expand?: true; // Send expand_share once, on the first expandable entry.
	stop: Stop;
}

const SAMPLE_NAME = 'Sam';
const SAMPLE_CLEAN_TIME: CleanTimeChoice = 'under_year';
const SAMPLE_MOOD: MoodChoice = 'numb';
const MAX_INTENTS = 400; // A whole meeting takes well under this; a broken plan stops here instead of looping.

// STEP 1: Hold the complete list of MeetingScenarioName values in one array checked against the union at compile time (every member present, no extra). load() returns null for any scenario not in it.
// The Record type makes the compiler check the list against MeetingScenarioName: every member present, no extra.
// STEP 2: For each scenario name, hold one plan row: the FixtureScenarioName per PromptPurpose to use (e.g. character_skipped -> score.out_of_range; reflection_with_fallback -> generate.refusal for close_summary), listeningOnly, which intake mind text to use (none, the first SafetyConfig.heavyRules phrase, or the first crisisRules phrase, read from the built config so no crisis text is written here), and the stop point (the first active beat of a given kind, or a given intent sent last).
const ROWS: Readonly<Record<MeetingScenarioName, ScenarioRow>> = {
	happy_path: { stop: { at: 'finished' } },
	fresh_room: { stop: { at: 'start' } },
	introduction_gate: { stop: { at: 'user_gate' } },
	topic_choice: { stop: { at: 'topic_choice' } },
	round_share_gate: { stop: { at: 'share_gate' } },
	listening_only_auto_pass: { listeningOnly: true, stop: { at: 'share_gate' } },
	heavy_ack: { share: 'heavy', stop: { at: 'heavy_ack' } },
	character_skipped: { fixtures: { quality_score: 'score.out_of_range' }, stop: { at: 'topic_choice' } },
	beat_retryable: { failNext: { purpose: 'character_share', code: 'AI_TIMEOUT' }, stop: { failure: 'BEAT_RETRYABLE' } },
	// The fakes answer at once, so no lease is ever held while the loader looks: this stops on the pending share beat.
	slow_generation: { stop: { at: 'character_share' } },
	expansion_added: { expand: true, stop: { after: 'expand_share' } },
	crisis_intake: { mind: 'crisis', stop: { at: 'crisis_support' } },
	crisis_from_share: { share: 'crisis', stop: { at: 'crisis_support' } },
	help_request: { helpAt: 'topic_choice', stop: { at: 'crisis_support' } },
	crisis_choice: { helpAt: 'topic_choice', stop: { at: 'crisis_choice' } },
	stay_with_support: { helpAt: 'topic_choice', crisisChoice: 'stay_with_support', stop: { at: 'finished' } },
	reflection_with_summary: { stop: { at: 'finished' } },
	reflection_with_fallback: { fixtures: { close_summary: 'generate.refusal' }, stop: { at: 'finished' } },
	memory_quotes_user: { fixtures: { memory_extraction: 'extract.quotes_user' }, stop: { at: 'finished' } }
};
const SCENARIO_NAMES: readonly string[] = Object.keys(ROWS);

export function createHarnessLoader(): HarnessLoader {
	return {
		load: async (scenario: string): Promise<RoomSnapshot | null> => {
			if (!SCENARIO_NAMES.includes(scenario)) return null;
			return runScenario(ROWS[scenario as MeetingScenarioName]);
		}
	};
}

async function runScenario(row: ScenarioRow): Promise<RoomSnapshot | null> {
// STEP 3: Build fresh services with test-wiring for each load call, so no state is shared between harness views.
	const config = buildTestConfig();
	const built = createTestServices();
	if (!built.ok) return null;
	const services = built.value;
// STEP 4: Apply the row's fixture choices through controls.ai.useScenario(purpose, name), and any one-off failure (beat_retryable -> failNext generate AI_TIMEOUT) through controls.ai.failNext.
	for (const [purpose, name] of Object.entries(row.fixtures ?? {})) services.controls.ai.useScenario(purpose as PromptPurpose, name);
	if (row.failNext !== undefined) services.controls.ai.failNext(row.failNext.purpose, row.failNext.code, config.xai.defaultRetryAfterMs);
// STEP 5: startMeeting with a fixed sample intake (displayName 'Sam', the row's clean time, mood and mind text, listeningOnly from the row) for the fake viewer.
	const mindText = row.mind === undefined ? '' : (firstPhrase(config, row.mind) ?? '');
	const form = { displayName: SAMPLE_NAME, cleanTime: row.cleanTime ?? SAMPLE_CLEAN_TIME, mood: SAMPLE_MOOD, mindText, listeningOnly: row.listeningOnly === true ? 'on' : undefined };
	const started = await services.actions.startMeeting(TEST_VIEWER_ID, form);
	if (!started.ok || !('meetingId' in started.value)) return null;
	const meetingId = started.value.meetingId;
// STEP 6: Send intents through actions.handleIntent with a fresh makeBroadcast() stream each time: advance with the active beat id until the stop point, answering gates the way the row says (introduce, share a fixed neutral line, pass, choose the first topic option, ask_for_help, resume_meeting or stay_with_support). Stop after a fixed maximum number of intents so a broken plan can never loop forever.
	const done = await drive(services, config, row, meetingId);
	if (!done) return null;
// STEP 7: Return loadRoom(viewerId, meetingId).value, or null when any call fails (the harness page then shows nothing for that scenario).
	const room = await services.actions.loadRoom(TEST_VIEWER_ID, meetingId);
	return room.ok ? room.value : null;
}

/** Sends intents until the row's stop point. false = an unexpected failure, or the stop was never reached. */
async function drive(services: TestServices, config: BuiltConfig, row: ScenarioRow, meetingId: MeetingId): Promise<boolean> {
	const sent = new Set<UserIntent['type']>();
	for (let count = 0; count < MAX_INTENTS; count += 1) {
		const record = services.controls.meetings.snapshot(meetingId);
		if (record === null) return false;
		if ('at' in row.stop && (row.stop.at === 'start' || reached(row.stop.at, record))) return true;
		const intent = await nextIntent(services, config, row, record, sent);
		if (intent === null) return false;
		const result = await services.actions.handleIntent(TEST_VIEWER_ID, meetingId, intent, services.makeBroadcast().broadcast);
		sent.add(intent.type);
		if (!result.ok) return 'failure' in row.stop && row.stop.failure === result.error.code;
		if ('after' in row.stop && row.stop.after === intent.type) return true;
	}
	return false;
}

function reached(at: BeatKind | 'share_gate' | 'heavy_ack', record: MeetingRecord): boolean {
	const beat = record.state.activeBeat;
	if (at === 'finished') return record.state.status === 'finished';
	if (beat === null) return false;
	if (at === 'share_gate') return beat.kind === 'user_gate' && beat.gate === 'share';
	if (at === 'heavy_ack') return beat.kind === 'character_share' && beat.interaction === 'heavy_ack';
	return beat.kind === at;
}

/** The intent the row's person sends at the active beat; null when the meeting cannot go on (finished before the stop). */
async function nextIntent(services: TestServices, config: BuiltConfig, row: ScenarioRow, record: MeetingRecord, sent: ReadonlySet<string>): Promise<UserIntent | null> {
	const beat: Beat | null = record.state.activeBeat;
	if (record.state.status === 'finished') return null;
	if (row.helpAt !== undefined && !sent.has('ask_for_help') && beat?.kind === row.helpAt) return { type: 'ask_for_help' };
	if (row.expand === true && !sent.has('expand_share')) {
		const room = await services.actions.loadRoom(TEST_VIEWER_ID, record.id);
		const entry = room.ok ? room.value.entries.find((view) => view.canExpand) : undefined;
		if (entry !== undefined) return { type: 'expand_share', entryId: entry.id };
	}
	if (beat === null) return { type: 'advance', expectedBeatId: null };
	if (beat.kind === 'user_gate' && beat.gate === 'introduction') return { type: 'introduce', expectedBeatId: beat.id };
	if (beat.kind === 'user_gate' && !beat.autoPass) return shareIntent(config, row, beat.id);
	if (beat.kind === 'topic_choice') return { type: 'choose_topic', expectedBeatId: beat.id, topic: config.core.roomCopy.topicOptions[0] };
	if (beat.kind === 'crisis_choice') return { type: row.crisisChoice ?? 'resume_meeting', expectedBeatId: beat.id };
	return { type: 'advance', expectedBeatId: beat.id };
}

function shareIntent(config: BuiltConfig, row: ScenarioRow, beatId: string): UserIntent {
	if (row.share === 'pass') return { type: 'pass', expectedBeatId: beatId };
	const text = row.share === undefined ? TEST_SHARE_TEXT : (firstPhrase(config, row.share) ?? TEST_SHARE_TEXT);
	return { type: 'share', expectedBeatId: beatId, text };
}

/** The first configured phrase of a kind, read from the config, so no crisis or heavy text is written in this file. */
function firstPhrase(config: BuiltConfig, kind: 'heavy' | 'crisis'): string | null {
	const rules = kind === 'crisis' ? config.core.safety.crisisRules : config.core.safety.heavyRules;
	return rules[0]?.phrase ?? null;
}
