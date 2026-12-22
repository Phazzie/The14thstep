import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { SeamErrorCodes } from '$lib/core/seam';
import { selectCharacters } from '$lib/core/character-selector';
import { CORE_CHARACTERS } from '$lib/core/characters';
import { MeetingPhase } from '$lib/core/types';
import type { ServiceRoleSupabaseClient } from '$lib/server/supabase';
import { createDatabaseAdapter } from './adapter';

interface QueryErrorLike {
	code?: string;
	message?: string;
	details?: string;
	hint?: string;
	status?: number;
}

interface QueryResponse {
	data: unknown;
	error: QueryErrorLike | null;
	status?: number;
	count?: number | null;
}

interface MockResponses {
	userMaybeSingle?: QueryResponse;
	userInsertSingle?: QueryResponse;
	userUpdateSingle?: QueryResponse;
	meetingSingle?: QueryResponse;
	meetingUpdateSingle?: QueryResponse;
	meetingMaybeSingle?: QueryResponse;
	meetingPhaseMaybeSingle?: QueryResponse;
	meetingPhaseUpdateMaybeSingle?: QueryResponse;
	meetingCountSelect?: QueryResponse;
	shareSingle?: QueryResponse;
	heavyMemorySelect?: QueryResponse;
	meetingParticipantsMaybeSingle?: QueryResponse;
	meetingParticipantsSelect?: QueryResponse;
	meetingParticipantsInsert?: QueryResponse;
	meetingParticipantsUpdateMaybeSingle?: QueryResponse;
	charactersSelect?: QueryResponse;
}

function createCallbackLookupChain(response: QueryResponse) {
	return {
		eq: () => ({
			maybeSingle: async () => response
		})
	};
}

function createCallbacksSelectChain(response: QueryResponse) {
	const secondOrderChain = {
		limit: async () => response
	};

	const firstOrderChain = {
		order: () => secondOrderChain
	};

	const eqChain = {
		order: () => firstOrderChain
	};

	return {
		in: () => ({
			or: () => ({
				eq: () => eqChain,
				order: () => firstOrderChain
			})
		})
	};
}

function defaultCharacterRows() {
	return CORE_CHARACTERS.map((character, index) => ({
		id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
		core_slug: character.id
	}));
}

