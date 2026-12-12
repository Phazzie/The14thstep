// FILE: tests/offline/request-limits-route.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the request limits slow only the AI-spending steps of an owner's meeting, never a crisis or a stranger's post.
// ALLOWED IMPORTS: vitest, src/contracts/*, src/wiring/test-wiring.ts, the files under test (src/application/handle-intent.ts, src/application/start-meeting.ts, src/presentation/routes/+page.server.ts, src/presentation/routes/meeting/[meetingId]/intent/+server.ts), ./meeting-driver.ts
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: fake deps whose RequestLimits is a stub that allows, refuses or fails and records every call; the routes called with stubbed locals
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R6-1). Rewritten 2026-12-12 (AUDIT R7-1, R7-2, R7-3): the limits moved from the routes into the
//       workflows, after the owner check and after the words are read.

import { describe, expect, it } from 'vitest';
import type { LimitDecision, RequestLimits, RequesterAddress } from '../../src/contracts/seams/request-limits';
import type { Result } from '../../src/contracts/result';
import type { LimiterErrorCode } from '../../src/contracts/errors';
import { TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { handleIntent } from '../../src/application/handle-intent';
import { startMeeting } from '../../src/application/start-meeting';
import { actions } from '../../src/presentation/routes/+page.server';
import { POST } from '../../src/presentation/routes/meeting/[meetingId]/intent/+server';
import { config, driveDeps, fakeDeps, FORM, isShareGate, MISSING_ID, quiet, sendDeps, startDeps, STRANGER, storedDeps, type FakeDeps } from './meeting-driver';

type Answer = Result<LimitDecision, LimiterErrorCode>;
const REFUSED: Answer = { ok: true, value: { allowed: false, retryAfterMs: 42_000 } };
const ALLOWED: Answer = { ok: true, value: { allowed: true } };
const BROKEN: Answer = { ok: false, error: { code: 'LIMITER_UNAVAILABLE', message: '', retryAfterMs: null } };
const ADDRESS = '203.0.113.9';
const PHRASE = config.core.safety.crisisRules[0]?.phrase as string;
const MIND = `Honestly I ${PHRASE} most nights.`;
const SHARE = `Lately I just ${PHRASE} when the house is quiet.`;
const MEETING = '00000000-0000-4000-8000-000000000001';
const ORIGIN = 'http://localhost';
const PANEL = { resourceTitle: 'If you need help now', resourceLines: ['988'] };

/** A limiter stub: `answer` can be changed mid-test; every call is recorded as "kind viewer address". */
function stub(answer: Answer) {
	const seen: string[] = [];
	const control = { answer, seen };
	const limits: RequestLimits = {
		allowMeetingStart: (v, a: RequesterAddress) => (seen.push(`start ${v} ${a}`), control.answer),
		allowIntent: (v, a: RequesterAddress) => (seen.push(`intent ${v} ${a}`), control.answer)
	};
	return { control, limits };
}

function limitedDeps(answer: Answer): { deps: FakeDeps; control: { answer: Answer; seen: string[] } } {
	const { control, limits } = stub(answer);
	return { deps: { ...fakeDeps({}), requestLimits: limits }, control };
}

const advanceOf = (deps: FakeDeps, id: string) => ({ type: 'advance' as const, expectedBeatId: storedDeps(deps, id).state.activeBeat?.id ?? null });

describe('request limits in the workflows (AUDIT R7-1)', () => {
// STEP 1: Given a limiter that refuses everything, When the person shares crisis words at a share gate, Then the share is read and crisis
//         support begins. The scripted support then shows on the next advance, also never limited. (Changed 2026-12-12, AUDIT R9-1) The
//         share itself is counted once (it only shortens how far an over-long share is read); the advance in crisis is never asked.
	it('STEP 1: a crisis share and the crisis support after it are never limited', async () => {
		const { deps, control } = limitedDeps(ALLOWED);
		const id = await startDeps(deps);
		await driveDeps(deps, id, (r) => isShareGate(r.state.activeBeat));
		control.answer = REFUSED;
		control.seen.length = 0;
		const gate = storedDeps(deps, id).state.activeBeat?.id as string;
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'share', expectedBeatId: gate, text: SHARE }, quiet, ADDRESS)).ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis.active).toBe(true);
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, advanceOf(deps, id), quiet, ADDRESS)).ok).toBe(true);
		const transcript = await deps.meetings.loadTranscript(id);
		expect(transcript.ok && transcript.value.some((e) => e.kind === 'crisis_script')).toBe(true);
		expect(control.seen).toEqual([`intent ${TEST_VIEWER_ID} ${ADDRESS}`]);
	});
