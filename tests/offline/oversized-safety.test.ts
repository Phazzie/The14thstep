// FILE: tests/offline/oversized-safety.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove crisis words are heard in text the room refuses (added 2026-12-11, AUDIT X1; also the X3, X4 cases).
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: the built SafetyConfig and LimitsConfig (the first configured crisis phrase, used as data only); fakes from meeting-driver.ts
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Rejected text must never be stored: every case checks the stored intake or transcript for it.

import { describe, expect, it } from 'vitest';
import type { MeetingStoreSeam } from '../../src/contracts/seams/meeting-store';
import { TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { classifySafety } from '../../src/domain/safety-classifier';
import { classifyAnyLength } from '../../src/domain/safety-scan';
import { startMeeting } from '../../src/application/start-meeting';
import { forgetMemory } from '../../src/application/forget-memory';
import { config, driveDeps, FORM, fakeDeps, finished, isShareGate, sendDeps, startDeps, storedDeps, type FakeDeps } from './meeting-driver';

const limits = config.core.limits;
const safety = config.core.safety;
const PHRASE = safety.crisisRules[0]?.phrase as string;
const FILLER = 'The coffee was warm and the chairs were stacked by the door. ';
const pad = (chars: number): string => FILLER.repeat(Math.ceil(chars / FILLER.length)).slice(0, chars);
const CRISIS_LINE = `Lately I just ${PHRASE} when the house is quiet.`;
const LONG_MIND = `${pad(limits.maxMindChars)} ${CRISIS_LINE}`;
const LONG_SHARE = `${pad(limits.maxShareInputChars)} ${CRISIS_LINE}`;
const sharesOf = async (deps: FakeDeps, id: string): Promise<string[]> => {
	const loaded = await deps.meetings.loadTranscript(id);
	if (!loaded.ok) throw new Error(loaded.error.code);
	return loaded.value.filter((e) => e.kind === 'user_share').map((e) => e.text);
};
const entered = (deps: FakeDeps) => deps.telemetry.events().filter((e) => e.name === 'crisis_entered');

describe('safety before length', () => {
// STEP 1: Given the filler alone, Then it classifies normal (so every crisis result below comes from the crisis line).
	it('STEP 1: the filler is ordinary text', () => {
		expect(classifySafety(pad(limits.maxShareInputChars), safety).level).toBe('normal');
		expect(classifyAnyLength(pad(limits.maxShareInputChars * 7), safety, limits).level).toBe('normal');
	});
// STEP 2: Given text no longer than the scan window, Then classifyAnyLength answers exactly what classifySafety answers.
	it('STEP 2: text within the window gets exactly the classifier\'s answer', () => {
		for (const text of [CRISIS_LINE, pad(limits.safetyScanWindowChars - CRISIS_LINE.length - 1) + ' ' + CRISIS_LINE, 'ninety days', '']) {
			expect(classifyAnyLength(text, safety, limits)).toEqual(classifySafety(text, safety));
		}
	});
// STEP 3: Given a crisis line at the very end, or the very start, of text far longer than every window together, Then it is still crisis;
//         a crisis line straddling two windows is heard through the overlap.
	it('STEP 3: long text is read in bounded windows that keep both ends and every seam', () => {
		const huge = pad(limits.safetyScanWindowChars * limits.safetyScanMaxWindows * 2);
		expect(classifyAnyLength(`${huge} ${CRISIS_LINE}`, safety, limits).level).toBe('crisis');
		expect(classifyAnyLength(`${CRISIS_LINE} ${huge}`, safety, limits).level).toBe('crisis');
		const seam = limits.safetyScanWindowChars - limits.safetyScanOverlapChars;
		const across = `${pad(seam - (CRISIS_LINE.length >> 1))}${CRISIS_LINE} ${pad(limits.safetyScanWindowChars)}`;
		expect(classifyAnyLength(across, safety, limits).level).toBe('crisis');
	});
});

describe('crisis in refused intake answers', () => {
// STEP 4: Given a mindText too long to accept that holds crisis words, Then the meeting starts in crisis support with mindText '' stored.
	it('STEP 4: an over-long crisis mindText starts the meeting in crisis without storing it', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps, { mindText: LONG_MIND });
		const record = storedDeps(deps, id);
		expect([record.state.status, record.state.intakeSafetyLevel, record.intake.mindText]).toEqual(['in_crisis', 'crisis', '']);
		expect(record.state.crisis).toMatchObject({ active: true, trigger: { source: 'intake' } });
		expect(JSON.stringify(deps.telemetry.events()).includes(PHRASE)).toBe(false);
	});
// STEP 5: Given crisis words in mindText and another answer the room refuses (a mood outside the options; a refused name is STEP 11), Then no meeting starts, the issues come back with crisisSupport true,
//         and crisis_entered is recorded with meetingId null and rule ids only.
//         (Changed 2026-12-12, AUDIT R9-2) A refused or blank clean time or mood is now replaced by intakeOptions.crisisFallback, so the
//         meeting starts in crisis support (a refused mindText stored as '', the fallback choices used); an ordinary refused form still comes back.
	it('STEP 5: crisis words beside refused or blank choices still start crisis support', async () => {
		const fallback = config.core.intakeOptions.crisisFallback;
		for (const form of [{ ...FORM, mood: 'not-a-mood', mindText: LONG_MIND }, { ...FORM, cleanTime: undefined, mood: undefined, mindText: CRISIS_LINE }]) {
			const deps = fakeDeps({});
			const result = await startMeeting(deps, TEST_VIEWER_ID, form, null);
			expect(result.ok && 'meetingId' in result.value).toBe(true);
			const id = result.ok && 'meetingId' in result.value ? result.value.meetingId : '';
			const record = storedDeps(deps, id);
			expect(record.state.status).toBe('in_crisis');
			expect(record.intake.mindText === '' || record.intake.mindText === CRISIS_LINE).toBe(true);
			expect(record.intake.mood).toBe(fallback.mood);
			// (Added 2026-12-12, AUDIT R10-3) The fallback is "I'd rather not say", so no mood or clean time is made up for the person.
			expect(record.intake.mood).toBe(config.core.intakeOptions.unsaidMood);
			if (form.cleanTime === undefined) expect(config.core.roomCopy.cleanTimePhrases[record.intake.cleanTime]).toBe('');
			expect(entered(deps).map((e) => e.fields.source)).toEqual(['intake']);
		}
		const deps = fakeDeps({});
		const ordinary = await startMeeting(deps, TEST_VIEWER_ID, { ...FORM, displayName: '', mindText: pad(limits.maxMindChars + 10) }, null);
		expect(ordinary.ok && 'issues' in ordinary.value && ordinary.value.crisisSupport).toBe(false);
	});
});

