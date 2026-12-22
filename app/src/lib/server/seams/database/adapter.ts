import { SeamErrorCodes, err, ok, type SeamResult } from '$lib/core/seam';
import { CORE_CHARACTERS, validateCharacterNarrativeFields } from '$lib/core/characters';
import { MeetingPhase, type CharacterNarrativeProfile, type MeetingParticipant, type MeetingPhaseState } from '$lib/core/types';
import {
	type CallbackRecord,
	type DatabasePort,
	type EnsureUserProfileInput,
	type GetOwnedMeetingInput,
	type MeetingParticipantSeed,
	type MeetingRecord,
	type ShareRecord,
	type UserProfile,
	validateCallbackLookup,
	validateCallbackRecord,
	validateCompleteMeetingInput,
	validateCreateCallbackInput,
	validateEnsureUserProfileInput,
	validateGetMeetingCountAfterDateInput,
	validateGetOwnedMeetingInput,
	ROSTER_HISTORY_LIMIT,
	validateCompletedRosters,
	validateRosterHistoryInput,
	validateMeetingParticipant,
	validateMeetingParticipantSeed,
	validateAppendShareInput,
	validateCreateMeetingInput,
	validateMeetingRecord,
	validateShareRecord,
	validateUpdateCallbackInput,
	validateUserProfile
} from '$lib/seams/database/contract';
import {
	createSupabaseServiceRoleClient,
	type ServiceRoleSupabaseClient
} from '$lib/server/supabase';

interface DatabaseAdapterOptions {
	supabase?: ServiceRoleSupabaseClient;
}

interface QueryErrorLike {
	code?: unknown;
	message?: unknown;
	details?: unknown;
	hint?: unknown;
	status?: unknown;
}

interface QueryResponseLike<T = unknown> {
	data: T | null;
	error: QueryErrorLike | null;
	status?: number;
	count?: number | null;
}

// Both speaker and target reference characters. PostgREST needs an explicit speaker FK.
const SHARE_PROJECTION =
	'id, meeting_id, character_id, is_user_share, content, interaction_type, significance_score, sequence_order, created_at, characters!shares_character_id_fkey(id, name, intro_style)';
const PARTICIPANT_PROJECTION =
	'meeting_id, role, shares_count, seat_order, prior_appearances, prior_regular, characters!inner(id, name, tier, archetype, clean_time_start, voice, wound, contradiction, quirk, color, avatar, meeting_count, last_seen_at, status, profile_evolved, intro_style)';
const NETWORK_STATUSES = new Set([0, 408, 429, 502, 503, 504, 522, 524]);
const UUID_V4_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CORE_CHARACTER_NAME_BY_ID = new Map(CORE_CHARACTERS.map((character) => [character.id, character.name]));
const CORE_CHARACTER_ID_BY_NAME = new Map(CORE_CHARACTERS.map((character) => [character.name, character.id]));

interface CharacterMaps {
	dbIdByDomainId: Map<string, string>;
	domainIdByDbId: Map<string, string>;
}

const MEETING_PHASE_VALUES = new Set<MeetingPhase>(Object.values(MeetingPhase));

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0;
}

function asString(value: unknown): string | undefined {
	return typeof value === 'string' ? value : undefined;
}

function asNullableString(value: unknown): string | null | undefined {
	if (value === null) return null;
	return asString(value);
}

function asNumber(value: unknown): number | undefined {
	return typeof value === 'number' ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
	return typeof value === 'boolean' ? value : undefined;
}

