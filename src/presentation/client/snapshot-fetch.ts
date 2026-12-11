// FILE: src/presentation/client/snapshot-fetch.ts
// LAYER: 4 - Presentation
// PURPOSE: Fetch the owner's fresh room snapshot as an explicit result.
// ALLOWED IMPORTS: src/contracts/* (types only); ./room-shape.ts
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, $app/*, any *.server.ts file
// INPUTS: meetingId (MeetingId); fetchImpl (the browser fetch by default; tests pass their own)
// OUTPUTS: createSnapshotFetcher(meetingId, fetchImpl?): () => Promise<Result<RoomSnapshot, WorkflowErrorCode>>; never throws, never navigates
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 P3). The snapshot store resyncs through this instead of SvelteKit invalidate(), so a 404 or 503
//       during a resync leaves the room on screen (crisis panel included) and the advance loop's retry paths run.

import type { WorkflowErrorCode } from '../../contracts/errors';
import type { MeetingId } from '../../contracts/ids';
import type { Result } from '../../contracts/result';
import type { RoomSnapshot } from '../../contracts/snapshot';
import { isCode, isMs, isSnapshot } from './room-shape';

type Obj = Record<string, unknown>;

const STATUS_OK = 200;
const STATUS_NOT_FOUND = 404;
const STATUS_UNAVAILABLE = 503;
const RETRYABLE: ReadonlySet<WorkflowErrorCode> = new Set(['BEAT_RETRYABLE', 'SERVICE_UNAVAILABLE']);

const failure = (code: WorkflowErrorCode, message: string, retryAfterMs: number | null = null): Result<RoomSnapshot, WorkflowErrorCode> => ({
	ok: false,
	error: { code, message, retryAfterMs }
});
const readJson = (response: Response): Promise<unknown> => response.json().then((v: unknown) => v, (): null => null);

export function createSnapshotFetcher(meetingId: MeetingId, fetchImpl: typeof fetch = (...a) => fetch(...a)): () => Promise<Result<RoomSnapshot, WorkflowErrorCode>> {
	return async () => {
// STEP 1: GET /meeting/{meetingId}/snapshot with credentials 'same-origin', cache 'no-store' and Accept application/json. Network loss -> failure SERVICE_UNAVAILABLE.
		let response: Response;
		try {
			response = await fetchImpl(`/meeting/${encodeURIComponent(meetingId)}/snapshot`, {
				method: 'GET',
				credentials: 'same-origin',
				cache: 'no-store',
				headers: { Accept: 'application/json' }
			});
		} catch {
			return failure('SERVICE_UNAVAILABLE', 'snapshot fetch lost');
		}
// STEP 2: 200 -> parse the body and check it with isSnapshot (room-shape.ts) and that its meetingId is this meeting; anything else is failure SERVICE_UNAVAILABLE (never a half-valid room).
		if (response.status === STATUS_OK) {
			const body = await readJson(response);
			return isSnapshot(body) && body.meetingId === meetingId ? { ok: true, value: body } : failure('SERVICE_UNAVAILABLE', 'snapshot failed the border check');
		}
// STEP 3: 404 -> failure MEETING_NOT_FOUND (the body is ignored; missing and someone else's meeting look the same).
		if (response.status === STATUS_NOT_FOUND) return failure('MEETING_NOT_FOUND', 'snapshot not found');
// STEP 4: 503 -> failure with the body's code when it is BEAT_RETRYABLE or SERVICE_UNAVAILABLE (else SERVICE_UNAVAILABLE), retryAfterMs from the body or null. Any other status -> failure SERVICE_UNAVAILABLE.
		if (response.status !== STATUS_UNAVAILABLE) return failure('SERVICE_UNAVAILABLE', 'snapshot status not mapped');
		const raw = await readJson(response);
		const body: Obj = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Obj) : {};
		const code = isCode(body.code) && RETRYABLE.has(body.code) ? body.code : 'SERVICE_UNAVAILABLE';
		return failure(code, 'snapshot unavailable', isMs(body.retryAfterMs) ? body.retryAfterMs : null);
	};
}
