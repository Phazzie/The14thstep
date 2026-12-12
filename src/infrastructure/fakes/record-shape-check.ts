// FILE: src/infrastructure/fakes/record-shape-check.ts
// LAYER: 3 - Infrastructure (Fake)
// PURPOSE: Tell whether a contract value has exactly the shape the Postgres row codecs would accept.
// IMPLEMENTS: no seam; a fake-only border check imported only by src/infrastructure/fakes/in-memory-meeting-store.ts
// ALLOWED IMPORTS: ../../contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/real/*, every package
// INPUTS: one value as unknown: a MeetingRecord, MeetingState, TranscriptEntry or BeatOutcome the fake is about to store or return
// OUTPUTS: isMeetingRecordShape, isMeetingStateShape, isEntryShape, isOutcomeShape → boolean (true = the Postgres codec decodes it)
// STATUS: TRANSLATED
// PARITY: each function mirrors one decoder STEP for STEP: decodeMeetingRow, decodeEntryRow, decodeOutcomeJson (postgres-row-codec.ts) and
//         decodeMeetingState with its private decoders (postgres-state-codec.ts). A value they reject (CORRUPT_RECORD) is false here.
//         Fakes may not import src/infrastructure/real/*, so the rules are restated here; a codec STEP change must be copied here too.
// RULE: Unknown extra keys are ignored (the codecs drop them). Nothing is coerced: a number must already be a safe integer.
// ADDED: 2026-12-10, AUDIT Gate 3 F1/F2 (the fake stores accepted values Postgres rejects).
// TEXT RULE: every string field (text, slug, beat id, topic, intake and profile text) holding U+0000 or a lone UTF-16 surrogate is false,
//            as the codecs answer CORRUPT_RECORD for it (Postgres refuses both). (Changed 2026-12-10, AUDIT Gate 4 G1)

import type { CharacterProfile, CoreCharacterSlug, SeatRole } from '../../contracts/character';
import type { CleanTimeChoice, MoodChoice } from '../../contracts/intake';
import type { Beat, ConditionKey, GatePromptKey, Interaction, MeetingPhase, PlannedStep, RoomLineKey, SpeakerRule } from '../../contracts/beat';
import type { GateOutcomeFact, MeetingState, MeetingStatus } from '../../contracts/meeting';
import type { CrisisTrigger, SafetyLevel } from '../../contracts/safety';
import type { BeatOutcome, EntryKind, Speaker } from '../../contracts/transcript';
import type { SkipReason } from '../../contracts/quality';

type Obj = Readonly<Record<string, unknown>>;
type Check = (value: unknown) => boolean;
/** Every member of a contract union exactly once; a new contract member fails to compile until it is listed here. */
type Members<T extends string> = Readonly<Record<T, true>>;
type Fields<T extends string> = Readonly<Record<T, (value: Obj) => boolean>>;

