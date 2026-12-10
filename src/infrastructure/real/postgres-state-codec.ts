// FILE: src/infrastructure/real/postgres-state-codec.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Validate the MeetingState value held in the meetings.state jsonb column at the border.
// IMPLEMENTS: no seam; a border check used by postgres-row-codec.ts (on every meeting read) and postgres-beat-commit.ts (on every nextState before BEGIN)
// ALLOWED IMPORTS: ../../contracts/* (types only), ./uuid-shape.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (pure parsing)
// INPUTS: value: unknown (the parsed jsonb)
// OUTPUTS: decodeMeetingState(value): Result<MeetingState, 'CORRUPT_RECORD'>
// STATUS: TRANSLATED
// RULE: Every MeetingState field is required. A missing, extra-typed or malformed field = CORRUPT_RECORD whose message names the field path,
//       never its value. No field has a default; the codec never coerces, rounds or repairs. Semantic rules beyond shape and the ranges the
//       contracts state belong to domain (STATE_INVALID), not here.
//       A string field (topic, beat id, slug) holding U+0000 or a lone UTF-16 surrogate = CORRUPT_RECORD: Postgres refuses both in jsonb
//       (22P05 / 22P02). (Changed 2026-12-10, AUDIT Gate 4 G1)
// ENUMS: one local readonly list per contract union (MeetingStatus, MeetingPhase, Interaction, RoomLineKey, GatePromptKey, ConditionKey,
//        Beat kind, SafetyLevel, closeReason), each typed with `satisfies readonly Union[]` so a new contract member fails to compile here.
//        A CharacterSlug is a CoreCharacterSlug or a string starting 'visitor-' with at least one more character.
// IMPLEMENTATION NOTE: the private decoders return the decoded value and signal a bad field by throwing the file-private Corrupt marker,
//        which decodeMeetingState (the only export) turns into its CORRUPT_RECORD result. Nothing is thrown out of this file.

import type { CharacterSlug, CoreCharacterSlug } from '../../contracts/character';
import type { Beat, ConditionKey, GatePromptKey, Interaction, MeetingPhase, PlannedStep, RoomLineKey, SpeakerRule } from '../../contracts/beat';
import type { GateOutcomeFact, MeetingState, MeetingStatus } from '../../contracts/meeting';
import type { CrisisState, CrisisTrigger, SafetyLevel } from '../../contracts/safety';
import type { Result } from '../../contracts/result';
import { isLowercaseUuidV4 } from './uuid-shape';

type Obj = Readonly<Record<string, unknown>>;
type Decode<T> = (value: unknown, path: string) => T;
type UserGate = Extract<PlannedStep, { step: 'user_gate' }>['gate'];
/** true only when the list names every member of U, so a new contract member breaks the COMPLETE tuple below. */
type Covers<L extends readonly string[], U extends string> = [Exclude<U, L[number]>] extends [never] ? true : false;

