// FILE: tests/parity/request-limits.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the in-memory request limiter refuses each viewer or address over its limit for the right length of time.
// ALLOWED IMPORTS: vitest, src/contracts/*, src/infrastructure/real/in-memory-request-limits.ts, src/infrastructure/fakes/fixed-clock.ts
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/*; network; database
// INPUTS: a small hand-made RequestLimitsConfig and a fixed clock moved by hand
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-12 (AUDIT R6-1). Pure in-memory cases; nothing here skips.

import { describe, expect, it } from 'vitest';
import type { RequestLimitsConfig } from '../../src/contracts/config';
import { InMemoryRequestLimits } from '../../src/infrastructure/real/in-memory-request-limits';
import { FixedClock } from '../../src/infrastructure/fakes/fixed-clock';

const CONFIG: RequestLimitsConfig = {
	meetingStartsPerViewer: { max: 2, windowMs: 10_000 },
	meetingStartsPerAddress: { max: 3, windowMs: 10_000 },
	intentsPerViewer: { max: 3, windowMs: 1_000 },
	intentsPerAddress: { max: 5, windowMs: 1_000 },
	maxTrackedKeys: 1_000
};
const setup = (config: RequestLimitsConfig = CONFIG) => {
	const clock = new FixedClock({ startAt: 1_000_000 });
	return { clock, limits: new InMemoryRequestLimits(config, clock) };
};
const allowed = (r: ReturnType<InMemoryRequestLimits['allowIntent']>) => r.ok && r.value.allowed;

describe('in-memory request limits', () => {
// STEP 1: Per viewer: Given max 2 starts per viewer, Then the third start from the same viewer is refused with retryAfterMs = the time left in the window, and a refused call counts nothing.
	it('STEP 1: refuses a viewer over the limit and says how long to wait', () => {
		const { clock, limits } = setup();
		expect(allowed(limits.allowMeetingStart('v1', 'a1'))).toBe(true);
		clock.advanceBy(4_000);
		expect(allowed(limits.allowMeetingStart('v1', 'a1'))).toBe(true);
		const third = limits.allowMeetingStart('v1', 'a1');
		expect(third).toEqual({ ok: true, value: { allowed: false, retryAfterMs: 6_000 } });
		clock.advanceBy(6_000);
		expect(allowed(limits.allowMeetingStart('v1', 'a1'))).toBe(true);
	});
// STEP 2: Per address: Given max 3 starts per address, Then a fourth viewer on the same address is refused while another address is not.
	it('STEP 2: refuses an address over the limit, whatever the viewer', () => {
		const { limits } = setup();
		for (const v of ['v1', 'v2', 'v3']) expect(allowed(limits.allowMeetingStart(v, 'shared'))).toBe(true);
		expect(allowed(limits.allowMeetingStart('v4', 'shared'))).toBe(false);
		expect(allowed(limits.allowMeetingStart('v4', 'elsewhere'))).toBe(true);
	});
// STEP 3: Kinds are separate: starts and intents never share a counter.
	it('STEP 3: meeting starts and intents are counted apart', () => {
		const { limits } = setup();
		for (let i = 0; i < 3; i += 1) expect(allowed(limits.allowIntent('v1', 'a1'))).toBe(true);
		expect(allowed(limits.allowIntent('v1', 'a1'))).toBe(false);
		expect(allowed(limits.allowMeetingStart('v1', 'a1'))).toBe(true);
	});
// STEP 4: A refusal on one key adds to no key: a viewer refused by its own limit does not use up the shared address.
	it('STEP 4: a refused request counts against nothing', () => {
		const { limits } = setup();
		for (let i = 0; i < 3; i += 1) limits.allowIntent('noisy', 'shared');
		for (let i = 0; i < 10; i += 1) expect(allowed(limits.allowIntent('noisy', 'shared'))).toBe(false);
		expect(allowed(limits.allowIntent('quiet', 'shared'))).toBe(true);
		expect(allowed(limits.allowIntent('quiet', 'shared'))).toBe(true);
	});
// STEP 5: Memory cap: Given maxTrackedKeys 4, Then thousands of different viewers never hold more than the cap, and nobody is refused because of it.
	it('STEP 5: the memory cap drops old counters and never refuses', () => {
		const { limits } = setup({ ...CONFIG, maxTrackedKeys: 4 });
		for (let i = 0; i < 5_000; i += 1) expect(allowed(limits.allowIntent(`v${i}`, `a${i}`))).toBe(true);
		const size = (limits as unknown as { counters: Map<string, unknown> }).counters.size;
		expect(size).toBeLessThanOrEqual(4);
	});
// STEP 6: Clock failure: Given an unavailable clock, Then the answer is LIMITER_UNAVAILABLE (the routes let the request through).
	it('STEP 6: a broken clock answers LIMITER_UNAVAILABLE', () => {
		const limits = new InMemoryRequestLimits(CONFIG, new FixedClock({ startAt: 1_000_000, unavailable: true }));
		const r = limits.allowIntent('v1', 'a1');
		expect(r.ok ? 'ok' : r.error.code).toBe('LIMITER_UNAVAILABLE');
	});
});
