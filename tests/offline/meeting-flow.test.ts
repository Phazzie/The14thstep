// FILE: tests/offline/meeting-flow.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove a whole meeting runs from setup to finished on the fakes.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName happy_path, listening_only_auto_pass, heavy_ack, character_skipped, expansion_added, reflection_with_summary, reflection_with_fallback; controls.broadcast.closeAfter; config overrides (maxNotesPerViewer 0)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { Beat } from '../../src/contracts/beat';
import type { UserIntent } from '../../src/contracts/intents';
import type { RoomEvent } from '../../src/contracts/snapshot';
import type { BroadcastSeam } from '../../src/contracts/seams/broadcast';
import { TEST_SHARE_TEXT, TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { composeIntroduction } from '../../src/domain/introduction-composer';
import { heavyAckId, skipBeatId } from '../../src/domain/beat-id';
import { handleIntent } from '../../src/application/handle-intent';
import {
	boot, config, defaultIntent, drive, driveDeps, entries, fakeDeps, finished, isShareGate, MISSING_ID, quiet, roomOf, scored, send, start, startDeps, stored, STRANGER, type Answer
} from './meeting-driver';

describe('meeting flow on the fakes', () => {
// STEP 1: Given a valid setup form, When startMeeting runs, Then a meeting id comes back and the stored record has version 0, intakeSafetyLevel 'normal' and the intake server-side.
	it('STEP 1: startMeeting stores a version 0 record with the intake server-side', async () => {
		const s = boot();
		const id = await start(s, { displayName: '  Sam  ', mindText: 'Long week at work.' });
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		const record = stored(s, id);
		expect(record.state.version).toBe(0);
		expect(record.state.intakeSafetyLevel).toBe('normal');
		expect(record.ownerId).toBe(TEST_VIEWER_ID);
		expect(record.intake).toEqual({ schemaVersion: 1, displayName: 'Sam', cleanTime: 'under_year', mood: 'numb', mindText: 'Long week at work.', listeningOnly: false });
	});
// STEP 2: Given a new meeting, When advance is called repeatedly with the active beat id, Then beats arrive in plan order and every commit raises version by exactly 1 (D1).
	it('STEP 2: beats follow the plan and each commit raises the version by one', async () => {
		const s = boot();
		const id = await start(s);
		let last = stored(s, id);
		const cursors: number[] = [];
		while (!finished(last)) {
			const beat = last.state.activeBeat;
			if (beat !== null) cursors.push(beat.cursor);
			const result = await send(s, id, defaultIntent(beat));
			const next = stored(s, id);
			expect(result).toEqual({ ok: true, value: { version: last.state.version + 1, replayed: false } });
			expect(next.state.version).toBe(last.state.version + 1);
			last = next;
		}
		expect(cursors).toEqual([...cursors].sort((a, b) => a - b));
		last.state.plan.forEach((step, index) => { if (step.step !== 'conditional') expect(cursors).toContain(index); });
		expect(last.state.cursor).toBe(last.state.plan.length);
	});
// STEP 3: Condition skips (D7): Given a non-newcomer intake, When the cursor reaches the user_is_newcomer conditional, Then a condition_skipped outcome is stored under beat-id.skipBeatId(cursor, 'user_is_newcomer'), state.cursor equals the resolved beat's cursor in the same commit, and the next advance serves the following step (no beat id is served twice).
	it('STEP 3: a false user_is_newcomer conditional is skipped in the same commit', async () => {
		const s = boot();
		const id = await start(s);
		const cond = stored(s, id).state.plan.findIndex((step) => step.step === 'conditional' && step.condition === 'user_is_newcomer');
		await drive(s, id, (r) => r.state.cursor >= cond);
		const record = stored(s, id);
		expect(record.state.cursor).toBe(cond + 1);
		expect(record.state.activeBeat?.cursor).toBe(cond + 1);
		const replay = await send(s, id, { type: 'advance', expectedBeatId: skipBeatId(cond, 'user_is_newcomer') });
		expect(replay).toEqual({ ok: true, value: { version: record.state.version, replayed: true } });
		const served = await drive(s, id, finished);
		expect(served[0]?.id).toBe(record.state.activeBeat?.id);
		expect(new Set(served.map((beat) => beat.id)).size).toBe(served.length);
		expect((await entries(s, id)).map((e) => e.text)).not.toContain(config.core.roomCopy.roomLines.newcomer_nod);
	});
// STEP 4: Given the introduction gate, When the person introduces, Then a user_share entry with the composed introduction is stored, its gate outcome has meaningful false (D21), and greet_user follows.
	it('STEP 4: the introduction is composed server-side and never counts as meaningful', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.activeBeat?.kind === 'user_gate');
		const gate = stored(s, id).state.activeBeat as Extract<Beat, { kind: 'user_gate' }>;
		expect(gate.gate).toBe('introduction');
		expect((await send(s, id, { type: 'introduce', expectedBeatId: gate.id })).ok).toBe(true);
		const record = stored(s, id);
		const users = (await entries(s, id)).filter((e) => e.kind === 'user_share');
		expect(users.map((e) => e.text)).toEqual([composeIntroduction(record.intake, config.core.roomCopy)]);
		expect(record.state.gateOutcomes).toEqual([{ cursor: gate.cursor, outcome: 'spoken', entryId: users[0]?.id, meaningful: false }]);
		expect(record.state.activeBeat).toMatchObject({ kind: 'room_line', lineKey: 'greet_user' });
	});
// STEP 5: Given the introduction gate, When the person passes, Then PASS_NOT_ALLOWED comes back and nothing is stored.
	it('STEP 5: passing the introduction gate is refused', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.activeBeat?.kind === 'user_gate');
		const before = stored(s, id);
		const count = (await entries(s, id)).length;
		const result = await send(s, id, { type: 'pass', expectedBeatId: (before.state.activeBeat as Beat).id });
		expect(result.ok ? null : result.error.code).toBe('PASS_NOT_ALLOWED');
		expect(stored(s, id)).toEqual(before);
		expect(await entries(s, id)).toHaveLength(count);
	});
