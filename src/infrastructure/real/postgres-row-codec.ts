// FILE: src/infrastructure/real/postgres-row-codec.ts
// LAYER: 3 - Infrastructure (Real)
// PURPOSE: Convert database rows to contract values at the border, failing closed on any malformed column.
// IMPLEMENTS: no seam; a border helper used only by postgres-meeting-store.ts, postgres-beat-commit.ts and postgres-memory-store.ts
// ALLOWED IMPORTS: ../../contracts/* (types only), ./postgres-state-codec.ts, ./uuid-shape.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/presentation/*, src/wiring/*, src/infrastructure/fakes/*, every package (pure parsing)
// INPUTS: raw rows as unknown (objects returned by the postgres driver); contract values to encode
// OUTPUTS: decodeMeetingRow, decodeEntryRow, decodeOutcomeJson, decodeNoteRow → Result<contract value, 'CORRUPT_RECORD'>;
//          encodeMeetingRow, encodeEntryRow, encodeOutcomeJson, encodeNoteRow → plain column objects for INSERT/UPDATE
// STATUS: TRANSLATED
// RULE: Every contract field is required. A missing or malformed column or field = CORRUPT_RECORD whose message names the column or field
//       path, never its value. Nothing defaults, nothing is coerced. schemaVersion other than 1 = CORRUPT_RECORD until a migration step is
//       added here and noted in BLUEPRINT 0. Unknown extra keys inside jsonb are not carried over, so decode(encode(x)) equals x exactly.
//       Every string field (text, jsonb string, slug) holding U+0000 or a lone UTF-16 surrogate = CORRUPT_RECORD, because Postgres refuses
//       both (22021 in text, 22P05 / 22P02 in jsonb); the encoders' callers run decode(encode(x)) first, so such text never reaches a query.
//       (Changed 2026-12-10, AUDIT Gate 4 G1)
// ENUMS: local readonly lists per contract union (EntryKind, Interaction, SeatRole, CleanTimeChoice, MoodChoice, SkipReason, BeatOutcome kind,
//        MemoryNoteKind), each typed with `satisfies readonly Union[]` so a new contract member fails to compile here.
// INTEGERS: bigint columns (created_at, last_used_at, last_activity_at) may arrive as number, bigint or numeric string; each must parse to a
//           safe integer, else CORRUPT_RECORD.
// IMPLEMENTATION NOTE: private decoders signal a bad field by throwing the file-private Corrupt marker; every exported decoder catches it
//           and returns CORRUPT_RECORD. Nothing is thrown out of this file.

import type { CharacterProfile, CharacterSlug, CoreCharacterSlug, Roster, RosterSeat, SeatRole, VoiceExamples } from '../../contracts/character';
import type { CleanTimeChoice, MoodChoice, UserIntake } from '../../contracts/intake';
import type { Interaction } from '../../contracts/beat';
import type { MeetingRecord } from '../../contracts/meeting';
import type { MemoryNote, MemoryNoteKind } from '../../contracts/memory';
import type { QualityScore, SkipReason } from '../../contracts/quality';
import type { BeatOutcome, EntryKind, Speaker, TranscriptEntry } from '../../contracts/transcript';
import type { Result } from '../../contracts/result';
import { decodeMeetingState } from './postgres-state-codec';
import { isLowercaseUuidV4 } from './uuid-shape';

type Obj = Readonly<Record<string, unknown>>;
type Decode<T> = (value: unknown, path: string) => T;
/** true only when the list names every member of U, so a new contract member breaks the COMPLETE tuple below. */
type Covers<L extends readonly string[], U extends string> = [Exclude<U, L[number]>] extends [never] ? true : false;

