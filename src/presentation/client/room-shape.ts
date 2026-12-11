// FILE: src/presentation/client/room-shape.ts
// LAYER: 4 - Presentation
// PURPOSE: Check untrusted values against the room view contract shapes at the browser border.
// ALLOWED IMPORTS: src/contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: unknown values parsed from an intent stream frame or a snapshot response
// OUTPUTS: isBeat, isEntry, isPanel, isChoice, isBeatChange, isSnapshot, isCode, isVersion, isMs (type guards; false for anything that does not fit)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P3, P15) so the intent client and the snapshot fetch validate the same shapes the same way.

import type { Beat, GatePromptKey, Interaction, MeetingPhase, RoomLineKey } from '../../contracts/beat';
import type { CoreCharacterSlug } from '../../contracts/character';
import type { WorkflowErrorCode } from '../../contracts/errors';
import type { EntryKind } from '../../contracts/transcript';
import type { ComposerMode, CrisisChoiceView, CrisisPanelView, EntryView, RoomSnapshot } from '../../contracts/snapshot';

type Obj = Record<string, unknown>;

// Each list holds every member of its contract union once; the Record type makes a missing or misspelled member a compile error.
const WORKFLOW_CODES: Readonly<Record<WorkflowErrorCode, true>> = {
	INTAKE_INVALID: true, ROSTER_INVALID: true, PLAN_INVALID: true, CURSOR_OUT_OF_RANGE: true, STATE_INVALID: true,
	STALE_BEAT: true, WRONG_BEAT_KIND: true, PASS_NOT_ALLOWED: true, TOPIC_INVALID: true, SHARE_TEXT_INVALID: true,
	EXPANSION_NOT_ALLOWED: true, MEETING_FINISHED: true, NOT_IN_CRISIS: true, MEETING_NOT_FOUND: true,
	BEAT_IN_PROGRESS: true, BEAT_RETRYABLE: true, STATE_CHANGED: true, SERVICE_UNAVAILABLE: true
};
const PHASES: Readonly<Record<MeetingPhase, true>> = {
	opening: true, introductions: true, topic: true, round_1: true, round_2: true, round_3: true, closing: true, finished: true
};
const INTERACTIONS: Readonly<Record<Interaction, true>> = {
	opening: true, reading: true, introduction: true, topic_ask: true, topic_ack: true, respond_to: true, crosstalk: true,
	question: true, hard_question: true, reflect_back: true, heavy_ack: true, closing: true, goodbye: true, farewell: true
};
const LINE_KEYS: Readonly<Record<RoomLineKey, true>> = {
	empty_chair: true, moment_of_silence: true, reading_setup: true, introductions_header: true, greet_character: true,
	room_settles: true, greet_user: true, newcomer_nod: true, keep_coming_back: true
};
const PROMPT_KEYS: Readonly<Record<GatePromptKey, true>> = { introduce: true, what_comes_up: true, how_does_this_land: true, anything_before_close: true };
const CORE_SLUGS: Readonly<Record<CoreCharacterSlug, true>> = { marcus: true, heather: true, meechie: true, gemini: true, gypsy: true, chrystal: true };
const ENTRY_KINDS: Readonly<Record<EntryKind, true>> = {
	character_share: true, user_share: true, room_line: true, action: true, crisis_script: true, expansion: true, closing_summary: true
};
const COMPOSER_MODES: Readonly<Record<ComposerMode, true>> = { waiting: true, introduce: true, share: true, topic: true, crisis_choice: true, reflection: true };
const SEAT_ROLES: ReadonlySet<unknown> = new Set(['chair', 'reader', 'member', 'visitor']);
const VISITOR_PREFIX = 'visitor-';

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isStrArray = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every(isStr);
const member = <K extends string>(list: Readonly<Record<K, true>>, v: unknown): v is K => isStr(v) && Object.hasOwn(list, v);
const isSlug = (v: unknown): boolean => member(CORE_SLUGS, v) || (isStr(v) && v.startsWith(VISITOR_PREFIX) && v.length > VISITOR_PREFIX.length);
const isSlugOrNull = (v: unknown): boolean => v === null || isSlug(v);

// STEP 1: Primitive guards: a known WorkflowErrorCode, an integer version >= 0, and milliseconds >= 0.
export const isCode = (v: unknown): v is WorkflowErrorCode => member(WORKFLOW_CODES, v);
export const isVersion = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
export const isMs = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

