import { selectCharacters } from '$lib/core/character-selector';
import { returningCharacters } from '$lib/core/returning-characters';
import { validateCompletedRosters } from '$lib/seams/database/contract';
import { detectCrisisContent, isMeetingInCrisis } from '$lib/core/crisis-engine';
import { createSeededRandom } from '$lib/core/random-utils';
import { initializeMeetingPhase } from '$lib/core/ritual-orchestration';
import { SeamErrorCodes } from '$lib/core/seam';
import type { MeetingPhaseState } from '$lib/core/types';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const meetingId = params.id?.trim();
	if (!meetingId) {
		throw error(400, 'Meeting id is required');
	}

	const meeting = locals.meetingContext;
	// Never use a link to fill nullable fields on an owner-verified record.
	const legacy = meeting ? null : url.searchParams;
	const initialUserName = meeting?.userDisplayName?.trim() || legacy?.get('name')?.trim() || 'You';
	const initialCleanTime = meeting?.userCleanTime?.trim() || legacy?.get('cleanTime')?.trim() || null;
	const initialMood = meeting?.userMood?.trim() || legacy?.get('mood')?.trim() || 'present';
	const initialMind =
		meeting?.userMind?.trim() ||
		meeting?.topic?.trim() ||
		legacy?.get('mind')?.trim() ||
		'Staying sober when I want to run';
	const listeningOnly = meeting ? meeting.listeningOnly : legacy?.get('listen') === '1';
	const crisisFromSetup = detectCrisisContent(initialMind);

	const sharesResult = await locals.seams.database.getMeetingShares(meetingId);
	if (!sharesResult.ok && sharesResult.error.code === SeamErrorCodes.NOT_FOUND) {
		throw error(404, 'Meeting not found');
	}
	if (!sharesResult.ok) {
		console.warn(`[meeting page] getMeetingShares failed for meeting=${meetingId}: ${sharesResult.error.message}`);
	}
	const crisisFromShares =
		sharesResult.ok &&
		isMeetingInCrisis({
			shares: sharesResult.value.map((share) => ({
				content: share.content,
				significanceScore: share.significanceScore
			}))
		});
	const initialCrisisMode = crisisFromSetup || crisisFromShares;
	const shouldTriggerInitialCrisisSupport = crisisFromSetup && !crisisFromShares;

	const persistedPhaseState = await locals.seams.database.getMeetingPhase(meetingId);
	if (!persistedPhaseState.ok) {
		if (persistedPhaseState.error.code === SeamErrorCodes.NOT_FOUND) {
			throw error(404, 'Meeting not found');
		}
		console.warn(
			`[meeting page] getMeetingPhase failed for meeting=${meetingId}: ${persistedPhaseState.error.message}`
		);
	}
	const phaseState: MeetingPhaseState =
		persistedPhaseState.ok && persistedPhaseState.value
			? persistedPhaseState.value
			: initializeMeetingPhase();

	const persistedParticipants = await locals.seams.database.getMeetingParticipants(meetingId);
	if (!persistedParticipants.ok && persistedParticipants.error.code === SeamErrorCodes.NOT_FOUND) {
		throw error(404, 'Meeting not found');
	}
	if (!persistedParticipants.ok) {
		console.warn(
			`[meeting page] getMeetingParticipants failed for meeting=${meetingId}: ${persistedParticipants.error.message}`
		);
	}

	const participants = persistedParticipants.ok ? [...persistedParticipants.value] : [];
	if (participants.length === 0) {
		const database = locals.seams.database;
		const owned = meeting && meeting.id === meetingId && meeting.userId === locals.userId;
		let rotation;
		if (owned && persistedParticipants.ok && database.getCompletedRosters) {
			const scope = { userId: meeting.userId, before: meeting.startedAt };
			const history = await database.getCompletedRosters(scope);
			if (history.ok && validateCompletedRosters(history.value, scope)) {
				rotation = returningCharacters(history.value.filter(row => row.meetingId !== meetingId));
			}
		}
		const generated = selectCharacters({
			...rotation,
			meetingId,
			random: createSeededRandom(meetingId),
			nowIso: owned ? meeting.startedAt : phaseState.phaseStartedAt.toISOString()
		});
		participants.push(...generated.map((character, seatOrder) => ({
			...character, seatOrder, sharesCount: 0
		})));
		const savedParticipants = await locals.seams.database.saveMeetingParticipants({
			meetingId,
			participants
		});
		if (savedParticipants.ok && savedParticipants.value.length > 0) {
			participants.splice(0, participants.length, ...savedParticipants.value);
		} else {
			// The roster is derived deterministically from the meeting id, so it comes
			// back the same on every load. Keep the room open on the generated seats
			// rather than closing the door on someone because a write blipped.
			const reason = savedParticipants.ok
				? 'no rows returned'
				: savedParticipants.error.message;
			console.warn(
				`[meeting page] saveMeetingParticipants failed for meeting=${meetingId}: ${reason}; continuing on the generated roster`
			);
		}
	}

	const transcript = sharesResult.ok
		? sharesResult.value.map((share) => ({
				...share,
				speakerName:
					share.isUserShare
						? initialUserName
						: participants.find((character) => character.id === share.characterId)?.name ?? 'Someone'
			}))
		: [];

	return {
		meetingId,
		userId: locals.userId,
		defaultTopic: initialMind,
		initialUserName,
		initialCleanTime,
		initialMood,
		initialCrisisMode,
		shouldTriggerInitialCrisisSupport,
		listeningOnly,
		phaseState,
		initialShares: transcript,
		characters: participants.map((character) => ({
			id: character.id,
			name: character.name,
			avatar: character.avatar,
			color: character.color,
			cleanTime: character.cleanTime,
			role: character.role,
			isVisitor: character.isVisitor,
			seatOrder: character.seatOrder
		}))
	};
};