function createHarness(responses: MockResponses = {}) {
	const meetingInsertSpy = vi.fn();
	const meetingUpdateSpy = vi.fn();
	const meetingSelectSpy = vi.fn();
	const meetingEqSpy = vi.fn();
	const shareInsertSpy = vi.fn();
	const userInsertSpy = vi.fn();
	const userUpdateSpy = vi.fn();

	const userMaybeSingle = responses.userMaybeSingle ?? { data: null, error: null, status: 200 };
	const userInsertSingle = responses.userInsertSingle ?? { data: null, error: null, status: 201 };
	const userUpdateSingle = responses.userUpdateSingle ?? { data: null, error: null, status: 200 };
	const meetingSingle = responses.meetingSingle ?? { data: null, error: null, status: 200 };
	const meetingUpdateSingle = responses.meetingUpdateSingle ?? {
		data: null,
		error: null,
		status: 200
	};
	const meetingCountSelect = responses.meetingCountSelect ?? {
		data: null,
		error: null,
		status: 200,
		count: 0
	};
	const meetingPhaseMaybeSingle = responses.meetingPhaseMaybeSingle ?? { data: null, error: null, status: 200 };
	const meetingPhaseUpdateMaybeSingle = responses.meetingPhaseUpdateMaybeSingle ?? {
		data: { id: 'meeting-1' },
		error: null,
		status: 200
	};
	const shareSingle = responses.shareSingle ?? { data: null, error: null, status: 200 };
	const heavyMemorySelect = responses.heavyMemorySelect ?? { data: [], error: null, status: 200 };
	const meetingParticipantsSelect = responses.meetingParticipantsSelect ?? {
		data: [],
		error: null,
		status: 200
	};
	const meetingParticipantsInsert = responses.meetingParticipantsInsert ?? {
		data: [],
		error: null,
		status: 201
	};
	const meetingParticipantsUpdateMaybeSingle = responses.meetingParticipantsUpdateMaybeSingle ?? {
		data: { meeting_id: 'meeting-1' },
		error: null,
		status: 200
	};
	const participantInsertSpy = vi.fn(() => meetingParticipantsInsert);
	const participantReadSpy = vi.fn(async () => meetingParticipantsSelect);
	const characterFilterSpy = vi.fn(async () =>
		responses.charactersSelect ?? { data: defaultCharacterRows(), error: null, status: 200 }
	);
	const characterSelectSpy = vi.fn(() => ({ in: characterFilterSpy }));
	const characterInsertSpy = vi.fn();
	const callbackInsertSpy = vi.fn(() => ({ select: () => ({ single: async () => shareSingle }) }));

	const supabase = {
		from: vi.fn((table: string) => {
			if (table === 'users') {
				return {
					select: () => ({
						eq: () => ({
							maybeSingle: async () => userMaybeSingle
						})
					}),
					insert: (payload: unknown) => {
						userInsertSpy(payload);
						return {
							select: () => ({
								single: async () => userInsertSingle
							})
						};
					},
					update: (payload: unknown) => {
						userUpdateSpy(payload);
						return {
							eq: () => ({
								select: () => ({
									single: async () => userUpdateSingle
								})
							})
						};
					}
				};
			}

			if (table === 'meetings') {
				return {
					insert: (payload: unknown) => {
						meetingInsertSpy(payload);
						return {
							select: (columns?: string) => {
								meetingSelectSpy(columns);
								return {
									single: async () => meetingSingle
								};
							}
						};
					},
					update: (payload: unknown) => {
						meetingUpdateSpy(payload);
						return {
							eq: (column: string, value: string) => {
								meetingEqSpy(column, value);
								return {
									select: (columns?: string) => {
										meetingSelectSpy(columns);
										return {
											single: async () => meetingUpdateSingle,
											maybeSingle: async () => meetingPhaseUpdateMaybeSingle
										};
									}
								};
							}
						};
					},
					select: (columns?: string) => {
						meetingSelectSpy(columns);
						return {
							eq: (firstCol: string, firstVal: string) => {
								meetingEqSpy(firstCol, firstVal);
								return {
									gt: async () => meetingCountSelect,
									maybeSingle: async () => meetingPhaseMaybeSingle,
									eq: (secondCol: string, secondVal: string) => {
										meetingEqSpy(secondCol, secondVal);
										return {
											maybeSingle: async () =>
												responses.meetingMaybeSingle ?? { data: null, error: null, status: 200 }
										};
									}
								};
							}
						};
					}
				};
			}

			if (table === 'shares') {
				return {
					insert: (payload: unknown) => {
						shareInsertSpy(payload);
						return {
							select: () => ({
								single: async () => shareSingle
							})
						};
					},
					select: () => ({
						eq: () => ({
							maybeSingle: async () => shareSingle,
							order: () => ({
								order: async () => heavyMemorySelect,
								limit: async () => heavyMemorySelect
							})
						})
					})
				};
			}

			if (table === 'meeting_participants') {
				return {
					select: () => ({
						eq: (_meetingColumn: string, meetingValue: string) => ({
							eq: (_characterColumn: string, characterValue: string) => ({
								maybeSingle: async () =>
									responses.meetingParticipantsMaybeSingle ??
									{
										data:
											(meetingParticipantsSelect.data as Array<Record<string, unknown>> | undefined)?.find(
												(row) =>
													row.meeting_id === meetingValue &&
													row.character_id === characterValue
											) ?? null,
										error: null,
										status: 200
									}
							}),
							order: participantReadSpy
						})
					}),
					insert: participantInsertSpy,
					update: () => ({
						eq: () => ({
							eq: () => ({
								select: () => ({
									maybeSingle: async () => meetingParticipantsUpdateMaybeSingle
								})
							})
						})
					})
				};
			}

			if (table === 'callbacks') {
				return {
					select: () => ({
						...createCallbacksSelectChain(heavyMemorySelect),
						...createCallbackLookupChain(shareSingle)
					}),
					insert: callbackInsertSpy,
					update: () => ({
						eq: () => ({
							select: () => ({
								single: async () => shareSingle
							})
						})
					})
				};
			}

			if (table === 'characters') {
				return { select: characterSelectSpy, insert: characterInsertSpy };
			}

			throw new Error(`Unexpected table: ${table}`);
		})
	} as unknown as ServiceRoleSupabaseClient;

	return {
		adapter: createDatabaseAdapter({ supabase }),
		userInsertSpy,
		userUpdateSpy,
		meetingInsertSpy,
		meetingUpdateSpy,
		meetingSelectSpy,
		meetingEqSpy,
		participantInsertSpy,
		participantReadSpy,
		characterSelectSpy,
		characterFilterSpy,
		characterInsertSpy,
		callbackInsertSpy,
		shareInsertSpy
	};
}

