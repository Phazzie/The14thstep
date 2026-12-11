// FILE: tests/offline/intent-client.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the browser intent client parses the intent route's answers exactly as its contract says.
// ALLOWED IMPORTS: vitest, src/contracts/*, the file under test (src/presentation/client/intent-client.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: a stub fetch answering prepared Responses (plain statuses, SSE bodies, a thrown network error)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P6, P15).

import { describe, expect, it } from 'vitest';
import type { Beat } from '../../src/contracts/beat';
import type { UserIntent } from '../../src/contracts/intents';
import type { RoomEvent } from '../../src/contracts/snapshot';
import { createIntentClient } from '../../src/presentation/client/intent-client';

const MEETING = '00000000-0000-4000-8000-000000000001';
const GATE: Beat = { id: '9:user_gate:share', cursor: 9, phase: 'round_1', pauseAfterMs: 0, kind: 'user_gate', gate: 'share', promptKey: 'what_comes_up', passAllowed: true, autoPass: false };
const ADVANCE: UserIntent = { type: 'advance', expectedBeatId: GATE.id };
const frame = (event: unknown, name = (event as { type: string }).type): string => `event: ${name}\ndata: ${JSON.stringify(event)}\n\n`;
const sse = (...frames: string[]): Response => new Response(frames.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const plain = (status: number, body: unknown = null, headers: Record<string, string> = {}): Response =>
	new Response(body === null ? null : JSON.stringify(body), { status, headers });
const beatChanged = (beat: unknown): unknown => ({ type: 'beat_changed', version: 4, beat, composer: 'share', gatePromptText: 'What comes up?', topicOptions: [], crisisChoice: null });
const settled = { type: 'intent_settled', version: 4, replayed: false };

/** A client whose fetch answers `respond()` and records each request body. */
function make(respond: () => Response | Promise<Response>) {
	const events: RoomEvent[] = [];
	const bodies: unknown[] = [];
	const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
		bodies.push(JSON.parse(String(init?.body)));
		return respond();
	}) as typeof fetch;
	const client = createIntentClient(MEETING, (event) => events.push(event), fetchImpl);
	return { client, events, bodies };
}