// STEP 2: Given a refusing limiter, When the owner advances outside crisis, Then BEAT_RETRYABLE with the limiter's wait comes back and
//         nothing is committed. The limiter saw this viewer and this address.
	it('STEP 2: an ordinary advance waits when the limit is spent and commits nothing', async () => {
		const { deps, control } = limitedDeps(ALLOWED);
		const id = await startDeps(deps);
		control.answer = REFUSED;
		control.seen.length = 0;
		const before = storedDeps(deps, id).state.version;
		const result = await handleIntent(deps, TEST_VIEWER_ID, id, advanceOf(deps, id), quiet, ADDRESS);
		expect(result).toEqual({ ok: false, error: { code: 'BEAT_RETRYABLE', message: 'BEAT_RETRYABLE', retryAfterMs: 42_000 } });
		expect(storedDeps(deps, id).state.version).toBe(before);
		expect(control.seen).toEqual([`intent ${TEST_VIEWER_ID} ${ADDRESS}`]);
	});
// STEP 3: A stranger, a missing meeting, a stale beat and a replay never count, so nobody can spend someone else's limit for free.
	it('STEP 3: strangers, missing meetings and stale intents never reach the limiter', async () => {
		const { deps, control } = limitedDeps(ALLOWED);
		const id = await startDeps(deps);
		control.answer = REFUSED;
		control.seen.length = 0;
		const intent = advanceOf(deps, id);
		expect((await handleIntent(deps, STRANGER, id, intent, quiet, ADDRESS)).ok).toBe(false);
		expect((await handleIntent(deps, TEST_VIEWER_ID, MISSING_ID, intent, quiet, ADDRESS)).ok).toBe(false);
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'pass', expectedBeatId: 'not-the-beat' }, quiet, ADDRESS)).ok).toBe(false);
		expect(control.seen).toEqual([]);
	});
// STEP 4: Fail open: a limiter error lets the advance run.
	it('STEP 4: a broken limiter lets the advance run', async () => {
		const { deps } = limitedDeps(BROKEN);
		const id = await startDeps(deps);
		expect((await sendDeps(deps, id, advanceOf(deps, id))).ok).toBe(true);
	});
});

describe('request limits at meeting start (AUDIT R7-1, R7-3)', () => {
// STEP 5: A refused form never counts; a valid ordinary form refused by the limiter starts nothing and says how long to wait; a crisis
//         intake is never limited and starts in support.
	it('STEP 5: only a valid, ordinary start is limited', async () => {
		const { deps, control } = limitedDeps(REFUSED);
		const invalid = await startMeeting(deps, TEST_VIEWER_ID, { ...FORM, displayName: '' }, ADDRESS);
		expect(invalid.ok && 'issues' in invalid.value).toBe(true);
		expect(control.seen).toEqual([]);
		expect(await startMeeting(deps, TEST_VIEWER_ID, FORM, ADDRESS)).toEqual({ ok: true, value: { limitedForMs: 42_000 } });
		expect(deps.telemetry.events().some((e) => e.name === 'meeting_started')).toBe(false);
		const crisis = await startMeeting(deps, TEST_VIEWER_ID, { ...FORM, mindText: MIND }, null);
		expect(crisis.ok && 'meetingId' in crisis.value).toBe(true);
		expect(control.seen).toEqual([`start ${TEST_VIEWER_ID} ${ADDRESS}`]);
	});
});

describe('request limits on leaving an intake crisis (AUDIT R8-1)', () => {
// STEP 8: Given a meeting that started in crisis support and a limiter that refuses starts, When the person presses Resume, Then
//         BEAT_RETRYABLE comes back and the meeting stays in crisis; Stay still works. With room to start, Resume goes on and counts once.
	it('STEP 8: Resume after a crisis intake counts as the meeting start; Stay never does', async () => {
		const { deps, control } = limitedDeps(REFUSED);
		const id = await startMeeting(deps, TEST_VIEWER_ID, { ...FORM, mindText: MIND }, ADDRESS).then((r) => (r.ok && 'meetingId' in r.value ? r.value.meetingId : ''));
		expect((await sendDeps(deps, id, advanceOf(deps, id))).ok).toBe(true);
		const choice = storedDeps(deps, id).state.activeBeat?.id as string;
		const resume = await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'resume_meeting', expectedBeatId: choice }, quiet, ADDRESS);
		expect(resume.ok ? null : resume.error.code).toBe('BEAT_RETRYABLE');
		expect(storedDeps(deps, id).state.crisis.active).toBe(true);
		expect(control.seen).toEqual([`start ${TEST_VIEWER_ID} ${ADDRESS}`]);
		control.answer = ALLOWED;
		expect((await handleIntent(deps, TEST_VIEWER_ID, id, { type: 'resume_meeting', expectedBeatId: choice }, quiet, ADDRESS)).ok).toBe(true);
		expect(storedDeps(deps, id).state.crisis.active).toBe(false);
		const stay = limitedDeps(REFUSED);
		const other = await startDeps(stay.deps, { mindText: MIND });
		await sendDeps(stay.deps, other, advanceOf(stay.deps, other));
		const stayed = await sendDeps(stay.deps, other, { type: 'stay_with_support', expectedBeatId: storedDeps(stay.deps, other).state.activeBeat?.id as string });
		expect([stayed.ok, stay.control.seen]).toEqual([true, []]);
	});
});