const CORE_SLUGS = ['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'] as const satisfies readonly CoreCharacterSlug[];
const VISITOR_PREFIX = 'visitor-';
const SEED_HEX = /^[0-9a-f]{64}$/;
const INTEGER_TEXT = /^(?:0|-?[1-9][0-9]*)$/;
const VOICE_EXAMPLE_COUNT = 3;
const QUALITY_MAX = 10;
// U+0000 or a lone UTF-16 surrogate (General_Category Cs matches only unpaired halves in a /u pattern). (AUDIT Gate 4 G1)
const UNSTORABLE = /[\u0000\p{Cs}]/u;
const ENTRY_KINDS = [
	'character_share', 'user_share', 'room_line', 'action', 'crisis_script', 'expansion', 'closing_summary',
] as const satisfies readonly EntryKind[];
const INTERACTIONS = [
	'opening', 'reading', 'introduction', 'topic_ask', 'topic_ack', 'respond_to', 'crosstalk', 'question', 'hard_question', 'reflect_back',
	'heavy_ack', 'closing', 'goodbye', 'farewell',
] as const satisfies readonly Interaction[];
const SEAT_ROLES = ['chair', 'reader', 'member', 'visitor'] as const satisfies readonly SeatRole[];
const CLEAN_TIMES = [
	'first_meeting', 'under_week', 'not_clean_now', 'under_month', 'under_year', 'one_to_five_years', 'over_five_years', 'prefer_not_to_say',
] as const satisfies readonly CleanTimeChoice[];
const MOODS = ['anxious', 'hopeful', 'angry', 'numb', 'grateful', 'burned_out', 'restless', 'ashamed', 'prefer_not_to_say'] as const satisfies readonly MoodChoice[];
const SKIP_REASONS = ['QUALITY_REJECTED', 'AI_REFUSED', 'AI_EMPTY', 'AI_MALFORMED'] as const satisfies readonly SkipReason[];
const OUTCOME_KINDS = [
	'entries_added', 'character_skipped', 'user_passed', 'topic_chosen', 'condition_skipped', 'crisis_resumed', 'stayed_with_support', 'meeting_closed',
] as const satisfies readonly BeatOutcome['kind'][];
const NOTE_KINDS = ['theme', 'callback'] as const satisfies readonly MemoryNoteKind[];
const SPEAKER_KINDS = ['character', 'user', 'room'] as const satisfies readonly Speaker['kind'][];
const PROFILE_TEXT = [
	'name', 'wound', 'contradiction', 'lie', 'voiceNotes', 'discomfortRegister', 'programRelationship', 'lostThing', 'quirk', 'archetypeLabel',
	'cleanTimeLabel', 'colorToken', 'avatarInitials',
] as const satisfies readonly (keyof CharacterProfile)[];
type ProfileText = (typeof PROFILE_TEXT)[number];
// Compile-time completeness: each entry type is `true` only while its list names every member of its contract union.
const COMPLETE: readonly [
	Covers<typeof ENTRY_KINDS, EntryKind>, Covers<typeof INTERACTIONS, Interaction>, Covers<typeof SEAT_ROLES, SeatRole>,
	Covers<typeof CLEAN_TIMES, CleanTimeChoice>, Covers<typeof MOODS, MoodChoice>, Covers<typeof SKIP_REASONS, SkipReason>,
	Covers<typeof OUTCOME_KINDS, BeatOutcome['kind']>, Covers<typeof NOTE_KINDS, MemoryNoteKind>, Covers<typeof SPEAKER_KINDS, Speaker['kind']>,
	Covers<typeof PROFILE_TEXT, Exclude<{ [K in keyof CharacterProfile]: CharacterProfile[K] extends string ? K : never }[keyof CharacterProfile], 'slug' | 'tier'>>,
] = [true, true, true, true, true, true, true, true, true, true];
void COMPLETE;

/** File-private marker for one bad column or field; carries the path only, never the value. */
class Corrupt extends Error {} // message = the column or field path, never its value.

function bad(path: string): never {
	throw new Corrupt(path);
}

/** Run one decoder; a Corrupt marker (or any other failure while reading the value) becomes CORRUPT_RECORD naming the path only. */
function decoded<T>(fallbackPath: string, run: () => T): Result<T, 'CORRUPT_RECORD'> {
	try {
		return { ok: true, value: run() };
	} catch (error) {
		const field = error instanceof Corrupt ? error.message : fallbackPath;
		return { ok: false, error: { code: 'CORRUPT_RECORD', message: `${field} is missing or malformed`, retryAfterMs: null } };
	}
}