// Same pattern as src/infrastructure/real/uuid-shape.ts; fakes may not import it, so they keep their own copy.
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SEED_HEX = /^[0-9a-f]{64}$/;
const VISITOR_PREFIX = 'visitor-';
const VOICE_EXAMPLE_COUNT = 3;
const QUALITY_MAX = 10;
// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern). (AUDIT Gate 4 G1)
const UNSTORABLE = /[\u0000\p{Cs}]/u;
const CORE_SLUGS: Members<CoreCharacterSlug> = { marcus: true, heather: true, meechie: true, gemini: true, gypsy: true, chrystal: true };
const CLEAN_TIMES: Members<CleanTimeChoice> = {
	first_meeting: true, under_week: true, not_clean_now: true, under_month: true, under_year: true, one_to_five_years: true,
	over_five_years: true, prefer_not_to_say: true,
};
const MOODS: Members<MoodChoice> = { anxious: true, hopeful: true, angry: true, numb: true, grateful: true, burned_out: true, restless: true, ashamed: true, prefer_not_to_say: true };
const SEAT_ROLES: Members<SeatRole> = { chair: true, reader: true, member: true, visitor: true };
const ENTRY_KINDS: Members<EntryKind> = {
	character_share: true, user_share: true, room_line: true, action: true, crisis_script: true, expansion: true, closing_summary: true,
};
const INTERACTIONS: Members<Interaction> = {
	opening: true, reading: true, introduction: true, topic_ask: true, topic_ack: true, respond_to: true, crosstalk: true, question: true,
	hard_question: true, reflect_back: true, heavy_ack: true, closing: true, goodbye: true, farewell: true,
};
const SKIP_REASONS: Members<SkipReason> = { QUALITY_REJECTED: true, AI_REFUSED: true, AI_EMPTY: true, AI_MALFORMED: true };
const STATUSES: Members<MeetingStatus> = { active: true, in_crisis: true, finished: true };
const PHASES: Members<MeetingPhase> = {
	opening: true, introductions: true, topic: true, round_1: true, round_2: true, round_3: true, closing: true, finished: true,
};
const ROOM_LINE_KEYS: Members<RoomLineKey> = {
	empty_chair: true, moment_of_silence: true, reading_setup: true, introductions_header: true, greet_character: true, room_settles: true,
	greet_user: true, newcomer_nod: true, keep_coming_back: true,
};
const GATE_PROMPT_KEYS: Members<GatePromptKey> = { introduce: true, what_comes_up: true, how_does_this_land: true, anything_before_close: true };
const CONDITION_KEYS: Members<ConditionKey> = { user_is_newcomer: true, user_last_turn_meaningful: true, hard_question_due: true };
const SAFETY_LEVELS: Members<SafetyLevel> = { normal: true, heavy: true, crisis: true };
const CLOSE_REASONS: Members<NonNullable<MeetingState['closeReason']>> = { plan_completed: true, stayed_with_support: true };
const GATES: Members<Extract<PlannedStep, { step: 'user_gate' }>['gate']> = { introduction: true, share: true };
const GATE_OUTCOMES: Members<GateOutcomeFact['outcome']> = { spoken: true, passed: true, auto_passed: true };
const PROFILE_TEXT_FIELDS = [
	'name', 'wound', 'contradiction', 'lie', 'voiceNotes', 'discomfortRegister', 'programRelationship', 'lostThing', 'quirk', 'archetypeLabel',
	'cleanTimeLabel', 'colorToken', 'avatarInitials',
] as const satisfies readonly (keyof CharacterProfile)[];

const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isMember = (table: Members<string>, value: unknown): boolean => typeof value === 'string' && Object.hasOwn(table, value);
const isInt = (value: unknown, min: number, max: number = Number.MAX_SAFE_INTEGER): value is number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
/** TEXT RULE: a string Postgres can store (no U+0000, no lone surrogate). */
const isString = (value: unknown): value is string => typeof value === 'string' && !UNSTORABLE.test(value);
const isText = (value: unknown): value is string => isString(value) && value.length >= 1;
const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_V4.test(value);
const isSlug = (value: unknown): value is string =>
	isString(value) && (isMember(CORE_SLUGS, value) || (value.startsWith(VISITOR_PREFIX) && value.length > VISITOR_PREFIX.length));
const orNull = (check: Check): Check => (value) => value === null || check(value);
// Spreading turns array holes into undefined, which every check rejects (JSON would store them as null).
const isListOf = (value: unknown, check: Check): value is readonly unknown[] => Array.isArray(value) && [...value].every((item) => check(item));
const isUnique = (list: readonly unknown[]): boolean => new Set(list).size === list.length;
/** A tagged union: the tag must name a table row, then that row checks the variant's own fields. */
const byTag = <K extends string>(tag: string, table: Fields<K>): Check => (value) =>
	isObj(value) && typeof value[tag] === 'string' && Object.hasOwn(table, value[tag]) && table[value[tag] as K](value);

