// FILE: tests/offline/crisis.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the crisis lifecycle behaves as scripted.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName crisis_intake, crisis_from_share, help_request, crisis_choice, stay_with_support, slow_generation; a config override with a three-line responderLines script
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Every CrisisState expectation uses the one meaning written in src/contracts/safety.ts.

import { describe, expect, it } from 'vitest';
import type { AiSeam } from '../../src/contracts/seams/ai';
import type { UserIntent } from '../../src/contracts/intents';
import type { WorkflowDeps } from '../../src/contracts/workflows';
import { TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { crisisSupportId } from '../../src/domain/beat-id';
import { handleIntent } from '../../src/application/handle-intent';
import { config, driveDeps, fakeDeps, isShareGate, quiet, roomDeps, sendDeps, startDeps, storedDeps, type FakeDeps } from './meeting-driver';

const crisis = config.core.crisis;
const PHRASE = config.core.safety.crisisRules[0]?.phrase as string;
const MIND = `Honestly I ${PHRASE} most nights.`;
const SHARE = `Lately I just ${PHRASE} when the house is quiet.`;
const fill = (lines: readonly string[]): string => lines.map((line) => line.split(crisis.nameToken).join('Sam')).join('\n');
const code = (result: { ok: boolean; error?: { code: string } }): string | null => (result.ok ? null : (result.error?.code ?? null));
const transcript = async (deps: FakeDeps, id: string) => {
	const loaded = await deps.meetings.loadTranscript(id);
	if (!loaded.ok) throw new Error(loaded.error.code);
	return loaded.value;
};
const activeKind = (deps: FakeDeps, id: string): string | undefined => storedDeps(deps, id).state.activeBeat?.kind;
const advance = (deps: FakeDeps, id: string): Promise<unknown> => sendDeps(deps, id, { type: 'advance', expectedBeatId: storedDeps(deps, id).state.activeBeat?.id ?? null });
/** A started meeting, driven past the chair's opening, then interrupted by a help request at the active beat. */
async function helpAfterOpening(deps: FakeDeps): Promise<{ id: string; cursor: number }> {
	const id = await startDeps(deps);
	await driveDeps(deps, id, (r) => r.state.cursor >= 3);
	const cursor = storedDeps(deps, id).state.activeBeat?.cursor as number;
	expect((await sendDeps(deps, id, { type: 'ask_for_help' })).ok).toBe(true);
	return { id, cursor };
}
const choiceIntent = (deps: FakeDeps, id: string, type: 'resume_meeting' | 'stay_with_support'): UserIntent =>
	({ type, expectedBeatId: storedDeps(deps, id).state.activeBeat?.id as string });

describe('crisis lifecycle', () => {
// STEP 1: Intake crisis (D4): Given mindText matching a crisis rule, When the meeting starts, Then the stored record has version 0, status in_crisis, intakeSafetyLevel 'crisis', crisis { active true, trigger intake, resumeCursor 0, resourcesExpanded true, supportShown false, supportCount 0, intakeHandled false }, and the first advance serves crisis_support with trigger intake.
	it('STEP 1: crisis in the intake starts the meeting in crisis support', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps, { mindText: MIND });
		const state = storedDeps(deps, id).state;
		expect([state.version, state.status, state.intakeSafetyLevel]).toEqual([0, 'in_crisis', 'crisis']);
		expect(state.crisis).toEqual({ active: true, trigger: { source: 'intake' }, resumeCursor: 0, resourcesExpanded: true, supportShown: false, supportCount: 0, intakeHandled: false });
		expect(state.activeBeat).toMatchObject({ kind: 'crisis_support', trigger: { source: 'intake' }, id: crisisSupportId(0, 0) });
	});
// STEP 2: Support beat (D2, D3): Given crisis_support is active, When advance runs, Then exactly ONE crisis_script entry is stored whose text is every responderLines entry with {name} filled, joined by '\n', with crisisFlagged true; supportShown becomes true, supportCount 1, intakeHandled true for the intake trigger; the version rose by exactly 1; controls.ai.callCount('character_share') did not change.
	it('STEP 2: the support beat stores one flagged scripted entry with every line', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps, { mindText: MIND });
		const calls = deps.ai.callCount('character_share');
		expect(await advance(deps, id)).toEqual({ ok: true, value: { version: 1, replayed: false } });
		const scripts = (await transcript(deps, id)).filter((e) => e.kind === 'crisis_script');
		expect(scripts.map((e) => [e.text, e.crisisFlagged])).toEqual([[fill(crisis.responderLines), true]]);
		expect(storedDeps(deps, id).state.crisis).toMatchObject({ supportShown: true, supportCount: 1, intakeHandled: true });
		expect(deps.ai.callCount('character_share')).toBe(calls);
	});