// STEP 6: Given the topic beat, When an exact topic option is chosen, Then state.topic equals it and marcus topic_ack follows; a non-option is TOPIC_INVALID.
	it('STEP 6: an exact topic option is stored and a near miss is refused', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.activeBeat?.kind === 'topic_choice');
		const beatId = (stored(s, id).state.activeBeat as Beat).id;
		const topic = config.core.roomCopy.topicOptions[1] as string;
		const wrong = await send(s, id, { type: 'choose_topic', expectedBeatId: beatId, topic: topic.toUpperCase() });
		expect(wrong.ok ? null : wrong.error.code).toBe('TOPIC_INVALID');
		expect(stored(s, id).state.topic).toBeNull();
		expect((await send(s, id, { type: 'choose_topic', expectedBeatId: beatId, topic })).ok).toBe(true);
		expect(stored(s, id).state.topic).toBe(topic);
		expect(stored(s, id).state.activeBeat).toMatchObject({ kind: 'character_share', slug: config.core.flow.chairSlug, interaction: 'topic_ack' });
	});
// STEP 7: Given a share gate, When the person shares meaningful text, Then the gate outcome is spoken and meaningful.
	it('STEP 7: a meaningful share is recorded as spoken and meaningful', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => isShareGate(r.state.activeBeat));
		const gate = stored(s, id).state.activeBeat as Beat;
		expect((await send(s, id, { type: 'share', expectedBeatId: gate.id, text: TEST_SHARE_TEXT })).ok).toBe(true);
		expect(stored(s, id).state.gateOutcomes.at(-1)).toMatchObject({ cursor: gate.cursor, outcome: 'spoken', meaningful: true });
	});
