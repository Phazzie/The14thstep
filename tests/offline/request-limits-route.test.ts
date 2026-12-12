// FILE: tests/offline/request-limits-route.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the routes start no work when the request limits refuse, except a request for help.
// ALLOWED IMPORTS: vitest, src/contracts/*, the files under test (src/presentation/routes/+page.server.ts, src/presentation/routes/meeting/[meetingId]/intent/+server.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: the handlers called with stubbed locals: a RequestLimits stub that refuses or allows, actions that record whether they ran
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R6-1).

import { describe, expect, it } from 'vitest';
import type { LimitDecision, RequestLimits } from '../../src/contracts/seams/request-limits';
import type { Result } from '../../src/contracts/result';
import type { LimiterErrorCode } from '../../src/contracts/errors';
import { actions } from '../../src/presentation/routes/+page.server';
import { POST } from '../../src/presentation/routes/meeting/[meetingId]/intent/+server';

type Answer = Result<LimitDecision, LimiterErrorCode>;
const REFUSED: Answer = { ok: true, value: { allowed: false, retryAfterMs: 42_000 } };
const ALLOWED: Answer = { ok: true, value: { allowed: true } };
const BROKEN: Answer = { ok: false, error: { code: 'LIMITER_UNAVAILABLE', message: '', retryAfterMs: null } };
const MEETING = '00000000-0000-4000-8000-000000000001';
const ORIGIN = 'http://localhost';
const PANEL = { resourceTitle: 'If you need help now', resourceLines: ['988'] };

function limits(answer: Answer, seen: string[]): RequestLimits {
	return {
		allowMeetingStart: (v, a) => (seen.push(`start ${v} ${a}`), answer),
		allowIntent: (v, a) => (seen.push(`intent ${v} ${a}`), answer)
	};
}

async function sendIntent(body: unknown, answer: Answer) {
	const seen: string[] = [];
	let ran = false;
	const locals = {
		viewerId: 'viewer-1', requestLimits: limits(answer, seen), clientTuning: { maxIntentBodyBytes: 16_384 },
		makeBroadcast: () => ({ broadcast: {}, stream: new ReadableStream(), opened: new Promise(() => {}), writeFinal: () => {}, close: () => {} }),
		actions: { handleIntent: async () => ((ran = true), { ok: true, value: { version: 1, replayed: true } }) }
	};
	const request = new Request(`${ORIGIN}/meeting/${MEETING}/intent`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: ORIGIN } });
	const event = { locals, params: { meetingId: MEETING }, request, url: new URL(request.url), getClientAddress: () => '203.0.113.9' };
	const response = await POST(event as unknown as Parameters<typeof POST>[0]);
	return { response, ran, seen };
}

async function submitSetup(answer: Answer) {
	const seen: string[] = [];
	let ran = false;
	const locals = {
		viewerId: 'viewer-1', requestLimits: limits(answer, seen), collapsedCrisisPanel: PANEL,
		actions: { startMeeting: async () => ((ran = true), { ok: true, value: { issues: [], crisisSupport: false } }) }
	};
	const body = new URLSearchParams({ displayName: 'Sam', cleanTime: 'under_year', mood: 'hopeful', mindText: 'words that were never read' });
	const request = new Request(`${ORIGIN}/`, { method: 'POST', body });
	const result = await actions.default!({ locals, request, getClientAddress: () => '203.0.113.9' } as never);
	return { result: result as unknown as { status: number; data: Record<string, unknown> }, ran, seen };
}

describe('request limits at the routes', () => {
// STEP 1: Intent refused: Given a refusing limiter, When an advance is sent, Then the route answers 503 BEAT_RETRYABLE with retryAfterMs and Retry-After in whole seconds, and the workflow never runs. The limiter saw this viewer and this address.
	it('STEP 1: a limited advance waits like a busy beat and runs nothing', async () => {
		const { response, ran, seen } = await sendIntent({ type: 'advance', expectedBeatId: null }, REFUSED);
		expect([response.status, response.headers.get('retry-after'), await response.json()]).toEqual([503, '42', { code: 'BEAT_RETRYABLE', retryAfterMs: 42_000 }]);
		expect([ran, seen]).toEqual([false, ['intent viewer-1 203.0.113.9']]);
	});
// STEP 2: Help is never limited: ask_for_help, stay_with_support and resume_meeting reach the workflow without asking the limiter, even when it refuses everything.
	it('STEP 2: asking for help, Stay and Resume are never limited', async () => {
		for (const body of [{ type: 'ask_for_help' }, { type: 'stay_with_support', expectedBeatId: '1:crisis_choice:1' }, { type: 'resume_meeting', expectedBeatId: '1:crisis_choice:1' }]) {
			const { response, ran, seen } = await sendIntent(body, REFUSED);
			expect([response.status, ran, seen]).toEqual([200, true, []]);
		}
	});
// STEP 3: Fail open: a limiter error lets the intent through.
	it('STEP 3: a broken limiter lets the intent through', async () => {
		const { ran } = await sendIntent({ type: 'advance', expectedBeatId: null }, BROKEN);
		expect(ran).toBe(true);
	});
// STEP 4: Setup refused: Given a refusing limiter, Then the action answers 429 with limited true, no issues and the crisis panel expanded, and startMeeting never runs. Nothing typed is echoed.
	it('STEP 4: a limited setup starts nothing, shows help open and echoes nothing', async () => {
		const { result, ran, seen } = await submitSetup(REFUSED);
		expect(result.status).toBe(429);
		expect(result.data).toEqual({ issues: [], limited: true, crisisPanel: { expanded: true, title: PANEL.resourceTitle, resourceLines: PANEL.resourceLines } });
		expect(JSON.stringify(result.data)).not.toContain('never read');
		expect([ran, seen]).toEqual([false, ['start viewer-1 203.0.113.9']]);
	});
// STEP 5: Setup allowed or limiter broken: startMeeting runs.
	it('STEP 5: an allowed setup, or a broken limiter, starts the meeting', async () => {
		expect((await submitSetup(ALLOWED)).ran).toBe(true);
		expect((await submitSetup(BROKEN)).ran).toBe(true);
	});
});
