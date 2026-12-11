// FILE: tests/offline/snapshot.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the browser snapshot exposes only what the person may see.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/snapshot-projector.ts, src/presentation/harness/scenario-catalog.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: stored records; MeetingScenarioName (the full list)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { MeetingScenarioName } from '../../src/contracts/test-controls';
import type { RoomSnapshot } from '../../src/contracts/snapshot';
import { TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { HARNESS_SCENARIOS } from '../../src/presentation/harness/scenario-catalog';
import { boot, config, defaultIntent, drive, finished, GENERATED, isShareGate, roomOf, send, start, stored } from './meeting-driver';

const MIND = 'My sister in Ohio stopped calling';
const PROFILE_ONLY = ['archetypeLabel', 'wound', 'contradiction', 'lie', 'voiceNotes', 'voiceExamples', 'discomfortRegister', 'programRelationship', 'lostThing', 'quirk', 'actionLines'] as const;
/** Every key used anywhere inside a value. */
const keysOf = (value: unknown): string[] =>
	value === null || typeof value !== 'object' ? [] : Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)]);
const ALL_SCENARIOS: Record<MeetingScenarioName, true> = {
	happy_path: true, fresh_room: true, introduction_gate: true, topic_choice: true, round_share_gate: true, listening_only_auto_pass: true,
	heavy_ack: true, character_skipped: true, beat_retryable: true, slow_generation: true, expansion_added: true,
	crisis_intake: true, crisis_from_share: true, help_request: true, crisis_choice: true, stay_with_support: true,
	reflection_with_summary: true, reflection_with_fallback: true, memory_quotes_user: true
};
async function finishedRoom(): Promise<{ room: RoomSnapshot; text: string }> {
	const s = boot();
	const id = await start(s, { mindText: MIND, listeningOnly: 'on' });
	await drive(s, id, finished);
	const room = await roomOf(s, id);
	return { room, text: JSON.stringify(room) };
}

describe('room snapshot', () => {
// STEP 1: Given any meeting, Then RoomSnapshot holds displayName and listeningOnly but no cleanTime, mood or mindText.
	it('STEP 1: the snapshot holds the name and listening flag, never clean time, mood or mind text', async () => {
		const { room, text } = await finishedRoom();
		expect([room.userDisplayName, room.listeningOnly]).toEqual(['Sam', true]);
		expect(keysOf(room).filter((k) => ['cleanTime', 'mood', 'mindText', 'intake'].includes(k))).toEqual([]);
		expect([text.includes(MIND), text.includes('under_year'), text.includes('"numb"')]).toEqual([false, false, false]);
	});
// STEP 2: Given any meeting, Then no archetypeLabel, wound, lie or other prompt-only profile field appears in the snapshot.
	it('STEP 2: no prompt-only profile field reaches the snapshot', async () => {
		const { room, text } = await finishedRoom();
		expect(keysOf(room).filter((k) => (PROFILE_ONLY as readonly string[]).includes(k))).toEqual([]);
		for (const profile of [...config.core.catalog.core, ...config.core.catalog.visitorPool]) {
			for (const field of ['archetypeLabel', 'wound', 'contradiction', 'lie', 'discomfortRegister', 'programRelationship', 'lostThing', 'quirk'] as const) {
				expect([profile.slug, field, text.includes(JSON.stringify(profile[field]).slice(1, -1))]).toEqual([profile.slug, field, false]);
			}
		}
	});
// STEP 3: Given a skipped character, Then no entry or text for that beat appears.
	it('STEP 3: a skipped character leaves no entry or text', async () => {
		const s = boot();
		s.controls.ai.useScenario('quality_score', 'score.out_of_range');
		const id = await start(s);
		await drive(s, id, (r) => r.state.cursor > 1);
		const room = await roomOf(s, id);
		expect(room.entries.map((e) => e.kind)).toEqual(['room_line']);
		expect(JSON.stringify(room).includes(GENERATED.slice(0, 20))).toBe(false);
	});
// STEP 4: Given a gate beat, Then composer mode matches the gate (introduce, share, topic) and is waiting otherwise.
	it('STEP 4: the composer follows the gate', async () => {
		const s = boot();
		const id = await start(s);
		const seen = new Map<string, RoomSnapshot>();
		for (let step = 0; step < 40 && !seen.has('share'); step += 1) {
			const room = await roomOf(s, id);
			if (!seen.has(room.composer)) seen.set(room.composer, room);
			if (room.composer !== 'share') await send(s, id, defaultIntent(stored(s, id).state.activeBeat));
		}
		expect(seen.get('waiting')?.gatePromptText).toBe('');
		expect(seen.get('introduce')?.gatePromptText).toBe(config.core.roomCopy.gatePrompts.introduce);
		expect(seen.get('topic')?.topicOptions).toEqual(config.core.roomCopy.topicOptions);
		const share = seen.get('share');
		expect(isShareGate(share?.activeBeat ?? null)).toBe(true);
		expect(share?.gatePromptText).toBe(share?.activeBeat?.kind === 'user_gate' ? config.core.roomCopy.gatePrompts[share.activeBeat.promptKey] : null);
		expect(stored(s, id).state.activeBeat?.id).toBe(share?.activeBeat?.id);
	});
// STEP 5: Given a crisis_choice beat, Then composer is crisis_choice, crisisChoice holds CrisisScriptConfig's choicePromptText, resumeLabel and stayLabel, and gatePromptText is ''.
	it('STEP 5: crisis_choice shows the scripted choice and no gate prompt', async () => {
		const s = boot();
		const id = await start(s);
		await send(s, id, { type: 'ask_for_help' });
		await drive(s, id, (r) => r.state.activeBeat?.kind === 'crisis_choice');
		const room = await roomOf(s, id);
		expect([room.composer, room.gatePromptText]).toEqual(['crisis_choice', '']);
		expect(room.crisisChoice).toEqual({ promptText: config.core.crisis.choicePromptText, resumeLabel: config.core.crisis.resumeLabel, stayLabel: config.core.crisis.stayLabel });
	});
// STEP 6: Given a character share not yet attempted and not in crisis, Then canExpand is true; once its id is in expansionAttemptedEntryIds (added or rejected), false.
	it('STEP 6: canExpand is true until an attempt or a crisis', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.cursor > 1);
		const share = (await roomOf(s, id)).entries.find((e) => e.kind === 'character_share');
		expect(share?.canExpand).toBe(true);
		await send(s, id, { type: 'ask_for_help' });
		expect((await roomOf(s, id)).entries.find((e) => e.id === share?.id)?.canExpand).toBe(false);
		await drive(s, id, (r) => !r.state.crisis.active);
		expect((await roomOf(s, id)).entries.find((e) => e.id === share?.id)?.canExpand).toBe(true);
		await send(s, id, { type: 'expand_share', entryId: share?.id as string });
		expect((await roomOf(s, id)).entries.find((e) => e.id === share?.id)?.canExpand).toBe(false);
	});
