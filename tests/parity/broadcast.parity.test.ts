// FILE: tests/parity/broadcast.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove the SSE broadcast emits the same event sequence as the recording broadcast.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: the two zero-argument factories (sse-broadcast and recording-broadcast), each returning the contract BroadcastStream
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.
// Neither side needs env variables (the SSE stream is read back in-process), so nothing here skips.

import { describe, expect, it } from 'vitest';
import type { BroadcastStream } from '../../src/contracts/seams/broadcast';
import type { EntryView, RoomEvent } from '../../src/contracts/snapshot';
import { createRecordingBroadcast } from '../../src/infrastructure/fakes/recording-broadcast';
import { createSseBroadcast } from '../../src/infrastructure/real/sse-broadcast';

const ENTRY: EntryView = {
	id: '00000000-0000-4000-8000-0000000000e1', sequence: 3, kind: 'character_share', speakerLabel: 'Heather',
	speakerSlug: 'heather', text: 'Ninety days in, I still "count" them.\nOne line.', parentEntryId: null, canExpand: true
};
const KINDS: RoomEvent[] = [
	{ type: 'entries_committed', version: 4, entries: [ENTRY] },
	{ type: 'beat_changed', version: 5, beat: { id: '0:topic_choice:1', cursor: 2, phase: 'topic', pauseAfterMs: 0, kind: 'topic_choice' }, composer: 'topic', gatePromptText: '', topicOptions: ['fear', 'anger'], crisisChoice: null },
	{ type: 'entry_updated', version: 6, entry: { ...ENTRY, canExpand: false } },
	{ type: 'crisis_changed', version: 7, crisisPanel: { expanded: true, title: 'You are not alone', resourceLines: ['Call or text 988', 'Text HOME to 741741'] } },
	{ type: 'meeting_finished', version: 8, summaryText: null },
	{ type: 'intent_settled', version: 8, replayed: true },
	{ type: 'workflow_failed', code: 'BEAT_RETRYABLE', retryAfterMs: 1500, beatId: null }
];
const THREE = KINDS.slice(0, 3);
const SETTLED: RoomEvent = { type: 'intent_settled', version: 6, replayed: false };

/** Reads every SSE frame of a closed stream as raw text, one string per frame. */
async function rawFrames(stream: ReadableStream<Uint8Array>): Promise<string[]> {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let text = '';
	for (;;) {
		const chunk = await reader.read();
		if (chunk.done) break;
		text += decoder.decode(chunk.value, { stream: true });
	}
	expect(text.endsWith('\n\n') || text === '').toBe(true);
	return text.split('\n\n').filter((frame) => frame !== '');
}

/** One frame is exactly one event: line and one data: line; returns the decoded event after checking the type matches. */
function parseFrame(frame: string): RoomEvent {
	const lines = frame.split('\n');
	expect(lines).toHaveLength(2);
	const [eventLine, dataLine] = lines as [string, string];
	expect(eventLine).toMatch(/^event: [a-z_]+$/);
	expect(dataLine.startsWith('data: ')).toBe(true);
	const event = JSON.parse(dataLine.slice('data: '.length)) as RoomEvent;
	expect(eventLine).toBe(`event: ${event.type}`);
	return event;
}

async function streamed(bs: BroadcastStream): Promise<RoomEvent[]> {
	bs.close();
	return (await rawFrames(bs.stream)).map(parseFrame);
}

const state = async (p: Promise<void>): Promise<string> => Promise.race([p.then(() => 'resolved'), new Promise<string>((r) => setTimeout(() => r('pending'), 5))]);
const code = (r: { ok: boolean; error?: { code: string } }): string => (r.ok ? 'ok' : (r.error as { code: string }).code);

/** What each side exposes: a stream factory, the list the side says it delivered, and a stream that refuses after one publish. */
interface Side {
	make(): BroadcastStream;
	delivered(bs: BroadcastStream): Promise<RoomEvent[]>;
	oneThenClosed(): { bs: BroadcastStream; afterFirst(): Promise<void> };
	failures(): readonly string[] | null;
}

const sides: { name: string; setup(): Side }[] = [
	{
		name: 'fake',
		setup() {
			const rec = createRecordingBroadcast();
			return {
				make: rec.makeBroadcast,
				delivered: async () => [...rec.controls.events()],
				oneThenClosed: () => { rec.controls.closeAfter(1); return { bs: rec.makeBroadcast(), afterFirst: async () => undefined }; },
				failures: () => rec.controls.failures()
			};
		}
	},
	{
		name: 'real',
		setup() {
			return {
				make: createSseBroadcast,
				delivered: streamed,
				oneThenClosed: () => { const bs = createSseBroadcast(); return { bs, afterFirst: () => bs.stream.cancel() }; },
				failures: () => null
			};
		}
	}
];