const obj: Decode<Obj> = (value, path) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : bad(path));
const int = (value: unknown, path: string, min: number, max: number = Number.MAX_SAFE_INTEGER): number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : bad(path);
/** A bigint column: number, bigint or canonical integer text, parsed to a safe integer >= min. */
const epoch = (value: unknown, path: string, min: number): number =>
	int(typeof value === 'bigint' || (typeof value === 'string' && INTEGER_TEXT.test(value)) ? Number(value) : value, path, min);
const bool: Decode<boolean> = (value, path) => (typeof value === 'boolean' ? value : bad(path));
/** A string Postgres can store: no U+0000 and no lone surrogate (RULE, AUDIT Gate 4 G1). */
const isStorable = (value: unknown): value is string => typeof value === 'string' && !UNSTORABLE.test(value);
const str: Decode<string> = (value, path) => (isStorable(value) ? value : bad(path));
const text: Decode<string> = (value, path) => (isStorable(value) && value.length >= 1 ? value : bad(path));
const uuid: Decode<string> = (value, path) => (typeof value === 'string' && isLowercaseUuidV4(value) ? value : bad(path));
const oneOf = <U extends string>(list: readonly U[], value: unknown, path: string): U =>
	(list as readonly unknown[]).includes(value) ? (value as U) : bad(path);
const slug: Decode<CharacterSlug> = (value, path) =>
	isStorable(value) && ((CORE_SLUGS as readonly string[]).includes(value) || (value.startsWith(VISITOR_PREFIX) && value.length > VISITOR_PREFIX.length))
		? (value as CharacterSlug)
		: bad(path);
const orNull = <T>(value: unknown, path: string, decode: Decode<T>): T | null => (value === null ? null : decode(value, path));
const isNull = (value: unknown, path: string): null => (value === null ? null : bad(path));
const one = (value: unknown, path: string): 1 => (value === 1 ? 1 : bad(path));
/** Index access, not iteration, so an array hole reads as undefined and fails like a missing field. */
const listOf = <T>(value: unknown, path: string, decode: Decode<T>): T[] =>
	Array.isArray(value) ? Array.from({ length: value.length }, (_, index) => decode(value[index], `${path}[${index}]`)) : bad(path);

/** meetings.intake (decodeMeetingRow STEP 3). */
function decodeIntake(value: unknown): UserIntake {
	const i = obj(value, 'meetings.intake');
	return {
		schemaVersion: one(i.schemaVersion, 'meetings.intake.schemaVersion'), displayName: text(i.displayName, 'meetings.intake.displayName'),
		cleanTime: oneOf(CLEAN_TIMES, i.cleanTime, 'meetings.intake.cleanTime'), mood: oneOf(MOODS, i.mood, 'meetings.intake.mood'),
		mindText: str(i.mindText, 'meetings.intake.mindText'), listeningOnly: bool(i.listeningOnly, 'meetings.intake.listeningOnly'),
	};
}

/** One visitor profile snapshot (decodeMeetingRow STEP 4). */
function decodeProfile(value: unknown, path: string): CharacterProfile {
	const p = obj(value, path);
	const fields = Object.fromEntries(PROFILE_TEXT.map((key) => [key, str(p[key], `${path}.${key}`)])) as Record<ProfileText, string>;
	const voice = listOf(p.voiceExamples, `${path}.voiceExamples`, text);
	const [first, second, third] = voice;
	if (voice.length !== VOICE_EXAMPLE_COUNT || first === undefined || second === undefined || third === undefined) bad(`${path}.voiceExamples`);
	const voiceExamples: VoiceExamples = [first, second, third];
	if (p.tier !== 'visitor') bad(`${path}.tier`);
	return {
		...fields, schemaVersion: one(p.schemaVersion, `${path}.schemaVersion`), slug: slug(p.slug, `${path}.slug`), tier: 'visitor', voiceExamples,
		actionLines: listOf(p.actionLines, `${path}.actionLines`, str),
	};
}