const CORE_SLUGS = ['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'] as const satisfies readonly CoreCharacterSlug[];
const VISITOR_PREFIX = 'visitor-';
// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern). (AUDIT Gate 4 G1)
const UNSTORABLE = /[\u0000\p{Cs}]/u;
const STATUSES = ['active', 'in_crisis', 'finished'] as const satisfies readonly MeetingStatus[];
const PHASES = ['opening', 'introductions', 'topic', 'round_1', 'round_2', 'round_3', 'closing', 'finished'] as const satisfies readonly MeetingPhase[];
const INTERACTIONS = [
	'opening', 'reading', 'introduction', 'topic_ask', 'topic_ack', 'respond_to', 'crosstalk', 'question', 'hard_question', 'reflect_back',
	'heavy_ack', 'closing', 'goodbye', 'farewell',
] as const satisfies readonly Interaction[];
const ROOM_LINE_KEYS = [
	'empty_chair', 'moment_of_silence', 'reading_setup', 'introductions_header', 'greet_character', 'room_settles', 'greet_user', 'newcomer_nod',
	'keep_coming_back',
] as const satisfies readonly RoomLineKey[];
const GATE_PROMPT_KEYS = ['introduce', 'what_comes_up', 'how_does_this_land', 'anything_before_close'] as const satisfies readonly GatePromptKey[];
const CONDITION_KEYS = ['user_is_newcomer', 'user_last_turn_meaningful', 'hard_question_due'] as const satisfies readonly ConditionKey[];
const BEAT_KINDS = [
	'character_share', 'room_line', 'character_action', 'user_gate', 'topic_choice', 'crisis_support', 'crisis_choice', 'close_meeting', 'finished',
] as const satisfies readonly Beat['kind'][];
const SAFETY_LEVELS = ['normal', 'heavy', 'crisis'] as const satisfies readonly SafetyLevel[];
const CLOSE_REASONS = ['plan_completed', 'stayed_with_support'] as const satisfies readonly NonNullable<MeetingState['closeReason']>[];
const STEP_KINDS = [
	'room_line', 'character_share', 'character_action', 'user_gate', 'topic_choice', 'conditional', 'close_meeting',
] as const satisfies readonly PlannedStep['step'][];
const SPEAKER_RULES = ['slug', 'parallel_story_or', 'last_non_chair_speaker'] as const satisfies readonly SpeakerRule['by'][];
const GATES = ['introduction', 'share'] as const satisfies readonly UserGate[];
const GATE_OUTCOMES = ['spoken', 'passed', 'auto_passed'] as const satisfies readonly GateOutcomeFact['outcome'][];
const TRIGGER_SOURCES = ['intake', 'help_request', 'user_share'] as const satisfies readonly CrisisTrigger['source'][];
// Compile-time completeness: each entry type is `true` only while its list names every member of its contract union.
const COMPLETE: readonly [
	Covers<typeof STATUSES, MeetingStatus>, Covers<typeof PHASES, MeetingPhase>, Covers<typeof INTERACTIONS, Interaction>,
	Covers<typeof ROOM_LINE_KEYS, RoomLineKey>, Covers<typeof GATE_PROMPT_KEYS, GatePromptKey>, Covers<typeof CONDITION_KEYS, ConditionKey>,
	Covers<typeof BEAT_KINDS, Beat['kind']>, Covers<typeof SAFETY_LEVELS, SafetyLevel>, Covers<typeof CLOSE_REASONS, NonNullable<MeetingState['closeReason']>>,
	Covers<typeof STEP_KINDS, PlannedStep['step']>, Covers<typeof SPEAKER_RULES, SpeakerRule['by']>, Covers<typeof GATES, UserGate>,
	Covers<typeof GATE_OUTCOMES, GateOutcomeFact['outcome']>, Covers<typeof TRIGGER_SOURCES, CrisisTrigger['source']>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true];
void COMPLETE;

/** File-private marker for one bad field; carries the field path only, never the value. */
class Corrupt {
	readonly path: string;
	constructor(path: string) {
		this.path = path;
	}
}

function bad(path: string): never {
	throw new Corrupt(path);
}

const obj: Decode<Obj> = (value, path) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : bad(path));
const int = (value: unknown, path: string, min: number, max: number = Number.MAX_SAFE_INTEGER): number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : bad(path);
const bool: Decode<boolean> = (value, path) => (typeof value === 'boolean' ? value : bad(path));
/** A string Postgres can store in jsonb: no U+0000 and no lone surrogate (RULE, AUDIT Gate 4 G1). */
const isStorable = (value: unknown): value is string => typeof value === 'string' && !UNSTORABLE.test(value);
const str: Decode<string> = (value, path) => (isStorable(value) ? value : bad(path));
const uuid: Decode<string> = (value, path) => (typeof value === 'string' && isLowercaseUuidV4(value) ? value : bad(path));
const oneOf = <U extends string>(list: readonly U[], value: unknown, path: string): U =>
	(list as readonly unknown[]).includes(value) ? (value as U) : bad(path);
const slug: Decode<CharacterSlug> = (value, path) =>
	isStorable(value) && ((CORE_SLUGS as readonly string[]).includes(value) || (value.startsWith(VISITOR_PREFIX) && value.length > VISITOR_PREFIX.length))
		? (value as CharacterSlug)
		: bad(path);
const orNull = <T>(value: unknown, path: string, decode: Decode<T>): T | null => (value === null ? null : decode(value, path));
/** Index access, not iteration, so an array hole reads as undefined and fails like a missing field. */
function listOf<T>(value: unknown, path: string, decode: Decode<T>): T[] {
	if (!Array.isArray(value)) {
		return bad(path);
	}
	const items: T[] = [];
	for (let index = 0; index < value.length; index += 1) {
		items.push(decode(value[index], `${path}[${index}]`));
	}
	return items;
}