// STEP 8: Given listening-only, When a share gate is the active beat, Then it has autoPass true and the next advance records auto_passed with no composer.
	it('STEP 8: listening-only share gates auto-pass without a composer', async () => {
		const s = boot();
		const id = await start(s, { listeningOnly: 'on' });
		await drive(s, id, (r) => isShareGate(r.state.activeBeat));
		const gate = stored(s, id).state.activeBeat as Extract<Beat, { kind: 'user_gate' }>;
		expect(gate.autoPass).toBe(true);
		expect((await roomOf(s, id)).composer).toBe('waiting');
		expect((await send(s, id, { type: 'advance', expectedBeatId: gate.id })).ok).toBe(true);
		expect(stored(s, id).state.gateOutcomes.at(-1)).toEqual({ cursor: gate.cursor, outcome: 'auto_passed', entryId: null, meaningful: false });
		await drive(s, id, finished);
		expect((await entries(s, id)).filter((e) => e.kind === 'user_share')).toHaveLength(1);
	});
// STEP 9: Given two meaningful spoken shares (the introduction never counts), When round 2 reaches hard_question_due, Then the seeded hard-question speaker asks once.
	it('STEP 9: the seeded hard question is asked once after two meaningful shares', async () => {
		const s = boot();
		const id = await start(s);
		const served = await drive(s, id, finished);
		const asked = served.filter((beat): beat is Extract<Beat, { kind: 'character_share' }> => beat.kind === 'character_share' && beat.interaction === 'hard_question');
		expect(asked).toHaveLength(1);
		const step = stored(s, id).state.plan[asked[0]?.cursor ?? -1];
		expect(step?.step === 'conditional' ? step.condition : null).toBe('hard_question_due');
		const planned = step?.step === 'conditional' && step.then.step === 'character_share' ? step.then.speaker : null;
		expect(planned).toEqual({ by: 'slug', slug: asked[0]?.slug });
		expect(config.core.flow.hardQuestionSlugs).toContain(asked[0]?.slug);
		expect(stored(s, id).state.gateOutcomes.filter((g) => g.meaningful && g.cursor < (asked[0]?.cursor ?? 0)).length).toBeGreaterThanOrEqual(2);
		expect(stored(s, id).state.hardQuestionAsked).toBe(true);
	});
// STEP 10: Given the last gate was meaningful, When closing starts, Then marcus reflect_back runs; when it was a pass, Then it is skipped.
	it('STEP 10: reflect_back runs after a meaningful last share and is skipped after a pass', async () => {
		const reflects = (served: Beat[]) => served.filter((b) => b.kind === 'character_share' && b.interaction === 'reflect_back');
		const spoke = boot();
		const spokeId = await start(spoke);
		expect(reflects(await drive(spoke, spokeId, finished)).map((b) => (b as { slug: string }).slug)).toEqual([config.core.flow.chairSlug]);
		const passed = boot();
		const passedId = await start(passed);
		const pass: Answer = (beat) => (isShareGate(beat, 'anything_before_close') ? { type: 'pass', expectedBeatId: (beat as Beat).id } : null);
		expect(reflects(await drive(passed, passedId, finished, pass))).toEqual([]);
		const plan = stored(passed, passedId).state.plan;
		const cond = plan.findIndex((step) => step.step === 'conditional' && step.condition === 'user_last_turn_meaningful');
		const replay = await send(passed, passedId, { type: 'advance', expectedBeatId: skipBeatId(cond, 'user_last_turn_meaningful') });
		expect(replay.ok && replay.value.replayed).toBe(true);
	});
