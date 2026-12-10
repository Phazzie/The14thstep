// FILE: src/presentation/client/intent-client.ts
// LAYER: 4 - Presentation
// PURPOSE: Turn one intent into a validated reply from the intent route.
// ALLOWED IMPORTS: src/contracts/* (types only)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
// INPUTS: meetingId (MeetingId), intent (UserIntent), onEvent (event: RoomEvent) => void; browser fetch
// OUTPUTS: Promise<IntentReply>, where IntentReply is
//          { status: 'settled'; version; replayed }                       (intent_settled frame)
//          | { status: 'failed'; code: WorkflowErrorCode; retryAfterMs }   (workflow_failed frame, or a 404 / 409 / 503 status)
//          | { status: 'rejected'; httpStatus: 400 | 403 | 413 | 415 }     (the route refused the request itself; retrying cannot help)
//          | { status: 'transport_error' }                                 (network loss, any other status, or a stream with no final frame)
// STATUS: TRANSLATED

// Resolved ambiguity: the client is created once per meeting page (createIntentClient) and send(intent) is called per intent,
// so the in-flight map of STEP 1 can outlive one call. fetchImpl defaults to the browser fetch; tests pass their own.

import type { WorkflowErrorCode } from '../../contracts/errors';
import type { MeetingId } from '../../contracts/ids';
import type { UserIntent } from '../../contracts/intents';
import type { RoomEvent } from '../../contracts/snapshot';

export type IntentReply =
	| { status: 'settled'; version: number; replayed: boolean }
	| { status: 'failed'; code: WorkflowErrorCode; retryAfterMs: number | null }
	| { status: 'rejected'; httpStatus: 400 | 403 | 413 | 415 }
	| { status: 'transport_error' };

/** What the advance loop and the page controls hold: one send per intent. */
export interface IntentSender {
	send(intent: UserIntent): Promise<IntentReply>;
}

export interface IntentClient extends IntentSender {
	droppedFrameCount(): number;
}

type Final = Extract<RoomEvent, { type: 'intent_settled' | 'workflow_failed' }>;
type Obj = Record<string, unknown>;