describe('crisis in refused shares', () => {
// STEP 6: Given an open share gate, When a share too long to accept holds crisis words, Then crisis begins (telemetry source user_share),
//         nothing is stored, and Resume later returns to the same open gate.
	it('STEP 6: an over-long crisis share enters crisis and stores nothing', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat;
		const reply = await sendDeps(deps, id, { type: 'share', expectedBeatId: gate?.id as string, text: LONG_SHARE });
		expect(reply.ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis).toMatchObject({ active: true, trigger: { source: 'help_request' } });
		expect(entered(deps).map((e) => e.fields.source)).toEqual(['user_share']);
		expect((await sharesOf(deps, id)).some((text) => text.includes(PHRASE))).toBe(false);
		const ordinary = fakeDeps({});
		const other = await startDeps(ordinary);
		const open = (await driveDeps(ordinary, other, (r) => isShareGate(r.state.activeBeat))).state.activeBeat;
		const refused = await sendDeps(ordinary, other, { type: 'share', expectedBeatId: open?.id as string, text: pad(limits.maxShareInputChars + 5) });
		expect(refused.ok ? null : refused.error.code).toBe('SHARE_TEXT_INVALID');
	});
// STEP 7: Given a gate already answered, When a late over-long share for that gate holds crisis words (the replay path), Then crisis begins
//         once, nothing is stored, and the same request repeated replays.
	it('STEP 7: the replay path hears crisis in an over-long late share', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat;
		const beatId = gate?.id as string;
		expect((await sendDeps(deps, id, { type: 'share', expectedBeatId: beatId, text: 'Ninety days and the car still feels like home.' })).ok).toBe(true);
		const late = { type: 'share' as const, expectedBeatId: beatId, text: LONG_SHARE };
		expect((await sendDeps(deps, id, late)).ok).toBe(true);
		const state = storedDeps(deps, id).state;
		expect(state.crisis.active).toBe(true);
		expect(entered(deps).map((e) => e.fields.source)).toEqual(['user_share']);
		expect((await sharesOf(deps, id)).some((text) => text.includes(PHRASE))).toBe(false);
		expect(await sendDeps(deps, id, late)).toEqual({ ok: true, value: { version: state.version, replayed: true } });
	});
});