// STEP 11: Given a heavy share, When the next advance runs, Then marcus heavy_ack is served before the planned step and pendingHeavyAck clears.
	it('STEP 11: a heavy share gets the chair heavy_ack before the planned step', async () => {
		const s = boot();
		const id = await start(s);
		const heavy = `Tonight I kept thinking about ${config.core.safety.heavyRules[0]?.phrase} and what it cost me.`;
		await drive(s, id, (r) => r.state.pendingHeavyAck !== null, (beat) => (isShareGate(beat) ? { type: 'share', expectedBeatId: (beat as Beat).id, text: heavy } : null));
		const pending = stored(s, id).state.pendingHeavyAck as { entryId: string; cursor: number };
		const ack = stored(s, id).state.activeBeat as Beat;
		expect(ack).toMatchObject({ kind: 'character_share', slug: config.core.flow.chairSlug, interaction: 'heavy_ack', cursor: pending.cursor, id: heavyAckId(pending.cursor, pending.entryId) });
		expect((await send(s, id, { type: 'advance', expectedBeatId: ack.id })).ok).toBe(true);
		const after = stored(s, id);
		expect(after.state.pendingHeavyAck).toBeNull();
		expect(after.state.activeBeat?.cursor).toBe(pending.cursor);
		expect(after.state.activeBeat?.id).not.toBe(ack.id);
	});
// STEP 12: Given a candidate scoring 5 authenticity, When the character beat runs, Then the character is skipped with QUALITY_REJECTED and nothing of the text is stored.
	it('STEP 12: a candidate scoring 5 authenticity is skipped and never stored', async () => {
		const deps = fakeDeps({ 'score.happy': [scored(5)] });
		const id = await startDeps(deps);
		const beat = (await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'character_share')).state.activeBeat as Extract<Beat, { kind: 'character_share' }>;
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'advance', expectedBeatId: beat.id }, quiet, null)).ok).toBe(true);
		expect(await deps.meetings.loadOutcome({ meetingId: id, beatId: beat.id })).toEqual({ ok: true, value: { kind: 'character_skipped', slug: beat.slug, reason: 'QUALITY_REJECTED' } });
		const transcript = await deps.meetings.loadTranscript(id);
		expect(transcript.ok && transcript.value.filter((e) => e.kind === 'character_share' || e.text.includes('Ninety days'))).toEqual([]);
	});
// STEP 13: Farewell (D23): Given closing, When the farewell step resolves, Then its speaker is the last non-chair speaker before closing began, never the goodbye seat (heather) unless heather was that speaker before closing.
	// GAP: the "unless heather was that speaker" clause contradicts contracts/beat.ts (last_non_chair_speaker excludes the goodbye speaker) and speaker-rule-resolver STEP 4; the test follows the contract: the goodbye seat never says farewell.
	it('STEP 13: farewell goes to the last non-chair speaker before closing, never the goodbye seat', async () => {
		for (const seed of ['1'.padStart(64, '0'), '2'.padStart(64, '0'), 'a'.repeat(64)]) {
			const s = boot({ seeds: [seed] });
			const id = await start(s);
			await drive(s, id, (r) => r.state.activeBeat?.phase === 'closing');
			const before = stored(s, id).state.lastNonChairSpeaker;
			const served = await drive(s, id, finished);
			const farewell = served.find((b) => b.kind === 'character_share' && b.interaction === 'farewell') as { slug: string };
			const step = stored(s, id).state.plan.find((p) => p.step === 'character_share' && p.interaction === 'farewell');
			const fallback = step?.step === 'character_share' && step.speaker.by === 'last_non_chair_speaker' ? step.speaker.fallback : null;
			expect(farewell.slug).not.toBe(config.core.flow.goodbyeSlug);
			expect(farewell.slug).toBe(before !== null && before !== config.core.flow.goodbyeSlug ? before : fallback);
		}
	});