// Every WorkflowErrorCode once; the Record type makes a missing or misspelled code a compile error.
const WORKFLOW_CODES: Readonly<Record<WorkflowErrorCode, true>> = {
	INTAKE_INVALID: true, ROSTER_INVALID: true, PLAN_INVALID: true, CURSOR_OUT_OF_RANGE: true, STATE_INVALID: true,
	STALE_BEAT: true, WRONG_BEAT_KIND: true, PASS_NOT_ALLOWED: true, TOPIC_INVALID: true, SHARE_TEXT_INVALID: true,
	EXPANSION_NOT_ALLOWED: true, MEETING_FINISHED: true, NOT_IN_CRISIS: true, MEETING_NOT_FOUND: true,
	BEAT_IN_PROGRESS: true, BEAT_RETRYABLE: true, STATE_CHANGED: true, SERVICE_UNAVAILABLE: true
};
const UNAVAILABLE_CODES: ReadonlySet<WorkflowErrorCode> = new Set(['BEAT_IN_PROGRESS', 'BEAT_RETRYABLE', 'SERVICE_UNAVAILABLE']);
const COMPOSER_MODES: ReadonlySet<unknown> = new Set(['waiting', 'introduce', 'share', 'topic', 'crisis_choice', 'reflection']);
const MS_PER_SECOND = 1000;
const STATUS_OK = 200;
const STATUS_NOT_FOUND = 404;
const STATUS_CONFLICT = 409;
const STATUS_UNAVAILABLE = 503;
const REJECTED: ReadonlySet<number> = new Set([400, 403, 413, 415]);

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isVersion = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isStrArray = (v: unknown): boolean => Array.isArray(v) && v.every(isStr);
const isCode = (v: unknown): v is WorkflowErrorCode => isStr(v) && Object.hasOwn(WORKFLOW_CODES, v);
const isMs = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function createIntentClient(meetingId: MeetingId, onEvent: (event: RoomEvent) => void, fetchImpl: typeof fetch = (...a) => fetch(...a)): IntentClient {
	let dropped = 0;
// STEP 1: Hold one in-flight promise per intent key: advance and every gate intent use type + expectedBeatId; expand_share uses its entryId; ask_for_help uses its type. A second send with the same key while one is in flight returns the first promise (double-click guard; the buttons are also disabled while in flight).
	const inFlight = new Map<string, Promise<IntentReply>>();

	function send(intent: UserIntent): Promise<IntentReply> {
		const key = keyOf(intent);
		const running = inFlight.get(key);
		if (running) return running;
		const reply = post(intent).finally(() => inFlight.delete(key));
		inFlight.set(key, reply);
		return reply;
	}

// STEP 2: POST JSON to /meeting/{meetingId}/intent with credentials 'same-origin' and Content-Type application/json. Send only the UserIntent fields; never a viewer id.
	async function post(intent: UserIntent): Promise<IntentReply> {
		let response: Response;
		try {
			response = await fetchImpl(`/meeting/${encodeURIComponent(meetingId)}/intent`, {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
				body: JSON.stringify(bodyOf(intent))
			});
		} catch {
			return { status: 'transport_error' };
		}
		const type = response.headers.get('content-type') ?? '';
		if (response.status === STATUS_OK && type.startsWith('text/event-stream')) return readStream(response);
		return mapStatus(response);
	}

// STEP 3: If the response is not a 200 text/event-stream, map its status explicitly; no status falls through to a resync loop:
//         404 -> failed MEETING_NOT_FOUND (body ignored).
//         409 -> failed with the body's code when it is a known WorkflowErrorCode, else failed STATE_CHANGED.
//         503 -> failed with the body's code when known (BEAT_IN_PROGRESS, BEAT_RETRYABLE or SERVICE_UNAVAILABLE), else SERVICE_UNAVAILABLE; retryAfterMs from the body, else from the Retry-After header in seconds x 1000, else null.
//         400, 403, 413, 415 -> rejected with that httpStatus.
//         any other status -> transport_error.
	async function mapStatus(response: Response): Promise<IntentReply> {
		const status = response.status;
		if (status === STATUS_NOT_FOUND) return { status: 'failed', code: 'MEETING_NOT_FOUND', retryAfterMs: null };
		if (REJECTED.has(status)) return { status: 'rejected', httpStatus: status as 400 | 403 | 413 | 415 };
		if (status !== STATUS_CONFLICT && status !== STATUS_UNAVAILABLE) return { status: 'transport_error' };
		const body = await response.json().then((v: unknown): Obj => (isObj(v) ? v : {}), (): Obj => ({}));
		if (status === STATUS_CONFLICT) return { status: 'failed', code: isCode(body.code) ? body.code : 'STATE_CHANGED', retryAfterMs: null };
		const code = isCode(body.code) && UNAVAILABLE_CODES.has(body.code) ? body.code : 'SERVICE_UNAVAILABLE';
		return { status: 'failed', code, retryAfterMs: isMs(body.retryAfterMs) ? body.retryAfterMs : retryAfterHeader(response) };
	}

// STEP 4: Read the stream frame by frame (event: line plus one data: line). Parse each data line as JSON inside a guard.
	async function readStream(response: Response): Promise<IntentReply> {
		const reader = response.body?.getReader();
		if (!reader) return { status: 'transport_error' };
		const decoder = new TextDecoder();
		let buffer = '';
		try {
			for (;;) {
				const { done, value } = await reader.read();
				buffer += decoder.decode(value, { stream: !done });
				const blocks = buffer.split('\n\n');
				buffer = done ? '' : (blocks.pop() ?? '');
				for (const block of blocks) {
					const final = handleFrame(block);
					if (final) {
						void reader.cancel().catch(() => undefined); // The server closes after the final frame; stop reading either way.
						return final;
					}
				}
				if (done) return { status: 'transport_error' };
			}
		} catch {
			return { status: 'transport_error' };
		}
	}

	/** One `event:` + `data:` block; a final reply, or null after passing a commit event on (or dropping a bad frame). */
	function handleFrame(block: string): IntentReply | null {
		if (block.trim() === '') return null;
		let name = '';
		let data = '';
		for (const line of block.split('\n')) {
			if (line.startsWith('event:')) name = line.slice('event:'.length).trim();
			else if (line.startsWith('data:')) data = line.slice('data:'.length).trim();
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(data);
		} catch {
			dropped += 1;
			return null;
		}
// STEP 5: Validate each frame at the border against the RoomEvent union: known type discriminator; integer version >= 0 where the type has one; arrays where arrays are required; strings where strings are required; crisisChoice null or an object of three strings; code a known WorkflowErrorCode. A frame that fails is dropped and counted; it never reaches onEvent.
		const event = validEvent(parsed);
		if (event === null || event.type !== name) {
			dropped += 1;
			return null;
		}
// STEP 6: Pass valid commit events (entries_committed, entry_updated, beat_changed, crisis_changed, meeting_finished) to onEvent in arrival order.
		if (event.type !== 'intent_settled' && event.type !== 'workflow_failed') {
			onEvent(event);
			return null;
		}
// STEP 7: On an intent_settled frame resolve { status: 'settled', version, replayed }. On a workflow_failed frame resolve { status: 'failed', code, retryAfterMs }. There is no other final frame.
		return finalReply(event);
	}

// STEP 8: On network loss, or a stream that ends with neither final frame, resolve transport_error. The caller resyncs from the server; nothing is assumed committed.
	// The reads above return transport_error on network loss (fetch or read rejecting) and on a stream that ends with no final frame.
	return { send, droppedFrameCount: () => dropped };
}

