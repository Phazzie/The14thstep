// FILE: tests/offline/person-intent.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove a share the server answered as a replay of another answer is never cleared as sent.
// ALLOWED IMPORTS: vitest, src/contracts/*, the files under test (src/presentation/client/person-intent.ts, src/presentation/client/snapshot-store.ts, src/presentation/client/intent-client.ts types), src/application/handle-intent.ts, src/application/load-room.ts, src/wiring/test-wiring.ts, ./meeting-driver.ts
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: a meeting on fresh fakes driven to a share gate (meeting-driver); a second "tab" whose sender runs handleIntent and whose store resyncs through loadRoom; stub senders for the failure paths
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P1, P2, P5, P6). The regression for P1 is STEP 1.

import { describe, expect, it } from 'vitest';
import type { MeetingId } from '../../src/contracts/ids';
import type { UserIntent } from '../../src/contracts/intents';
import type { RoomEvent, RoomSnapshot } from '../../src/contracts/snapshot';
import { handleIntent } from '../../src/application/handle-intent';
import { loadRoom } from '../../src/application/load-room';
import { TEST_SHARE_TEXT, TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import type { IntentReply, IntentSender } from '../../src/presentation/client/intent-client';
import { createPersonIntents } from '../../src/presentation/client/person-intent';
import { createSnapshotStore } from '../../src/presentation/client/snapshot-store';
import { config, driveDeps, fakeDeps, isShareGate, roomDeps, sendDeps, startDeps, storedDeps, type FakeDeps } from './meeting-driver';

const CRISIS_PHRASE = config.core.safety.crisisRules[0]?.phrase as string;
const TOO_LONG_CRISIS = `${'The chairs were stacked by the door. '.repeat(60)}Lately I just ${CRISIS_PHRASE} when the house is quiet.`;
const OTHER_WORDS = 'Tonight I am not okay and I have not told anyone in this room what happened this week.';

/** A browser tab over the real workflows: its store starts from `snapshot`, its sender runs handleIntent and applies the events. */
function tab(deps: FakeDeps, id: MeetingId, snapshot: RoomSnapshot) {
	const resyncs: number[] = [];
	const store = createSnapshotStore(snapshot, () => {
		resyncs.push(resyncs.length + 1);
		return loadRoom(deps, TEST_VIEWER_ID, id);
	});
	const sender: IntentSender = {
		async send(intent) {
			const events: RoomEvent[] = [];
			const result = await handleIntent(deps, TEST_VIEWER_ID, id, intent, { publish: async (e) => { events.push(e); return { ok: true, value: undefined }; } }, null);
			for (const event of events) store.apply(event);
			return result.ok ? { status: 'settled', version: result.value.version, replayed: result.value.replayed } : { status: 'failed', code: result.error.code, retryAfterMs: result.error.retryAfterMs };
		}
	};
	let settledCount = 0;
	const person = createPersonIntents(store, sender, () => {
		settledCount += 1;
	});
	return { store, person, resyncs, settled: () => settledCount };
}

/** A meeting at its first share gate, the gate beat, and a second tab opened on that same gate. */
async function atShareGate() {
	const deps = fakeDeps({});
	const id = await startDeps(deps);
	const record = await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat));
	const gate = record.state.activeBeat;
	if (gate === null) throw new Error('no share gate');
	return { deps, id, gate, tabB: tab(deps, id, await roomDeps(deps, id)) };
}

/** A stub sender answering one reply, and a store stub that counts resyncs. */
function stubbed(reply: IntentReply) {
	const resyncs: number[] = [];
	const snapshot = { version: 3, entries: [] } as unknown as RoomSnapshot;
	const store = { current: () => snapshot, resync: async () => { resyncs.push(1); return true; } };
	let settledCount = 0;
	const person = createPersonIntents(store, { send: async () => reply }, () => {
		settledCount += 1;
	});
	return { person, resyncs, settled: () => settledCount };
}

