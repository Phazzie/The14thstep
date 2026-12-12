// FILE: src/contracts/workflows.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Declare the signatures of the bound workflow actions that wiring hands to the presentation layer.
// ALLOWED IMPORTS: ../contracts/* only
// FORBIDDEN IMPORTS: every package; src/application/* (presentation must not import application files directly)
// INPUTS: none (type definitions only)
// OUTPUTS: RoomActions, StartMeetingValue, IntentValue, ListMemoryValue, ForgetMemoryValue, WorkflowDeps
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// NOTE: Every action takes viewerId first. viewerId comes from IdentitySeam in the server hook, never from the request body.

import type { MeetingId, ViewerId } from './ids';
import type { IntakeIssue, RawIntakeForm } from './intake';
import type { UserIntent } from './intents';
import type { RoomSnapshot } from './snapshot';
import type { MemoryNoteView } from './memory';
import type { Result } from './result';
import type { WorkflowErrorCode } from './errors';
import type { BroadcastSeam } from './seams/broadcast';
import type { RequestLimits, RequesterAddress } from './seams/request-limits';
import type { MeetingStoreSeam } from './seams/meeting-store';
import type { MemoryStoreSeam } from './seams/memory-store';
import type { AiSeam } from './seams/ai';
import type { ClockSeam } from './seams/clock';
import type { RandomSeam } from './seams/random';
import type { TelemetrySeam } from './seams/telemetry';
import type {
	AiCallConfig, CharacterCatalog, CrisisScriptConfig, IntakeOptionsConfig, LeaseConfig, LimitsConfig, MeetingFlowConfig,
	PauseConfig, PromptCopyConfig, QualityGateConfig, RoomCopyConfig, SafetyConfig, SeedHashConfig, StyleConfig
} from './config';

export type StartMeetingValue =
	| { meetingId: MeetingId }
	| { issues: readonly IntakeIssue[]; crisisSupport: boolean } // issues = form errors to show; no meeting created.
	| { limitedForMs: number }; // (Added 2026-12-12, AUDIT R7-3) A valid, non-crisis form refused by the request limits; no meeting created. Wait this long.
// (Changed 2026-12-11, AUDIT X1) crisisSupport: the mindText classified 'crisis' (it is classified before validation) but other answers
// also need fixing, so no meeting could start; the setup page then shows the crisis resources expanded beside the issues. When only the
// mindText itself was refused (too long, invalid characters) and it classified 'crisis', no issues come back: the meeting starts in crisis
// support with mindText '' and the refused text is never stored.

/** What one intent request returns after its events were broadcast. The snapshot version lets the client resync. */
export interface IntentValue {
	version: number; // MeetingState.version after the intent. Integer >= 0.
	replayed: boolean; // true = a stored outcome was returned; nothing new ran (double click, lost response, second tab).
}

export interface ListMemoryValue {
	notes: readonly MemoryNoteView[]; // Newest first. [] when memory is off or empty.
}

export interface ForgetMemoryValue {
	deletedCount: number; // Integer >= 0.
}

/** Bound by src/wiring/app-wiring.ts. Presentation calls these and nothing else on the server side. */
export interface RoomActions {
	// (Changed 2026-12-12, AUDIT R7-1) requester = the client address for the request limits; omitted means unknown (null).
	startMeeting(viewerId: ViewerId, form: RawIntakeForm, requester?: RequesterAddress): Promise<Result<StartMeetingValue, WorkflowErrorCode>>;
	loadRoom(viewerId: ViewerId, meetingId: MeetingId): Promise<Result<RoomSnapshot, WorkflowErrorCode>>;
	/** broadcast is the per-request SSE stream built by wiring for this one HTTP request. */
	handleIntent(
		viewerId: ViewerId, meetingId: MeetingId, intent: UserIntent, broadcast: BroadcastSeam, requester?: RequesterAddress
	): Promise<Result<IntentValue, WorkflowErrorCode>>;
	listMemory(viewerId: ViewerId): Promise<Result<ListMemoryValue, WorkflowErrorCode>>;
	forgetMemory(viewerId: ViewerId): Promise<Result<ForgetMemoryValue, WorkflowErrorCode>>;
}

/**
 * Everything an application workflow may be handed. Flat on purpose: each workflow declares Pick<WorkflowDeps, ...> with
 * only the seams and slices named in its INPUTS header, so no workflow receives the whole app. Built once in app-wiring.
 * The per-request BroadcastSeam is NOT here; it is passed per call.
 */
export interface WorkflowDeps {
	meetings: MeetingStoreSeam;
	memory: MemoryStoreSeam;
	ai: AiSeam;
	clock: ClockSeam;
	random: RandomSeam;
	telemetry: TelemetrySeam;
	catalog: CharacterCatalog;
	flow: MeetingFlowConfig;
	pauses: PauseConfig;
	quality: QualityGateConfig;
	safety: SafetyConfig;
	style: StyleConfig;
	crisis: CrisisScriptConfig;
	roomCopy: RoomCopyConfig;
	promptCopy: PromptCopyConfig;
	limits: LimitsConfig;
	lease: LeaseConfig;
	aiCalls: AiCallConfig;
	intakeOptions: IntakeOptionsConfig;
	seedHash: SeedHashConfig;
	requestLimits: RequestLimits; // Added 2026-12-12, AUDIT R7-1: asked after the owner check (handle-intent) and after validation (start-meeting).
}
