// FILE: tests/offline/share-scan.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove a share's words stay cheap to read for the server without ever going unread (added 2026-12-12, AUDIT R9-1).
// ALLOWED IMPORTS: vitest, src/contracts/*, src/wiring/test-wiring.ts, the files under test (src/domain/safety-scan.ts, src/application/handle-intent.ts), ./meeting-driver.ts
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: the built SafetyConfig and LimitsConfig (the first configured crisis phrase, used as data only); fake deps with a stub RequestLimits
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: The speed case uses a generous bound so it fails only when the classifier loses its word index, never on a slow machine.

import { describe, expect, it } from 'vitest';
import type { LimitDecision, RequestLimits } from '../../src/contracts/seams/request-limits';
import type { Result } from '../../src/contracts/result';
import type { LimiterErrorCode } from '../../src/contracts/errors';
import { TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { classifyAnyLength } from '../../src/domain/safety-scan';
import { handleIntent } from '../../src/application/handle-intent';
import { config, driveDeps, fakeDeps, finished, isShareGate, quiet, startDeps, storedDeps, type FakeDeps } from './meeting-driver';

type Answer = Result<LimitDecision, LimiterErrorCode>;
const REFUSED: Answer = { ok: true, value: { allowed: false, retryAfterMs: 42_000 } };
const ALLOWED: Answer = { ok: true, value: { allowed: true } };
const limits = config.core.limits;
const safety = config.core.safety;
const PHRASE = safety.crisisRules[0]?.phrase as string;
const FILLER = 'The coffee was warm and the chairs were stacked by the door. ';
const pad = (chars: number): string => FILLER.repeat(Math.ceil(chars / FILLER.length)).slice(0, chars);
const CRISIS_LINE = `Lately I just ${PHRASE} when the house is quiet.`;
const ADDRESS = '198.51.100.7';
const BIG = limits.safetyScanWindowChars * (limits.safetyScanMaxWindows - 1);

function limited(answer: Answer): { deps: FakeDeps; control: { answer: Answer; seen: number } } {
	const control = { answer, seen: 0 };
	const requestLimits: RequestLimits = {
		allowMeetingStart: () => control.answer,
		allowIntent: () => ((control.seen += 1), control.answer)
	};
	return { deps: { ...fakeDeps({}), requestLimits }, control };
}

const share = (deps: FakeDeps, id: string, expectedBeatId: string, text: string) =>
	handleIntent(deps, TEST_VIEWER_ID, id, { type: 'share', expectedBeatId, text }, quiet, ADDRESS);

describe('share scan depth and replays (AUDIT R9-1)', () => {
// STEP 1: Given over-long text with crisis words only at its far end, Then every window is read and it is crisis.
//         (Changed 2026-12-12, AUDIT R10-1) The round 9 shortcut that read one window past the request limit is gone: words are always read whole.
	it('STEP 1: every window of an over-long text is read', () => {
		expect(classifyAnyLength(`${CRISIS_LINE} ${pad(BIG)}`, safety, limits).level).toBe('crisis');
		expect(classifyAnyLength(`${pad(BIG)} ${CRISIS_LINE}`, safety, limits).level).toBe('crisis');
	});
// STEP 2: Given a limiter that refuses everything, When a person shares (crisis words late in an over-long share, or an ordinary share),
//         Then nothing is refused or shortened, crisis begins for the first, and the limiter is never asked about a share (AUDIT R10-1, R10-2).
	it('STEP 2: shares are never counted, refused or read short', async () => {
		for (const text of [CRISIS_LINE, `${pad(BIG)} ${CRISIS_LINE}`]) {
			const { deps, control } = limited(ALLOWED);
			const id = await startDeps(deps);
			const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
			control.answer = REFUSED;
			control.seen = 0;
			expect((await share(deps, id, gate, text)).ok).toBe(true);
			expect(storedDeps(deps, id).state.crisis.active).toBe(true);
			expect(control.seen).toBe(0);
		}
		const { deps, control } = limited(ALLOWED);
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
		control.answer = REFUSED;
		control.seen = 0;
		expect(await share(deps, id, gate, 'I made it to work every day this week.')).toMatchObject({ ok: true, value: { replayed: false } });
		expect(control.seen).toBe(0);
	});
// STEP 3: Given an answered beat that is not a share gate (the opening line), When a share with crisis words names it, Then it replays
//         and nothing changes: no share could have lost that beat, so its words are not read. A finished meeting replays the same way.
	it('STEP 3: replaying a beat that is not a share gate, or a finished meeting, replays without reading', async () => {
		const { deps } = limited(ALLOWED);
		const id = await startDeps(deps);
		const opening = storedDeps(deps, id).state.activeBeat?.id as string;
		await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat));
		const before = storedDeps(deps, id).state.version;
		expect(await share(deps, id, opening, CRISIS_LINE)).toEqual({ ok: true, value: { version: before, replayed: true } });
		expect(storedDeps(deps, id).state.crisis.active).toBe(false);
		await driveDeps(deps, id, finished);
		const done = storedDeps(deps, id);
		const lastGate = done.state.gateOutcomes.at(-1)?.cursor as number;
		const answered = `${lastGate}:user_gate:share`;
		expect(await share(deps, id, answered, CRISIS_LINE)).toEqual({ ok: true, value: { version: done.state.version, replayed: true } });
		expect(storedDeps(deps, id).state.status).toBe('finished');
	});
// STEP 4: Given a share gate answered by a pass (another tab), When a late share with crisis words names that gate, Then crisis begins
//         (AUDIT W9 still holds).
	it('STEP 4: a share that lost its gate to a pass still enters crisis', async () => {
		const { deps } = limited(ALLOWED);
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'pass', expectedBeatId: gate }, quiet, ADDRESS)).ok).toBe(true);
		expect((await share(deps, id, gate, CRISIS_LINE)).ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis.active).toBe(true);
	});