// decodeCrisisTrigger STEP 1: { source:'intake' } | { source:'help_request' } | { source:'user_share', entryId UUID v4 } exactly.
const isTrigger = byTag<CrisisTrigger['source']>('source', { intake: () => true, help_request: () => true, user_share: (t) => isUuid(t.entryId) });
// decodePlannedStep STEPs 1-6 (a conditional only at depth 0; its `then` is decoded at depth 1, where a conditional is rejected).
const isSpeakerRule = byTag<SpeakerRule['by']>('by', {
	slug: (r) => isSlug(r.slug), parallel_story_or: (r) => isSlug(r.fallback), last_non_chair_speaker: (r) => isSlug(r.fallback),
});
const isFlatStep: Check = (value) => isObj(value) && isMember(PHASES, value.phase) && byTag<Exclude<PlannedStep['step'], 'conditional'>>('step', {
	room_line: (s) => isMember(ROOM_LINE_KEYS, s.lineKey) && orNull(isSlug)(s.subjectSlug),
	character_share: (s) => isMember(INTERACTIONS, s.interaction) && isSpeakerRule(s.speaker),
	character_action: (s) => isSlug(s.slug) && isInt(s.actionIndex, 0),
	user_gate: (s) => isMember(GATES, s.gate) && isMember(GATE_PROMPT_KEYS, s.promptKey),
	topic_choice: (s) => s.phase === 'topic',
	close_meeting: (s) => s.phase === 'closing',
})(value);
const isPlannedStep: Check = (value) => isFlatStep(value)
	|| (isObj(value) && value.step === 'conditional' && isMember(PHASES, value.phase) && isMember(CONDITION_KEYS, value.condition) && isFlatStep(value.then));
// decodeBeat STEPs 1-5.
const isBeat: Check = (value) => isObj(value) && isText(value.id) && isInt(value.cursor, 0) && isMember(PHASES, value.phase)
	&& isInt(value.pauseAfterMs, 0) && byTag<Beat['kind']>('kind', {
		character_share: (b) => isSlug(b.slug) && isMember(INTERACTIONS, b.interaction),
		room_line: (b) => isMember(ROOM_LINE_KEYS, b.lineKey) && orNull(isSlug)(b.subjectSlug),
		character_action: (b) => isSlug(b.slug) && isInt(b.actionIndex, 0),
		user_gate: (b) => isMember(GATES, b.gate) && isMember(GATE_PROMPT_KEYS, b.promptKey) && isBool(b.passAllowed) && isBool(b.autoPass),
		crisis_support: (b) => isTrigger(b.trigger),
		crisis_choice: (b) => isTrigger(b.trigger),
		topic_choice: () => true, close_meeting: () => true, finished: () => true,
	})(value);
// decodeCrisisState STEP 1: all seven fields.
const isCrisis: Check = (value) => isObj(value) && isBool(value.active) && orNull(isTrigger)(value.trigger)
	&& orNull((cursor) => isInt(cursor, 0))(value.resumeCursor) && isBool(value.resourcesExpanded) && isBool(value.intakeHandled)
	&& isBool(value.supportShown) && isInt(value.supportCount, 0);
const isGateOutcome: Check = (value) => isObj(value) && isInt(value.cursor, 0) && isMember(GATE_OUTCOMES, value.outcome)
	&& (value.outcome === 'spoken' ? isUuid(value.entryId) : value.entryId === null) && isBool(value.meaningful)
	&& (value.outcome === 'spoken' || value.meaningful === false);
const isProfile: Check = (value) => isObj(value) && value.schemaVersion === 1 && isSlug(value.slug) && value.tier === 'visitor'
	&& PROFILE_TEXT_FIELDS.every((field) => isString(value[field]))
	&& isListOf(value.voiceExamples, isText) && value.voiceExamples.length === VOICE_EXAMPLE_COUNT
	&& isListOf(value.actionLines, isString);
const isSeat: Check = (value) => isObj(value) && isSlug(value.slug) && isInt(value.seatOrder, 0) && isMember(SEAT_ROLES, value.role);
const SPEAKERS: Fields<Speaker['kind']> = { character: (s) => isSlug(s.slug), user: () => true, room: () => true };
const isQuality: Check = (value) => isObj(value) && isInt(value.authenticity, 0, QUALITY_MAX) && isInt(value.voiceConsistency, 0, QUALITY_MAX)
	&& isBool(value.therapySpeakDetected);