/** meetings.roster (decodeMeetingRow STEP 4). */
function decodeRoster(value: unknown): Roster {
	const r = obj(value, 'meetings.roster');
	const schemaVersion = one(r.schemaVersion, 'meetings.roster.schemaVersion');
	const seats = listOf(r.seats, 'meetings.roster.seats', (seat, path): RosterSeat => {
		const s = obj(seat, path);
		return { slug: slug(s.slug, `${path}.slug`), seatOrder: int(s.seatOrder, `${path}.seatOrder`, 0), role: oneOf(SEAT_ROLES, s.role, `${path}.role`) };
	});
	seats.forEach((seat, index) => {
		if (index > 0 && seat.seatOrder <= (seats[index - 1]?.seatOrder ?? seat.seatOrder)) bad(`meetings.roster.seats[${index}].seatOrder`);
	});
	const chairs = seats.filter((seat) => seat.role === 'chair');
	if (new Set(seats.map((seat) => seat.slug)).size !== seats.length || chairs.length !== 1 || chairs[0]?.seatOrder !== 0) bad('meetings.roster.seats');
	const visitorSeat = (s: CharacterSlug): boolean => seats.some((seat) => seat.role === 'visitor' && seat.slug === s);
	const visitorProfiles = listOf(r.visitorProfiles, 'meetings.roster.visitorProfiles', (profile, path) => {
		const decodedProfile = decodeProfile(profile, path);
		return visitorSeat(decodedProfile.slug) ? decodedProfile : bad(`${path}.slug`);
	});
	const others = seats.filter((seat) => seat.role !== 'chair').map((seat) => seat.slug);
	const speakingOrder = listOf(r.speakingOrder, 'meetings.roster.speakingOrder', slug);
	if (speakingOrder.length !== others.length || !others.every((s) => speakingOrder.filter((item) => item === s).length === 1)) bad('meetings.roster.speakingOrder');
	return { schemaVersion, seats, visitorProfiles, speakingOrder };
}

// SIGNATURE: decodeMeetingRow(row: unknown): Result<MeetingRecord, 'CORRUPT_RECORD'>
export function decodeMeetingRow(row: unknown): Result<MeetingRecord, 'CORRUPT_RECORD'> {
	const head = decoded('meetings', () => {
// STEP 1: Require a non-null object with columns id, owner_id, created_at, seed, intake, roster, state, version, last_activity_at.
//         (Changed 2026-12-11, AUDIT X4) And forget_generation, an integer >= -1 (MeetingRecord.forgetGeneration).
		const r = obj(row, 'meetings');
// STEP 2: id and owner_id: lowercase UUID v4 (uuid-shape). seed: 64 lowercase hex. created_at: integer > 0.
		const id = uuid(r.id, 'meetings.id');
		const ownerId = uuid(r.owner_id, 'meetings.owner_id');
		const seed = typeof r.seed === 'string' && SEED_HEX.test(r.seed) ? r.seed : bad('meetings.seed');
		const createdAt = epoch(r.created_at, 'meetings.created_at', 1);
// STEP 3: intake: schemaVersion 1; displayName string of length >= 1; cleanTime a known CleanTimeChoice; mood a known MoodChoice
//         (unknown values are CORRUPT_RECORD, never coerced); mindText string ('' allowed); listeningOnly boolean.
//         displayName or mindText holding U+0000 or a lone surrogate = CORRUPT_RECORD (RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
		const intake = decodeIntake(r.intake);
// STEP 4: roster: schemaVersion 1; seats array of { slug CharacterSlug, seatOrder integer >= 0 strictly ascending, role chair|reader|member|visitor },
//         slugs unique, exactly one chair at seatOrder 0; visitorProfiles array, each a full CharacterProfile (every field of
//         contracts/character.ts present with its type, tier 'visitor', voiceExamples exactly three non-empty strings, actionLines a string
//         array) whose slug is a visitor seat; speakingOrder an array that holds every non-chair seat slug exactly once.
		const roster = decodeRoster(r.roster);
		const version = int(r.version, 'meetings.version', 0);
		const lastActivityAt = epoch(r.last_activity_at, 'meetings.last_activity_at', 1);
		// (Changed 2026-12-11, AUDIT X4) forget_generation (int4, migration 0003): an integer >= -1.
		const forgetGeneration = int(r.forget_generation, 'meetings.forget_generation', -1);
		return { id, ownerId, createdAt, seed, intake, roster, version, lastActivityAt, forgetGeneration, state: r.state };
	});
	if (!head.ok) {
		return head;
	}
// STEP 5: state: decodeMeetingState (postgres-state-codec.ts); its failure passes through.
	const state = decodeMeetingState(head.value.state);
	if (!state.ok) {
		return state;
	}
// STEP 6: The version column must equal state.version and last_activity_at must equal state.lastActivityAt; a mismatch = CORRUPT_RECORD.
	const { id, ownerId, createdAt, seed, intake, roster, version, lastActivityAt, forgetGeneration } = head.value;
	if (version !== state.value.version || lastActivityAt !== state.value.lastActivityAt) {
		return { ok: false, error: { code: 'CORRUPT_RECORD', message: 'meetings.version or meetings.last_activity_at differs from state', retryAfterMs: null } };
	}
// STEP 7: Return ok(MeetingRecord) built from the checked values only.
	return { ok: true, value: { id, ownerId, createdAt, seed, intake, roster, forgetGeneration, state: state.value } };
}

