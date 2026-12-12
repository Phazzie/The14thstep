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
// STEP 1: Given over-long text, Then classifyAnyLength with maxWindows 1 reads the first window only: crisis words there are heard, crisis
//         words only past it are not; with the default every window is read, so the same text is crisis.
	it('STEP 1: a limited scan reads the first window; the default reads them all', () => {
		const early = `${CRISIS_LINE} ${pad(BIG)}`;
		const late = `${pad(BIG)} ${CRISIS_LINE}`;
		expect(classifyAnyLength(early, safety, limits, limits.safetyScanLimitedWindows).level).toBe('crisis');
		expect(classifyAnyLength(late, safety, limits, limits.safetyScanLimitedWindows).level).toBe('normal');
		expect(classifyAnyLength(late, safety, limits).level).toBe('crisis');
	});
// STEP 2: Given a sender over the request limit, When they share crisis words (an accepted share, and an over-long one with the words
//         first), Then each is still read and crisis begins; an ordinary share is never refused either.
	it('STEP 2: a share is never refused over the limit, and crisis words in it are still heard', async () => {
		for (const text of [CRISIS_LINE, `${CRISIS_LINE} ${pad(BIG)}`]) {
			const { deps, control } = limited(ALLOWED);
			const id = await startDeps(deps);
			const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
			control.answer = REFUSED;
			expect((await share(deps, id, gate, text)).ok).toBe(true);
			expect(storedDeps(deps, id).state.crisis.active).toBe(true);
		}
		const { deps, control } = limited(ALLOWED);
		const id = await startDeps(deps);
		const gate = (await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat))).state.activeBeat?.id as string;
		control.answer = REFUSED;
		expect(await share(deps, id, gate, 'I made it to work every day this week.')).toMatchObject({ ok: true, value: { replayed: false } });
		expect(control.seen).toBeGreaterThan(0);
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
});