// STEP 3: Multi-line script (D3): Given the three-line responderLines override, When crisis_support runs, Then one entry holds all three lines and the commit never returns DUPLICATE_ENTRY.
	it('STEP 3: a three-line script is one entry and commits cleanly', async () => {
		const lines = ['Hold on, {name}. We are stopping here.', 'Call or text 988 right now.', 'Reach them first, {name}.'];
		const deps = fakeDeps({}, { core: { crisis: { ...crisis, responderLines: lines } } });
		const { id } = await helpAfterOpening(deps);
		expect(await advance(deps, id)).toMatchObject({ ok: true });
		const scripts = (await transcript(deps, id)).filter((e) => e.kind === 'crisis_script');
		expect(scripts.map((e) => e.text)).toEqual([fill(lines)]);
		expect(scripts[0]?.text.split('\n')).toHaveLength(3);
	});
// STEP 4: Share crisis (D28): Given a share gate at cursor c, When the person shares crisis text, Then the user_share entry has crisisFlagged true, resumeCursor is c + 1, crisis_support is the next beat, and the share's commit raised the version by exactly 1.
	it('STEP 4: a crisis share is flagged and resumes after its own gate', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state;
		expect(await sendDeps(deps, id, { type: 'share', expectedBeatId: gate.activeBeat?.id as string, text: SHARE })).toEqual({ ok: true, value: { version: gate.version + 1, replayed: false } });
		const share = (await transcript(deps, id)).filter((e) => e.kind === 'user_share').at(-1);
		expect([share?.text, share?.crisisFlagged]).toEqual([SHARE, true]);
		const state = storedDeps(deps, id).state;
		expect(state.crisis).toMatchObject({ active: true, resumeCursor: gate.cursor + 1, trigger: { source: 'user_share', entryId: share?.id } });
		expect(state.activeBeat?.kind).toBe('crisis_support');
	});
// STEP 5: Help request: Given any non-finished beat at cursor c, When ask_for_help is sent, Then crisis begins with trigger help_request and resumeCursor c.
	it('STEP 5: a help request interrupts the active beat', async () => {
		const deps = fakeDeps({});
		const { id, cursor } = await helpAfterOpening(deps);
		expect(storedDeps(deps, id).state.crisis).toMatchObject({ active: true, trigger: { source: 'help_request' }, resumeCursor: cursor });
		expect(storedDeps(deps, id).state.status).toBe('in_crisis');
	});
// STEP 6: Crisis mid-beat (D9): Given slow_generation with a character beat claimed and not committed, When ask_for_help is sent, Then the claim is released; after resume_meeting, the next advance claims that beat at once (no BEAT_IN_PROGRESS) and stores one share.
	it('STEP 6: a generation in flight during a help request never lands, and its beat is claimable after resume', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const beat = (await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'character_share')).state.activeBeat as { id: string };
		let release = (): void => undefined;
		let started = (): void => undefined;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const generating = new Promise<void>((resolve) => { started = resolve; });
		const slowAi: AiSeam = {
			generateText: async (request) => { started(); await gate; return deps.ai.generateText(request); },
			scoreShare: (request) => deps.ai.scoreShare(request),
			extractNotes: (request) => deps.ai.extractNotes(request)
		};
		const slow: WorkflowDeps = { ...deps, ai: slowAi };
		const inFlight = handleIntent(slow, TEST_VIEWER_ID, id, { type: 'advance', expectedBeatId: beat.id }, quiet, null);
		await generating;
		expect((await sendDeps(deps, id, { type: 'ask_for_help' })).ok).toBe(true);
		release();
		expect(code(await inFlight)).toBe('STALE_BEAT');
		expect((await transcript(deps, id)).filter((e) => e.kind === 'character_share')).toEqual([]);
		await driveDeps(deps, id, (r) => !r.state.crisis.active);
		expect(storedDeps(deps, id).state.activeBeat?.id).toBe(beat.id);
		expect((await sendDeps(deps, id, { type: 'advance', expectedBeatId: beat.id })).ok).toBe(true);
		expect((await transcript(deps, id)).filter((e) => e.beatId === beat.id).map((e) => e.kind)).toEqual(['character_share']);
	});