describe('intent client', () => {
// STEP 1: Plain statuses: 404 -> failed MEETING_NOT_FOUND; 409 with a known code -> that code, with an unknown code -> STATE_CHANGED; 503 -> the body's retry code and retryAfterMs, else the Retry-After header in ms; 400/403/413/415 -> rejected; any other status -> transport_error.
	it('STEP 1: maps every plain status explicitly', async () => {
		const cases: [Response, unknown][] = [
			[plain(404, { code: 'MEETING_NOT_FOUND' }), { status: 'failed', code: 'MEETING_NOT_FOUND', retryAfterMs: null }],
			[plain(409, { code: 'STALE_BEAT' }), { status: 'failed', code: 'STALE_BEAT', retryAfterMs: null }],
			[plain(409, { code: 'NOT_A_CODE' }), { status: 'failed', code: 'STATE_CHANGED', retryAfterMs: null }],
			[plain(503, { code: 'BEAT_RETRYABLE', retryAfterMs: 1500 }), { status: 'failed', code: 'BEAT_RETRYABLE', retryAfterMs: 1500 }],
			[plain(503, { code: 'STALE_BEAT' }, { 'retry-after': '3' }), { status: 'failed', code: 'SERVICE_UNAVAILABLE', retryAfterMs: 3000 }],
			[plain(400), { status: 'rejected', httpStatus: 400 }],
			[plain(403), { status: 'rejected', httpStatus: 403 }],
			[plain(413), { status: 'rejected', httpStatus: 413 }],
			[plain(415), { status: 'rejected', httpStatus: 415 }],
			[plain(500), { status: 'transport_error' }]
		];
		for (const [response, expected] of cases) {
			const { client } = make(() => response);
			expect(await client.send(ADVANCE)).toEqual(expected);
		}
	});
// STEP 2: Network loss -> transport_error; a stream that ends without a final frame -> transport_error.
	it('STEP 2: a thrown fetch or a stream with no final frame is a transport error', async () => {
		const thrown = make(() => Promise.reject(new TypeError('network')));
		expect(await thrown.client.send(ADVANCE)).toEqual({ status: 'transport_error' });
		const open = make(() => sse(frame(beatChanged(GATE))));
		expect(await open.client.send(ADVANCE)).toEqual({ status: 'transport_error' });
		expect(open.events).toHaveLength(1);
	});
// STEP 3: Stream: commit events reach onEvent in order; intent_settled resolves settled with its version and replayed; workflow_failed resolves failed with its code.
	it('STEP 3: passes commit events on and resolves on the final frame', async () => {
		const committed = { type: 'entries_committed', version: 4, entries: [] };
		const ok = make(() => sse(frame(committed), frame(beatChanged(GATE)), frame({ ...settled, replayed: true })));
		expect(await ok.client.send(ADVANCE)).toEqual({ status: 'settled', version: 4, replayed: true });
		expect(ok.events.map((e) => e.type)).toEqual(['entries_committed', 'beat_changed']);
		const failed = make(() => sse(frame({ type: 'workflow_failed', code: 'BEAT_RETRYABLE', retryAfterMs: 2000, beatId: GATE.id })));
		expect(await failed.client.send(ADVANCE)).toEqual({ status: 'failed', code: 'BEAT_RETRYABLE', retryAfterMs: 2000 });
	});
// STEP 4: Border checks (P15): a beat_changed whose beat misses a kind-specific field (autoPass, passAllowed, slug, interaction, trigger) or names an unknown kind, an entry of an unknown kind, unparsable JSON and an event name that differs from the type are dropped and counted.
	it('STEP 4: drops frames that fail the kind-specific border checks', async () => {
		const { autoPass: _autoPass, ...noAutoPass } = GATE as Extract<Beat, { kind: 'user_gate' }>;
		const bad = [
			frame(beatChanged(noAutoPass)),
			frame(beatChanged({ ...GATE, passAllowed: 'yes' })),
			frame(beatChanged({ id: '3:character_share:gypsy', cursor: 3, phase: 'round_1', pauseAfterMs: 0, kind: 'character_share', interaction: 'respond_to' })),
			frame(beatChanged({ id: '3:character_share:gypsy', cursor: 3, phase: 'round_1', pauseAfterMs: 0, kind: 'character_share', slug: 'gypsy', interaction: 'monologue' })),
			frame(beatChanged({ id: '3:crisis_support:1', cursor: 3, phase: 'round_1', pauseAfterMs: 0, kind: 'crisis_support', trigger: { source: 'user_share' } })),
			frame(beatChanged({ id: '3:x', cursor: 3, phase: 'round_1', pauseAfterMs: 0, kind: 'dance' })),
			frame({ type: 'entries_committed', version: 4, entries: [{ id: 'e', sequence: 1, kind: 'poem', speakerLabel: '', speakerSlug: null, text: 'x', parentEntryId: null, canExpand: false }] }),
			'event: beat_changed\ndata: {not json\n\n',
			frame(beatChanged(GATE), 'crisis_changed')
		];
		const good = frame(beatChanged({ id: '3:crisis_support:1', cursor: 3, phase: 'round_1', pauseAfterMs: 0, kind: 'crisis_support', trigger: { source: 'help_request' } }));
		const { client, events } = make(() => sse(...bad, good, frame(settled)));
		expect(await client.send(ADVANCE)).toEqual({ status: 'settled', version: 4, replayed: false });
		expect(events).toHaveLength(1);
		expect(client.droppedFrameCount()).toBe(bad.length);
	});
// STEP 5: In flight: a second send with the same key while the first is pending returns the same promise and posts once; the body carries only the intent fields.
	it('STEP 5: one request per intent key while in flight, with only the intent fields', async () => {
		let release: (r: Response) => void = () => undefined;
		const { client, bodies } = make(() => new Promise<Response>((resolve) => { release = resolve; }));
		const share: UserIntent = { type: 'share', expectedBeatId: GATE.id, text: 'hello' };
		const first = client.send(share);
		const second = client.send(share);
		expect(second).toBe(first);
		release(sse(frame(settled)));
		expect(await first).toEqual({ status: 'settled', version: 4, replayed: false });
		expect(bodies).toEqual([{ type: 'share', expectedBeatId: GATE.id, text: 'hello' }]);
	});
// STEP 6: SSE comment frames (the server's ': open' and ': heartbeat' lines, AUDIT W6) are skipped: they reach no handler and are not
//         counted as dropped. (Added 2026-12-11, AUDIT W6)
	it('STEP 6: comment frames are skipped without counting as dropped', async () => {
		const { client, events } = make(() => sse(': open\n\n', frame(beatChanged(GATE)), ': heartbeat\n\n', ': heartbeat\n\n', frame(settled)));
		expect(await client.send(ADVANCE)).toEqual({ status: 'settled', version: 4, replayed: false });
		expect([events.length, client.droppedFrameCount()]).toEqual([1, 0]);
	});
});