// SIGNATURE: decodeMeetingState(value: unknown): Result<MeetingState, 'CORRUPT_RECORD'>
export function decodeMeetingState(value: unknown): Result<MeetingState, 'CORRUPT_RECORD'> {
	try {
// STEP 1: Require a non-null object with schemaVersion exactly 1.
		const s = obj(value, 'state');
		if (s.schemaVersion !== 1) bad('state.schemaVersion');
// STEP 2: version integer >= 0; status one of 'active' | 'in_crisis' | 'finished'; phase a known MeetingPhase.
		const version = int(s.version, 'state.version', 0);
		const status = oneOf(STATUSES, s.status, 'state.status');
		const phase = oneOf(PHASES, s.phase, 'state.phase');
// STEP 3: plan: array; decode each element with decodePlannedStep. cursor: integer 0..plan.length.
		const plan = listOf(s.plan, 'state.plan', (step, path) => decodePlannedStep(step, path, 0));
		const cursor = int(s.cursor, 'state.cursor', 0, plan.length);
// STEP 4: activeBeat: null, or decodeBeat.
		const activeBeat = orNull(s.activeBeat, 'state.activeBeat', decodeBeat);
// STEP 5: topic: string or null. hardQuestionAsked: boolean.
//         A topic holding U+0000 or a lone surrogate = CORRUPT_RECORD (RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
		const topic = orNull(s.topic, 'state.topic', str);
		const hardQuestionAsked = bool(s.hardQuestionAsked, 'state.hardQuestionAsked');
// STEP 6: gateOutcomes: array, each { cursor integer >= 0, outcome 'spoken' | 'passed' | 'auto_passed', entryId UUID v4 when spoken else null,
//         meaningful boolean, false unless spoken }, strictly ascending by cursor.
		const gateOutcomes = listOf(s.gateOutcomes, 'state.gateOutcomes', decodeGateOutcome);
		gateOutcomes.forEach((fact, index) => {
			if (index > 0 && fact.cursor <= (gateOutcomes[index - 1]?.cursor ?? fact.cursor)) bad(`state.gateOutcomes[${index}].cursor`);
		});
// STEP 7: lastCharacterSpeaker and lastNonChairSpeaker: CharacterSlug or null.
		const lastCharacterSpeaker = orNull(s.lastCharacterSpeaker, 'state.lastCharacterSpeaker', slug);
		const lastNonChairSpeaker = orNull(s.lastNonChairSpeaker, 'state.lastNonChairSpeaker', slug);
// STEP 8: pendingHeavyAck: null, or { entryId UUID v4, cursor integer >= 0 }.
		const pendingHeavyAck = orNull(s.pendingHeavyAck, 'state.pendingHeavyAck', (ack, path) => {
			const a = obj(ack, path);
			return { entryId: uuid(a.entryId, `${path}.entryId`), cursor: int(a.cursor, `${path}.cursor`, 0) };
		});
// STEP 9: crisis: decodeCrisisState.
		const crisis = decodeCrisisState(s.crisis, 'state.crisis');
// STEP 10: summaryEntryId: UUID v4 or null. closeReason: 'plan_completed' | 'stayed_with_support' | null.
//          intakeSafetyLevel: 'normal' | 'heavy' | 'crisis'.
		const summaryEntryId = orNull(s.summaryEntryId, 'state.summaryEntryId', uuid);
		const closeReason = orNull(s.closeReason, 'state.closeReason', (reason, path) => oneOf(CLOSE_REASONS, reason, path));
		const intakeSafetyLevel = oneOf(SAFETY_LEVELS, s.intakeSafetyLevel, 'state.intakeSafetyLevel');
// STEP 11: expansionAttemptedEntryIds: array of UUID v4 strings with no duplicates.
		const expansionAttemptedEntryIds = listOf(s.expansionAttemptedEntryIds, 'state.expansionAttemptedEntryIds', uuid);
		if (new Set(expansionAttemptedEntryIds).size !== expansionAttemptedEntryIds.length) bad('state.expansionAttemptedEntryIds');
// STEP 12: lastActivityAt: integer > 0.
		const lastActivityAt = int(s.lastActivityAt, 'state.lastActivityAt', 1);
// STEP 13: Return ok with a new object built from the checked values only (unknown extra keys are not carried over, so a round trip is exact).
		return {
			ok: true,
			value: {
				schemaVersion: 1, version, status, phase, plan, cursor, activeBeat, topic, gateOutcomes, lastCharacterSpeaker, lastNonChairSpeaker,
				hardQuestionAsked, pendingHeavyAck, crisis, summaryEntryId, closeReason, intakeSafetyLevel, expansionAttemptedEntryIds, lastActivityAt,
			},
		};
	} catch (error) {
		const field = error instanceof Corrupt ? error.path : 'state';
		return { ok: false, error: { code: 'CORRUPT_RECORD', message: `${field} is missing or malformed`, retryAfterMs: null } };
	}
}

