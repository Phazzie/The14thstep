// Deterministic test dialogue, never a fallback for a real meeting.
import {
	MeetingPhase as Phase,
	type NormalMeetingBeat,
	type MeetingParticipant
} from '$lib/core/types';
import { ok } from '$lib/core/seam';
import type { GrokAiPort } from '$lib/seams/grok-ai/contract';
import type { RenderBeat } from '$lib/server/listening-room';
import {
	_buildInteractionAwarePrompt,
	_generateValidatedShare
} from '../../src/routes/meeting/[id]/share/+server';

const topic = 'The ride home';
const lines = [
	'I sat in my car for forty minutes after the meeting Tuesday. I could see the light on in my kitchen from the lot.',
	'Hang on. You live across the street and drove here?',
	'Yeah. That way I could offer somebody a ride. Gives me another twenty minutes.',
	'I used to take the long way back. Six extra miles to go past a house I had no business going past.',
	'Six miles is pretty specific.',
	'I reset the trip meter once. I was trying to prove it was shorter.',
	'Tuesday I went back in for my coat. Three people were still in here folding chairs. I hadn’t even worn a coat.',
	'I wondered why you checked the same hook twice.',
	'You handed me that stack of cups. I stood there rinsing Styrofoam till the lights went out.'
];

function lineFor(
	beat: Extract<NormalMeetingBeat, { kind: 'character_share' }>,
	seat: MeetingParticipant,
	index: number
) {
	if (beat.interactionType === 'farewell')
		return 'Look, you coming Thursday? I’ll save you that seat by the door.';
	switch (beat.phase) {
		case Phase.OPENING:
			return 'Now, if somebody can get that door to catch, we’ll get started. I’m Marcus.';
		case Phase.EMPTY_CHAIR:
			return 'I’ve got the reading. “We come in here carrying the day we just had. Some days it takes the whole hour to put it down.”';
		case Phase.INTRODUCTIONS:
			return 'I’m ' + seat.name + '. ' + seat.cleanTime + '.';
		case Phase.TOPIC_SELECTION:
			return 'See, everybody asks how you got here. Tonight I want to hear about the ride home.';
		case Phase.CLOSING:
			return 'Now I’m looking at that coat hook. Same time Thursday. Give me a hand with these chairs.';
		default:
			return lines[index];
	}
}

export function fixtureRenderer(seats: MeetingParticipant[], meetingId: string): RenderBeat {
	return async (beat, history) => {
		switch (beat.kind) {
			case 'room_cue':
				return 'A moment of silence.';
			case 'generated_room_moment':
				return 'One chair stays empty by the door.';
			case 'close_meeting':
				return 'Keep coming back.';
			case 'finished':
				return 'The room talked about the ride home. Someone came back for a coat they hadn’t worn.';
			case 'user_gate':
				throw new Error('A listener was asked to drive the room');
			case 'character_share':
				break;
		}
		const seat = seats.find((s) => s.id === beat.characterId);
		if (!seat) throw new Error('Unknown speaker');
		const recent = history.slice(-8).map((entry) => ({
			speaker: entry.speaker ?? 'Room',
			content: entry.text,
			isUserShare: false
		}));
		const prompt = _buildInteractionAwarePrompt(
			seat,
			beat.phase,
			beat.interactionType,
			'Listener',
			'present',
			topic,
			recent,
			recent
		);
		const index = history.filter((e) => e.beat.phase.startsWith('sharing_round_')).length;
		const grokAi: GrokAiPort = {
			generateShare(input) {
				if (!input.prompt.trim()) return Promise.reject(new Error('Missing prompt'));
				const shareText =
					input.characterId === 'quality-validator'
						? JSON.stringify({
								pass: true,
								voiceConsistency: 8,
								authenticity: 8,
								therapySpeakDetected: false,
								reasons: []
							})
						: lineFor(beat, seat, index);
				return Promise.resolve(ok({ shareText }));
			}
		};
		const result = await _generateValidatedShare({
			meetingId,
			character: seat,
			topic,
			userName: 'Listener',
			userMood: 'present',
			prompt,
			contextMessages: recent.map((r) => ({ role: 'assistant', content: r.content })),
			recentShares: recent,
			grokAi
		});
		if (!result.ok || result.value.fallbackUsed) throw new Error('No accepted dialogue');
		return result.value.shareText;
	};
}