// SIGNATURE: decodeEntryRow(row: unknown): Result<TranscriptEntry, 'CORRUPT_RECORD'>
export function decodeEntryRow(row: unknown): Result<TranscriptEntry, 'CORRUPT_RECORD'> {
	return decoded('transcript_entries', () => {
// STEP 1: Require id, meeting_id, beat_id, sequence, speaker (jsonb), kind, interaction, text, crisis_flagged, parent_entry_id,
//         quality (jsonb|null), created_at, schema_version.
		const r = obj(row, 'transcript_entries');
// STEP 2: id and meeting_id UUID v4; beat_id non-empty string; sequence integer >= 1; schema_version 1; created_at integer > 0.
		const id = uuid(r.id, 'transcript_entries.id');
		const meetingId = uuid(r.meeting_id, 'transcript_entries.meeting_id');
		const beatId = text(r.beat_id, 'transcript_entries.beat_id');
		const sequence = int(r.sequence, 'transcript_entries.sequence', 1);
		const schemaVersion = one(r.schema_version, 'transcript_entries.schema_version');
		const createdAt = epoch(r.created_at, 'transcript_entries.created_at', 1);
// STEP 3: kind one of the seven EntryKinds ('character_share', 'user_share', 'room_line', 'action', 'crisis_script', 'expansion',
//         'closing_summary'); text string of length >= 1 ('crisis_script' text may hold '\n' between responder lines; it is not split here).
//         text or beat_id holding U+0000 or a lone surrogate = CORRUPT_RECORD (RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
		const kind = oneOf(ENTRY_KINDS, r.kind, 'transcript_entries.kind');
		const entryText = text(r.text, 'transcript_entries.text');
// STEP 4: crisis_flagged boolean; must be true for kind 'crisis_script' and false for every kind other than 'user_share' and 'crisis_script'.
		const crisisFlagged = bool(r.crisis_flagged, 'transcript_entries.crisis_flagged');
		if (kind === 'crisis_script' ? !crisisFlagged : kind !== 'user_share' && crisisFlagged) bad('transcript_entries.crisis_flagged');
// STEP 5: parent_entry_id UUID v4 when kind = 'expansion', else null.
		const parentEntryId = kind === 'expansion' ? uuid(r.parent_entry_id, 'transcript_entries.parent_entry_id') : isNull(r.parent_entry_id, 'transcript_entries.parent_entry_id');
// STEP 6: speaker exactly { kind:'character', slug: CharacterSlug } | { kind:'user' } | { kind:'room' } (the contract field is `kind`).
		const s = obj(r.speaker, 'transcript_entries.speaker');
		const speakerKind = oneOf(SPEAKER_KINDS, s.kind, 'transcript_entries.speaker.kind');
		const speaker: Speaker = speakerKind === 'character' ? { kind: speakerKind, slug: slug(s.slug, 'transcript_entries.speaker.slug') } : { kind: speakerKind };
// STEP 7: quality: null, or { authenticity integer 0..10, voiceConsistency integer 0..10, therapySpeakDetected boolean }.
		const quality = orNull(r.quality, 'transcript_entries.quality', (value, path): QualityScore => {
			const q = obj(value, path);
			return {
				authenticity: int(q.authenticity, `${path}.authenticity`, 0, QUALITY_MAX), voiceConsistency: int(q.voiceConsistency, `${path}.voiceConsistency`, 0, QUALITY_MAX),
				therapySpeakDetected: bool(q.therapySpeakDetected, `${path}.therapySpeakDetected`),
			};
		});
// STEP 8: interaction: a known Interaction (local list typed `satisfies readonly Interaction[]`) when kind is 'character_share' or
//         'expansion'; null for every other kind. Anything else = CORRUPT_RECORD.
		const generated = kind === 'character_share' || kind === 'expansion';
		const interaction = generated ? oneOf(INTERACTIONS, r.interaction, 'transcript_entries.interaction') : isNull(r.interaction, 'transcript_entries.interaction');
// STEP 9: Return ok(TranscriptEntry) with crisisFlagged taken from crisis_flagged and interaction from interaction.
		return { schemaVersion, id, meetingId, beatId, sequence, speaker, kind, text: entryText, crisisFlagged, parentEntryId, interaction, quality, createdAt };
	});
}