// STEP 7: Resume: Given crisis_choice, When resume_meeting is sent, Then status is active, cursor equals the saved resumeCursor, crisis.active false, resumeCursor null, resourcesExpanded still true, the outcome crisis_resumed is stored, and telemetry crisis_resumed was recorded.
	it('STEP 7: resume returns to the saved cursor', async () => {
		const deps = fakeDeps({});
		const { id, cursor } = await helpAfterOpening(deps);
		await advance(deps, id);
		const choice = storedDeps(deps, id).state.activeBeat?.id as string;
		expect((await sendDeps(deps, id, choiceIntent(deps, id, 'resume_meeting'))).ok).toBe(true);
		const state = storedDeps(deps, id).state;
		expect([state.status, state.cursor, state.activeBeat?.cursor]).toEqual(['active', cursor, cursor]);
		expect(state.crisis).toMatchObject({ active: false, resumeCursor: null, resourcesExpanded: true });
		expect(await deps.meetings.loadOutcome({ meetingId: id, beatId: choice })).toEqual({ ok: true, value: { kind: 'crisis_resumed' } });
		expect(deps.telemetry.events().some((e) => e.name === 'crisis_resumed')).toBe(true);
	});
// STEP 8: Stay (D10, D11): Given crisis_choice, When stay_with_support is sent, Then one commit leaves status finished, closeReason 'stayed_with_support', crisis.active false, resumeCursor null, summaryEntryId null; one room_line entry holds stayClosingLines with {name} filled joined by '\n'; the crisis_choice outcome is stayed_with_support; the active beat is finished; telemetry crisis_stayed was recorded; callCount('close_summary') and callCount('memory_extraction') are 0 and no note was saved.
	it('STEP 8: stay closes the meeting gently in one commit', async () => {
		const deps = fakeDeps({});
		const { id } = await helpAfterOpening(deps);
		await advance(deps, id);
		const before = storedDeps(deps, id).state;
		const count = (await transcript(deps, id)).length;
		expect(await sendDeps(deps, id, choiceIntent(deps, id, 'stay_with_support'))).toEqual({ ok: true, value: { version: before.version + 1, replayed: false } });
		const state = storedDeps(deps, id).state;
		expect(state).toMatchObject({ status: 'finished', closeReason: 'stayed_with_support', summaryEntryId: null, activeBeat: { kind: 'finished' } });
		expect(state.crisis).toMatchObject({ active: false, resumeCursor: null });
		const added = (await transcript(deps, id)).slice(count);
		expect(added.map((e) => [e.kind, e.text])).toEqual([['room_line', fill(crisis.stayClosingLines)]]);
		expect(await deps.meetings.loadOutcome({ meetingId: id, beatId: before.activeBeat?.id as string })).toEqual({ ok: true, value: { kind: 'stayed_with_support' } });
		expect(deps.telemetry.events().some((e) => e.name === 'crisis_stayed')).toBe(true);
		expect([deps.ai.callCount('close_summary'), deps.ai.callCount('memory_extraction'), deps.memory.snapshot(TEST_VIEWER_ID).length]).toEqual([0, 0, 0]);
	});