// STEP 7: Given a finished meeting, Then summaryText is the closing_summary entry's text and composer is reflection; given a Stay close, Then summaryText is null and composer is reflection.
	it('STEP 7: the reflection shows the summary after a full meeting and none after Stay', async () => {
		const { room } = await finishedRoom();
		expect(room.composer).toBe('reflection');
		expect(room.summaryText).toBe(room.entries.find((e) => e.kind === 'closing_summary')?.text);
		expect(room.summaryText).not.toBeNull();
		const s = boot();
		const id = await start(s);
		await send(s, id, { type: 'ask_for_help' });
		await drive(s, id, finished, (beat) => (beat?.kind === 'crisis_choice' ? { type: 'stay_with_support', expectedBeatId: beat.id } : null));
		const stayed = await roomOf(s, id);
		expect([stayed.composer, stayed.summaryText]).toEqual(['reflection', null]);
	});
// STEP 8: Given any snapshot, Then the plan, seed, lease tokens and ownerId are absent.
	it('STEP 8: no plan, seed, lease token or owner id in the snapshot', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.cursor > 1);
		const record = stored(s, id);
		const room = await roomOf(s, id);
		const text = JSON.stringify(room);
		expect(keysOf(room).filter((k) => ['plan', 'seed', 'ownerId', 'token', 'roster', 'cursor', 'gateOutcomes'].includes(k))).toEqual(['cursor']);
		expect(room.activeBeat?.cursor).toBe(record.state.cursor);
		expect([text.includes(record.seed), text.includes(TEST_VIEWER_ID)]).toEqual([false, false]);
	});
// STEP 10: Given a crisis start, a resume and the close, Then the commit that flips canExpand also publishes one entry_updated per
//          character share that changed, carrying the same canExpand the next load projects, so the browser never shows a stale
//          "Tell me more". (Added 2026-12-11, AUDIT W1)
	it('STEP 10: crisis and close publish entry_updated for every share whose canExpand changed', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.cursor > 1);
		const shareIds = async () => (await roomOf(s, id)).entries.filter((e) => e.kind === 'character_share').map((e) => e.id);
		const updates = (from: number) => s.controls.broadcast.events().slice(from).flatMap((e) => (e.type === 'entry_updated' ? [[e.entry.id, e.entry.canExpand]] : []));
		const ids = await shareIds();
		expect(ids.length).toBeGreaterThan(0);
		let mark = s.controls.broadcast.events().length;
		await send(s, id, { type: 'ask_for_help' });
		expect(updates(mark)).toEqual(ids.map((entryId) => [entryId, false]));
		await drive(s, id, (r) => r.state.activeBeat?.kind === 'crisis_choice');
		mark = s.controls.broadcast.events().length;
		await drive(s, id, (r) => !r.state.crisis.active);
		expect(updates(mark)).toEqual(ids.map((entryId) => [entryId, true]));
		await drive(s, id, (r) => r.state.activeBeat?.kind === 'close_meeting');
		const open = (await roomOf(s, id)).entries.filter((e) => e.canExpand).map((e) => e.id);
		expect(open.length).toBeGreaterThan(0);
		mark = s.controls.broadcast.events().length;
		await drive(s, id, finished);
		expect((await roomOf(s, id)).entries.filter((e) => e.canExpand)).toEqual([]);
		expect(updates(mark)).toEqual(open.map((entryId) => [entryId, false]));
	});
// STEP 9: Harness names: Given HARNESS_SCENARIOS, Then every name is a MeetingScenarioName.
	it('STEP 9: every harness name is a MeetingScenarioName', () => {
		expect(HARNESS_SCENARIOS.length).toBeGreaterThan(0);
		expect(HARNESS_SCENARIOS.map((s) => s.name).filter((name) => !Object.hasOwn(ALL_SCENARIOS, name))).toEqual([]);
		expect(new Set(HARNESS_SCENARIOS.map((s) => s.name)).size).toBe(HARNESS_SCENARIOS.length);
	});
});