function asStatus(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function isUuidLike(value: string): boolean {
	return UUID_V4_PATTERN.test(value);
}

function upstreamDetails(
	method: keyof DatabasePort,
	response: { error: QueryErrorLike | null; status?: number }
): Record<string, unknown> {
	return {
		method,
		provider: 'supabase',
		code: asString(response.error?.code),
		status: asStatus(response.status) ?? asStatus(response.error?.status)
	};
}

function isNotFoundResponse(response: { error: QueryErrorLike | null; status?: number }): boolean {
	const status = asStatus(response.status) ?? asStatus(response.error?.status);
	if (status === 404) return true;

	const code = asString(response.error?.code);
	if (code === 'PGRST116') return true;

	const message = `${asString(response.error?.message) ?? ''} ${asString(response.error?.details) ?? ''}`
		.trim()
		.toLowerCase();
	return message.includes('no rows');
}

function isNetworkLikeResponse(response: { error: QueryErrorLike | null; status?: number }): boolean {
	const status = asStatus(response.status) ?? asStatus(response.error?.status);
	if (status !== undefined && NETWORK_STATUSES.has(status)) return true;

	const message = `${asString(response.error?.message) ?? ''} ${asString(response.error?.details) ?? ''} ${
		asString(response.error?.hint) ?? ''
	}`
		.trim()
		.toLowerCase();

	return /(network|timeout|timed out|fetch failed|failed to fetch|econn|enotfound|eai_again|socket|aborted)/.test(
		message
	);
}

function mapUpstreamError<T>(
	method: keyof DatabasePort,
	response: { error: QueryErrorLike | null; status?: number }
): SeamResult<T> {
	if (isNotFoundResponse(response)) {
		return err(SeamErrorCodes.NOT_FOUND, `${method} record not found`, upstreamDetails(method, response));
	}
	if (isNetworkLikeResponse(response)) {
		return err(
			SeamErrorCodes.UPSTREAM_UNAVAILABLE,
			`${method} failed due to temporary upstream availability`,
			upstreamDetails(method, response)
		);
	}
	return err(
		SeamErrorCodes.UPSTREAM_ERROR,
		`${method} failed due to upstream error`,
		upstreamDetails(method, response)
	);
}

function mapUserProfileRow(row: unknown): UserProfile {
	const record = isObject(row) ? row : {};
	return {
		id: asString(record.id) ?? '',
		displayName: asString(record.display_name) ?? '',
		cleanTime: asNullableString(record.clean_time) ?? null,
		meetingCount: asNumber(record.meeting_count) ?? Number.NaN,
		firstMeetingAt: asNullableString(record.first_meeting_at) ?? null,
		lastMeetingAt: asNullableString(record.last_meeting_at) ?? null
	};
}

function mapIsAnonymousRowValue(row: unknown): boolean | null {
	if (!isObject(row)) return null;
	const value = row.is_anonymous;
	return typeof value === 'boolean' ? value : null;
}

function mapMeetingRecordRow(row: unknown): MeetingRecord {
	const record = isObject(row) ? row : {};
	return {
		id: asString(record.id) ?? '',
		userId: asString(record.user_id) ?? '',
		topic: asString(record.topic) ?? '',
		userMood: asString(record.user_mood) ?? '',
		userMind: asNullableString(record.user_mind) ?? null,
		userDisplayName: asNullableString(record.user_display_name) ?? null,
		userCleanTime: asNullableString(record.user_clean_time) ?? null,
		listeningOnly: asBoolean(record.listening_only) ?? false,
		startedAt: asString(record.started_at) ?? '',
		endedAt: asNullableString(record.ended_at) ?? null
	};
}

function isMeetingPhase(value: unknown): value is MeetingPhase {
	return typeof value === 'string' && MEETING_PHASE_VALUES.has(value as MeetingPhase);
}

function mapMeetingPhaseStateValue(value: unknown): MeetingPhaseState | null {
	if (!isObject(value)) return null;
	if (!isMeetingPhase(value.currentPhase)) return null;

	let phaseStartedAt: Date;
	if (value.phaseStartedAt instanceof Date) {
		if (!Number.isFinite(value.phaseStartedAt.getTime())) return null;
		phaseStartedAt = value.phaseStartedAt;
	} else if (typeof value.phaseStartedAt === 'string') {
		const timestamp = Date.parse(value.phaseStartedAt);
		if (!Number.isFinite(timestamp)) return null;
		phaseStartedAt = new Date(timestamp);
	} else if (value.phaseStartedAt === null || value.phaseStartedAt === undefined) {
		phaseStartedAt = new Date();
	} else {
		return null;
	}

	if (!Array.isArray(value.charactersSpokenThisRound)) return null;
	if (!value.charactersSpokenThisRound.every((characterId) => isNonEmptyString(characterId))) return null;

	const userHasSharedInRound = asBoolean(value.userHasSharedInRound);
	if (userHasSharedInRound === undefined) return null;

	let roundNumber: number | undefined;
	if (value.roundNumber !== undefined && value.roundNumber !== null) {
		const parsedRoundNumber = asNumber(value.roundNumber);
		if (
			parsedRoundNumber === undefined ||
			!Number.isInteger(parsedRoundNumber) ||
			parsedRoundNumber < 1
		) {
			return null;
		}
		roundNumber = parsedRoundNumber;
	}

	let preCrisisPhase: MeetingPhase | undefined;
	if (value.preCrisisPhase !== undefined && value.preCrisisPhase !== null) {
		if (!isMeetingPhase(value.preCrisisPhase)) return null;
		if (value.preCrisisPhase === MeetingPhase.CRISIS_MODE) return null;
		preCrisisPhase = value.preCrisisPhase;
	}

	return {
		currentPhase: value.currentPhase,
		phaseStartedAt,
		roundNumber,
		preCrisisPhase,
		charactersSpokenThisRound: [...value.charactersSpokenThisRound],
		userHasSharedInRound
	};
}

function serializeMeetingPhaseState(
	phaseState: MeetingPhaseState
): SeamResult<{
	currentPhase: MeetingPhase;
	phaseStartedAt: string;
	roundNumber?: number;
	preCrisisPhase?: MeetingPhase;
	charactersSpokenThisRound: string[];
	userHasSharedInRound: boolean;
}> {
	const parsed = mapMeetingPhaseStateValue(phaseState);
	if (!parsed) {
		return err(SeamErrorCodes.INPUT_INVALID, 'Invalid MeetingPhaseState payload');
	}

	return ok({
		currentPhase: parsed.currentPhase,
		phaseStartedAt: parsed.phaseStartedAt.toISOString(),
		...(parsed.roundNumber !== undefined ? { roundNumber: parsed.roundNumber } : {}),
		...(parsed.preCrisisPhase !== undefined ? { preCrisisPhase: parsed.preCrisisPhase } : {}),
		charactersSpokenThisRound: parsed.charactersSpokenThisRound,
		userHasSharedInRound: parsed.userHasSharedInRound
	});
}

function mapShareRecordRow(row: unknown): ShareRecord {
	const record = isObject(row) ? row : {};
	const character = isObject(record.characters) ? record.characters : null;
	const characterName = character ? asString(character.name) : undefined;
	const characterIntroStyle = character ? asString(character.intro_style) : undefined;
	const appCharacterId =
		characterIntroStyle ??
		(characterName ? CORE_CHARACTER_ID_BY_NAME.get(characterName) : undefined) ??
		asNullableString(record.character_id) ??
		null;
	return {
		id: asString(record.id) ?? '',
		meetingId: asString(record.meeting_id) ?? '',
		characterId: appCharacterId,
		isUserShare: asBoolean(record.is_user_share) ?? false,
		content: asString(record.content) ?? '',
		interactionType: (asString(record.interaction_type) as ShareRecord['interactionType']) ?? 'standard',
		significanceScore: asNumber(record.significance_score) ?? Number.NaN,
		sequenceOrder: asNumber(record.sequence_order) ?? Number.NaN,
		createdAt: asString(record.created_at) ?? ''
	};
}

function cleanTimeLabelFromRow(row: Record<string, unknown>, fallback: string): string {
	const profileEvolved = isObject(row.profile_evolved) ? row.profile_evolved : null;
	const cleanTimeLabel =
		profileEvolved && typeof profileEvolved.cleanTimeLabel === 'string'
			? profileEvolved.cleanTimeLabel
			: null;
	if (isNonEmptyString(cleanTimeLabel)) return cleanTimeLabel;
	return fallback;
}

// Legacy visitors have no narrative snapshot. Keep them readable in their original
// meeting but never invent a voice or include them in another meeting's rotation.
function readVisitorNarrative(profile: unknown): CharacterNarrativeProfile | undefined {
	if (!isObject(profile) || !isObject(profile.narrative)) return undefined;
	const { voiceExamples, lie, discomfortRegister, programRelationship, lostThing, cleanTimeStart } =
		profile.narrative;
	if (
		!Array.isArray(voiceExamples) || voiceExamples.length !== 3 ||
		!voiceExamples.every(isNonEmptyString) || !isNonEmptyString(lie) ||
		!isNonEmptyString(discomfortRegister) || !isNonEmptyString(programRelationship) ||
		!isNonEmptyString(lostThing) || !isNonEmptyString(cleanTimeStart) ||
		!Number.isFinite(Date.parse(cleanTimeStart))
	) return undefined;
	return {
		voiceExamples: [voiceExamples[0], voiceExamples[1], voiceExamples[2]],
		lie,
		discomfortRegister,
		programRelationship,
		lostThing,
		cleanTimeStart: new Date(cleanTimeStart)
	};
}

function seatHistory(participant: MeetingParticipantSeed) {
	const returning = participant.tier === 'pool' || participant.tier === 'regular';
	return {
		prior_regular: participant.tier === 'regular' && participant.meetingCount > 0,
		prior_appearances: returning ? participant.meetingCount : 0
	};
}

function mapMeetingParticipantRow(row: unknown): MeetingParticipant | null {
	if (!isObject(row)) return null;
	const character = isObject(row.characters) ? row.characters : null;
	if (!character) return null;

	const introStyle = asString(character.intro_style);
	const coreId = (introStyle && CORE_CHARACTERS.find((entry) => entry.id === introStyle)?.id) ?? null;
	const coreCharacter =
		(coreId ? CORE_CHARACTERS.find((entry) => entry.id === coreId) : null) ??
		CORE_CHARACTERS.find((entry) => entry.name === asString(character.name));

	const fallbackId = asString(character.id) ?? '';
	const fallbackName = asString(character.name) ?? '';
	const fallbackTier = (asString(character.tier) as MeetingParticipant['tier']) ?? 'visitor';
	const fallbackStatus = (asString(character.status) as MeetingParticipant['status']) ?? 'active';
	const cleanTime = cleanTimeLabelFromRow(character, coreCharacter?.cleanTime ?? '24 hours');
	const narrative = readVisitorNarrative(character.profile_evolved);
	const prior = asNumber(row.prior_appearances) ?? 0;
	const returning = narrative && fallbackTier === 'visitor' && prior > 0;
	const returnTier = prior >= 5 || row.prior_regular === true ? 'regular' : 'pool';
	const tier = coreCharacter?.tier ?? (returning ? returnTier : fallbackTier);

	return {
		...(coreCharacter ?? narrative),
		id: introStyle ?? coreCharacter?.id ?? fallbackId,
		name: coreCharacter?.name ?? fallbackName,
		tier,
		status: coreCharacter?.status ?? fallbackStatus,
		archetype: coreCharacter?.archetype ?? (asString(character.archetype) ?? ''),
		wound: coreCharacter?.wound ?? (asString(character.wound) ?? ''),
		contradiction: coreCharacter?.contradiction ?? (asString(character.contradiction) ?? ''),
		voice: coreCharacter?.voice ?? (asString(character.voice) ?? ''),
		quirk: coreCharacter?.quirk ?? (asString(character.quirk) ?? ''),
		color: coreCharacter?.color ?? (asString(character.color) ?? ''),
		avatar: coreCharacter?.avatar ?? (asString(character.avatar) ?? ''),
		cleanTime,
		meetingCount: narrative ? prior : (asNumber(character.meeting_count) ?? coreCharacter?.meetingCount ?? 0),
		lastSeenAt: asNullableString(character.last_seen_at) ?? coreCharacter?.lastSeenAt ?? null,
		role: (asString(row.role) as MeetingParticipant['role']) ?? 'quiet_presence',
		isVisitor: tier === 'visitor',
		seatOrder: asNumber(row.seat_order) ?? Number.NaN,
		sharesCount: asNumber(row.shares_count) ?? 0
	};
}

function mapCallbackRecordRow(row: unknown): CallbackRecord {
	const record = isObject(row) ? row : {};
	return {
		id: asString(record.id) ?? '',
		originShareId: asString(record.origin_share_id) ?? '',
		characterId: asString(record.character_id) ?? '',
		originalText: asString(record.original_text) ?? '',
		callbackType: asString(record.callback_type) as CallbackRecord['callbackType'],
		scope: asString(record.scope) as CallbackRecord['scope'],
		potentialScore: asNumber(record.potential_score) ?? Number.NaN,
		timesReferenced: asNumber(record.times_referenced) ?? Number.NaN,
		lastReferencedAt: asNullableString(record.last_referenced_at) ?? null,
		status: asString(record.status) as CallbackRecord['status'],
		parentCallbackId: asNullableString(record.parent_callback_id) ?? null
	};
}

function mapOwnedCallback(row: unknown, userId: string): CallbackRecord | null {
	const source = isObject(row) ? row.shares : null;
	if (!isObject(source) || !isObject(source.meetings) || source.meetings.user_id !== userId) {
		return null;
	}
	const callback = mapCallbackRecordRow(row);
	if (typeof source.created_at === 'string' && Number.isFinite(Date.parse(source.created_at))) {
		callback.originCreatedAt = source.created_at;
	}
	return callback;
}

export function createDatabaseAdapter(options: DatabaseAdapterOptions = {}): DatabasePort {
	const supabase = options.supabase ?? createSupabaseServiceRoleClient();
	let characterMapsPromise: Promise<SeamResult<CharacterMaps>> | null = null;

	function mapCharacterIdToDomainId(maps: CharacterMaps, characterId: string | null): string | null {
		if (characterId === null) return null;
		return maps.domainIdByDbId.get(characterId) ?? characterId;
	}

	async function loadCharacterMaps(method: keyof DatabasePort): Promise<SeamResult<CharacterMaps>> {
		const coreNames = CORE_CHARACTERS.map((character) => character.name);
		const existingResponse = (await supabase
			.from('characters')
			.select('id, name, intro_style')
			.in('name', coreNames)) as QueryResponseLike<unknown[]>;
		if (existingResponse.error) return mapUpstreamError(method, existingResponse);
		if (!Array.isArray(existingResponse.data)) {
			return err(SeamErrorCodes.CONTRACT_VIOLATION, 'characters lookup response is not an array', {
				method,
				provider: 'supabase'
			});
		}

		const existingNames = new Set(
			existingResponse.data
				.map((row) => (isObject(row) ? asString(row.name) : undefined))
				.filter((name): name is string => isNonEmptyString(name))
		);
		const missingProfiles = CORE_CHARACTERS.filter((character) => !existingNames.has(character.name));
		if (missingProfiles.length > 0) {
			const today = new Date().toISOString().slice(0, 10);
			const insertResponse = (await supabase
				.from('characters')
				.insert(
					missingProfiles.map((character) => ({
						name: character.name,
						tier: character.tier,
						archetype: character.archetype,
						clean_time_start: today,
						voice: character.voice,
						wound: character.wound,
						contradiction: character.contradiction,
						quirk: character.quirk,
						color: character.color,
						avatar: character.avatar,
						intro_style: character.id
					}))
				)
				.select('id, name, intro_style')) as QueryResponseLike<unknown[]>;
			if (insertResponse.error) return mapUpstreamError(method, insertResponse);
		}

		const finalResponse = (await supabase
			.from('characters')
			.select('id, name, intro_style')
			.in('name', coreNames)) as QueryResponseLike<unknown[]>;
		if (finalResponse.error) return mapUpstreamError(method, finalResponse);
		if (!Array.isArray(finalResponse.data)) {
			return err(SeamErrorCodes.CONTRACT_VIOLATION, 'characters final lookup response is not an array', {
				method,
				provider: 'supabase'
			});
		}

		const dbIdByDomainId = new Map<string, string>();
		const domainIdByDbId = new Map<string, string>();

		for (const row of finalResponse.data) {
			if (!isObject(row)) continue;
			const dbId = asString(row.id);
			const introStyle = asString(row.intro_style);
			const name = asString(row.name);
			if (!isNonEmptyString(dbId) || (!isNonEmptyString(introStyle) && !isNonEmptyString(name))) continue;
			const domainId = introStyle ?? (name ? CORE_CHARACTER_ID_BY_NAME.get(name) : undefined);
			if (!domainId) continue;
			dbIdByDomainId.set(domainId, dbId);
			domainIdByDbId.set(dbId, domainId);
		}

		return ok({ dbIdByDomainId, domainIdByDbId });
	}

	async function getCharacterMaps(method: keyof DatabasePort): Promise<SeamResult<CharacterMaps>> {
		if (characterMapsPromise === null) {
			characterMapsPromise = loadCharacterMaps(method);
		}

		const mapsResult = await characterMapsPromise;
		if (!mapsResult.ok) {
			characterMapsPromise = null;
		}
		return mapsResult;
	}

	async function resolveDbCharacterId(
		method: keyof DatabasePort,
		characterId: string
	): Promise<SeamResult<string>> {
		if (isUuidLike(characterId)) return ok(characterId);

		const mapsResult = await getCharacterMaps(method);
		if (!mapsResult.ok) return mapsResult;

		let mapped = mapsResult.value.dbIdByDomainId.get(characterId);
		if (!mapped && CORE_CHARACTER_NAME_BY_ID.has(characterId)) {
			// Character rows can be seeded or repaired after process start. Refresh once before failing.
			characterMapsPromise = null;
			const refreshedMapsResult = await getCharacterMaps(method);
			if (!refreshedMapsResult.ok) return refreshedMapsResult;
			mapped = refreshedMapsResult.value.dbIdByDomainId.get(characterId);
		}
		if (mapped) {
			if (!isUuidLike(mapped)) {
				return err(
					SeamErrorCodes.CONTRACT_VIOLATION,
					`Resolved character ID is not a UUID: ${mapped}`,
					{ method, provider: 'supabase' }
				);
			}
			return ok(mapped);
		}

		const coreName = CORE_CHARACTER_NAME_BY_ID.get(characterId);
		const directLookup = (await supabase
			.from('characters')
			.select('id, intro_style')
			.eq('intro_style', characterId)
			.maybeSingle()) as QueryResponseLike;
		if (directLookup.error) return mapUpstreamError(method, directLookup);
		if (isObject(directLookup.data) && isNonEmptyString(directLookup.data.id)) {
			return ok(directLookup.data.id);
		}

		return err(SeamErrorCodes.INPUT_INVALID, `Unknown characterId: ${characterId}`, {
			method,
			provider: 'supabase',
			expectedCoreName: coreName ?? null
		});
	}

	async function loadMeetingParticipantsInternal(
		method: keyof DatabasePort,
		meetingId: string
	): Promise<SeamResult<MeetingParticipant[]>> {
		const response = (await supabase
			.from('meeting_participants')
			.select(PARTICIPANT_PROJECTION)
			.eq('meeting_id', meetingId)
			.order('seat_order', { ascending: true })) as QueryResponseLike<unknown[]>;

		if (response.error) return mapUpstreamError(method, response);
		if (!Array.isArray(response.data)) {
			return err(SeamErrorCodes.CONTRACT_VIOLATION, 'meeting participants response is not an array', {
				method,
				provider: 'supabase'
			});
		}

		const participants = response.data
			.map((row) => mapMeetingParticipantRow(row))
			.filter((participant): participant is MeetingParticipant => participant !== null);
		if (!participants.every((participant) => validateMeetingParticipant(participant))) {
			return err(SeamErrorCodes.CONTRACT_VIOLATION, 'meeting participants violate MeetingParticipant[]', {
				method,
				provider: 'supabase'
			});
		}
		return ok(participants);
	}

	async function createVisitorCharacter(
		method: keyof DatabasePort,
		participant: MeetingParticipantSeed
	): Promise<SeamResult<string>> {
		if (!validateCharacterNarrativeFields(participant).ok || !participant.cleanTimeStart) {
			return err(SeamErrorCodes.INPUT_INVALID, 'Missing visitor narrative fields');
		}
		const response = (await supabase
			.from('characters')
			.insert({
				name: participant.name,
				tier: participant.tier,
				archetype: participant.archetype,
				clean_time_start: participant.cleanTimeStart.toISOString().slice(0, 10),
				voice: participant.voice,
				wound: participant.wound,
				contradiction: participant.contradiction,
				quirk: participant.quirk,
				color: participant.color,
				avatar: participant.avatar,
				status: participant.status,
				// Leave intro_style empty so shares, callbacks and seats all resolve
				// to this row's UUID, never a temporary generated visitor label.
				intro_style: null,
				profile_evolved: {
					narrative: {
						voiceExamples: participant.voiceExamples,
						lie: participant.lie,
						discomfortRegister: participant.discomfortRegister,
						programRelationship: participant.programRelationship,
						lostThing: participant.lostThing,
						cleanTimeStart: participant.cleanTimeStart.toISOString()
					},
					cleanTimeLabel: participant.cleanTime,
					sourceParticipantId: participant.id,
					isVisitor: participant.isVisitor
				}
			})
			.select('id')
			.single()) as QueryResponseLike;
		if (response.error) return mapUpstreamError(method, response);
		const dbId = isObject(response.data) ? asString(response.data.id) : undefined;
		if (!isNonEmptyString(dbId)) {
			return err(SeamErrorCodes.CONTRACT_VIOLATION, 'visitor insert did not return a valid id', {
				method,
				provider: 'supabase'
			});
		}
		return ok(dbId);
	}

	return {
		async getUserById(userId) {
			if (!isNonEmptyString(userId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid userId');
			}

			const response = (await supabase
				.from('users')
				.select('id, display_name, clean_time, meeting_count, first_meeting_at, last_meeting_at')
				.eq('id', userId)
				.maybeSingle()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('getUserById', response);
			if (response.data === null) {
				return err(SeamErrorCodes.NOT_FOUND, 'getUserById record not found', {
					method: 'getUserById',
					provider: 'supabase'
				});
			}

			const profile = mapUserProfileRow(response.data);
			if (!validateUserProfile(profile)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getUserById response violates UserProfile');
			}

			return ok(profile);
		},

		async ensureUserProfile(input: EnsureUserProfileInput) {
			if (!validateEnsureUserProfileInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid ensureUserProfile input');
			}

			const existingResponse = (await supabase
				.from('users')
				.select('id, display_name, clean_time, meeting_count, first_meeting_at, last_meeting_at, is_anonymous')
				.eq('id', input.id)
				.maybeSingle()) as QueryResponseLike;

			if (existingResponse.error) return mapUpstreamError('ensureUserProfile', existingResponse);

			if (existingResponse.data !== null) {
				const existingProfile = mapUserProfileRow(existingResponse.data);
				if (!validateUserProfile(existingProfile)) {
					return err(
						SeamErrorCodes.CONTRACT_VIOLATION,
						'ensureUserProfile existing row violates UserProfile'
					);
				}

				const existingIsAnonymous = mapIsAnonymousRowValue(existingResponse.data);
				if (existingIsAnonymous === null) {
					return err(
						SeamErrorCodes.CONTRACT_VIOLATION,
						'ensureUserProfile existing row missing is_anonymous flag'
					);
				}

				if (existingIsAnonymous && !input.isAnonymous) {
					const updateResponse = (await supabase
						.from('users')
						.update({ is_anonymous: false })
						.eq('id', input.id)
						.select('id, display_name, clean_time, meeting_count, first_meeting_at, last_meeting_at')
						.single()) as QueryResponseLike;

					if (updateResponse.error) return mapUpstreamError('ensureUserProfile', updateResponse);

					const updatedProfile = mapUserProfileRow(updateResponse.data);
					if (!validateUserProfile(updatedProfile)) {
						return err(
							SeamErrorCodes.CONTRACT_VIOLATION,
							'ensureUserProfile updated row violates UserProfile'
						);
					}

					return ok(updatedProfile);
				}

				return ok(existingProfile);
			}

			const insertResponse = (await supabase
				.from('users')
				.insert({
					id: input.id,
					display_name: input.displayName,
					clean_time: input.cleanTime ?? null,
					is_anonymous: input.isAnonymous
				})
				.select('id, display_name, clean_time, meeting_count, first_meeting_at, last_meeting_at')
				.single()) as QueryResponseLike;

			if (insertResponse.error) {
				if (asString(insertResponse.error.code) === '23505') {
					const retryReadResponse = (await supabase
						.from('users')
						.select('id, display_name, clean_time, meeting_count, first_meeting_at, last_meeting_at, is_anonymous')
						.eq('id', input.id)
						.maybeSingle()) as QueryResponseLike;
					if (retryReadResponse.error) return mapUpstreamError('ensureUserProfile', retryReadResponse);
					if (retryReadResponse.data === null) {
						return err(SeamErrorCodes.CONTRACT_VIOLATION, 'ensureUserProfile race retry missing row');
					}

					const retryIsAnonymous = mapIsAnonymousRowValue(retryReadResponse.data);
					if (retryIsAnonymous === null) {
						return err(
							SeamErrorCodes.CONTRACT_VIOLATION,
							'ensureUserProfile race retry missing is_anonymous flag'
						);
					}
					if (retryIsAnonymous && !input.isAnonymous) {
						const updateResponse = (await supabase
							.from('users')
							.update({ is_anonymous: false })
							.eq('id', input.id)
							.select('id, display_name, clean_time, meeting_count, first_meeting_at, last_meeting_at')
							.single()) as QueryResponseLike;

						if (updateResponse.error) return mapUpstreamError('ensureUserProfile', updateResponse);
						const updatedProfile = mapUserProfileRow(updateResponse.data);
						if (!validateUserProfile(updatedProfile)) {
							return err(
								SeamErrorCodes.CONTRACT_VIOLATION,
								'ensureUserProfile race retry updated row violates UserProfile'
							);
						}
						return ok(updatedProfile);
					}

					const retriedProfile = mapUserProfileRow(retryReadResponse.data);
					if (!validateUserProfile(retriedProfile)) {
						return err(
							SeamErrorCodes.CONTRACT_VIOLATION,
							'ensureUserProfile race retry violates UserProfile'
						);
					}
					return ok(retriedProfile);
				}
				return mapUpstreamError('ensureUserProfile', insertResponse);
			}

			const insertedProfile = mapUserProfileRow(insertResponse.data);
			if (!validateUserProfile(insertedProfile)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'ensureUserProfile insert violates UserProfile');
			}

			return ok(insertedProfile);
		},

		async createMeeting(input) {
			if (!validateCreateMeetingInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid createMeeting input');
			}

			const response = (await supabase
				.from('meetings')
				.insert({
					user_id: input.userId,
					topic: input.topic,
					user_mood: input.userMood,
					user_mind: input.userMind ?? null,
					user_display_name: input.userDisplayName ?? null,
					user_clean_time: input.userCleanTime ?? null,
					listening_only: input.listeningOnly
				})
				.select(
					'id, user_id, topic, user_mood, user_mind, user_display_name, user_clean_time, listening_only, started_at, ended_at'
				)
				.single()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('createMeeting', response);

			const meeting = mapMeetingRecordRow(response.data);
			if (!validateMeetingRecord(meeting)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'createMeeting response violates MeetingRecord');
			}

			return ok(meeting);
		},

		async getOwnedMeeting(input: GetOwnedMeetingInput) {
			if (!validateGetOwnedMeetingInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid getOwnedMeeting input');
			}

			const response = (await supabase
				.from('meetings')
				.select(
					'id, user_id, topic, user_mood, user_mind, user_display_name, user_clean_time, listening_only, started_at, ended_at'
				)
				.eq('id', input.meetingId)
				.eq('user_id', input.userId)
				.maybeSingle()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('getOwnedMeeting', response);
			if (response.data === null) {
				return err(SeamErrorCodes.NOT_FOUND, 'Meeting not found', {
					method: 'getOwnedMeeting',
					provider: 'supabase'
				});
			}

			const meeting = mapMeetingRecordRow(response.data);
			if (!validateMeetingRecord(meeting)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getOwnedMeeting response violates MeetingRecord');
			}

			return ok(meeting);
		},

		async saveMeetingParticipants(input) {
			if (
				!isObject(input) ||
				!isNonEmptyString(input.meetingId) ||
				!Array.isArray(input.participants) ||
				!input.participants.every((participant) => validateMeetingParticipantSeed(participant))
			) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid saveMeetingParticipants input');
			}

			const existingParticipants = await loadMeetingParticipantsInternal(
				'saveMeetingParticipants',
				input.meetingId
			);
			if (!existingParticipants.ok) return existingParticipants;
			if (existingParticipants.value.length > 0) {
				return existingParticipants;
			}

			const participants = [...input.participants].sort((left, right) => left.seatOrder - right.seatOrder);
			const persistedRows: Array<{
				meeting_id: string;
				character_id: string;
				role: MeetingParticipant['role'];
				seat_order: number;
				prior_appearances: number;
				prior_regular: boolean;
				shares_count: number;
			}> = [];

			for (const participant of participants) {
				const identity = participant.isVisitor
					? await createVisitorCharacter('saveMeetingParticipants', participant)
					: await resolveDbCharacterId('saveMeetingParticipants', participant.id);
				if (!identity.ok) return identity;

				persistedRows.push({
					meeting_id: input.meetingId,
					character_id: identity.value,
					role: participant.role,
					seat_order: participant.seatOrder,
					...seatHistory(participant),
					shares_count: 0
				});
			}

			const insertResponse = (await supabase.from('meeting_participants').insert(persistedRows)) as QueryResponseLike;
			if (insertResponse.error) return mapUpstreamError('saveMeetingParticipants', insertResponse);

			return loadMeetingParticipantsInternal('saveMeetingParticipants', input.meetingId);
		},

		async getCompletedRosters(input) {
			if (!validateRosterHistoryInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid roster history input');
			}
			// A left embed preserves quiet seats. Only score 7 means connection in
			// scoreSignificance. Higher scores mark disclosures and crises.
			const response = (await supabase
				.from('meetings')
				.select(
					`id, user_id, ended_at, meeting_participants(${PARTICIPANT_PROJECTION}),` +
					'breakthroughs:shares(meeting_id,character_id,is_user_share,significance_score)'
				)
				.eq('user_id', input.userId)
				.eq('breakthroughs.is_user_share', false)
				.eq('breakthroughs.significance_score', 7)
				.lt('ended_at', input.before)
				.order('ended_at', { ascending: false })
				.order('id', { ascending: false })
				.limit(ROSTER_HISTORY_LIMIT)) as QueryResponseLike<unknown[]>;
			if (response.error) return mapUpstreamError('getCompletedRosters', response);
			const rosters = Array.isArray(response.data) && response.data.map((row) => {
				if (!isObject(row) || !Array.isArray(row.meeting_participants) || !Array.isArray(row.breakthroughs)) {
					return null;
				}
				const participants = row.meeting_participants.map((seat: unknown) =>
					isObject(seat) && seat.meeting_id === row.id ? mapMeetingParticipantRow(seat) : null
				);
				const seated = new Set(participants.map((p) => p?.id));
				const connections = new Set<string>();
				for (const share of row.breakthroughs) {
					if (
						isObject(share) && share.meeting_id === row.id &&
						share.is_user_share === false && share.significance_score === 7 &&
						isNonEmptyString(share.character_id) && seated.has(share.character_id)
					) {
						connections.add(share.character_id);
					}
				}
				return {
					meetingId: row.id,
					userId: row.user_id,
					endedAt: row.ended_at,
					participants,
					breakthroughCharacterIds: [...connections]
				};
			});
			if (!validateCompletedRosters(rosters, input)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Invalid completed rosters');
			}
			for (const roster of rosters) {
				roster.participants.sort((a, b) => a.seatOrder - b.seatOrder);
			}
			return ok(rosters);
		},

		async getMeetingParticipants(meetingId) {
			if (!isNonEmptyString(meetingId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}

			return loadMeetingParticipantsInternal('getMeetingParticipants', meetingId);
		},

		async appendShare(input) {
			if (!validateAppendShareInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid appendShare input');
			}

			let dbCharacterId = input.characterId;
			if (isNonEmptyString(dbCharacterId)) {
				const resolved = await resolveDbCharacterId('appendShare', dbCharacterId);
				if (!resolved.ok) return resolved;
				dbCharacterId = resolved.value;
			}

			const response = (await supabase
				.from('shares')
				.insert({
					meeting_id: input.meetingId,
					character_id: dbCharacterId,
					is_user_share: input.isUserShare,
					content: input.content,
					significance_score: input.significanceScore,
					sequence_order: input.sequenceOrder,
					interaction_type: input.interactionType
				})
				.select(SHARE_PROJECTION)
				.single()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('appendShare', response);

			if (dbCharacterId) {
				const participantRow = (await supabase
					.from('meeting_participants')
					.select('shares_count')
					.eq('meeting_id', input.meetingId)
					.eq('character_id', dbCharacterId)
					.maybeSingle()) as QueryResponseLike;
				if (participantRow.error) return mapUpstreamError('appendShare', participantRow);
				if (isObject(participantRow.data)) {
					const nextSharesCount = (asNumber(participantRow.data.shares_count) ?? 0) + 1;
					const participantUpdate = (await supabase
						.from('meeting_participants')
						.update({ shares_count: nextSharesCount })
						.eq('meeting_id', input.meetingId)
						.eq('character_id', dbCharacterId)
						.select('meeting_id')
						.maybeSingle()) as QueryResponseLike;
					if (participantUpdate.error) return mapUpstreamError('appendShare', participantUpdate);
				}
			}

			const share = mapShareRecordRow(response.data);
			if (share.characterId !== null) {
				const mapsResult = await getCharacterMaps('appendShare');
				if (!mapsResult.ok) return mapsResult;
				share.characterId = mapCharacterIdToDomainId(mapsResult.value, share.characterId);
			}
			if (!validateShareRecord(share)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'appendShare response violates ShareRecord');
			}

			return ok(share);
		},

		async getHeavyMemory(userId) {
			if (!isNonEmptyString(userId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid userId');
			}

			const response = (await supabase
				.from('shares')
				.select(`${SHARE_PROJECTION}, meetings!inner(user_id)`)
				.eq('meetings.user_id', userId)
				.order('created_at', { ascending: false })
				.limit(500)) as QueryResponseLike<unknown[]>;

			if (response.error) return mapUpstreamError('getHeavyMemory', response);
			if (!Array.isArray(response.data)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getHeavyMemory response is not ShareRecord[]');
			}

			const shares = response.data.map((row) => mapShareRecordRow(row));
			const mapsResult = await getCharacterMaps('getHeavyMemory');
			if (!mapsResult.ok) return mapsResult;
			for (const share of shares) {
				share.characterId = mapCharacterIdToDomainId(mapsResult.value, share.characterId);
			}
			if (!shares.every((share) => validateShareRecord(share))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getHeavyMemory response violates ShareRecord[]');
			}

			return ok(shares);
		},

		async getShareById(shareId) {
			if (!isNonEmptyString(shareId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid shareId');
			}

			const response = (await supabase
				.from('shares')
				.select(SHARE_PROJECTION)
				.eq('id', shareId)
				.maybeSingle()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('getShareById', response);
			if (response.data === null) {
				return err(SeamErrorCodes.NOT_FOUND, 'getShareById record not found', {
					method: 'getShareById',
					provider: 'supabase'
				});
			}

			const share = mapShareRecordRow(response.data);
			if (share.characterId !== null) {
				const mapsResult = await getCharacterMaps('getShareById');
				if (!mapsResult.ok) return mapsResult;
				share.characterId = mapCharacterIdToDomainId(mapsResult.value, share.characterId);
			}
			if (!validateShareRecord(share)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getShareById response violates ShareRecord');
			}

			return ok(share);
		},

		async getMeetingShares(meetingId) {
			if (!isNonEmptyString(meetingId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}

			const response = (await supabase
				.from('shares')
				.select(SHARE_PROJECTION)
				.eq('meeting_id', meetingId)
				.order('sequence_order', { ascending: true })
				.order('created_at', { ascending: true })) as QueryResponseLike<unknown[]>;

			if (response.error) return mapUpstreamError('getMeetingShares', response);
			if (!Array.isArray(response.data)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getMeetingShares response is not ShareRecord[]');
			}

			const shares = response.data.map((row) => mapShareRecordRow(row));
			const mapsResult = await getCharacterMaps('getMeetingShares');
			if (!mapsResult.ok) return mapsResult;
			for (const share of shares) {
				share.characterId = mapCharacterIdToDomainId(mapsResult.value, share.characterId);
			}
			if (!shares.every((share) => validateShareRecord(share))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getMeetingShares response violates ShareRecord[]');
			}

			return ok(shares);
		},

		async updateMeetingPhase(meetingId, phaseState) {
			if (!isNonEmptyString(meetingId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}

			const serializedPhaseState = serializeMeetingPhaseState(phaseState);
			if (!serializedPhaseState.ok) return serializedPhaseState;

			const response = (await supabase
				.from('meetings')
				.update({
					phase_state: serializedPhaseState.value
				})
				.eq('id', meetingId)
				.select('id')
				.maybeSingle()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('updateMeetingPhase', response);
			if (response.data === null) {
				return err(SeamErrorCodes.NOT_FOUND, 'updateMeetingPhase record not found', {
					method: 'updateMeetingPhase',
					provider: 'supabase'
				});
			}

			return ok(undefined);
		},

		async getMeetingPhase(meetingId) {
			if (!isNonEmptyString(meetingId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid meetingId');
			}

			const response = (await supabase
				.from('meetings')
				.select('phase_state')
				.eq('id', meetingId)
				.maybeSingle()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('getMeetingPhase', response);
			if (response.data === null) {
				return err(SeamErrorCodes.NOT_FOUND, 'getMeetingPhase record not found', {
					method: 'getMeetingPhase',
					provider: 'supabase',
					meetingId
				});
			}
			if (!isObject(response.data)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getMeetingPhase response is not an object');
			}

			const rawPhaseState = response.data.phase_state;
			if (rawPhaseState === null || rawPhaseState === undefined) {
				return ok(null);
			}

			const phaseStateResult = mapMeetingPhaseStateValue(rawPhaseState);
			if (!phaseStateResult) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getMeetingPhase response violates MeetingPhaseState');
			}

			return ok(phaseStateResult);
		},

		async createCallback(input) {
			if (!validateCreateCallbackInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid createCallback input');
			}

			const resolvedCharacterId = await resolveDbCharacterId('createCallback', input.characterId);
			if (!resolvedCharacterId.ok) return resolvedCharacterId;

			const response = (await supabase
				.from('callbacks')
				.insert({
					origin_share_id: input.originShareId,
					character_id: resolvedCharacterId.value,
					original_text: input.originalText,
					callback_type: input.callbackType,
					scope: input.scope,
					potential_score: input.potentialScore,
					parent_callback_id: input.parentCallbackId ?? null
				})
				.select(
					'id, origin_share_id, character_id, original_text, callback_type, scope, potential_score, times_referenced, last_referenced_at, status, parent_callback_id'
				)
				.single()) as QueryResponseLike;

			if (response.error) return mapUpstreamError('createCallback', response);

			const callback = mapCallbackRecordRow(response.data);
			const mapsResult = await getCharacterMaps('createCallback');
			if (!mapsResult.ok) return mapsResult;
			callback.characterId = mapCharacterIdToDomainId(mapsResult.value, callback.characterId) ?? '';
			if (!validateCallbackRecord(callback)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'createCallback response violates CallbackRecord');
			}

			return ok(callback);
		},

		async getActiveCallbacks(input) {
			if (!validateCallbackLookup(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid getActiveCallbacks input');
			}

			const resolvedCharacterId = await resolveDbCharacterId('getActiveCallbacks', input.characterId);
			if (!resolvedCharacterId.ok) return resolvedCharacterId;

			// Both embedded joins must be inner. Otherwise the owner filter only hides the
			// nested meeting and the parent callback can still reach the prompt or aging pass.
			const ranked = async (statuses: CallbackRecord['status'][], limit: number) =>
				(await supabase
					.from('callbacks')
					.select(
						'id, origin_share_id, character_id, original_text, callback_type, scope, potential_score, times_referenced, last_referenced_at, status, parent_callback_id, shares!inner(created_at, meetings!inner(user_id))'
					)
					.in('status', statuses)
					.or(`character_id.eq.${resolvedCharacterId.value},scope.eq.room`)
					.eq('shares.meetings.user_id', input.userId)
					.order('potential_score', { ascending: false })
					.order('times_referenced', { ascending: false })
					.limit(limit)) as QueryResponseLike<unknown[]>;

			// Reserve two prompt windows of active material within the 30-row budget.
			// Dormant callbacks compete only with each other for the remaining six rows.
			const [active, dormant] = await Promise.all([
				ranked(['active', 'legend'], 24),
				ranked(['stale', 'retired'], 6)
			]);
			if (active.error) return mapUpstreamError('getActiveCallbacks', active);
			if (dormant.error) return mapUpstreamError('getActiveCallbacks', dormant);
			if (!Array.isArray(active.data) || !Array.isArray(dormant.data)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getActiveCallbacks response is not CallbackRecord[]');
			}

			const callbacks: CallbackRecord[] = [];
			for (const row of [...active.data, ...dormant.data]) {
				const callback = mapOwnedCallback(row, input.userId);
				if (!callback) {
					return err(SeamErrorCodes.CONTRACT_VIOLATION, 'Missing or unexpected callback owner');
				}
				callbacks.push(callback);
			}
			const mapsResult = await getCharacterMaps('getActiveCallbacks');
			if (!mapsResult.ok) return mapsResult;
			for (const callback of callbacks) {
				callback.characterId = mapCharacterIdToDomainId(mapsResult.value, callback.characterId) ?? '';
			}
			if (!callbacks.every((callback) => validateCallbackRecord(callback))) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'getActiveCallbacks response violates CallbackRecord[]');
			}

			// A status change between reads can return the same line twice. Keep the
			// more restrictive status and only offer or age that callback once.
			return ok([...new Map(callbacks.map((callback) => [callback.id, callback])).values()]);
		},

		async markCallbackReferenced(callbackId) {
			if (!isNonEmptyString(callbackId)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid callbackId');
			}

			const currentResponse = (await supabase
				.from('callbacks')
				.select(
					'id, origin_share_id, character_id, original_text, callback_type, scope, potential_score, times_referenced, last_referenced_at, status, parent_callback_id'
				)
				.eq('id', callbackId)
				.maybeSingle()) as QueryResponseLike;
			if (currentResponse.error) return mapUpstreamError('markCallbackReferenced', currentResponse);
			if (currentResponse.data === null) {
				return err(SeamErrorCodes.NOT_FOUND, 'markCallbackReferenced record not found', {
					method: 'markCallbackReferenced',
					provider: 'supabase'
				});
			}

			const current = mapCallbackRecordRow(currentResponse.data);
			if (!validateCallbackRecord(current)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'markCallbackReferenced source violates CallbackRecord');
			}

			const nextTimesReferenced = current.timesReferenced + 1;
			const updateResponse = (await supabase
				.from('callbacks')
				.update({
					times_referenced: nextTimesReferenced,
					last_referenced_at: new Date().toISOString()
				})
				.eq('id', callbackId)
				.select(
					'id, origin_share_id, character_id, original_text, callback_type, scope, potential_score, times_referenced, last_referenced_at, status, parent_callback_id'
				)
				.single()) as QueryResponseLike;
			if (updateResponse.error) return mapUpstreamError('markCallbackReferenced', updateResponse);

			const callback = mapCallbackRecordRow(updateResponse.data);
			const mapsResult = await getCharacterMaps('markCallbackReferenced');
			if (!mapsResult.ok) return mapsResult;
			callback.characterId = mapCharacterIdToDomainId(mapsResult.value, callback.characterId) ?? '';
			if (!validateCallbackRecord(callback)) {
				return err(
					SeamErrorCodes.CONTRACT_VIOLATION,
					'markCallbackReferenced response violates CallbackRecord'
				);
			}

			return ok(callback);
		},

		async completeMeeting(input) {
			if (!validateCompleteMeetingInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid completeMeeting input');
			}

			const response = (await supabase
				.from('meetings')
				.update({
					ended_at: new Date().toISOString(),
					summary: input.summary,
					notable_moments: input.notableMoments ?? null
				})
				.eq('id', input.meetingId)
				.select(
					'id, user_id, topic, user_mood, user_mind, user_display_name, user_clean_time, listening_only, started_at, ended_at'
				)
				.single()) as QueryResponseLike;
			if (response.error) return mapUpstreamError('completeMeeting', response);

			const meeting = mapMeetingRecordRow(response.data);
			if (!validateMeetingRecord(meeting)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'completeMeeting response violates MeetingRecord');
			}

			return ok(meeting);
		},

		async updateCallback(input) {
			if (!validateUpdateCallbackInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid updateCallback input');
			}

			const payload: Record<string, unknown> = {};
			if (input.updates.timesReferenced !== undefined) {
				payload.times_referenced = input.updates.timesReferenced;
			}
			if (input.updates.lastReferencedAt !== undefined) {
				payload.last_referenced_at = input.updates.lastReferencedAt;
			}
			if (input.updates.status !== undefined) {
				payload.status = input.updates.status;
			}
			if (input.updates.scope !== undefined) {
				payload.scope = input.updates.scope;
			}

			const response = (await supabase
				.from('callbacks')
				.update(payload)
				.eq('id', input.id)
				.select(
					'id, origin_share_id, character_id, original_text, callback_type, scope, potential_score, times_referenced, last_referenced_at, status, parent_callback_id'
				)
				.single()) as QueryResponseLike;
			if (response.error) return mapUpstreamError('updateCallback', response);

			const callback = mapCallbackRecordRow(response.data);
			const mapsResult = await getCharacterMaps('updateCallback');
			if (!mapsResult.ok) return mapsResult;
			callback.characterId = mapCharacterIdToDomainId(mapsResult.value, callback.characterId) ?? '';
			if (!validateCallbackRecord(callback)) {
				return err(SeamErrorCodes.CONTRACT_VIOLATION, 'updateCallback response violates CallbackRecord');
			}

			return ok(callback);
		},

		async getMeetingCountAfterDate(input) {
			if (!validateGetMeetingCountAfterDateInput(input)) {
				return err(SeamErrorCodes.INPUT_INVALID, 'Invalid getMeetingCountAfterDate input');
			}

			const response = (await supabase
				.from('meetings')
				.select('*', { count: 'exact', head: true })
				.eq('user_id', input.userId)
				.gt('started_at', input.startedAfter)) as QueryResponseLike;
			if (response.error) return mapUpstreamError('getMeetingCountAfterDate', response);
			if (typeof response.count !== 'number' || !Number.isInteger(response.count) || response.count < 0) {
				return err(
					SeamErrorCodes.CONTRACT_VIOLATION,
					'getMeetingCountAfterDate response did not include a valid count'
				);
			}

			return ok(response.count);
		}
	};
}