// SIGNATURE: decodeOutcomeJson(value: unknown): Result<BeatOutcome, 'CORRUPT_RECORD'>
export function decodeOutcomeJson(value: unknown): Result<BeatOutcome, 'CORRUPT_RECORD'> {
	return decoded('beat_claims.outcome', () => {
// STEP 1: Require an object whose kind is one of the EIGHT BeatOutcome kinds; an unknown kind = CORRUPT_RECORD.
		const o = obj(value, 'beat_claims.outcome');
		const kind = oneOf(OUTCOME_KINDS, o.kind, 'beat_claims.outcome.kind');
		let outcome: BeatOutcome;
// STEP 2: Check that kind's fields exactly:
//         entries_added: entryIds non-empty array of UUID v4. character_skipped: slug CharacterSlug, reason a known SkipReason.
//         user_passed: none. topic_chosen: topic string of length >= 1. condition_skipped: none. crisis_resumed: none.
//         stayed_with_support: none. meeting_closed: summaryEntryId UUID v4 or null, notesSaved integer >= 0.
		switch (kind) {
			case 'entries_added': {
				const entryIds = listOf(o.entryIds, 'beat_claims.outcome.entryIds', uuid);
				outcome = entryIds.length >= 1 ? { kind, entryIds } : bad('beat_claims.outcome.entryIds');
				break;
			}
			case 'character_skipped':
				outcome = { kind, slug: slug(o.slug, 'beat_claims.outcome.slug'), reason: oneOf(SKIP_REASONS, o.reason, 'beat_claims.outcome.reason') };
				break;
			case 'topic_chosen':
				outcome = { kind, topic: text(o.topic, 'beat_claims.outcome.topic') };
				break;
			case 'meeting_closed':
				outcome = {
					kind, summaryEntryId: orNull(o.summaryEntryId, 'beat_claims.outcome.summaryEntryId', uuid),
					notesSaved: int(o.notesSaved, 'beat_claims.outcome.notesSaved', 0),
				};
				break;
			case 'user_passed':
			case 'condition_skipped':
			case 'crisis_resumed':
			case 'stayed_with_support':
				outcome = { kind };
				break;
		}
// STEP 3: Return ok(BeatOutcome) built from the checked fields only.
		return outcome;
	});
}