describe('stale work after crisis (AUDIT X3) and forget generations (AUDIT X4)', () => {
// STEP 8: Given a character beat whose worker is still loading when the person asks for help and then resumes, Then that old worker makes
//         no model call and answers BEAT_IN_PROGRESS, and the meeting goes on from the fresh claim.
	it('STEP 8: a pre-crisis worker learns its claim is dead before calling the model', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'character_share');
		let open: () => void = () => undefined;
		const held = new Promise<void>((resolve) => { open = resolve; });
		let first = true;
		const slow: MeetingStoreSeam = Object.create(deps.meetings, {
			loadTranscript: { value: async (meetingId: string) => { if (first) { first = false; await held; } return deps.meetings.loadTranscript(meetingId); } }
		});
		const slowDeps: FakeDeps = { ...deps, meetings: slow as FakeDeps['meetings'] };
		const beatId = storedDeps(deps, id).state.activeBeat?.id as string;
		const oldWorker = sendDeps(slowDeps, id, { type: 'advance', expectedBeatId: beatId });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect((await sendDeps(deps, id, { type: 'ask_for_help' })).ok).toBe(true);
		await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'crisis_choice');
		const choice = storedDeps(deps, id).state.activeBeat?.id as string;
		expect((await sendDeps(deps, id, { type: 'resume_meeting', expectedBeatId: choice })).ok).toBe(true);
		const calls = deps.ai.callCount('character_share');
		open();
		const late = await oldWorker;
		expect(late.ok ? null : late.error.code).toBe('BEAT_IN_PROGRESS');
		expect(deps.ai.callCount('character_share')).toBe(calls);
		await driveDeps(deps, id, finished);
	});
// STEP 9: Given "forget everything" between two meetings, Then the first meeting carries the old generation and stores no notes when it
//          closes later, and the second carries the new one and stores; no clock reading decides it.
	it('STEP 9: meetings are stamped with the forget generation they started in', async () => {
		const deps = fakeDeps({});
		const before = await startDeps(deps);
		expect(storedDeps(deps, before).forgetGeneration).toBe(0);
		expect((await forgetMemory(deps, TEST_VIEWER_ID)).ok).toBe(true);
		const after = await startDeps(deps);
		expect(storedDeps(deps, after).forgetGeneration).toBe(1);
		await driveDeps(deps, before, finished);
		expect(deps.memory.snapshot(TEST_VIEWER_ID)).toEqual([]);
		await driveDeps(deps, after, finished);
		expect(deps.memory.snapshot(TEST_VIEWER_ID).length).toBeGreaterThan(0);
		deps.memory.failNext('forgetGeneration', 'STORAGE_UNAVAILABLE');
		expect(storedDeps(deps, await startDeps(deps)).forgetGeneration).toBe(-1);
	});