/** One gateOutcomes element (decodeMeetingState STEP 6). */
function decodeGateOutcome(value: unknown, path: string): GateOutcomeFact {
	const g = obj(value, path);
	const outcome = oneOf(GATE_OUTCOMES, g.outcome, `${path}.outcome`);
	const entryId = outcome === 'spoken' ? uuid(g.entryId, `${path}.entryId`) : g.entryId === null ? null : bad(`${path}.entryId`);
	const meaningful = bool(g.meaningful, `${path}.meaningful`);
	if (meaningful && outcome !== 'spoken') bad(`${path}.meaningful`);
	return { cursor: int(g.cursor, `${path}.cursor`, 0), outcome, entryId, meaningful };
}

/** SpeakerRule of a character_share step (decodePlannedStep STEP 3). */
function decodeSpeakerRule(value: unknown, path: string): SpeakerRule {
	const r = obj(value, path);
	const by = oneOf(SPEAKER_RULES, r.by, `${path}.by`);
	return by === 'slug' ? { by, slug: slug(r.slug, `${path}.slug`) } : { by, fallback: slug(r.fallback, `${path}.fallback`) };
}

// SIGNATURE: decodePlannedStep(value: unknown, depth: 0 | 1): Result<PlannedStep, 'CORRUPT_RECORD'>   (private)
// (Implemented as decodePlannedStep(value, path, depth): PlannedStep; a bad field throws Corrupt, which decodeMeetingState reports.)
function decodePlannedStep(value: unknown, path: string, depth: 0 | 1): PlannedStep {
// STEP 1: Require an object with a known phase and step one of room_line | character_share | character_action | user_gate | topic_choice |
//         conditional | close_meeting.
	const s = obj(value, path);
	const phase = oneOf(PHASES, s.phase, `${path}.phase`);
	const step = oneOf(STEP_KINDS, s.step, `${path}.step`);
	switch (step) {
// STEP 2: room_line: lineKey a known RoomLineKey; subjectSlug CharacterSlug or null.
		case 'room_line':
			return { step, phase, lineKey: oneOf(ROOM_LINE_KEYS, s.lineKey, `${path}.lineKey`), subjectSlug: orNull(s.subjectSlug, `${path}.subjectSlug`, slug) };
// STEP 3: character_share: interaction a known Interaction; speaker { by:'slug', slug } | { by:'parallel_story_or', fallback } |
//         { by:'last_non_chair_speaker', fallback }, every slug a CharacterSlug.
		case 'character_share':
			return { step, phase, speaker: decodeSpeakerRule(s.speaker, `${path}.speaker`), interaction: oneOf(INTERACTIONS, s.interaction, `${path}.interaction`) };
// STEP 4: character_action: slug CharacterSlug; actionIndex integer >= 0.
		case 'character_action':
			return { step, phase, slug: slug(s.slug, `${path}.slug`), actionIndex: int(s.actionIndex, `${path}.actionIndex`, 0) };
// STEP 5: user_gate: gate 'introduction' | 'share'; promptKey a known GatePromptKey. topic_choice: phase must be 'topic'.
//         close_meeting: phase must be 'closing'.
		case 'user_gate':
			return { step, phase, gate: oneOf(GATES, s.gate, `${path}.gate`), promptKey: oneOf(GATE_PROMPT_KEYS, s.promptKey, `${path}.promptKey`) };
		case 'topic_choice':
			return phase === 'topic' ? { step, phase } : bad(`${path}.phase`);
		case 'close_meeting':
			return phase === 'closing' ? { step, phase } : bad(`${path}.phase`);
// STEP 6: conditional: only at depth 0; condition a known ConditionKey; then decoded at depth 1 (a nested conditional = CORRUPT_RECORD).
		case 'conditional': {
			if (depth !== 0) bad(`${path}.step`);
			const condition = oneOf(CONDITION_KEYS, s.condition, `${path}.condition`);
			const then = decodePlannedStep(s.then, `${path}.then`, 1);
			return then.step === 'conditional' ? bad(`${path}.then.step`) : { step, phase, condition, then };
		}
	}
}