// SIGNATURE: decodeNoteRow(row: unknown): Result<MemoryNote, 'CORRUPT_RECORD'>
export function decodeNoteRow(row: unknown): Result<MemoryNote, 'CORRUPT_RECORD'> {
	return decoded('memory_notes', () => {
// STEP 1: Require id, owner_id, meeting_id (all UUID v4), kind theme|callback, about_slug CharacterSlug or null, text string of length >= 1,
//         created_at integer > 0, times_used integer >= 0, last_used_at integer > 0 or null, schema_version 1.
//         text holding U+0000 or a lone surrogate = CORRUPT_RECORD (RULE). (Changed 2026-12-10, AUDIT Gate 4 G1)
		const r = obj(row, 'memory_notes');
		const note: MemoryNote = {
			schemaVersion: one(r.schema_version, 'memory_notes.schema_version'), id: uuid(r.id, 'memory_notes.id'),
			ownerId: uuid(r.owner_id, 'memory_notes.owner_id'), meetingId: uuid(r.meeting_id, 'memory_notes.meeting_id'),
			kind: oneOf(NOTE_KINDS, r.kind, 'memory_notes.kind'), aboutSlug: orNull(r.about_slug, 'memory_notes.about_slug', slug),
			text: text(r.text, 'memory_notes.text'), createdAt: epoch(r.created_at, 'memory_notes.created_at', 1),
			timesUsed: int(r.times_used, 'memory_notes.times_used', 0),
			lastUsedAt: orNull(r.last_used_at, 'memory_notes.last_used_at', (value, path) => epoch(value, path, 1)),
		};
// STEP 2: Return ok(MemoryNote).
		return note;
	});
}

// SIGNATURE: encodeMeetingRow / encodeEntryRow / encodeOutcomeJson / encodeNoteRow (contract value → column object)
// STEP 1: Map camelCase fields to snake_case columns: meetings gets version = state.version and last_activity_at = state.lastActivityAt;
//         transcript_entries gets crisis_flagged = entry.crisisFlagged and interaction = entry.interaction; jsonb columns get the plain contract object (the driver serialises it).
export function encodeMeetingRow(record: MeetingRecord) {
	return {
		id: record.id, owner_id: record.ownerId, created_at: record.createdAt, seed: record.seed, intake: record.intake, roster: record.roster,
		state: record.state, version: record.state.version, last_activity_at: record.state.lastActivityAt,
		forget_generation: record.forgetGeneration, // AUDIT X4
	};
}

export function encodeEntryRow(entry: TranscriptEntry) {
	return {
		id: entry.id, meeting_id: entry.meetingId, beat_id: entry.beatId, sequence: entry.sequence, speaker: entry.speaker, kind: entry.kind,
		interaction: entry.interaction, text: entry.text, crisis_flagged: entry.crisisFlagged, parent_entry_id: entry.parentEntryId,
		quality: entry.quality, created_at: entry.createdAt, schema_version: entry.schemaVersion,
	};
}

// STEP 2: Never add, rename or drop a field beyond the column mapping. The parity suite round-trips one value of every contract variant
//         (each EntryKind, each Speaker kind, all eight BeatOutcome kinds, each Beat and PlannedStep variant, a crisis state, a stay close)
//         and asserts decode(encode(x)) deep-equals x.
/** beat_claims.outcome is one jsonb column, so the outcome is the column value itself. */
export function encodeOutcomeJson(outcome: BeatOutcome): BeatOutcome {
	return outcome;
}

export function encodeNoteRow(note: MemoryNote) {
	return {
		id: note.id, owner_id: note.ownerId, meeting_id: note.meetingId, kind: note.kind, about_slug: note.aboutSlug, text: note.text,
		created_at: note.createdAt, times_used: note.timesUsed, last_used_at: note.lastUsedAt, schema_version: note.schemaVersion,
	};
}