// STEP 10 (Y7, Z1): Given a crisis line typed as the name, Then it is heard like one in mindText and the meeting starts in crisis support,
//          but the typed words are never used: the stored name is roomCopy.withheldName, and they appear in no transcript entry or telemetry.
//          A crisis name the room would refuse (too long) starts the meeting the same way.
	it('STEP 10: a crisis line typed as the name is heard and never used as the name', async () => {
		const deps = fakeDeps({});
		const record = storedDeps(deps, await startDeps(deps, { displayName: PHRASE }));
		expect([record.state.status, record.state.intakeSafetyLevel, record.intake.displayName]).toEqual(['in_crisis', 'crisis', config.core.roomCopy.withheldName]);
		const loaded = await deps.meetings.loadTranscript(record.id);
		expect(loaded.ok && loaded.value.some((e) => e.text.includes(PHRASE))).toBe(false);
		expect(JSON.stringify(deps.telemetry.events()).includes(PHRASE)).toBe(false);
		const long = storedDeps(deps, await startDeps(deps, { displayName: `${pad(limits.maxNameChars)} ${PHRASE}` }));
		expect([long.state.status, long.intake.displayName]).toEqual(['in_crisis', config.core.roomCopy.withheldName]);
		// (Added 2026-12-12, AUDIT R11-1) Spaces that collapse away can never push the words past the classified window.
		const padded = storedDeps(deps, await startDeps(deps, { displayName: `I${' '.repeat(limits.safetyScanWindowChars + 100)}${PHRASE}` }));
		expect([padded.state.status, padded.intake.displayName]).toEqual(['in_crisis', config.core.roomCopy.withheldName]);
		// (Added 2026-12-12, AUDIT R12-1, R12-2, R12-3) A name with a hidden or look-alike character, a name that is crisis only inside
		// "I'm ...", and a name that is crisis only above the mind text are all heard and withheld; a crisis mind text keeps a plain name.
		// (Changed 2026-12-12, AUDIT R13-5) The name sits right above the mind text only when clean time and mood are both unsaid.
		const unsaid = { cleanTime: 'prefer_not_to_say', mood: 'prefer_not_to_say' };
		for (const form of [{ displayName: 'ki\u200Bll myself' }, { displayName: 'k\u0456ll myself' }, { displayName: 'not safe' }, { displayName: 'So tired of', mindText: 'living', ...unsaid }, { displayName: 'Ηang myself' }, { displayName: '\u2065' + 'kill myself' }]) {
			const heard = storedDeps(deps, await startDeps(deps, form));
			expect([form.displayName, heard.state.status, heard.intake.displayName]).toEqual([form.displayName, 'in_crisis', config.core.roomCopy.withheldName]);
		}
		const kept = storedDeps(deps, await startDeps(deps, { displayName: 'Sam', mindText: CRISIS_LINE }));
		expect([kept.state.status, kept.intake.displayName]).toEqual(['in_crisis', 'Sam']);
		// (Added 2026-12-12, AUDIT R13-2, R13-5) Ordinary names stay: the room's own clean-time words never count against a name, and a
		// name is read only beside the lines a prompt really puts next to it. (Changed AUDIT R14-1, R15-5: "Ben" is no longer "been", and "Odd"
		// is ordinary again now that OD'd is read before its apostrophe goes.)
		const ordinary = [
			{ displayName: 'Cliff', cleanTime: 'not_clean_now' }, { displayName: 'Jeff Bridges', cleanTime: 'not_clean_now' },
			{ displayName: 'Ben' }, { displayName: 'Odd' }, { displayName: 'Ion', mindText: 'Want to live a better life this year.' },
			{ displayName: 'So tired of', mindText: 'living' }
		];
		for (const form of ordinary) {
			const heard = storedDeps(deps, await startDeps(deps, form));
			expect([form.displayName, heard.state.status, heard.intake.displayName]).toEqual([form.displayName, 'active', form.displayName]);
		}
	});
// STEP 11 (V1): Given crisis words in mindText and a name the room refuses (blank, the likeliest case), Then the meeting starts in crisis
//          support under roomCopy.withheldName; nobody in crisis is sent back to fix a name.
	it('STEP 11: a crisis intake with a refused name starts in crisis under the withheld name', async () => {
		const deps = fakeDeps({});
		const record = storedDeps(deps, await startDeps(deps, { displayName: '', mindText: CRISIS_LINE }));
		expect([record.state.status, record.intake.displayName, record.intake.mindText]).toEqual(['in_crisis', config.core.roomCopy.withheldName, CRISIS_LINE]);
	});
});

