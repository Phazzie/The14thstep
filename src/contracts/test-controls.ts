// FILE: src/contracts/test-controls.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the extra handles the fakes expose so tests can force failures without reaching into fake internals.
// ALLOWED IMPORTS: ./errors.ts, ./ids.ts, ./prompt.ts, ./snapshot.ts, ./meeting.ts, ./memory.ts, ./boot.ts, ./seams/telemetry.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer. Production code (src/domain, src/application, src/infrastructure/real, src/presentation) never imports this file.
// INPUTS: none (type definitions only)
// OUTPUTS: FixtureScenarioName, MeetingScenarioName, FixtureAiControls, FakeStoreControls, FakeMemoryStoreControls, FakeClockControls, FakeBroadcastControls, FakeTelemetryControls, TestServices
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)

import type { AiErrorCode, StorageErrorCode, BroadcastErrorCode } from './errors';
import type { MeetingId, ViewerId } from './ids';
import type { MeetingRecord } from './meeting';
import type { MemoryNote } from './memory';
import type { PromptPurpose } from './prompt';
import type { RoomEvent } from './snapshot';
import type { TelemetryEvent } from './seams/telemetry';
import type { AppServices } from './boot';

/** Names of the fixture cases in src/infrastructure/fakes/fixtures/*.fixture.md. One happy, one edge, one failure per endpoint. */
export type FixtureScenarioName =
	| 'generate.happy' | 'generate.refusal' | 'generate.rate_limited'
	| 'score.happy' | 'score.out_of_range' | 'score.malformed'
	| 'extract.happy' | 'extract.empty' | 'extract.quotes_user';

/** Whole-meeting scenarios the offline tests and the dev harness drive through test-wiring. The ONLY list; tests and scenario-catalog use exactly these. */
export type MeetingScenarioName =
	| 'happy_path' | 'fresh_room' | 'introduction_gate' | 'topic_choice' | 'round_share_gate' | 'listening_only_auto_pass'
	| 'heavy_ack' | 'character_skipped' | 'beat_retryable' | 'slow_generation' | 'expansion_added'
	| 'crisis_intake' | 'crisis_from_share' | 'help_request' | 'crisis_choice' | 'stay_with_support'
	| 'reflection_with_summary' | 'reflection_with_fallback' | 'memory_quotes_user';

export interface FixtureAiControls {
	useScenario(purpose: PromptPurpose, scenario: FixtureScenarioName): void; // Applies to every later call for that purpose.
	failNext(purpose: PromptPurpose, code: AiErrorCode, retryAfterMs: number | null): void; // One call only, then back to the scenario.
	callCount(purpose: PromptPurpose): number; // Integer >= 0.
}

export interface FakeStoreControls {
	failNext(method: string, code: StorageErrorCode): void; // method = a MeetingStoreSeam or MemoryStoreSeam method name.
	corruptMeeting(meetingId: MeetingId): void; // The next load of this meeting returns CORRUPT_RECORD, as the row codec would.
	snapshot(meetingId: MeetingId): MeetingRecord | null; // Read-only copy of what the fake holds, for assertions.
}

export interface FakeMemoryStoreControls {
	failNext(method: string, code: StorageErrorCode): void; // method = a MemoryStoreSeam method name.
	snapshot(viewerId: ViewerId): readonly MemoryNote[]; // Read-only copy of that viewer's notes, for assertions.
}

export interface FakeClockControls {
	advanceBy(ms: number): void; // Milliseconds >= 0.
}

export interface FakeBroadcastControls {
	closeAfter(count: number): void; // Integer >= 0. publish returns CHANNEL_CLOSED after this many events.
	events(): readonly RoomEvent[];
	failures(): readonly BroadcastErrorCode[];
}

export interface FakeTelemetryControls {
	events(): readonly TelemetryEvent[];
}

/** What src/wiring/test-wiring.ts returns: the same AppServices plus the fake handles. */
export interface TestServices extends AppServices {
	controls: {
		ai: FixtureAiControls;
		meetings: FakeStoreControls;
		memory: FakeMemoryStoreControls;
		clock: FakeClockControls;
		broadcast: FakeBroadcastControls;
		telemetry: FakeTelemetryControls;
	};
}
