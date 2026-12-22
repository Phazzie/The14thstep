/**
 * @seam listener
 * Purpose: Schedule a complete room-led rehearsal without attributing speech to a listener.
 * Inputs: A stable meeting id and the server roster in seat order
 * Outputs: Ordered meeting beats, or an error before any beat for an invalid roster
 * Steps:
 *  1. Validate the room identities, roles and seat order
 *  2. Assign stable ordinals and identities to room events and speakers
 *  3. Open with Marcus, make room for silence and a reading, introduce every seat and let Marcus pick the topic
 *  4. Schedule three rounds with contextual reactions and no forced user turn
 *  5. Preserve the goodbye before closing once and entering reflection
 * Promises:
 *  P-listener-1: Marcus opens, Chrystal reads, every seat introduces itself exactly once, then Marcus brings the topic.
 *  P-listener-2: Every room runs through three rounds with crosstalk and a reply from the interrupted speaker without a user gate or a fabricated pass.
 *  P-listener-3: The goodbye precedes one close and one terminal reflection. Events are stable on reload and conform to the existing beat contract.
 *  P-listener-4: Refuse missing chairs, absent readers, duplicate identities, disordered seats and invalid roles before scheduling.
 */

import { MeetingPhase, type CharacterShareInteractionType } from './types';
import { createSeededRandom } from './random-utils';

export function planListeningMeeting(meetingId: string, seats: readonly Pick<import('./types').MeetingParticipant, 'id' | 'role' | 'seatOrder'>[]): import('./types').NormalMeetingBeat[] {
  // Step 1: Validate the room identities, roles and seat order
  const ids = new Set<string>();
  let previous = -1;
  for (const seat of seats) {
    if (!seat.id.trim() || seat.id !== seat.id.trim() || ids.has(seat.id) ||
        !Number.isSafeInteger(seat.seatOrder) || seat.seatOrder <= previous ||
        !['chair', 'active_sharer', 'quiet_presence'].includes(seat.role) ||
        (seat.role === 'chair') !== (seat.id === 'marcus')) {
      throw new Error('Invalid listening roster');
    }
    ids.add(seat.id);
    previous = seat.seatOrder;
  }
  const speakers = seats.filter(s => s.role === 'active_sharer').map(s => s.id);
  if (!meetingId.trim() || seats.length < 8 || seats.length > 10 || !ids.has('marcus') || !speakers.includes('chrystal') ||
      !speakers.includes('heather') || speakers.length < 3) {
    throw new Error('Missing meeting identity or required speakers');
  }
  // Step 2: Assign stable ordinals and identities to room events and speakers
  const beats: import('./types').NormalMeetingBeat[] = [];
  let nextOrdinal = 0;
  function base(phase: MeetingPhase, label: string, pauseAfterMs = 3000) {
    const ordinal = nextOrdinal++;
    return { id: phase + ':' + ordinal + ':' + label, ordinal, phase, pauseAfterMs };
  }
  function speak(phase: MeetingPhase, characterId: string, interactionType: CharacterShareInteractionType = 'standard') {
    beats.push({ ...base(phase, 'character_share:' + characterId), kind: 'character_share', characterId, interactionType });
  }
  // Step 3: Open with Marcus, make room for silence and a reading, introduce every seat and let Marcus pick the topic
  speak(MeetingPhase.OPENING, 'marcus');
  beats.push(
    { ...base(MeetingPhase.EMPTY_CHAIR, 'empty_chair'), kind: 'generated_room_moment', moment: 'empty_chair' },
    { ...base(MeetingPhase.EMPTY_CHAIR, 'silence'), kind: 'room_cue', cue: 'moment_of_silence' }
  );
  speak(MeetingPhase.EMPTY_CHAIR, 'chrystal');
  for (const seat of seats) speak(MeetingPhase.INTRODUCTIONS, seat.id);
  speak(MeetingPhase.TOPIC_SELECTION, 'marcus');
  // Step 4: Schedule three rounds with contextual reactions and no forced user turn
  const random = createSeededRandom(meetingId);
  for (let i = speakers.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [speakers[i], speakers[j]] = [speakers[j], speakers[i]];
  }
  let index = 0;
  for (const phase of [MeetingPhase.SHARING_ROUND_1, MeetingPhase.SHARING_ROUND_2, MeetingPhase.SHARING_ROUND_3]) {
    const lead = speakers[index++ % speakers.length];
    speak(phase, lead);
    speak(phase, speakers[index++ % speakers.length], 'crosstalk');
    speak(phase, lead, 'respond_to');
  }
  // Step 5: Preserve the goodbye before closing once and entering reflection
  speak(MeetingPhase.CLOSING, 'marcus');
  speak(MeetingPhase.CLOSING, 'heather', 'farewell');
  beats.push(
    { ...base(MeetingPhase.CLOSING, 'close', 0), kind: 'close_meeting' },
    { ...base(MeetingPhase.POST_MEETING, 'finished', 0), kind: 'finished' }
  );
  return beats;
}