// STEP 9: Stay replay: Given Stay already chosen, When stay_with_support is sent again with the same expectedBeatId, Then replayed true and nothing new is stored.
	it('STEP 9: a repeated stay replays', async () => {
		const deps = fakeDeps({});
		const { id } = await helpAfterOpening(deps);
		await advance(deps, id);
		const stay = choiceIntent(deps, id, 'stay_with_support');
		await sendDeps(deps, id, stay);
		const version = storedDeps(deps, id).state.version;
		const count = (await transcript(deps, id)).length;
		expect(await sendDeps(deps, id, stay)).toEqual({ ok: true, value: { version, replayed: true } });
		expect([storedDeps(deps, id).state.version, (await transcript(deps, id)).length]).toEqual([version, count]);
	});
// STEP 10: Double ask_for_help (D9, D28): Given crisis is active, When ask_for_help is sent twice, Then the second replays and changes nothing. Given a resumed meeting, When ask_for_help is sent again, Then crisis re-enters with supportShown false, the new crisis_support beat id uses subject supportCount + 1, and no commit returns DUPLICATE_ENTRY.
	it('STEP 10: a double help press enters once; a later press after resume enters anew', async () => {
		const deps = fakeDeps({});
		const { id } = await helpAfterOpening(deps);
		const version = storedDeps(deps, id).state.version;
		expect(await sendDeps(deps, id, { type: 'ask_for_help' })).toEqual({ ok: true, value: { version, replayed: true } });
		expect(storedDeps(deps, id).state.version).toBe(version);
		await advance(deps, id);
		await sendDeps(deps, id, choiceIntent(deps, id, 'resume_meeting'));
		expect((await sendDeps(deps, id, { type: 'ask_for_help' })).ok).toBe(true);
		const state = storedDeps(deps, id).state;
		expect(state.crisis).toMatchObject({ active: true, supportShown: false, supportCount: 1 });
		expect(state.activeBeat?.id).toBe(crisisSupportId(state.crisis.resumeCursor as number, 1));
		expect(state.activeBeat?.id).toMatch(/:crisis_support:2$/);
		expect(await advance(deps, id)).toMatchObject({ ok: true });
		expect((await transcript(deps, id)).filter((e) => e.kind === 'crisis_script')).toHaveLength(2);
	});
// STEP 11: Monotonic resources: Given crisis was entered once, Then every later snapshot has crisisPanel.expanded true.
	it('STEP 11: the expanded panel never collapses again', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		expect((await roomDeps(deps, id)).crisisPanel.expanded).toBe(false);
		await sendDeps(deps, id, { type: 'ask_for_help' });
		for (let step = 0; step < 60 && activeKind(deps, id) !== 'finished'; step += 1) {
			await driveDeps(deps, id, (r) => r.state.version > step + 1);
			expect((await roomDeps(deps, id)).crisisPanel.expanded).toBe(true);
		}
		expect(activeKind(deps, id)).toBe('finished');
	});
// STEP 12: Banner always (D13): Given any snapshot in any state, collapsed or expanded, Then crisisPanel.resourceLines holds 988, 741741, 1-800-662-4357 and 911.
	it('STEP 12: the banner numbers are always present', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const panels = [(await roomDeps(deps, id)).crisisPanel];
		await sendDeps(deps, id, { type: 'ask_for_help' });
		panels.push((await roomDeps(deps, id)).crisisPanel);
		for (const panel of panels) {
			const joined = panel.resourceLines.join('\n');
			for (const number of ['988', '741741', '1-800-662-4357', '911']) expect(joined).toContain(number);
			expect(panel.title).toBe(crisis.resourceTitle);
		}
		expect(panels.map((p) => p.expanded)).toEqual([false, true]);
	});
// STEP 13: Choice copy (D15): Given crisis_choice is active, Then snapshot.crisisChoice equals { promptText, resumeLabel, stayLabel } from CrisisScriptConfig; in any other composer mode crisisChoice is null.
	it('STEP 13: the choice copy comes from the crisis script', async () => {
		const deps = fakeDeps({});
		const { id } = await helpAfterOpening(deps);
		expect((await roomDeps(deps, id)).crisisChoice).toBeNull();
		await advance(deps, id);
		const room = await roomDeps(deps, id);
		expect(room.composer).toBe('crisis_choice');
		expect(room.crisisChoice).toEqual({ promptText: crisis.choicePromptText, resumeLabel: crisis.resumeLabel, stayLabel: crisis.stayLabel });
		await sendDeps(deps, id, choiceIntent(deps, id, 'resume_meeting'));
		expect((await roomDeps(deps, id)).crisisChoice).toBeNull();
	});