for (const side of sides) {
	describe(`broadcast parity (${side.name})`, () => {
// STEP 1: Given each factory, Then it returns { broadcast, stream, opened, writeFinal, close } and a second call returns a new, independent stream.
		it('STEP 1: each call returns the full BroadcastStream shape, and two streams are independent', async () => {
			const s = side.setup();
			const a = s.make();
			const b = s.make();
			for (const bs of [a, b]) {
				expect(typeof bs.broadcast.publish).toBe('function');
				expect(bs.stream).toBeInstanceOf(ReadableStream);
				expect(bs.opened).toBeInstanceOf(Promise);
				expect(typeof bs.writeFinal).toBe('function');
				expect(typeof bs.close).toBe('function');
			}
			expect(a.stream).not.toBe(b.stream);
			expect(code(await a.broadcast.publish(KINDS[0] as RoomEvent))).toBe('ok');
			a.close();
			expect(await state(b.opened)).toBe('pending');
			expect(code(await b.broadcast.publish(KINDS[1] as RoomEvent))).toBe('ok');
			expect(await streamed(a)).toEqual([KINDS[0]]);
			expect(await streamed(b)).toEqual([KINDS[1]]);
		});

// STEP 2: Given three published events, Then the recording list and the parsed SSE stream hold the same events in order, and opened resolved at the first publish.
		it('STEP 2: three published events arrive in order on the list and on the stream; opened resolves at the first publish', async () => {
			const s = side.setup();
			const bs = s.make();
			expect(await state(bs.opened)).toBe('pending');
			expect(code(await bs.broadcast.publish(THREE[0] as RoomEvent))).toBe('ok');
			expect(await state(bs.opened)).toBe('resolved');
			for (const event of THREE.slice(1)) expect(code(await bs.broadcast.publish(event))).toBe('ok');
			const list = await s.delivered(bs);
			expect(list).toEqual(THREE);
			// The real list IS the parsed stream; the fake also writes SSE frames, which must match its recording list.
			if (side.name === 'fake') expect(await streamed(bs)).toEqual(list);
		});

// STEP 3: Given writeFinal({ type: 'intent_settled', version, replayed }), Then it is the last frame on both sides; workflows never call writeFinal (only the route does).
		it('STEP 3: writeFinal is the last frame and does not resolve opened on its own', async () => {
			const s = side.setup();
			const quiet = s.make();
			quiet.writeFinal(SETTLED);
			expect(await state(quiet.opened)).toBe('pending');
			expect(await streamed(quiet)).toEqual([SETTLED]);
			const bs = s.make();
			for (const event of THREE) await bs.broadcast.publish(event);
			bs.writeFinal(SETTLED);
			const frames = await streamed(bs);
			expect(frames).toEqual([...THREE, SETTLED]);
			expect(frames[frames.length - 1]).toEqual(SETTLED);
		});

// STEP 4: Given close() called twice, Then the second is a no-op; given publish after close, Then CHANNEL_CLOSED on both sides and nothing throws.
		it('STEP 4: a second close is a no-op and publish after close is CHANNEL_CLOSED without throwing', async () => {
			const s = side.setup();
			const bs = s.make();
			await bs.broadcast.publish(THREE[0] as RoomEvent);
			bs.close();
			expect(() => bs.close()).not.toThrow();
			expect(code(await bs.broadcast.publish(THREE[1] as RoomEvent))).toBe('CHANNEL_CLOSED');
			expect(() => bs.writeFinal(SETTLED)).not.toThrow();
			expect((await rawFrames(bs.stream)).map(parseFrame)).toEqual([THREE[0]]);
		});

// STEP 5: Given closeAfter(1) on the fake and a cancelled reader on the real side, Then the second publish returns CHANNEL_CLOSED on both and failures() records it on the fake.
		it('STEP 5: after the reader goes away the second publish is CHANNEL_CLOSED (recorded in failures on the fake)', async () => {
			const s = side.setup();
			const { bs, afterFirst } = s.oneThenClosed();
			expect(code(await bs.broadcast.publish(THREE[0] as RoomEvent))).toBe('ok');
			await afterFirst();
			expect(code(await bs.broadcast.publish(THREE[1] as RoomEvent))).toBe('CHANNEL_CLOSED');
			const failures = s.failures();
			if (failures !== null) expect(failures).toEqual(['CHANNEL_CLOSED']);
		});

// STEP 6: Given each RoomEvent kind (entries_committed, beat_changed, entry_updated, crisis_changed, meeting_finished, intent_settled, workflow_failed), Then the SSE frame is one event: line plus one data: JSON line that round-trips to the same value.
		it('STEP 6: every RoomEvent kind is one event: line plus one data: line that round-trips', async () => {
			const s = side.setup();
			const bs = s.make();
			for (const event of KINDS) expect(code(await bs.broadcast.publish(event))).toBe('ok');
			bs.close();
			const frames = await rawFrames(bs.stream);
			expect(frames).toHaveLength(KINDS.length);
			frames.forEach((frame, i) => {
				const event = KINDS[i] as RoomEvent;
				expect(frame).toBe(`event: ${event.type}\ndata: ${JSON.stringify(event)}`);
				expect(parseFrame(frame)).toEqual(event);
			});
		});
	});
}