describe('person intents', () => {
// STEP 1 (P1 regression): Given tab A already shared at a gate, When tab B (still showing that gate) sends DIFFERENT words with the same expectedBeatId, Then the server replays (nothing stored), tab B resyncs first, the outcome is 'not_recorded' (the page keeps the words), and the words are in no transcript entry.
	it('STEP 1: a different share answered as a replay is not_recorded, after a resync', async () => {
		const { deps, id, gate, tabB } = await atShareGate();
		expect((await sendDeps(deps, id, { type: 'share', expectedBeatId: gate.id, text: TEST_SHARE_TEXT })).ok).toBe(true);
		const outcome = await tabB.person.send({ type: 'share', expectedBeatId: gate.id, text: OTHER_WORDS });
		expect(outcome).toBe('not_recorded');
		expect(tabB.resyncs).toEqual([1]);
		expect(tabB.store.current().version).toBe(storedDeps(deps, id).state.version);
		expect(tabB.store.current().activeBeat?.id).not.toBe(gate.id);
		expect(tabB.store.current().entries.some((e) => e.text === OTHER_WORDS)).toBe(false);
		expect(tabB.settled()).toBe(1); // A settled reply still restarts the loop (P2).
	});
// STEP 2: Given tab A shared, When tab B sends the SAME words at the same gate (a double submit or a lost reply), Then the outcome is 'recorded'; the words differ only in line endings and outer spaces, as the server stores them.
	it('STEP 2: the same share replayed is recorded', async () => {
		const { deps, id, gate, tabB } = await atShareGate();
		expect((await sendDeps(deps, id, { type: 'share', expectedBeatId: gate.id, text: TEST_SHARE_TEXT })).ok).toBe(true);
		expect(await tabB.person.send({ type: 'share', expectedBeatId: gate.id, text: `  ${TEST_SHARE_TEXT}\r\n` })).toBe('recorded');
	});
// STEP 3: Given crisis support is already active from tab A, When tab B presses "I need help", Then the replay resyncs tab B, which now shows the crisis (expanded panel, crisis beat), and the outcome is 'recorded' with onSettled called so the loop runs the support beat (P2).
	it('STEP 3: help pressed in a second tab during crisis resyncs into the crisis', async () => {
		const { deps, id, tabB } = await atShareGate();
		expect((await sendDeps(deps, id, { type: 'ask_for_help' })).ok).toBe(true);
		expect(tabB.store.current().crisisPanel.expanded).toBe(false);
		expect(await tabB.person.send({ type: 'ask_for_help' })).toBe('recorded');
		const kind = tabB.store.current().activeBeat?.kind;
		expect([tabB.resyncs.length, tabB.store.current().crisisPanel.expanded, kind === 'crisis_support' || kind === 'crisis_choice', tabB.settled()]).toEqual([1, true, true, 1]);
	});
// STEP 4: Failures (P5): SHARE_TEXT_INVALID -> 'text_invalid' with no resync; a 503 code -> 'not_sent' with no resync; STALE_BEAT and a lost reply -> 'not_sent' after a resync; a refused request -> 'not_sent'. onSettled never runs for these.
	it('STEP 4: every reply that is not settled is text_invalid or not_sent', async () => {
		const share: UserIntent = { type: 'share', expectedBeatId: '9:user_gate:share', text: 'x' };
		const cases: [IntentReply, string, number][] = [
			[{ status: 'failed', code: 'SHARE_TEXT_INVALID', retryAfterMs: null }, 'text_invalid', 0],
			[{ status: 'failed', code: 'SERVICE_UNAVAILABLE', retryAfterMs: null }, 'not_sent', 0],
			[{ status: 'failed', code: 'STALE_BEAT', retryAfterMs: null }, 'not_sent', 1],
			[{ status: 'transport_error' }, 'not_sent', 1],
			[{ status: 'rejected', httpStatus: 413 }, 'not_sent', 0]
		];
		for (const [reply, outcome, resyncCount] of cases) {
			const s = stubbed(reply);
			expect([await s.person.send(share), s.resyncs.length, s.settled()]).toEqual([outcome, resyncCount, 0]);
		}
	});
// STEP 5: Settled replies: a fresh (not replayed) settle at or below the store's version needs no resync; one above the store's version resyncs first.
	it('STEP 5: a settle resyncs only when replayed or ahead of the store', async () => {
		const pass: UserIntent = { type: 'pass', expectedBeatId: '9:user_gate:share' };
		const share: UserIntent = { type: 'share', expectedBeatId: '9:user_gate:share', text: 'x' };
		const notHeld = stubbed({ status: 'settled', version: 3, replayed: false });
		expect(await notHeld.person.send(share)).toBe('not_recorded');
		const level = stubbed({ status: 'settled', version: 3, replayed: false });
		expect([await level.person.send(pass), level.resyncs.length, level.settled()]).toEqual(['recorded', 0, 1]);
		const ahead = stubbed({ status: 'settled', version: 5, replayed: false });
		expect([await ahead.person.send(pass), ahead.resyncs.length]).toEqual(['recorded', 1]);
	});
// STEP 6 (Y1 regression): Given a share gate, When the person sends a share that is too long AND holds a crisis line, Then the server settles
//         it fresh (crisis support starts) but stores nothing, so the outcome is 'not_recorded' and the page keeps the words.
	it('STEP 6: a too-long crisis share starts support but is not_recorded', async () => {
		const { deps, id, gate, tabB } = await atShareGate();
		expect(TOO_LONG_CRISIS.length).toBeGreaterThan(config.core.limits.maxShareInputChars);
		expect(await tabB.person.send({ type: 'share', expectedBeatId: gate.id, text: TOO_LONG_CRISIS })).toBe('not_recorded');
		expect(storedDeps(deps, id).state.crisis.active).toBe(true);
		expect(tabB.store.current().entries.some((e) => e.text.includes(CRISIS_PHRASE))).toBe(false);
		expect(tabB.settled()).toBe(1);
	});
// STEP 7 (Z3): Given a share that is stored but whose reply is lost, When the resync shows the new entry, Then the outcome is 'recorded'
//         and the loop restarts, so the person is never shown their own stored words to send again.
	it('STEP 7: a stored share whose reply was lost is recorded', async () => {
		const { deps, id, gate, tabB } = await atShareGate();
		const lost = tab(deps, id, await roomDeps(deps, id));
		const sendLost = createPersonIntents(lost.store, { send: async (intent) => { await sendDeps(deps, id, intent); return { status: 'transport_error' }; } }, () => undefined);
		expect(await sendLost.send({ type: 'share', expectedBeatId: gate.id, text: TEST_SHARE_TEXT })).toBe('recorded');
		expect(tabB.store.current().version).toBeLessThan(storedDeps(deps, id).state.version);
	});
// STEP 8 (Z4): Given words already shared at an earlier gate, When a later share with the same words is answered as a replay of a
//         different answer, Then it is 'not_recorded': only a NEW entry with the words counts.
	it('STEP 8: an earlier entry with the same words does not count', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const first = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat;
		if (first === null) throw new Error('no share gate');
		expect((await sendDeps(deps, id, { type: 'share', expectedBeatId: first.id, text: TEST_SHARE_TEXT })).ok).toBe(true);
		const second = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat) && r.state.activeBeat?.id !== first.id)).state.activeBeat;
		if (second === null) throw new Error('no second share gate');
		const late = tab(deps, id, await roomDeps(deps, id));
		expect((await sendDeps(deps, id, { type: 'pass', expectedBeatId: second.id })).ok).toBe(true);
		expect(await late.person.send({ type: 'share', expectedBeatId: second.id, text: TEST_SHARE_TEXT })).toBe('not_recorded');
	});
});