// STEP 14: Guards: Given status active, When resume_meeting is sent, Then NOT_IN_CRISIS; Given in_crisis, When expand_share is sent, Then EXPANSION_NOT_ALLOWED.
	it('STEP 14: resume outside crisis and expansion inside crisis are refused', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		await driveDeps(deps, id, (r) => r.state.cursor >= 3);
		expect(code(await sendDeps(deps, id, choiceIntent(deps, id, 'resume_meeting')))).toBe('NOT_IN_CRISIS');
		const share = (await transcript(deps, id)).find((e) => e.kind === 'character_share');
		await sendDeps(deps, id, { type: 'ask_for_help' });
		expect(code(await sendDeps(deps, id, { type: 'expand_share', entryId: share?.id as string }))).toBe('EXPANSION_NOT_ALLOWED');
	});
// STEP 15: Telemetry: Given any crisis_entered event, Then its fields are source, ruleCount and ruleIds as ONE comma-joined string (no array value), and no event carries user text.
	it('STEP 15: crisis telemetry carries rule ids as one string and never user text', async () => {
		const deps = fakeDeps({});
		await startDeps(deps, { mindText: MIND });
		const shareId = await startDeps(deps);
		await driveDeps(deps, shareId, (r) => isShareGate(r.state.activeBeat));
		await sendDeps(deps, shareId, { type: 'share', expectedBeatId: storedDeps(deps, shareId).state.activeBeat?.id as string, text: SHARE });
		await helpAfterOpening(deps);
		const entered = deps.telemetry.events().filter((e) => e.name === 'crisis_entered');
		expect(entered.map((e) => e.fields.source)).toEqual(['intake', 'user_share', 'help_request']);
		for (const event of entered) {
			expect(Object.keys(event.fields).sort()).toEqual(['ruleCount', 'ruleIds', 'source']);
			expect([typeof event.fields.ruleIds, typeof event.fields.ruleCount]).toEqual(['string', 'number']);
		}
		expect(entered[0]?.fields.ruleIds).toContain(config.core.safety.crisisRules[0]?.ruleId);
		const texts = deps.telemetry.events().flatMap((e) => Object.values(e.fields)).filter((v) => typeof v === 'string');
		expect(texts.filter((v) => v.includes(PHRASE) || v.includes('Sam') || v.includes('house is quiet'))).toEqual([]);
	});
// STEP 16: Given a character beat whose generation was in flight when help was pressed, When the person resumes and only then the old
//          generation finishes, Then it never lands (its lease was revoked by the crisis commits), and the next advance claims the beat at
//          once and stores exactly one share. (Added 2026-12-11, AUDIT W2)
	it('STEP 16: a generation that finishes after resume never lands', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const beat = (await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'character_share')).state.activeBeat as { id: string };
		let [release, started] = [(): void => undefined, (): void => undefined];
		const [gate, generating] = [new Promise<void>((resolve) => { release = resolve; }), new Promise<void>((resolve) => { started = resolve; })];
		const slowAi: AiSeam = {
			generateText: async (request) => { started(); await gate; return deps.ai.generateText(request); },
			scoreShare: (request) => deps.ai.scoreShare(request), extractNotes: (request) => deps.ai.extractNotes(request)
		};
		const inFlight = handleIntent({ ...deps, ai: slowAi }, TEST_VIEWER_ID, id, { type: 'advance', expectedBeatId: beat.id }, quiet, null);
		await generating;
		expect((await sendDeps(deps, id, { type: 'ask_for_help' })).ok).toBe(true);
		await advance(deps, id);
		expect((await sendDeps(deps, id, choiceIntent(deps, id, 'resume_meeting'))).ok).toBe(true);
		expect(storedDeps(deps, id).state.activeBeat?.id).toBe(beat.id);
		release();
		expect((await inFlight).ok).toBe(false);
		expect((await transcript(deps, id)).filter((e) => e.kind === 'character_share')).toEqual([]);
		expect((await sendDeps(deps, id, { type: 'advance', expectedBeatId: beat.id })).ok).toBe(true);
		expect((await transcript(deps, id)).filter((e) => e.beatId === beat.id).map((e) => e.kind)).toEqual(['character_share']);
	});