// SIGNATURE: isMeetingStateShape(value: unknown): boolean   (decodeMeetingState, postgres-state-codec.ts)
export function isMeetingStateShape(value: unknown): boolean {
// STEP 1: Require a non-null object with schemaVersion exactly 1.
	if (!isObj(value) || value.schemaVersion !== 1) return false;
	const s = value;
// STEP 2: version integer >= 0; status one of 'active' | 'in_crisis' | 'finished'; phase a known MeetingPhase.
	if (!isInt(s.version, 0) || !isMember(STATUSES, s.status) || !isMember(PHASES, s.phase)) return false;
// STEP 3: plan: array of planned steps; cursor: integer 0..plan.length.
	if (!isListOf(s.plan, isPlannedStep) || !isInt(s.cursor, 0, s.plan.length)) return false;
// STEP 4: activeBeat: null, or a beat.
	if (!orNull(isBeat)(s.activeBeat)) return false;
// STEP 5: topic: string or null. hardQuestionAsked: boolean.
	if (!orNull(isString)(s.topic) || !isBool(s.hardQuestionAsked)) return false;
// STEP 6: gateOutcomes: each { cursor >= 0, outcome, entryId UUID v4 when spoken else null, meaningful false unless spoken }, strictly ascending by cursor.
	if (!isListOf(s.gateOutcomes, isGateOutcome)) return false;
	const cursors = s.gateOutcomes.map((fact) => (fact as Obj).cursor as number);
	if (!cursors.every((cursor, index) => index === 0 || cursor > (cursors[index - 1] ?? cursor))) return false;
// STEP 7: lastCharacterSpeaker and lastNonChairSpeaker: CharacterSlug or null.
	if (!orNull(isSlug)(s.lastCharacterSpeaker) || !orNull(isSlug)(s.lastNonChairSpeaker)) return false;
// STEP 8: pendingHeavyAck: null, or { entryId UUID v4, cursor integer >= 0 }.
	if (!orNull((ack) => isObj(ack) && isUuid(ack.entryId) && isInt(ack.cursor, 0))(s.pendingHeavyAck)) return false;
// STEP 9: crisis: all seven CrisisState fields.
	if (!isCrisis(s.crisis)) return false;
// STEP 10: summaryEntryId UUID v4 or null; closeReason known or null; intakeSafetyLevel known.
	if (!orNull(isUuid)(s.summaryEntryId) || !orNull((r) => isMember(CLOSE_REASONS, r))(s.closeReason) || !isMember(SAFETY_LEVELS, s.intakeSafetyLevel)) return false;
// STEP 11: expansionAttemptedEntryIds: UUID v4 strings with no duplicates.
	if (!isListOf(s.expansionAttemptedEntryIds, isUuid) || !isUnique(s.expansionAttemptedEntryIds)) return false;
// STEP 12: lastActivityAt: integer > 0.
	return isInt(s.lastActivityAt, 1);
}

// SIGNATURE: isMeetingRecordShape(value: unknown): boolean   (decodeMeetingRow(encodeMeetingRow(record)), postgres-row-codec.ts)
export function isMeetingRecordShape(value: unknown): boolean {
// STEP 1: Require a non-null object.
	if (!isObj(value)) return false;
// STEP 2: id and ownerId lowercase UUID v4; seed 64 lowercase hex; createdAt integer > 0.
	if (!isUuid(value.id) || !isUuid(value.ownerId) || typeof value.seed !== 'string' || !SEED_HEX.test(value.seed) || !isInt(value.createdAt, 1)) return false;
//         (Changed 2026-12-11, AUDIT X4) forgetGeneration: integer >= -1 (meetings.forget_generation).
	if (!isInt(value.forgetGeneration, -1)) return false;
// STEP 3: intake: schemaVersion 1, displayName length >= 1, known cleanTime and mood, mindText string ('' allowed), listeningOnly boolean.
//         displayName or mindText holding U+0000 or a lone surrogate is false (TEXT RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
	const intake = value.intake;
	if (!isObj(intake) || intake.schemaVersion !== 1 || !isText(intake.displayName) || !isMember(CLEAN_TIMES, intake.cleanTime)
		|| !isMember(MOODS, intake.mood) || !isString(intake.mindText) || !isBool(intake.listeningOnly)) return false;
// STEP 4: roster: schemaVersion 1; seats with unique slugs and strictly ascending seatOrder, exactly one chair at seatOrder 0;
//         visitorProfiles each a full visitor profile seated in a visitor seat; speakingOrder every non-chair seat slug exactly once.
	const roster = value.roster;
	if (!isObj(roster) || roster.schemaVersion !== 1 || !isListOf(roster.seats, isSeat)) return false;
	const seats = roster.seats as readonly Obj[];
	const orders = seats.map((seat) => seat.seatOrder as number);
	const chairs = seats.filter((seat) => seat.role === 'chair');
	if (!isUnique(seats.map((seat) => seat.slug)) || !orders.every((order, index) => index === 0 || order > (orders[index - 1] ?? order))) return false;
	if (chairs.length !== 1 || chairs[0]?.seatOrder !== 0) return false;
	const visitorSeat = (slug: unknown): boolean => seats.some((seat) => seat.role === 'visitor' && seat.slug === slug);
	if (!isListOf(roster.visitorProfiles, (profile) => isProfile(profile) && visitorSeat((profile as Obj).slug))) return false;
	const others = seats.filter((seat) => seat.role !== 'chair').map((seat) => seat.slug);
	const order = roster.speakingOrder;
	if (!Array.isArray(order) || order.length !== others.length || !others.every((slug) => order.filter((item) => item === slug).length === 1)) return false;
// STEP 5: state: the decodeMeetingState rules.
// STEP 6: The version and last_activity_at columns are encoded from state, so they always equal state.version and state.lastActivityAt here.
	return isMeetingStateShape(value.state);
}