// SIGNATURE: decodeBeat(value: unknown): Result<Beat, 'CORRUPT_RECORD'>   (private)
// (Implemented as decodeBeat(value, path): Beat; a bad field throws Corrupt, which decodeMeetingState reports.)
function decodeBeat(value: unknown, path: string): Beat {
// STEP 1: Require id non-empty string, cursor integer >= 0, a known phase, pauseAfterMs integer >= 0, and kind one of the nine Beat kinds.
//         An id holding U+0000 or a lone surrogate = CORRUPT_RECORD (RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
	const b = obj(value, path);
	const id = isStorable(b.id) && b.id.length >= 1 ? b.id : bad(`${path}.id`);
	const base = { id, cursor: int(b.cursor, `${path}.cursor`, 0), phase: oneOf(PHASES, b.phase, `${path}.phase`), pauseAfterMs: int(b.pauseAfterMs, `${path}.pauseAfterMs`, 0) };
	const kind = oneOf(BEAT_KINDS, b.kind, `${path}.kind`);
	switch (kind) {
// STEP 2: character_share: slug CharacterSlug, interaction known. room_line: lineKey known, subjectSlug CharacterSlug or null.
//         character_action: slug, actionIndex integer >= 0.
		case 'character_share':
			return { ...base, kind, slug: slug(b.slug, `${path}.slug`), interaction: oneOf(INTERACTIONS, b.interaction, `${path}.interaction`) };
		case 'room_line':
			return { ...base, kind, lineKey: oneOf(ROOM_LINE_KEYS, b.lineKey, `${path}.lineKey`), subjectSlug: orNull(b.subjectSlug, `${path}.subjectSlug`, slug) };
		case 'character_action':
			return { ...base, kind, slug: slug(b.slug, `${path}.slug`), actionIndex: int(b.actionIndex, `${path}.actionIndex`, 0) };
// STEP 3: user_gate: gate 'introduction' | 'share', promptKey known, passAllowed boolean, autoPass boolean.
		case 'user_gate':
			return {
				...base, kind, gate: oneOf(GATES, b.gate, `${path}.gate`), promptKey: oneOf(GATE_PROMPT_KEYS, b.promptKey, `${path}.promptKey`),
				passAllowed: bool(b.passAllowed, `${path}.passAllowed`), autoPass: bool(b.autoPass, `${path}.autoPass`),
			};
// STEP 4: crisis_support and crisis_choice: trigger decoded with decodeCrisisTrigger (null not allowed).
		case 'crisis_support':
		case 'crisis_choice':
			return { ...base, kind, trigger: decodeCrisisTrigger(b.trigger, `${path}.trigger`) };
// STEP 5: topic_choice, close_meeting, finished: no further fields.
		case 'topic_choice':
		case 'close_meeting':
		case 'finished':
			return { ...base, kind };
	}
}

// SIGNATURE: decodeCrisisState(value: unknown): Result<CrisisState, 'CORRUPT_RECORD'>   (private)
// (Implemented as decodeCrisisState(value, path): CrisisState; a bad field throws Corrupt, which decodeMeetingState reports.)
function decodeCrisisState(value: unknown, path: string): CrisisState {
// STEP 1: Require active boolean, trigger null or decodeCrisisTrigger, resumeCursor integer >= 0 or null, resourcesExpanded boolean,
//         intakeHandled boolean, supportShown boolean, supportCount integer >= 0. All seven fields, with the meanings in contracts/safety.ts.
	const c = obj(value, path);
	return {
		active: bool(c.active, `${path}.active`),
		trigger: orNull(c.trigger, `${path}.trigger`, decodeCrisisTrigger),
		resumeCursor: orNull(c.resumeCursor, `${path}.resumeCursor`, (cursor, at) => int(cursor, at, 0)),
		resourcesExpanded: bool(c.resourcesExpanded, `${path}.resourcesExpanded`),
		intakeHandled: bool(c.intakeHandled, `${path}.intakeHandled`),
		supportShown: bool(c.supportShown, `${path}.supportShown`),
		supportCount: int(c.supportCount, `${path}.supportCount`, 0),
	};
}

// SIGNATURE: decodeCrisisTrigger(value: unknown): Result<CrisisTrigger, 'CORRUPT_RECORD'>   (private)
// (Implemented as decodeCrisisTrigger(value, path): CrisisTrigger; a bad field throws Corrupt, which decodeMeetingState reports.)
function decodeCrisisTrigger(value: unknown, path: string): CrisisTrigger {
// STEP 1: { source:'intake' } | { source:'help_request' } | { source:'user_share', entryId UUID v4 } exactly; anything else = CORRUPT_RECORD.
	const t = obj(value, path);
	const source = oneOf(TRIGGER_SOURCES, t.source, `${path}.source`);
	return source === 'user_share' ? { source, entryId: uuid(t.entryId, `${path}.entryId`) } : { source };
}
