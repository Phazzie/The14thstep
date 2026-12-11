// FILE: tests/offline/snapshot-route.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the snapshot resync path answers only the meeting owner.
// ALLOWED IMPORTS: vitest, src/contracts/*, the files under test (src/presentation/routes/meeting/[meetingId]/snapshot/+server.ts, src/presentation/client/snapshot-fetch.ts), src/application/load-room.ts, src/wiring/test-wiring.ts, ./meeting-driver.ts
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: a meeting on fresh fakes; the GET handler called with stubbed locals (the real loadRoom for the owner, a stranger, a missing id); a fetch stub that routes to that handler or answers prepared statuses
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P3, P6).

import { describe, expect, it } from 'vitest';
import type { WorkflowErrorCode } from '../../src/contracts/errors';
import type { Result } from '../../src/contracts/result';
import type { RoomSnapshot } from '../../src/contracts/snapshot';
import { loadRoom } from '../../src/application/load-room';
import { TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { GET } from '../../src/presentation/routes/meeting/[meetingId]/snapshot/+server';
import { createSnapshotFetcher } from '../../src/presentation/client/snapshot-fetch';
import { fakeDeps, MISSING_ID, roomDeps, startDeps, STRANGER, type FakeDeps } from './meeting-driver';

type Event = Parameters<typeof GET>[0];
type LoadRoom = (viewerId: string, meetingId: string) => Promise<Result<RoomSnapshot, WorkflowErrorCode>>;

/** Call the GET handler as SvelteKit would, with only the locals and params it reads. */
function get(viewerId: string, meetingId: string, load: LoadRoom): Promise<Response> {
	const event = { locals: { viewerId, actions: { loadRoom: load } }, params: { meetingId } } as unknown as Event;
	return Promise.resolve(GET(event));
}
const realLoad = (deps: FakeDeps): LoadRoom => (viewerId, meetingId) => loadRoom(deps, viewerId, meetingId);
const failing = (code: WorkflowErrorCode, retryAfterMs: number | null = null): LoadRoom => async () => ({ ok: false, error: { code, message: 'detail that must not leak', retryAfterMs } });
const dump = async (r: Response) => ({ status: r.status, body: await r.text(), type: r.headers.get('content-type'), cache: r.headers.get('cache-control') });

describe('snapshot resync path', () => {
// STEP 1: Owner: Given the owner's viewer id, Then GET answers 200 with exactly the snapshot loadRoom projects, Cache-Control private, no-store.
	it('STEP 1: the owner gets the projected snapshot, never cached', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const answer = await dump(await get(TEST_VIEWER_ID, id, realLoad(deps)));
		expect([answer.status, answer.cache]).toEqual([200, 'private, no-store']);
		expect(JSON.parse(answer.body)).toEqual(await roomDeps(deps, id));
	});
// STEP 2: Stranger rule: Given someone else's viewer id, a missing meeting id, and a malformed id, Then all three answers are byte for byte the same 404 with code MEETING_NOT_FOUND.
	it('STEP 2: a stranger, a missing meeting and a malformed id look identical', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const stranger = await dump(await get(STRANGER, id, realLoad(deps)));
		const missing = await dump(await get(TEST_VIEWER_ID, MISSING_ID, realLoad(deps)));
		const malformed = await dump(await get(TEST_VIEWER_ID, 'not-a-uuid', realLoad(deps)));
		expect(stranger).toEqual({ status: 404, body: JSON.stringify({ code: 'MEETING_NOT_FOUND' }), type: 'application/json', cache: 'private, no-store' });
		expect(missing).toEqual(stranger);
		expect(malformed).toEqual(stranger);
	});
// STEP 3: Failures: BEAT_RETRYABLE and SERVICE_UNAVAILABLE answer 503 { code, retryAfterMs }; any other code answers 500 with no body; a rejected loadRoom answers 503 SERVICE_UNAVAILABLE. No body carries Failure.message.
	it('STEP 3: failures map to 503 or 500 and never leak the message', async () => {
		const id = '00000000-0000-4000-8000-000000000001';
		const retry = await dump(await get(TEST_VIEWER_ID, id, failing('BEAT_RETRYABLE', 1000)));
		expect([retry.status, JSON.parse(retry.body)]).toEqual([503, { code: 'BEAT_RETRYABLE', retryAfterMs: 1000 }]);
		const other = await dump(await get(TEST_VIEWER_ID, id, failing('STATE_INVALID')));
		expect([other.status, other.body]).toEqual([500, '']);
		const thrown = await dump(await get(TEST_VIEWER_ID, id, () => Promise.reject(new Error('boom'))));
		expect([thrown.status, JSON.parse(thrown.body)]).toEqual([503, { code: 'SERVICE_UNAVAILABLE', retryAfterMs: null }]);
		expect([retry.body, other.body, thrown.body].some((b) => b.includes('leak'))).toBe(false);
	});
// STEP 4: Fetch: Given the fetcher routed to the handler, Then the owner's snapshot comes back ok; 404 -> MEETING_NOT_FOUND; 503 -> its code and retryAfterMs; a body that fails the border check, a snapshot of another meeting and a thrown fetch -> SERVICE_UNAVAILABLE. Nothing throws.
	it('STEP 4: the client fetch turns every answer into a result', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		const routed = createSnapshotFetcher(id, (async () => get(TEST_VIEWER_ID, id, realLoad(deps))) as typeof fetch);
		const fresh = await routed();
		expect(fresh.ok && fresh.value.meetingId).toBe(id);
		const answering = (response: Response) => createSnapshotFetcher(id, (async () => response) as typeof fetch)();
		const code = async (response: Response) => {
			const r = await answering(response);
			return r.ok ? 'ok' : [r.error.code, r.error.retryAfterMs];
		};
		expect(await code(new Response(JSON.stringify({ code: 'MEETING_NOT_FOUND' }), { status: 404 }))).toEqual(['MEETING_NOT_FOUND', null]);
		expect(await code(new Response(JSON.stringify({ code: 'BEAT_RETRYABLE', retryAfterMs: 700 }), { status: 503 }))).toEqual(['BEAT_RETRYABLE', 700]);
		expect(await code(new Response(JSON.stringify({ ...(await roomDeps(deps, id)), composer: 'dancing' }), { status: 200 }))).toEqual(['SERVICE_UNAVAILABLE', null]);
		expect(await code(new Response(JSON.stringify({ ...(await roomDeps(deps, id)), meetingId: MISSING_ID }), { status: 200 }))).toEqual(['SERVICE_UNAVAILABLE', null]);
		const thrown = await createSnapshotFetcher(id, (() => Promise.reject(new TypeError('offline'))) as typeof fetch)();
		expect(thrown.ok ? 'ok' : thrown.error.code).toBe('SERVICE_UNAVAILABLE');
	});
});