describe('request limits at the routes (AUDIT R7-2, R7-3)', () => {
	async function submitSetup(value: unknown, getClientAddress: () => string) {
		const requesters: unknown[] = [];
		const locals = { viewerId: 'viewer-1', collapsedCrisisPanel: PANEL, actions: { startMeeting: async (_v: string, _f: unknown, r: unknown) => (requesters.push(r), { ok: true, value }) } };
		const body = new URLSearchParams({ displayName: 'Sam', cleanTime: 'under_year', mood: 'hopeful', mindText: 'words that are not echoed' });
		const result = await actions.default!({ locals, request: new Request(`${ORIGIN}/`, { method: 'POST', body }), getClientAddress } as never);
		return { result: result as unknown as { status: number; data: Record<string, unknown> }, requesters };
	}
	async function sendIntent(getClientAddress: () => string, intent: unknown = { type: 'advance', expectedBeatId: null }) {
		const requesters: unknown[] = [];
		const locals = {
			viewerId: 'viewer-1', clientTuning: { maxIntentBodyBytes: 16_384 },
			makeBroadcast: () => ({ broadcast: {}, stream: new ReadableStream(), opened: new Promise(() => {}), writeFinal: () => {}, close: () => {} }),
			actions: { handleIntent: async (...args: unknown[]) => (requesters.push(args[4]), { ok: false, error: { code: 'BEAT_RETRYABLE', message: '', retryAfterMs: 42_000 } }) }
		};
		const request = new Request(`${ORIGIN}/meeting/${MEETING}/intent`, { method: 'POST', body: JSON.stringify(intent), headers: { 'content-type': 'application/json', origin: ORIGIN } });
		const response = await POST({ locals, params: { meetingId: MEETING }, request, url: new URL(request.url), getClientAddress } as unknown as Parameters<typeof POST>[0]);
		return { response, requesters };
	}
	const throwing = (): string => {
		throw new Error('Address header was specified but is absent');
	};
// STEP 6: The setup page answers limitedForMs with 429, limited true, the crisis panel open and nothing typed echoed back.
	it('STEP 6: a limited start shows the wait line with help open', async () => {
		const { result, requesters } = await submitSetup({ limitedForMs: 42_000 }, () => ADDRESS);
		expect(result.status).toBe(429);
		expect(result.data).toEqual({ issues: [], limited: true, crisisPanel: { expanded: true, title: PANEL.resourceTitle, resourceLines: PANEL.resourceLines } });
		expect(JSON.stringify(result.data)).not.toContain('not echoed');
		expect(requesters).toEqual([ADDRESS]);
	});
// STEP 7: When adapter-node cannot read the address (ADDRESS_HEADER set, header missing), both routes pass null instead of failing.
	it('STEP 7: an unreadable address becomes null, never a server error', async () => {
		expect((await submitSetup({ limitedForMs: 1 }, throwing)).requesters).toEqual([null]);
		const { response, requesters } = await sendIntent(throwing);
		expect([response.status, response.headers.get('retry-after'), requesters]).toEqual([503, '42', [null]]);
	});
// STEP 9: (Added 2026-12-12, AUDIT R9-4) A beat id holding U+0000 or a lone surrogate fails the shape: 400, and no workflow runs.
	it('STEP 9: a beat id Postgres cannot store is refused at the border', async () => {
		for (const expectedBeatId of ['0:crisis_support:1\u0000', '3:user_gate:share\uD800']) {
			const { response, requesters } = await sendIntent(() => ADDRESS, { type: 'share', expectedBeatId, text: 'hi' });
			expect([response.status, requesters]).toEqual([400, []]);
		}
		expect((await sendIntent(() => ADDRESS, { type: 'pass', expectedBeatId: '3:user_gate:share' })).requesters).toEqual([ADDRESS]);
	});
});