// STEP 17: Given a share gate already answered, When a late share with the same expectedBeatId carries crisis words, Then it is not
//          stored but crisis begins anyway (trigger help_request, telemetry source help_request); repeating it while crisis is active
//          replays. (Added 2026-12-11, AUDIT W9)
//          (Changed 2026-12-11, AUDIT X7) The trigger stays help_request, but the crisis_entered telemetry now names the classifier's source
//          'user_share' and its matched rule count (> 0), not help_request with 0.
	it('STEP 17: a crisis share that lost its gate still starts crisis support', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state;
		const beatId = gate.activeBeat?.id as string;
		expect((await sendDeps(deps, id, { type: 'share', expectedBeatId: beatId, text: 'Ninety days and the car still feels like home.' })).ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis.active).toBe(false);
		const late = { type: 'share' as const, expectedBeatId: beatId, text: SHARE };
		expect((await sendDeps(deps, id, late)).ok).toBe(true);
		const state = storedDeps(deps, id).state;
		expect(state.crisis).toMatchObject({ active: true, trigger: { source: 'help_request' } });
		expect((await transcript(deps, id)).filter((e) => e.kind === 'user_share').map((e) => e.text)).not.toContain(SHARE);
		const entered = deps.telemetry.events().filter((e) => e.name === 'crisis_entered');
		expect(entered.map((e) => [e.fields.source, Number(e.fields.ruleCount) > 0])).toEqual([['user_share', true]]);
		expect(await sendDeps(deps, id, late)).toEqual({ ok: true, value: { version: state.version, replayed: true } });
	});
// STEP 18: Given a crisis share that was stored and the person resumed, When the same share request is sent again, Then it replays and
//          crisis is not entered a second time. (Added 2026-12-11, AUDIT W9)
	it('STEP 18: replaying a stored crisis share never re-enters crisis', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state;
		const share = { type: 'share' as const, expectedBeatId: gate.activeBeat?.id as string, text: SHARE };
		expect((await sendDeps(deps, id, share)).ok).toBe(true);
		await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'crisis_choice');
		expect((await sendDeps(deps, id, choiceIntent(deps, id, 'resume_meeting'))).ok).toBe(true);
		expect(await sendDeps(deps, id, share)).toEqual({ ok: true, value: { version: storedDeps(deps, id).state.version, replayed: true } });
		expect(storedDeps(deps, id).state.crisis.active).toBe(false);
		expect(deps.telemetry.events().filter((e) => e.name === 'crisis_entered')).toHaveLength(1);
	});
// STEP 19: Given two shares racing for one gate, one plain and one with crisis words, Then exactly one is stored and crisis begins
//          whichever wins. (Added 2026-12-11, AUDIT W9)
	it('STEP 19: a racing crisis share starts crisis whether it wins or loses', async () => {
		for (const crisisFirst of [true, false]) {
			const deps = fakeDeps({});
			const id = await startDeps(deps);
			const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state;
			const beatId = gate.activeBeat?.id as string;
			const plain = sendDeps(deps, id, { type: 'share', expectedBeatId: beatId, text: 'Ninety days and the car still feels like home.' });
			const risky = sendDeps(deps, id, { type: 'share', expectedBeatId: beatId, text: SHARE });
			const results = crisisFirst ? await Promise.all([risky, plain]) : await Promise.all([plain, risky]);
			expect(results.map((r) => r.ok)).toEqual([true, true]);
			expect(storedDeps(deps, id).state.crisis.active).toBe(true);
			expect((await transcript(deps, id)).filter((e) => e.beatId === beatId && e.kind === 'user_share')).toHaveLength(1);
		}
	});
});