describe('database supabase adapter', () => {
	it('returns createMeeting success with mapped snapshot fields and insert payload', async () => {
		const { adapter, meetingInsertSpy, meetingSelectSpy } = createHarness({
			meetingSingle: {
				data: {
					id: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
					user_id: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
					topic: 'Staying when I want to leave',
					user_mood: 'anxious',
					user_mind: 'Mind Racing',
					user_display_name: 'Grace',
					user_clean_time: '18 months',
					listening_only: false,
					started_at: '2026-02-15T04:00:00.000Z',
					ended_at: null
				},
				error: null,
				status: 201
			}
		});

		const result = await adapter.createMeeting({
			userId: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
			topic: 'Staying when I want to leave',
			userMood: 'anxious',
			userMind: 'Mind Racing',
			userDisplayName: 'Grace',
			userCleanTime: '18 months',
			listeningOnly: false
		});

		expect(meetingInsertSpy).toHaveBeenCalledWith({
			user_id: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
			topic: 'Staying when I want to leave',
			user_mood: 'anxious',
			user_mind: 'Mind Racing',
			user_display_name: 'Grace',
			user_clean_time: '18 months',
			listening_only: false
		});
		expect(meetingSelectSpy).toHaveBeenCalledWith(
			'id, user_id, topic, user_mood, user_mind, user_display_name, user_clean_time, listening_only, started_at, ended_at'
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toEqual({
				id: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
				userId: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
				topic: 'Staying when I want to leave',
				userMood: 'anxious',
				userMind: 'Mind Racing',
				userDisplayName: 'Grace',
				userCleanTime: '18 months',
				listeningOnly: false,
				startedAt: '2026-02-15T04:00:00.000Z',
				endedAt: null
			});
		}
	});

	it('createMeeting defaults optional snapshot fields to null', async () => {
		const { adapter, meetingInsertSpy } = createHarness({
			meetingSingle: {
				data: {
					id: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
					user_id: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
					topic: 'Honesty',
					user_mood: 'hopeful',
					user_mind: null,
					user_display_name: null,
					user_clean_time: null,
					listening_only: true,
					started_at: '2026-02-15T04:00:00.000Z',
					ended_at: null
				},
				error: null,
				status: 201
			}
		});

		const result = await adapter.createMeeting({
			userId: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
			topic: 'Honesty',
			userMood: 'hopeful',
			userMind: null,
			userDisplayName: null,
			userCleanTime: null,
			listeningOnly: true
		});

		expect(meetingInsertSpy).toHaveBeenCalledWith({
			user_id: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
			topic: 'Honesty',
			user_mood: 'hopeful',
			user_mind: null,
			user_display_name: null,
			user_clean_time: null,
			listening_only: true
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.userMind).toBeNull();
			expect(result.value.userDisplayName).toBeNull();
			expect(result.value.userCleanTime).toBeNull();
		}
	});

	it('maps invalid input to INPUT_INVALID', async () => {
		const { adapter } = createHarness();
		const result = await adapter.createMeeting({
			userId: '',
			topic: 'Topic',
			userMood: 'nervous',
			userMind: null,
			userDisplayName: null,
			userCleanTime: null,
			listeningOnly: false
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.INPUT_INVALID);
		}
	});

	it('maps missing user to NOT_FOUND', async () => {
		const { adapter } = createHarness({
			userMaybeSingle: {
				data: null,
				error: null,
				status: 200
			}
		});

		const result = await adapter.getUserById('fab8bc65-1f5e-4ef1-8606-ab51921f9a07');
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.NOT_FOUND);
		}
	});

	it('maps network-ish upstream failure to UPSTREAM_UNAVAILABLE', async () => {
		const { adapter } = createHarness({
			shareSingle: {
				data: null,
				error: {
					message: 'fetch failed while reaching database'
				},
				status: 503
			}
		});

		const result = await adapter.appendShare({
			meetingId: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
			characterId: 'marcus',
			isUserShare: false,
			content: 'Now I can stay in the room.',
			interactionType: 'respond_to',
			significanceScore: 7,
			sequenceOrder: 4
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.UPSTREAM_UNAVAILABLE);
		}
	});

	it('maps malformed upstream success payload to CONTRACT_VIOLATION', async () => {
		const { adapter } = createHarness({
			heavyMemorySelect: {
				data: [
					{
						id: 'f3f9bf9b-0ca5-4f16-8640-66f613e4cc99',
						meeting_id: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
						character_id: defaultCharacterRows()[1].id,
						is_user_share: false,
						content: 'I called someone before I blew up my life.',
						interaction_type: 'respond_to',
						significance_score: 99,
						sequence_order: 5,
						created_at: '2026-02-15T04:04:45.000Z'
					}
				],
				error: null,
				status: 200
			}
		});

		const result = await adapter.getHeavyMemory('fab8bc65-1f5e-4ef1-8606-ab51921f9a07');

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.CONTRACT_VIOLATION);
		}
	});

	it('maps non-network upstream failures to UPSTREAM_ERROR', async () => {
		const { adapter } = createHarness({
			meetingSingle: {
				data: null,
				error: {
					code: '42501',
					message: 'permission denied for table meetings'
				},
				status: 401
			}
		});

		const result = await adapter.createMeeting({
			userId: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
			topic: 'Honesty',
			userMood: 'hopeful',
			userMind: null,
			userDisplayName: null,
			userCleanTime: null,
			listeningOnly: false
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.UPSTREAM_ERROR);
		}
	});

	it('completes meeting by writing summary and endedAt and selecting all columns', async () => {
		const { adapter, meetingSelectSpy } = createHarness({
			meetingUpdateSingle: {
				data: {
					id: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
					user_id: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
					topic: 'Honesty',
					user_mood: 'hopeful',
					user_mind: 'Staying clean',
					user_display_name: 'Grace',
					user_clean_time: '18 months',
					listening_only: false,
					started_at: '2026-02-15T04:00:00.000Z',
					ended_at: '2026-02-15T05:00:00.000Z'
				},
				error: null,
				status: 200
			}
		});

		const result = await adapter.completeMeeting({
			meetingId: '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3',
			summary: 'Room stayed grounded and connected.',
			notableMoments: { marcus: 'Stayed in his seat.' }
		});

		expect(meetingSelectSpy).toHaveBeenCalledWith(
			'id, user_id, topic, user_mood, user_mind, user_display_name, user_clean_time, listening_only, started_at, ended_at'
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.endedAt).toBe('2026-02-15T05:00:00.000Z');
			expect(result.value.userMind).toBe('Staying clean');
			expect(result.value.userDisplayName).toBe('Grace');
			expect(result.value.userCleanTime).toBe('18 months');
		}
	});

	it('updates callbacks with lifecycle fields', async () => {
		const { adapter } = createHarness({
			shareSingle: {
				data: {
					id: '17b9f6ab-0f63-4b06-90d8-06bcdb54922d',
					origin_share_id: '6eaf7ef6-d1d8-4b12-bf99-135f2aef0568',
					character_id: defaultCharacterRows()[0].id,
					original_text: 'I almost bounced and stayed in my chair.',
					callback_type: 'self_deprecation',
					scope: 'room',
					potential_score: 8,
					times_referenced: 12,
					last_referenced_at: '2026-02-18T10:00:00.000Z',
					status: 'stale',
					parent_callback_id: null
				},
				error: null,
				status: 200
			}
		});

		const result = await adapter.updateCallback({
			id: '17b9f6ab-0f63-4b06-90d8-06bcdb54922d',
			updates: {
				scope: 'room',
				status: 'stale',
				timesReferenced: 12,
				lastReferencedAt: '2026-02-18T10:00:00.000Z'
			}
		});

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.status).toBe('stale');
			expect(result.value.characterId).toBe('marcus');
			expect(result.value.scope).toBe('room');
		}
	});

	it('returns meeting counts after a date', async () => {
		const { adapter } = createHarness({
			meetingCountSelect: {
				data: null,
				error: null,
				status: 200,
				count: 18
			}
		});

		const result = await adapter.getMeetingCountAfterDate({
			userId: 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07',
			startedAfter: '2026-01-01T00:00:00.000Z'
		});

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBe(18);
		}
	});

	it('updates meeting phase_state with serialized ISO timestamp', async () => {
		const { adapter, meetingUpdateSpy } = createHarness({
			meetingPhaseUpdateMaybeSingle: {
				data: { id: 'meeting-1' },
				error: null,
				status: 200
			}
		});
		const phaseStartedAt = new Date('2026-02-22T22:00:00.000Z');

		const result = await adapter.updateMeetingPhase('meeting-1', {
			currentPhase: MeetingPhase.SHARING_ROUND_1,
			phaseStartedAt,
			roundNumber: 1,
			preCrisisPhase: MeetingPhase.CLOSING,
			charactersSpokenThisRound: ['marcus'],
			userHasSharedInRound: false
		});

		expect(result.ok).toBe(true);
		expect(meetingUpdateSpy).toHaveBeenCalled();
		expect(meetingUpdateSpy.mock.calls[0][0]).toEqual({
			phase_state: {
				currentPhase: 'sharing_round_1',
				phaseStartedAt: phaseStartedAt.toISOString(),
				roundNumber: 1,
				preCrisisPhase: 'closing',
				charactersSpokenThisRound: ['marcus'],
				userHasSharedInRound: false
			}
		});
	});

	it('loads meeting phase_state and maps phaseStartedAt to Date', async () => {
		const { adapter } = createHarness({
			meetingPhaseMaybeSingle: {
				data: {
					phase_state: {
						currentPhase: 'crisis_mode',
						phaseStartedAt: '2026-02-22T22:05:00.000Z',
						roundNumber: 2,
						preCrisisPhase: 'sharing_round_2',
						charactersSpokenThisRound: ['marcus'],
						userHasSharedInRound: true
					}
				},
				error: null,
				status: 200
			}
		});

		const result = await adapter.getMeetingPhase('meeting-1');

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value?.currentPhase).toBe(MeetingPhase.CRISIS_MODE);
			expect(result.value?.phaseStartedAt).toBeInstanceOf(Date);
			expect(result.value?.phaseStartedAt.toISOString()).toBe('2026-02-22T22:05:00.000Z');
			expect(result.value?.preCrisisPhase).toBe(MeetingPhase.SHARING_ROUND_2);
			expect(result.value?.userHasSharedInRound).toBe(true);
		}
	});

	it('returns CONTRACT_VIOLATION for malformed meeting phase_state payload', async () => {
		const { adapter } = createHarness({
			meetingPhaseMaybeSingle: {
				data: {
					phase_state: {
						currentPhase: 'crisis_mode',
						phaseStartedAt: '2026-02-22T22:05:00.000Z',
						preCrisisPhase: 'crisis_mode',
						charactersSpokenThisRound: [],
						userHasSharedInRound: false
					}
				},
				error: null,
				status: 200
			}
		});

		const result = await adapter.getMeetingPhase('meeting-1');
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.CONTRACT_VIOLATION);
		}
	});

	it('returns ok(null) when meeting phase_state is absent', async () => {
		const { adapter } = createHarness({
			meetingPhaseMaybeSingle: {
				data: { phase_state: null },
				error: null,
				status: 200
			}
		});

		const result = await adapter.getMeetingPhase('meeting-1');
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBeNull();
		}
	});

	it('returns NOT_FOUND when getMeetingPhase meeting row is missing', async () => {
		const { adapter } = createHarness({
			meetingPhaseMaybeSingle: {
				data: null,
				error: null,
				status: 200
			}
		});
		const result = await adapter.getMeetingPhase('missing-meeting');
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe(SeamErrorCodes.NOT_FOUND);
			expect(result.error.details).toMatchObject({
				method: 'getMeetingPhase',
				meetingId: 'missing-meeting'
			});
		}
	});

	it('ensureUserProfile inserts missing profile row', async () => {
		const { adapter, userInsertSpy } = createHarness({
			userMaybeSingle: { data: null, error: null, status: 200 },
			userInsertSingle: {
				data: {
					id: 'user-1',
					display_name: 'Guest',
					clean_time: null,
					meeting_count: 0,
					first_meeting_at: null,
					last_meeting_at: null
				},
				error: null,
				status: 201
			}
		});

		const result = await adapter.ensureUserProfile({
			id: 'user-1',
			displayName: 'Guest',
			cleanTime: null,
			isAnonymous: true
		});

		expect(userInsertSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				id: 'user-1',
				display_name: 'Guest',
				clean_time: null,
				is_anonymous: true
			})
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.displayName).toBe('Guest');
		}
	});

	it('ensureUserProfile preserves existing profile fields when row already exists', async () => {
		const { adapter, userInsertSpy, userUpdateSpy } = createHarness({
			userMaybeSingle: {
				data: {
					id: 'user-1',
					display_name: 'Johnny',
					clean_time: '2 years',
					meeting_count: 5,
					first_meeting_at: '2026-01-01T00:00:00.000Z',
					last_meeting_at: '2026-02-01T00:00:00.000Z',
					is_anonymous: false
				},
				error: null,
				status: 200
			}
		});

		const result = await adapter.ensureUserProfile({
			id: 'user-1',
			displayName: 'John',
			cleanTime: null,
			isAnonymous: false
		});

		expect(userInsertSpy).not.toHaveBeenCalled();
		expect(userUpdateSpy).not.toHaveBeenCalled();
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.displayName).toBe('Johnny');
			expect(result.value.cleanTime).toBe('2 years');
		}
	});

	it('ensureUserProfile upgrades anonymous flag true -> false without overwriting profile fields', async () => {
		const { adapter, userUpdateSpy } = createHarness({
			userMaybeSingle: {
				data: {
					id: 'user-1',
					display_name: 'Guest',
					clean_time: null,
					meeting_count: 0,
					first_meeting_at: null,
					last_meeting_at: null,
					is_anonymous: true
				},
				error: null,
				status: 200
			},
			userUpdateSingle: {
				data: {
					id: 'user-1',
					display_name: 'Guest',
					clean_time: null,
					meeting_count: 0,
					first_meeting_at: null,
					last_meeting_at: null
				},
				error: null,
				status: 200
			}
		});

		const result = await adapter.ensureUserProfile({
			id: 'user-1',
			displayName: 'Some Name',
			cleanTime: '99 days',
			isAnonymous: false
		});

		expect(userUpdateSpy).toHaveBeenCalledWith({ is_anonymous: false });
		expect(result.ok).toBe(true);
	});
	it('loads callbacks scoped to the owner and maps character ids', async () => {
		const marcusDbId = '00000000-0000-4000-8000-000000000001';
		const { adapter } = createHarness({
			heavyMemorySelect: {
				data: [
					{
						id: '17b9f6ab-0f63-4b06-90d8-06bcdb54922d',
						origin_share_id: '6eaf7ef6-d1d8-4b12-bf99-135f2aef0568',
						character_id: marcusDbId,
						original_text: 'I almost bounced and stayed in my chair.',
						callback_type: 'self_deprecation',
						scope: 'room',
						potential_score: 8,
						times_referenced: 2,
						last_referenced_at: '2026-02-18T10:00:00.000Z',
						status: 'active',
						parent_callback_id: null,
						shares: { meetings: { user_id: 'user-1' } }
					}
				],
				error: null,
				status: 200
			}
		});

		const result = await adapter.getActiveCallbacks({
			characterId: 'marcus',
			userId: 'user-1'
		});

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toHaveLength(1);
			expect(result.value[0]?.characterId).toBe('marcus');
		}
	});

	describe('durable character identities', () => {
		const rows = defaultCharacterRows();
		const slugs = ['marcus', 'heather', 'meechie', 'gemini', 'gypsy', 'chrystal'];
		const visitorId = '6eaf7ef6-d1d8-4b12-bf99-135f2aef0568';
		const share = {
			meetingId: 'meeting-1',
			isUserShare: false,
			content: 'Now I can stay in the room.',
			interactionType: 'respond_to' as const,
			significanceScore: 7,
			sequenceOrder: 3
		};

		const callback = {
			originShareId: 'share-1',
			originalText: 'I stayed in my chair.',
			callbackType: 'self_deprecation',
			scope: 'room',
			potentialScore: 8
		} as const;

		function callbackRow(id: string) {
			return {
				id: 'callback-1',
				origin_share_id: callback.originShareId,
				character_id: id,
				original_text: callback.originalText,
				callback_type: callback.callbackType,
				scope: callback.scope,
				potential_score: callback.potentialScore,
				times_referenced: 1,
				last_referenced_at: '2026-02-18T10:00:00.000Z',
				status: 'active',
				parent_callback_id: null
			};
		}

		function speakerRow(id: string, core_slug: string | null) {
			return {
				id: 'share-1',
				meeting_id: share.meetingId,
				character_id: id,
				characters: { id, core_slug, name: 'Marcus', intro_style: 'heather' },
				is_user_share: false,
				content: share.content,
				interaction_type: share.interactionType,
				significance_score: share.significanceScore,
				sequence_order: share.sequenceOrder,
				created_at: '2026-02-15T04:00:00.000Z'
			};
		}

		it('uses one read-only lookup for concurrent cold reads of the six core slugs', async () => {
			const { adapter, characterSelectSpy, characterFilterSpy, characterInsertSpy } =
				createHarness();
			const results = await Promise.all([
				adapter.getMeetingShares('one'),
				adapter.getHeavyMemory('owner')
			]);
			expect(results).toEqual([
				{ ok: true, value: [] },
				{ ok: true, value: [] }
			]);
			expect(characterSelectSpy).toHaveBeenCalledExactlyOnceWith('id, core_slug');
			expect(characterFilterSpy).toHaveBeenCalledExactlyOnceWith('core_slug', slugs);
			expect(characterInsertSpy).not.toHaveBeenCalled();
		});

		it.each([...rows, { id: visitorId, core_slug: null }])(
			'round-trips speaker $id independently of mutable name and intro style',
			async ({ id, core_slug }) => {
				const characterId = core_slug ?? id;
				const { adapter, shareInsertSpy } = createHarness({
					charactersSelect: { data: [...rows].reverse(), error: null },
					shareSingle: { data: speakerRow(id, core_slug), error: null }
				});
				expect(await adapter.appendShare({ ...share, characterId })).toMatchObject({
					ok: true,
					value: { characterId }
				});
				expect(shareInsertSpy).toHaveBeenCalledWith(expect.objectContaining({ character_id: id }));
				expect(await adapter.getShareById('share-1')).toMatchObject({
					ok: true,
					value: { characterId }
				});
			}
		);

		it.each([
			{ problem: 'missing seed', data: rows.slice(0, -1) },
			{ problem: 'extra seed', data: [...rows, rows[0]] },
			{
				problem: 'duplicate slug',
				data: [{ ...rows[0], core_slug: rows[1].core_slug }, ...rows.slice(1)]
			},
			{ problem: 'duplicate UUID', data: [{ ...rows[0], id: rows[1].id }, ...rows.slice(1)] },
			{ problem: 'unknown slug', data: [{ ...rows[0], core_slug: 'unknown' }, ...rows.slice(1)] },
			{ problem: 'non-UUID', data: [{ ...rows[0], id: 'marcus' }, ...rows.slice(1)] },
			{
				problem: 'legacy identity only',
				data: [{ id: rows[0].id, name: 'Marcus', intro_style: 'marcus' }, ...rows.slice(1)]
			}
		])('rejects $problem without repairing or writing', async ({ data }) => {
			const { adapter, characterInsertSpy, shareInsertSpy } = createHarness({
				charactersSelect: { data, error: null }
			});
			expect(await adapter.appendShare({ ...share, characterId: 'marcus' })).toMatchObject({
				ok: false,
				error: { code: SeamErrorCodes.CONTRACT_VIOLATION }
			});
			expect(characterInsertSpy).not.toHaveBeenCalled();
			expect(shareInsertSpy).not.toHaveBeenCalled();
		});

		it('sends no POST or PATCH when a seed is missing, even for visitor UUID writes', async () => {
			const writes: string[] = [];
			const supabase = createClient('https://database.invalid', 'test-only', {
				auth: { persistSession: false, autoRefreshToken: false },
				global: {
					fetch: async (input, init) => {
						const url = new URL(input instanceof Request ? input.url : input);
						const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
						if (method !== 'GET') writes.push(method + ' ' + url.pathname);
						if (url.pathname.endsWith('/characters')) {
							return Response.json(method === 'GET' ? rows.slice(1) : { id: visitorId });
						}
						if (url.pathname.endsWith('/callbacks')) {
							const row = callbackRow(visitorId);
							return Response.json(method === 'GET' ? [row] : row);
						}
						if (url.pathname.endsWith('/shares')) return Response.json(speakerRow(visitorId, null));
						if (url.pathname.endsWith('/meeting_participants')) return Response.json([]);
						throw new Error('Unexpected table');
					}
				}
			});
			const adapter = createDatabaseAdapter({ supabase });
			const cast = selectCharacters({ nowIso: '2026-02-18T10:00:00.000Z', random: () => 0 });
			const visitor = { ...cast[6], seatOrder: 0 };
			const results = [
				await adapter.appendShare({ ...share, characterId: visitorId }),
				await adapter.createCallback({ ...callback, characterId: visitorId }),
				await adapter.markCallbackReferenced('callback-1'),
				await adapter.updateCallback({ id: 'callback-1', updates: { status: 'stale' } }),
				await adapter.saveMeetingParticipants({
					meetingId: share.meetingId,
					participants: [visitor, { ...cast[0], seatOrder: 1 }]
				}),
				await adapter.saveMeetingParticipants({
					meetingId: share.meetingId,
					participants: [{ ...visitor, id: visitorId, tier: 'pool', isVisitor: false }]
				})
			];
			expect(writes).toEqual([]);
			for (const result of results) {
				expect(result).toMatchObject({ ok: false, error: { code: SeamErrorCodes.CONTRACT_VIOLATION } });
			}
		});

		it('keeps a user share anonymous to the cast without looking up a speaker', async () => {
			const { adapter, characterSelectSpy } = createHarness({
				shareSingle: {
					data: {
						...speakerRow(rows[0].id, 'marcus'),
						characters: null,
						character_id: null,
						is_user_share: true
					},
					error: null
				}
			});
			expect(await adapter.getShareById('share-1')).toMatchObject({
				ok: true,
				value: { characterId: null, isUserShare: true }
			});
			expect(characterSelectSpy).not.toHaveBeenCalled();
		});

		it('rejects an embedded speaker that contradicts the verified core identity', async () => {
			const { adapter } = createHarness({
				shareSingle: { data: speakerRow(rows[0].id, 'heather'), error: null }
			});
			expect(await adapter.getShareById('share-1')).toMatchObject({
				ok: false,
				error: { code: SeamErrorCodes.CONTRACT_VIOLATION }
			});
		});

		it('does not resolve unknown labels by display name or intro style', async () => {
			const { adapter, shareInsertSpy } = createHarness();
			expect(await adapter.appendShare({ ...share, characterId: 'Marcus' })).toMatchObject({
				ok: false,
				error: { code: SeamErrorCodes.INPUT_INVALID }
			});
			expect(shareInsertSpy).not.toHaveBeenCalled();
		});

		it('saves core UUIDs and restores the original cast regardless of display metadata', async () => {
			const { adapter, participantReadSpy, participantInsertSpy } = createHarness({
				meetingParticipantsSelect: {
					data: rows.map((row, seat_order) => ({
						seat_order,
						characters: { ...row, tier: 'core', name: 'Marcus', intro_style: 'heather' }
					})),
					error: null
				}
			});
			participantReadSpy.mockResolvedValueOnce({ data: [], error: null });
			const saved = await adapter.saveMeetingParticipants({
				meetingId: 'meeting-1',
				participants: CORE_CHARACTERS.map((character, seatOrder) => ({
					...character,
					seatOrder,
					role: 'active_sharer',
					isVisitor: false
				}))
			});
			expect(participantInsertSpy).toHaveBeenCalledWith(
				rows.map(({ id }) => expect.objectContaining({ character_id: id }))
			);
			expect(saved).toMatchObject({
				ok: true,
				value: CORE_CHARACTERS.map(({ id, name }) => ({ id, name }))
			});
			expect(await adapter.getMeetingParticipants('meeting-1')).toEqual(saved);
		});

		it('keeps a visitor with a core name and a legacy intro style distinct', async () => {
			const { adapter } = createHarness({
				meetingParticipantsSelect: {
					data: [
						{
							seat_order: 6,
							characters: {
								...CORE_CHARACTERS[0],
								id: visitorId,
								core_slug: null,
								tier: 'visitor',
								intro_style: 'heather',
								voice: 'Visitor voice'
							}
						}
					],
					error: null
				}
			});
			expect(await adapter.getMeetingParticipants('meeting-1')).toMatchObject({
				ok: true,
				value: [{ id: visitorId, isVisitor: true, name: 'Marcus', voice: 'Visitor voice' }]
			});
		});

		it.each([null, 'unknown'])('rejects core seats with invalid slug %s', async (core_slug) => {
			const { adapter } = createHarness({
				meetingParticipantsSelect: {
					data: [
						{
							seat_order: 0,
							characters: { ...rows[0], name: 'Marcus', tier: 'core', core_slug }
						}
					],
					error: null
				}
			});
			expect(await adapter.getMeetingParticipants('meeting-1')).toMatchObject({
				ok: false,
				error: { code: SeamErrorCodes.CONTRACT_VIOLATION }
			});
		});

		it.each([
			{ dbId: rows[1].id, characterId: 'heather' },
			{ dbId: visitorId, characterId: visitorId }
		])(
			'maps $characterId across callback creation and lifecycle updates',
			async ({ dbId, characterId }) => {
				const { adapter, callbackInsertSpy } = createHarness({
					shareSingle: { data: callbackRow(dbId), error: null }
				});
				const result = await adapter.createCallback({ ...callback, characterId });
				expect(callbackInsertSpy).toHaveBeenCalledWith(
					expect.objectContaining({ character_id: dbId })
				);
				const expected = { ok: true, value: { characterId } };
				expect(result).toMatchObject(expected);
				expect(await adapter.markCallbackReferenced('callback-1')).toMatchObject(expected);
			}
		);
	});

	describe('getOwnedMeeting', () => {
		const validMeetingId = '2f5dcf63-cf80-4e09-8e3e-13f93da72cf3';
		const validUserId = 'fab8bc65-1f5e-4ef1-8606-ab51921f9a07';

		it('returns meeting when owned by matching user', async () => {
			const { adapter, meetingSelectSpy, meetingEqSpy } = createHarness({
				meetingMaybeSingle: {
					data: {
						id: validMeetingId,
						user_id: validUserId,
						topic: 'Staying grounded',
						user_mood: 'hopeful',
						user_mind: 'One day at a time',
						user_display_name: 'Grace',
						user_clean_time: '90 days',
						listening_only: false,
						started_at: '2026-02-15T04:00:00.000Z',
						ended_at: null
					},
					error: null,
					status: 200
				}
			});

			const result = await adapter.getOwnedMeeting({
				meetingId: validMeetingId,
				userId: validUserId
			});

			expect(meetingSelectSpy).toHaveBeenCalledWith(
				'id, user_id, topic, user_mood, user_mind, user_display_name, user_clean_time, listening_only, started_at, ended_at'
			);
			expect(meetingEqSpy).toHaveBeenCalledWith('id', validMeetingId);
			expect(meetingEqSpy).toHaveBeenCalledWith('user_id', validUserId);
			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value).toEqual({
					id: validMeetingId,
					userId: validUserId,
					topic: 'Staying grounded',
					userMood: 'hopeful',
					userMind: 'One day at a time',
					userDisplayName: 'Grace',
					userCleanTime: '90 days',
					listeningOnly: false,
					startedAt: '2026-02-15T04:00:00.000Z',
					endedAt: null
				});
			}
		});

		it('returns NOT_FOUND when meeting exists but owned by different user (wrong user)', async () => {
			const { adapter, meetingEqSpy } = createHarness({
				meetingMaybeSingle: {
					data: null,
					error: null,
					status: 200
				}
			});

			const result = await adapter.getOwnedMeeting({
				meetingId: validMeetingId,
				userId: 'attacker-or-other-user-uuid'
			});

			expect(meetingEqSpy).toHaveBeenCalledWith('id', validMeetingId);
			expect(meetingEqSpy).toHaveBeenCalledWith('user_id', 'attacker-or-other-user-uuid');
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe(SeamErrorCodes.NOT_FOUND);
				expect(result.error.message).toBe('Meeting not found');
				expect(result.error.details).toMatchObject({
					method: 'getOwnedMeeting',
					provider: 'supabase'
				});
			}
		});

		it('returns NOT_FOUND when meeting does not exist', async () => {
			const { adapter } = createHarness({
				meetingMaybeSingle: {
					data: null,
					error: null,
					status: 200
				}
			});

			const result = await adapter.getOwnedMeeting({
				meetingId: '00000000-0000-0000-0000-000000000000',
				userId: validUserId
			});

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe(SeamErrorCodes.NOT_FOUND);
				expect(result.error.message).toBe('Meeting not found');
			}
		});

		it('produces indistinguishable NOT_FOUND responses for wrong user and non-existent meeting (INV-03)', async () => {
			const wrongUserHarness = createHarness({ meetingMaybeSingle: { data: null, error: null, status: 200 } });
			const nonexistentHarness = createHarness({ meetingMaybeSingle: { data: null, error: null, status: 200 } });

			const wrongUserResult = await wrongUserHarness.adapter.getOwnedMeeting({
				meetingId: validMeetingId,
				userId: 'wrong-user'
			});
			const nonexistentResult = await nonexistentHarness.adapter.getOwnedMeeting({
				meetingId: 'nonexistent-meeting',
				userId: validUserId
			});

			expect(wrongUserResult.ok).toBe(false);
			expect(nonexistentResult.ok).toBe(false);
			if (!wrongUserResult.ok && !nonexistentResult.ok) {
				expect(wrongUserResult.error.code).toBe(nonexistentResult.error.code);
				expect(wrongUserResult.error.message).toBe(nonexistentResult.error.message);
				expect(wrongUserResult.error.code).toBe(SeamErrorCodes.NOT_FOUND);
			}
		});

		it('rejects invalid inputs with INPUT_INVALID', async () => {
			const { adapter } = createHarness();

			const emptyMeeting = await adapter.getOwnedMeeting({ meetingId: '', userId: validUserId });
			expect(emptyMeeting.ok).toBe(false);
			if (!emptyMeeting.ok) expect(emptyMeeting.error.code).toBe(SeamErrorCodes.INPUT_INVALID);

			const emptyUser = await adapter.getOwnedMeeting({ meetingId: validMeetingId, userId: '' });
			expect(emptyUser.ok).toBe(false);
			if (!emptyUser.ok) expect(emptyUser.error.code).toBe(SeamErrorCodes.INPUT_INVALID);

			const nonObject = await adapter.getOwnedMeeting(null as unknown as { meetingId: string; userId: string });
			expect(nonObject.ok).toBe(false);
			if (!nonObject.ok) expect(nonObject.error.code).toBe(SeamErrorCodes.INPUT_INVALID);
		});

		it('maps upstream database network failure to UPSTREAM_UNAVAILABLE', async () => {
			const { adapter } = createHarness({
				meetingMaybeSingle: {
					data: null,
					error: { message: 'fetch failed' },
					status: 503
				}
			});

			const result = await adapter.getOwnedMeeting({ meetingId: validMeetingId, userId: validUserId });
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe(SeamErrorCodes.UPSTREAM_UNAVAILABLE);
			}
		});

		it('maps non-network upstream errors to UPSTREAM_ERROR', async () => {
			const { adapter } = createHarness({
				meetingMaybeSingle: {
					data: null,
					error: { code: '42501', message: 'permission denied for table meetings' },
					status: 500
				}
			});

			const result = await adapter.getOwnedMeeting({ meetingId: validMeetingId, userId: validUserId });
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe(SeamErrorCodes.UPSTREAM_ERROR);
			}
		});

		it('maps malformed upstream row payload to CONTRACT_VIOLATION', async () => {
			const { adapter } = createHarness({
				meetingMaybeSingle: {
					data: {
						id: validMeetingId,
						// missing user_id, topic, user_mood
						listening_only: false
					},
					error: null,
					status: 200
				}
			});

			const result = await adapter.getOwnedMeeting({ meetingId: validMeetingId, userId: validUserId });
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe(SeamErrorCodes.CONTRACT_VIOLATION);
			}
		});

		it('normalizes missing or undefined snapshot fields to null without contract violation', async () => {
			const { adapter } = createHarness({
				meetingMaybeSingle: {
					data: {
						id: validMeetingId,
						user_id: validUserId,
						topic: 'Honesty',
						user_mood: 'hopeful',
						// user_mind, user_display_name, user_clean_time omitted completely
						listening_only: false,
						started_at: '2026-02-15T04:00:00.000Z',
						ended_at: null
					},
					error: null,
					status: 200
				}
			});

			const result = await adapter.getOwnedMeeting({ meetingId: validMeetingId, userId: validUserId });
			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.userMind).toBeNull();
				expect(result.value.userDisplayName).toBeNull();
				expect(result.value.userCleanTime).toBeNull();
				expect(result.value.userMind).not.toBeUndefined();
				expect(result.value.userDisplayName).not.toBeUndefined();
				expect(result.value.userCleanTime).not.toBeUndefined();
			}
		});
	});
});