// STEP 2: isBeat: the shared fields (non-empty id, cursor, phase, pauseAfterMs), then every field its kind carries in contracts/beat.ts:
//         character_share slug + interaction; room_line lineKey + subjectSlug; character_action slug + actionIndex; user_gate gate, promptKey,
//         passAllowed and autoPass; crisis_support and crisis_choice a CrisisTrigger; topic_choice, close_meeting and finished nothing more.
export function isBeat(v: unknown): v is Beat {
	if (!isObj(v) || !isStr(v.id) || v.id === '' || !isVersion(v.cursor) || !isMs(v.pauseAfterMs) || !member(PHASES, v.phase)) return false;
	switch (v.kind) {
		case 'character_share': return isSlug(v.slug) && member(INTERACTIONS, v.interaction);
		case 'room_line': return member(LINE_KEYS, v.lineKey) && isSlugOrNull(v.subjectSlug);
		case 'character_action': return isSlug(v.slug) && isVersion(v.actionIndex);
		case 'user_gate':
			return (v.gate === 'introduction' || v.gate === 'share') && member(PROMPT_KEYS, v.promptKey) && isBool(v.passAllowed) && isBool(v.autoPass);
		case 'crisis_support': case 'crisis_choice': return isTrigger(v.trigger);
		case 'topic_choice': case 'close_meeting': case 'finished': return true;
		default: return false;
	}
}

function isTrigger(v: unknown): boolean {
	if (!isObj(v)) return false;
	if (v.source === 'user_share') return isStr(v.entryId) && v.entryId !== '';
	return v.source === 'intake' || v.source === 'help_request';
}

// STEP 3: isEntry: id, sequence >= 1, a known EntryKind, speakerLabel, speakerSlug (slug or null), text, parentEntryId (string or null), canExpand.
export function isEntry(v: unknown): v is EntryView {
	return isObj(v) && isStr(v.id) && v.id !== '' && Number.isInteger(v.sequence) && (v.sequence as number) >= 1 && member(ENTRY_KINDS, v.kind) &&
		isStr(v.speakerLabel) && isSlugOrNull(v.speakerSlug) && isStr(v.text) && (v.parentEntryId === null || isStr(v.parentEntryId)) && isBool(v.canExpand);
}

// STEP 4: isPanel and isChoice: the crisis panel (expanded, title, resourceLines) and the crisis choice (three strings).
export function isPanel(v: unknown): v is CrisisPanelView {
	return isObj(v) && isBool(v.expanded) && isStr(v.title) && isStrArray(v.resourceLines);
}

export function isChoice(v: unknown): v is CrisisChoiceView {
	return isObj(v) && isStr(v.promptText) && isStr(v.resumeLabel) && isStr(v.stayLabel);
}

/** STEP 4 helper: the beat_changed fields beyond its version (beat, composer, gate prompt, topic options, crisis choice). */
export function isBeatChange(v: Obj): boolean {
	return (v.beat === null || isBeat(v.beat)) && member(COMPOSER_MODES, v.composer) && isStr(v.gatePromptText) && isStrArray(v.topicOptions) &&
		(v.crisisChoice === null || isChoice(v.crisisChoice));
}

// STEP 5: isSnapshot: schemaVersion 1 and every RoomSnapshot field with its type, seats and entries included. Nothing is defaulted:
//         a snapshot that fails any check is refused whole, so the store never installs a half-valid room.
export function isSnapshot(v: unknown): v is RoomSnapshot {
	if (!isObj(v) || v.schemaVersion !== 1 || !isStr(v.meetingId) || !isVersion(v.version)) return false;
	const seatsOk = Array.isArray(v.seats) && v.seats.every(isSeat);
	const entriesOk = Array.isArray(v.entries) && v.entries.every(isEntry);
	return seatsOk && entriesOk && isStr(v.userDisplayName) && isBool(v.listeningOnly) && (v.activeBeat === null || isBeat(v.activeBeat)) &&
		isSlugOrNull(v.speakingSlug) && member(COMPOSER_MODES, v.composer) && isStr(v.gatePromptText) && isStrArray(v.topicOptions) &&
		isPanel(v.crisisPanel) && (v.crisisChoice === null || isChoice(v.crisisChoice)) && (v.summaryText === null || isStr(v.summaryText));
}

function isSeat(v: unknown): boolean {
	return isObj(v) && isSlug(v.slug) && isStr(v.name) && SEAT_ROLES.has(v.role) && isStr(v.colorToken) && isStr(v.avatarInitials) && isStr(v.cleanTimeLabel);
}