// SIGNATURE: isEntryShape(value: unknown): boolean   (decodeEntryRow(encodeEntryRow(entry)); a draft is passed with sequence 1)
export function isEntryShape(value: unknown): boolean {
// STEP 1: Require a non-null object.
	if (!isObj(value)) return false;
// STEP 2: id and meetingId UUID v4; beatId non-empty string; sequence integer >= 1; schemaVersion 1; createdAt integer > 0.
	if (!isUuid(value.id) || !isUuid(value.meetingId) || !isText(value.beatId) || !isInt(value.sequence, 1)) return false;
	if (value.schemaVersion !== 1 || !isInt(value.createdAt, 1)) return false;
// STEP 3: kind one of the seven EntryKinds; text length >= 1.
//         text or beatId holding U+0000 or a lone surrogate is false (TEXT RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
	if (!isMember(ENTRY_KINDS, value.kind) || !isText(value.text)) return false;
// STEP 4: crisisFlagged boolean; true for 'crisis_script', false for every kind other than 'user_share' and 'crisis_script'.
	const flagAllowed = value.kind === 'user_share' || value.kind === 'crisis_script';
	if (!isBool(value.crisisFlagged) || (value.kind === 'crisis_script' && !value.crisisFlagged) || (!flagAllowed && value.crisisFlagged)) return false;
// STEP 5: parentEntryId UUID v4 when kind = 'expansion', else null.
	if (value.kind === 'expansion' ? !isUuid(value.parentEntryId) : value.parentEntryId !== null) return false;
// STEP 6: speaker exactly { kind:'character', slug } | { kind:'user' } | { kind:'room' }.
// STEP 7: quality: null, or { authenticity 0..10, voiceConsistency 0..10 (integers), therapySpeakDetected boolean }.
	if (!byTag('kind', SPEAKERS)(value.speaker) || !orNull(isQuality)(value.quality)) return false;
// STEP 8: interaction a known Interaction when kind is 'character_share' or 'expansion'; null for every other kind.
	const generated = value.kind === 'character_share' || value.kind === 'expansion';
	return generated ? isMember(INTERACTIONS, value.interaction) : value.interaction === null;
}

// SIGNATURE: isOutcomeShape(value: unknown): boolean   (decodeOutcomeJson, postgres-row-codec.ts)
// STEP 1: Require an object whose kind is one of the eight BeatOutcome kinds.
// STEP 2: Check that kind's own fields (entries_added: non-empty UUID v4 entryIds; character_skipped: slug and known reason;
//         topic_chosen: topic length >= 1; meeting_closed: summaryEntryId UUID v4 or null, notesSaved integer >= 0; the rest: none).
export const isOutcomeShape: Check = byTag<BeatOutcome['kind']>('kind', {
	entries_added: (o) => isListOf(o.entryIds, isUuid) && o.entryIds.length >= 1,
	character_skipped: (o) => isSlug(o.slug) && isMember(SKIP_REASONS, o.reason),
	topic_chosen: (o) => isText(o.topic),
	meeting_closed: (o) => orNull(isUuid)(o.summaryEntryId) && isInt(o.notesSaved, 0),
	user_passed: () => true, condition_skipped: () => true, crisis_resumed: () => true, stayed_with_support: () => true,
});
