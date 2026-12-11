// FILE: src/presentation/client/person-intent.ts
// LAYER: 4 - Presentation
// PURPOSE: Settle one intent the person sent against what the room actually recorded.
// ALLOWED IMPORTS: src/contracts/* (types only); ./intent-client.ts, ./snapshot-store.ts (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: store (the page's snapshot store: current, resync), sender (the page's IntentSender), onSettled () => void (the page restarts the advance loop there)
// OUTPUTS: createPersonIntents(store, sender, onSettled): { send(intent): Promise<PersonOutcome> }, where PersonOutcome is
//          'recorded' (the room holds the person's act), 'not_recorded' (a settled share whose words the room does not hold: a replay of a
//          DIFFERENT answer, or a crisis share that started support without being stored), 'text_invalid' (SHARE_TEXT_INVALID) or 'not_sent' (any other failure, a refusal or a lost reply)
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P1, P2, P5). A second tab or a stale composer can send a share with an expectedBeatId the other tab
//       already answered; the server replays the stored outcome (replayed: true) and runs nothing. The page must not clear that text as sent.

import type { WorkflowErrorCode } from '../../contracts/errors';
import type { UserIntent } from '../../contracts/intents';
import type { RoomSnapshot } from '../../contracts/snapshot';
import type { IntentReply, IntentSender } from './intent-client';
import type { SnapshotStore } from './snapshot-store';

export type PersonOutcome = 'recorded' | 'not_recorded' | 'text_invalid' | 'not_sent';

export interface PersonIntents {
	send(intent: UserIntent): Promise<PersonOutcome>;
}

type IntentStore = Pick<SnapshotStore, 'current' | 'resync'>;

/** Failures that mean the browser's room is behind the server's. */
const RESYNC_CODES: ReadonlySet<WorkflowErrorCode> = new Set(['STALE_BEAT', 'STATE_CHANGED', 'WRONG_BEAT_KIND', 'MEETING_FINISHED', 'NOT_IN_CRISIS']);
const LINE_BREAK = /\r\n?/g;

export function createPersonIntents(store: IntentStore, sender: IntentSender, onSettled: () => void): PersonIntents {
	async function send(intent: UserIntent): Promise<PersonOutcome> {
// STEP 0: Before sending, count the room's user_share entries that already hold these exact words, so STEP 5 counts only a NEW entry: a
//         share repeating words from an earlier gate is not taken as recorded. (Added 2026-12-11, AUDIT Z4)
		const heldBefore = sharesHolding(store.current(), intent);
// STEP 1: Send the intent through the page's sender (the same in-flight guard as the advance loop). A rejection of the promise counts as a lost reply.
		const reply = await sender.send(intent).catch((): IntentReply => ({ status: 'transport_error' }));
// STEP 2: Resync FIRST, and wait for it, when the reply says the browser's room may be behind: a settled reply that was replayed or whose
//         version is above the store's; a lost reply; or a failure that means the room moved (STALE_BEAT, STATE_CHANGED, WRONG_BEAT_KIND,
//         MEETING_FINISHED, NOT_IN_CRISIS). A replay publishes no events, so without this a second tab keeps showing a gate or a crisis
//         choice the other tab already answered.
		if (mustResync(reply, store.current())) await store.resync().catch(() => false);
// STEP 3: A reply that is not settled: SHARE_TEXT_INVALID -> 'text_invalid'; anything else -> 'not_sent'. The page keeps the person's
//         text and shows a scripted "didn't go through" line; nothing is assumed committed.
//         (Changed 2026-12-11, AUDIT Z3) A share whose reply was lost, but whose words the resynced room now holds in a new entry, was
//         stored: it is 'recorded' and settles like one (onSettled), so the person is never shown their own stored words to send twice.
		if (reply.status === 'transport_error' && intent.type === 'share' && sharesHolding(store.current(), intent) > heldBefore) {
			onSettled();
			return 'recorded';
		}
		if (reply.status !== 'settled') return reply.status === 'failed' && reply.code === 'SHARE_TEXT_INVALID' ? 'text_invalid' : 'not_sent';
// STEP 4: A settled reply calls onSettled(), so the page restarts an advance loop that went quiet or stopped: a settled ask_for_help or
//         crisis choice leaves a beat (crisis_support, the resumed plan) that only the loop runs.
		onSettled();
// STEP 5: A settled share that was replayed counts as recorded only when the room (after the STEP 2 resync) holds a user_share entry with
//         exactly these words, normalized the way the server stores them (line endings to '\n', ends trimmed). That is a double submit or a
//         lost reply of the same share. (Changed 2026-12-11, AUDIT Z4: it must be a NEW entry, counted against STEP 0.) Otherwise the gate was answered by something else, the words were never stored or checked, and the
//         outcome is 'not_recorded'. A failed resync also ends here as 'not_recorded', the safe side. (Changed 2026-12-11, AUDIT Y1: the
//         check now covers EVERY settled share, replayed or not. A crisis share that was too long, or that lost its gate to another tab,
//         settles fresh but is never stored; it must not be cleared as recorded either.)
		if (intent.type === 'share' && sharesHolding(store.current(), intent) <= heldBefore) return 'not_recorded';
// STEP 6: Every other settled reply -> 'recorded'.
		return 'recorded';
	}

	return { send };
}

function mustResync(reply: IntentReply, snap: RoomSnapshot): boolean {
	if (reply.status === 'transport_error') return true;
	if (reply.status === 'failed') return RESYNC_CODES.has(reply.code);
	if (reply.status === 'settled') return reply.replayed || reply.version > snap.version;
	return false;
}

/** How many user_share entries in the room hold exactly the share's words, normalized as the server stores them; 0 for any other intent. */
function sharesHolding(snap: RoomSnapshot, intent: UserIntent): number {
	if (intent.type !== 'share' || typeof intent.text !== 'string') return 0;
	const stored = intent.text.replace(LINE_BREAK, '\n').trim();
	if (stored === '') return 0;
	return snap.entries.filter((entry) => entry.kind === 'user_share' && entry.text === stored).length;
}
