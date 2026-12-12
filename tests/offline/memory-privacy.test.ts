// FILE: tests/offline/memory-privacy.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove the memory notes respect the person's privacy.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: MeetingScenarioName memory_quotes_user, stay_with_support; FixtureScenarioName extract.happy, extract.empty, extract.quotes_user
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it, vi } from 'vitest';
import type { DraftNote, MemoryNote } from '../../src/contracts/memory';
import type { UserIntake } from '../../src/contracts/intake';
import type { CharacterSlug } from '../../src/contracts/character';
import { TEST_SHARE_TEXT, TEST_VIEWER_ID } from '../../src/wiring/test-wiring';
import { filterNotes } from '../../src/domain/memory-note-filter';
import { forgetMemory } from '../../src/application/forget-memory';
import { listMemory } from '../../src/application/list-memory';
import { boot, config, drive, driveDeps, fakeDeps, finished, sendDeps, start, startDeps, storedDeps, type FakeDeps } from './meeting-driver';

const limits = config.core.limits;
const INTAKE: UserIntake = { schemaVersion: 1, displayName: 'Sam', cleanTime: 'under_year', mood: 'numb', mindText: 'custody hearing friday', listeningOnly: false };
const SEATED: CharacterSlug[] = ['marcus', 'gypsy'];
const theme = (text: string): DraftNote => ({ kind: 'theme', aboutSlug: null, text });
const kept = (drafts: readonly DraftNote[]): string[] => filterNotes(drafts, [TEST_SHARE_TEXT], INTAKE, SEATED, limits).map((n) => n.text);
const extract = (notes: readonly DraftNote[]) => ({ 'extract.happy': [{ ok: true as const, value: notes }] });
const noteId = (n: number): string => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const meetingId = (n: number): string => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`;
const STARTED = 0; // The meeting's forget generation for notes saved by hand: no test forgets before it (AUDIT W3; generation, not a time, since AUDIT X4).
const stored = (n: number, meeting: number, createdAt: number): MemoryNote => ({
	schemaVersion: 1, id: noteId(n), ownerId: TEST_VIEWER_ID, meetingId: meetingId(meeting), kind: 'theme', aboutSlug: null,
	text: `Theme number ${n} about the drive home`, createdAt, timesUsed: 0, lastUsedAt: null
});
async function finishMeeting(deps: FakeDeps): Promise<string> {
	const id = await startDeps(deps);
	await driveDeps(deps, id, finished);
	return id;
}
const texts = (deps: FakeDeps): string[] => deps.memory.snapshot(TEST_VIEWER_ID).map((n) => n.text);

describe('memory privacy', () => {
// STEP 1: Given a drafted note sharing verbatimRunWords consecutive words with a user share, Then it is dropped.
	it('STEP 1: a note copying a run of the person\'s words is dropped', async () => {
		const copied = 'Someone drove past my old spot on the way and felt proud';
		const fourWords = 'Driving past my old spot again tonight';
		expect(kept([theme(copied), theme(fourWords)])).toEqual([fourWords]);
		const s = boot();
		s.controls.ai.useScenario('memory_extraction', 'extract.quotes_user');
		const id = await start(s);
		await drive(s, id, finished);
		expect(s.controls.memory.snapshot(TEST_VIEWER_ID)).toEqual([]);
		expect(s.controls.telemetry.events().find((e) => e.name === 'meeting_closed')?.fields).toMatchObject({ notesSaved: 0, notesRejected: 1 });
	});
// STEP 2: Given a note containing intake mindText or the display name, Then it is dropped.
	it('STEP 2: a note holding the mind text or the name is dropped', () => {
		const safe = 'Same old routes keep coming up for the room';
		expect(kept([theme('Still thinking about the custody hearing friday'), theme("Sam's drive home came up again"), theme('SAM brought the room together'), theme(safe)])).toEqual([safe]);
	});
// STEP 3: Given a callback note whose aboutSlug is not one of the meeting's seated slugs, Then it is dropped (filterNotes receives seatedSlugs).
	it('STEP 3: a callback about someone not seated is dropped', async () => {
		const about = (slug: CharacterSlug): DraftNote => ({ kind: 'callback', aboutSlug: slug, text: `A callback for ${slug} and the coffee cup` });
		expect(kept([about('heather'), about('gypsy')])).toEqual(['A callback for gypsy and the coffee cup']);
		const visitors: CharacterSlug[] = config.core.catalog.visitorPool.map((p) => p.slug);
		const deps = fakeDeps(extract([...visitors, 'gypsy' as const].map((slug) => about(slug))));
		const id = await finishMeeting(deps);
		const seats = storedDeps(deps, id).roster.seats.map((seat) => seat.slug);
		const saved = deps.memory.snapshot(TEST_VIEWER_ID).map((n) => n.aboutSlug);
		expect(saved.length).toBe(2);
		expect(saved.every((slug) => slug !== null && seats.includes(slug))).toBe(true);
	});
// STEP 4: Given more notes than maxNotesPerMeeting, Then only the cap is saved.
	it('STEP 4: only maxNotesPerMeeting notes are saved', async () => {
		const many = Array.from({ length: limits.maxNotesPerMeeting + 2 }, (_, i) => theme(`Theme number ${i} about the drive home`));
		expect(kept(many)).toEqual(many.slice(0, limits.maxNotesPerMeeting).map((n) => n.text));
		const deps = fakeDeps(extract(many));
		await finishMeeting(deps);
		expect(deps.memory.snapshot(TEST_VIEWER_ID)).toHaveLength(limits.maxNotesPerMeeting);
	});
// STEP 5: Given saveMeetingNotes twice for one meeting, Then controls.memory.snapshot(viewerId) shows the notes saved once.
	it('STEP 5: saving one meeting twice keeps the notes once', async () => {
		const deps = fakeDeps({});
		expect(await deps.memory.saveMeetingNotes(TEST_VIEWER_ID, meetingId(1), [stored(1, 1, 1000), stored(2, 1, 1001)], STARTED)).toEqual({ ok: true, value: 2 });
		expect(await deps.memory.saveMeetingNotes(TEST_VIEWER_ID, meetingId(1), [stored(3, 1, 1002)], STARTED)).toEqual({ ok: true, value: 2 });
		expect(deps.memory.snapshot(TEST_VIEWER_ID).map((n) => n.id).sort()).toEqual([noteId(1), noteId(2)]);
	});
// STEP 6: Given maxNotesPerViewer reached, Then the least recently used notes drop first.
	it('STEP 6: past the viewer cap the least recently used notes go first', async () => {
		const deps = fakeDeps({}, { core: { limits: { ...limits, maxNotesPerViewer: 3 } } });
		await deps.memory.saveMeetingNotes(TEST_VIEWER_ID, meetingId(1), [stored(1, 1, 1000), stored(2, 1, 1001), stored(3, 1, 1002)], STARTED);
		await deps.memory.markNotesUsed(TEST_VIEWER_ID, [noteId(1)], 5000);
		await deps.memory.saveMeetingNotes(TEST_VIEWER_ID, meetingId(2), [stored(4, 2, 4000)], STARTED);
		expect(deps.memory.snapshot(TEST_VIEWER_ID).map((n) => n.id).sort()).toEqual([noteId(1), noteId(3), noteId(4)]);
		await deps.memory.saveMeetingNotes(TEST_VIEWER_ID, meetingId(3), [stored(5, 3, 6000)], STARTED);
		expect(deps.memory.snapshot(TEST_VIEWER_ID).map((n) => n.id).sort()).toEqual([noteId(1), noteId(4), noteId(5)]);
	});
// STEP 7: Given forgetMemory, Then deletedCount equals the stored count and listMemory returns [].
	it('STEP 7: forgetting deletes every note of this viewer only', async () => {
		const deps = fakeDeps({});
		await finishMeeting(deps);
		const other = '55555555-5555-4555-8555-555555555555';
		await deps.memory.saveMeetingNotes(other, meetingId(9), [{ ...stored(9, 9, 1000), ownerId: other }], STARTED);
		const count = deps.memory.snapshot(TEST_VIEWER_ID).length;
		expect(count).toBeGreaterThan(0);
		expect(await forgetMemory(deps, TEST_VIEWER_ID)).toEqual({ ok: true, value: { deletedCount: count } });
		expect(await listMemory(deps, TEST_VIEWER_ID)).toEqual({ ok: true, value: { notes: [] } });
		expect(await forgetMemory(deps, TEST_VIEWER_ID)).toEqual({ ok: true, value: { deletedCount: 0 } });
		expect(deps.memory.snapshot(other)).toHaveLength(1);
	});
// STEP 8: Given extraction fails, Then the meeting finishes with no notes and no error to the person.
	it('STEP 8: a failed extraction still finishes the meeting quietly', async () => {
		const deps = fakeDeps({ 'extract.happy': [{ ok: false, error: { code: 'AI_UNAVAILABLE', message: 'down', retryAfterMs: 1000 } }] });
		const id = await finishMeeting(deps);
		expect(storedDeps(deps, id).state).toMatchObject({ status: 'finished', closeReason: 'plan_completed' });
		expect(deps.ai.callCount('memory_extraction')).toBe(1);
		expect(texts(deps)).toEqual([]);
	});
// STEP 9: Given a Stay close, Then no extraction call is made and no note is saved.
	it('STEP 9: a Stay close makes no extraction call', async () => {
		const deps = fakeDeps({});
		const id = await startDeps(deps);
		await driveDeps(deps, id, (r) => r.state.cursor >= 3);
		await sendDeps(deps, id, { type: 'ask_for_help' });
		await sendDeps(deps, id, { type: 'advance', expectedBeatId: storedDeps(deps, id).state.activeBeat?.id ?? null });
		expect((await sendDeps(deps, id, { type: 'stay_with_support', expectedBeatId: storedDeps(deps, id).state.activeBeat?.id as string })).ok).toBe(true);
		expect(storedDeps(deps, id).state.closeReason).toBe('stayed_with_support');
		expect([deps.ai.callCount('memory_extraction'), texts(deps).length]).toEqual([0, 0]);
	});
// STEP 10: Given listMemory, Then each MemoryNoteView carries id, kind, aboutName, text and createdAt only (no ownerId, no meetingId) and at most the configured limit of notes.
	it('STEP 10: listed notes carry only the view fields, within the limit', async () => {
		const deps = fakeDeps(extract([theme('Driving routes and the room'), { kind: 'callback', aboutSlug: 'gypsy', text: 'Gypsy and the long bus ride' }]), { core: { limits: { ...limits, maxNotesPerViewer: 2 } } });
		await finishMeeting(deps);
		await deps.memory.saveMeetingNotes(TEST_VIEWER_ID, meetingId(7), [stored(7, 7, 1)], STARTED);
		const listed = await listMemory(deps, TEST_VIEWER_ID);
		const notes = listed.ok ? listed.value.notes : [];
		expect(notes).toHaveLength(2);
		for (const note of notes) expect(Object.keys(note).sort()).toEqual(['aboutName', 'createdAt', 'id', 'kind', 'text']);
		const gypsy = config.core.catalog.core.find((p) => p.slug === 'gypsy');
		expect(notes.map((n) => [n.kind, n.aboutName]).sort()).toEqual([['callback', gypsy?.name], ['theme', null]]);
	});
// STEP 11: Given telemetry after close, Then no note text appears in any event.
	it('STEP 11: no note text reaches telemetry', async () => {
		const note = 'Driving routes and the places the room avoids';
		const deps = fakeDeps(extract([theme(note)]));
		await finishMeeting(deps);
		expect(texts(deps)).toEqual([note]);
		const values = deps.telemetry.events().flatMap((e) => Object.values(e.fields)).map(String);
		expect(values.filter((v) => v.includes('Driving routes') || v.includes('places the room'))).toEqual([]);
	});
// STEP 12: Given "forget everything" pressed while a meeting is still running, Then that meeting stores no note when it closes, and the
//          meeting_closed telemetry reports notesSaved 0 (the stored count, not the accepted count). A meeting started after the forget
//          stores its notes as usual. (Added 2026-12-11, AUDIT W3 and W8)
	it('STEP 12: a meeting started before "forget" stores nothing when it closes', async () => {
		const note = 'Driving routes and the places the room avoids';
		const deps = fakeDeps({ 'extract.happy': [{ ok: true as const, value: [theme(note)] }, { ok: true as const, value: [theme(note)] }] });
		const id = await startDeps(deps);
		await driveDeps(deps, id, (r) => r.state.cursor >= 3);
		deps.clock.advanceBy(1000);
		expect(await forgetMemory(deps, TEST_VIEWER_ID)).toEqual({ ok: true, value: { deletedCount: 0 } });
		deps.clock.advanceBy(1000);
		await driveDeps(deps, id, finished);
		expect(deps.ai.callCount('memory_extraction')).toBe(1);
		expect(texts(deps)).toEqual([]);
		const closed = deps.telemetry.events().filter((e) => e.name === 'meeting_closed');
		expect(closed.at(-1)?.fields).toMatchObject({ notesSaved: 0 });
		deps.clock.advanceBy(1000);
		await finishMeeting(deps);
		expect(texts(deps)).toEqual([note]);
	});
// STEP 13: (Added 2026-12-12, AUDIT R10-3) Given a person whose mood is intakeOptions.unsaidMood ("I'd rather not say"), When the whole
//          meeting runs and closes, Then no character, summary or memory prompt names a mood; given a named mood, Then its label does reach them.
	it('STEP 13: a mood the person did not name never reaches a prompt', async () => {
		const { moodOptions, unsaidMood } = config.core.intakeOptions;
		const label = (value: string): string => moodOptions.find((o) => o.value === value)?.label ?? '';
		for (const [mood, reaches] of [[unsaidMood, false], ['numb', true]] as const) {
			const deps = fakeDeps({});
			const generate = vi.spyOn(deps.ai, 'generateText');
			const extract = vi.spyOn(deps.ai, 'extractNotes');
			const id = await startDeps(deps, { mood });
			await driveDeps(deps, id, finished);
			const sent = [...generate.mock.calls, ...extract.mock.calls].map(([request]) => `${request.system}\n${request.user}`);
			expect(extract.mock.calls.length).toBe(1);
			expect([mood, sent.some((text) => text.includes(label(mood)))]).toEqual([mood, reaches]);
			expect(sent.some((text) => text.includes(label(unsaidMood)))).toBe(false);
		}
	});
});