// STEP 14: Given close_meeting, When it runs, Then one closing_summary entry exists with speaker room, notes are saved, status is finished, closeReason 'plan_completed', and the finished beat is active (D6); any later intent other than a replay returns MEETING_FINISHED.
	it('STEP 14: close_meeting finishes the meeting with one summary and saved notes', async () => {
		const s = boot();
		const id = await start(s);
		const served = await drive(s, id, finished);
		const record = stored(s, id);
		const summaries = (await entries(s, id)).filter((e) => e.kind === 'closing_summary');
		expect(summaries).toHaveLength(1);
		expect(summaries[0]).toMatchObject({ speakerSlug: null, speakerLabel: '', id: record.state.summaryEntryId });
		expect(s.controls.memory.snapshot(TEST_VIEWER_ID).length).toBeGreaterThan(0);
		expect(record.state).toMatchObject({ status: 'finished', closeReason: 'plan_completed', activeBeat: { kind: 'finished' } });
		const help = await send(s, id, { type: 'ask_for_help' });
		expect(help.ok ? null : help.error.code).toBe('MEETING_FINISHED');
		const replay = await send(s, id, { type: 'advance', expectedBeatId: (served.at(-1) as Beat).id });
		expect(replay).toEqual({ ok: true, value: { version: record.state.version, replayed: true } });
	});
// STEP 15: Given the close summary fixture fails, When close_meeting runs, Then the closeSummaryFallback is stored as the closing_summary entry and the meeting still finishes.
	it('STEP 15: a failed summary stores the scripted fallback', async () => {
		const s = boot();
		s.controls.ai.useScenario('close_summary', 'generate.refusal');
		const id = await start(s);
		await drive(s, id, finished);
		expect((await entries(s, id)).filter((e) => e.kind === 'closing_summary').map((e) => e.text)).toEqual([config.core.roomCopy.closeSummaryFallback]);
		expect(stored(s, id).state.closeReason).toBe('plan_completed');
		expect(s.controls.telemetry.events().find((e) => e.name === 'meeting_closed')?.fields.summaryFallback).toBe(true);
	});
// STEP 16: Given maxNotesPerViewer 0, When close_meeting runs, Then controls.ai.callCount('memory_extraction') is 0 and the meeting finishes with notesSaved 0.
	it('STEP 16: memory off makes no extraction call', async () => {
		const s = boot({ config: { core: { limits: { ...config.core.limits, maxNotesPerViewer: 0 } } } });
		const id = await start(s);
		await drive(s, id, finished);
		expect(stored(s, id).state.closeReason).toBe('plan_completed');
		expect(s.controls.ai.callCount('memory_extraction')).toBe(0);
		expect(s.controls.telemetry.events().find((e) => e.name === 'meeting_closed')?.fields.notesSaved).toBe(0);
		expect(s.controls.memory.snapshot(TEST_VIEWER_ID)).toEqual([]);
	});
// STEP 17: Expansion (D29): Given expand_share on a character share, When it is added and when it is rejected, Then in both cases the parent id is in expansionAttemptedEntryIds, an entry_updated event re-projects the parent with canExpand false, and a later snapshot keeps canExpand false.
	it('STEP 17: an expansion attempt spends the button whether it is added or rejected', async () => {
		for (const rejected of [false, true]) {
			const s = boot();
			const id = await start(s);
			await drive(s, id, (r) => r.state.cursor > 1);
			const parent = (await entries(s, id)).find((e) => e.kind === 'character_share' && e.canExpand);
			expect(parent).toBeDefined();
			if (rejected) s.controls.ai.useScenario('quality_score', 'score.out_of_range');
			expect((await send(s, id, { type: 'expand_share', entryId: (parent as { id: string }).id })).ok).toBe(true);
			expect(stored(s, id).state.expansionAttemptedEntryIds).toEqual([parent?.id]);
			const updated = s.controls.broadcast.events().filter((e): e is Extract<RoomEvent, { type: 'entry_updated' }> => e.type === 'entry_updated');
			expect(updated.map((e) => [e.entry.id, e.entry.canExpand])).toEqual([[parent?.id, false]]);
			expect((await entries(s, id)).filter((e) => e.kind === 'expansion')).toHaveLength(rejected ? 0 : 1);
			await drive(s, id, (r) => r.state.cursor > 6);
			expect((await entries(s, id)).find((e) => e.id === parent?.id)?.canExpand).toBe(false);
		}
	});