// STEP 5: Given adversarial over-long text (one skippable word repeated, and ordinary sentences), Then a full scan averages well under
//         100 ms (it took 70 to 90 ms per call before AUDIT R9-1 and about 20 to 30 ms after).
	it('STEP 5: a full scan of a body-sized share stays fast', () => {
		for (const text of ['the '.repeat(3900), pad(15_600)]) {
			classifyAnyLength(text, safety, limits);
			const runs = 5;
			const started = performance.now();
			for (let i = 0; i < runs; i += 1) classifyAnyLength(text, safety, limits);
			expect((performance.now() - started) / runs).toBeLessThan(100);
		}
	});
// STEP 6 (added 2026-12-12, AUDIT R11-2): Given a crisis share stored at a gate, support shown and the meeting resumed, When a second
//         tab sends DIFFERENT crisis words naming that same gate, Then crisis begins again; the same words again are a plain replay.
	it('STEP 6: a new crisis disclosure from a stale tab after Resume is heard', async () => {
		const { deps } = limited(ALLOWED);
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
		expect((await share(deps, id, gate, CRISIS_LINE)).ok).toBe(true);
		await driveDeps(deps, id, (r) => r.state.activeBeat?.kind === 'crisis_choice');
		const choice = storedDeps(deps, id).state.activeBeat?.id as string;
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'resume_meeting', expectedBeatId: choice }, quiet, ADDRESS)).ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis.active).toBe(false);
		expect(await share(deps, id, gate, CRISIS_LINE)).toMatchObject({ ok: true, value: { replayed: true } });
		expect(storedDeps(deps, id).state.crisis.active).toBe(false);
		expect((await share(deps, id, gate, `It is worse tonight. ${PHRASE} again.`)).ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis.active).toBe(true);
	});
// STEP 7 (added 2026-12-12, AUDIT R13-4): Given a name and a share each ordinary alone that read as crisis where prompts join them
//         ("So tired of: living"), or a mind text and a share that do ("So tired of" above "living"), Then the share enters crisis and
//         is never placed in a prompt; the same share under an ordinary name stays ordinary.
	it('STEP 7: a share is heard beside the name and the mind text prompts put it next to', async () => {
		for (const form of [{ displayName: 'So tired of' }, { displayName: 'Sam', mindText: 'So tired of' }, { displayName: 'Sam' }]) {
			const { deps } = limited(ALLOWED);
			const id = await startDeps(deps, form);
			const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
			expect((await share(deps, id, gate, 'living, honestly')).ok).toBe(true);
			const ordinary = form.displayName === 'Sam' && form.mindText === undefined;
			expect([form, storedDeps(deps, id).state.crisis.active]).toEqual([form, !ordinary]);
		}
	});
// STEP 8 (added 2026-12-12, AUDIT R16-1, R16-2): Given a share, a name or a mind text padded or split with direction marks so the raw text
//         hides crisis words from the scan windows ("want to " + 2500 marks + " die", "call 9" + mark + "11"), Then what is checked is the
//         text as stored, with the marks removed, and the meeting enters crisis.
	it('STEP 8: the safety check reads the text as it is stored', async () => {
		const MARK = '\u200E';
		const { deps } = limited(ALLOWED);
		const id = await startDeps(deps, { displayName: 'Sam' });
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
		await share(deps, id, gate, 'honestly i just want to ' + MARK.repeat(2500) + ' die');
		expect(storedDeps(deps, id).state.crisis.active).toBe(true);
		for (const form of [{ displayName: MARK.repeat(2000) + 'kill myself' }, { displayName: 'Sam', mindText: MARK.repeat(20000) + 'i want to kill myself tonight' + MARK.repeat(20000) }, { displayName: 'Sam', mindText: 'please call 9' + MARK + '11' }]) {
			const started = limited(ALLOWED);
			const meeting = await startDeps(started.deps, form);
			expect([form.mindText?.length ?? form.displayName.length, storedDeps(started.deps, meeting).state.crisis.active]).toEqual([form.mindText?.length ?? form.displayName.length, true]);
		}
	});
});