function finalReply(event: Final): IntentReply {
	return event.type === 'intent_settled'
		? { status: 'settled', version: event.version, replayed: event.replayed }
		: { status: 'failed', code: event.code, retryAfterMs: event.retryAfterMs };
}

/** STEP 1 key: type + expectedBeatId, entryId for expand_share, the type alone for ask_for_help. */
function keyOf(intent: UserIntent): string {
	if (intent.type === 'expand_share') return `${intent.type}:${intent.entryId}`;
	if (intent.type === 'ask_for_help') return intent.type;
	return `${intent.type}:${intent.expectedBeatId ?? ''}`;
}

/** STEP 2: only the UserIntent fields, rebuilt per type so nothing else travels. */
function bodyOf(intent: UserIntent): Obj {
	switch (intent.type) {
		case 'share': return { type: intent.type, expectedBeatId: intent.expectedBeatId, text: intent.text };
		case 'choose_topic': return { type: intent.type, expectedBeatId: intent.expectedBeatId, topic: intent.topic };
		case 'expand_share': return { type: intent.type, entryId: intent.entryId };
		case 'ask_for_help': return { type: intent.type };
		default: return { type: intent.type, expectedBeatId: intent.expectedBeatId };
	}
}

function retryAfterHeader(response: Response): number | null {
	const raw = response.headers.get('retry-after');
	const seconds = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
	return Number.isFinite(seconds) && seconds >= 0 ? seconds * MS_PER_SECOND : null;
}

/** STEP 5: the RoomEvent union checked at the border; null for anything that does not fit. */
function validEvent(v: unknown): RoomEvent | null {
	if (!isObj(v)) return null;
	if (v.type === 'workflow_failed')
		return isCode(v.code) && (v.retryAfterMs === null || isMs(v.retryAfterMs)) && (v.beatId === null || isStr(v.beatId)) ? (v as RoomEvent) : null;
	if (!isVersion(v.version)) return null;
	switch (v.type) {
		case 'entries_committed': return Array.isArray(v.entries) && v.entries.every(isEntry) ? (v as RoomEvent) : null;
		case 'entry_updated': return isEntry(v.entry) ? (v as RoomEvent) : null;
		case 'beat_changed': return isBeatChange(v) ? (v as RoomEvent) : null;
		case 'crisis_changed': return isPanel(v.crisisPanel) ? (v as RoomEvent) : null;
		case 'meeting_finished': return v.summaryText === null || isStr(v.summaryText) ? (v as RoomEvent) : null;
		case 'intent_settled': return typeof v.replayed === 'boolean' ? (v as RoomEvent) : null;
		default: return null;
	}
}

function isEntry(v: unknown): boolean {
	return isObj(v) && isStr(v.id) && Number.isInteger(v.sequence) && isStr(v.kind) && isStr(v.speakerLabel) && isStr(v.text) &&
		(v.speakerSlug === null || isStr(v.speakerSlug)) && (v.parentEntryId === null || isStr(v.parentEntryId)) && typeof v.canExpand === 'boolean';
}

function isBeatChange(v: Obj): boolean {
	const beat = v.beat;
	const beatOk = beat === null || (isObj(beat) && isStr(beat.id) && isStr(beat.kind) && isVersion(beat.cursor) && isMs(beat.pauseAfterMs));
	const choice = v.crisisChoice;
	const choiceOk = choice === null || (isObj(choice) && isStr(choice.promptText) && isStr(choice.resumeLabel) && isStr(choice.stayLabel));
	return beatOk && choiceOk && COMPOSER_MODES.has(v.composer) && isStr(v.gatePromptText) && isStrArray(v.topicOptions);
}

function isPanel(v: unknown): boolean {
	return isObj(v) && typeof v.expanded === 'boolean' && isStr(v.title) && isStrArray(v.resourceLines);
}