// STEP 18: Given a meeting owned by viewer A, When viewer B loads it or sends any intent, Then MEETING_NOT_FOUND comes back exactly as for a missing id.
	it('STEP 18: a stranger sees exactly what a missing meeting shows', async () => {
		const s = boot();
		const id = await start(s);
		await drive(s, id, (r) => r.state.cursor > 2);
		const before = stored(s, id);
		const beatId = (before.state.activeBeat as Beat).id;
		expect(await s.actions.loadRoom(STRANGER, id)).toEqual(await s.actions.loadRoom(TEST_VIEWER_ID, MISSING_ID));
		const intents: UserIntent[] = [
			{ type: 'advance', expectedBeatId: beatId }, { type: 'introduce', expectedBeatId: beatId }, { type: 'share', expectedBeatId: beatId, text: TEST_SHARE_TEXT },
			{ type: 'pass', expectedBeatId: beatId }, { type: 'choose_topic', expectedBeatId: beatId, topic: 'x' }, { type: 'ask_for_help' },
			{ type: 'resume_meeting', expectedBeatId: beatId }, { type: 'stay_with_support', expectedBeatId: beatId }, { type: 'expand_share', entryId: MISSING_ID }
		];
		for (const intent of intents) {
			const stranger = await s.actions.handleIntent(STRANGER, id, intent, s.makeBroadcast().broadcast);
			const missing = await s.actions.handleIntent(TEST_VIEWER_ID, MISSING_ID, intent, s.makeBroadcast().broadcast);
			expect(stranger).toEqual(missing);
			expect(stranger.ok ? null : stranger.error.code).toBe('MEETING_NOT_FOUND');
		}
		expect(stored(s, id)).toEqual(before);
	});
// STEP 19: Given every commit, Then recorded broadcast events appear only after the matching state is readable from the store (persist before broadcast), and every event of one commit carries that commit's version.
	it('STEP 19: every event is published after its commit is readable, with that commit version', async () => {
		const s = boot();
		const id = await start(s);
		let published = 0;
		while (!finished(stored(s, id))) {
			const inner = s.makeBroadcast().broadcast;
			const before = stored(s, id).state.version;
			const checking: BroadcastSeam = {
				publish: async (event) => {
					if ('version' in event) expect([event.version, stored(s, id).state.version]).toEqual([before + 1, before + 1]);
					published += 1;
					return inner.publish(event);
				}
			};
			expect((await send(s, id, defaultIntent(stored(s, id).state.activeBeat), checking)).ok).toBe(true);
		}
		expect(published).toBeGreaterThan(0);
		expect(s.controls.broadcast.events()).toHaveLength(published);
	});
// STEP 20: SSE closed mid-beat: Given controls.broadcast.closeAfter(1), When a commit emits several events, Then the commit stands, telemetry broadcast_dropped is recorded, and the next loadRoom shows every committed entry.
	it('STEP 20: a closed stream never undoes the commit', async () => {
		const s = boot();
		const id = await start(s);
		s.controls.broadcast.closeAfter(1);
		const before = stored(s, id);
		const result = await send(s, id, defaultIntent(before.state.activeBeat));
		expect(result.ok).toBe(true);
		expect(stored(s, id).state.version).toBe(before.state.version + 1);
		expect(s.controls.broadcast.events()).toHaveLength(1);
		expect(s.controls.broadcast.failures().length).toBeGreaterThan(0);
		expect(s.controls.telemetry.events().some((e) => e.name === 'broadcast_dropped')).toBe(true);
		expect((await entries(s, id)).map((e) => e.text)).toEqual([config.core.roomCopy.roomLines.empty_chair]);
	});
});
