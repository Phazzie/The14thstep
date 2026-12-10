// FILE: tests/offline/prompts.test.ts
// LAYER: Tests - Offline
// PURPOSE: Prove every built prompt obeys the prompt rules.
// ALLOWED IMPORTS: vitest, src/wiring/test-wiring.ts, src/contracts/* (test-controls.ts included), the files under test (src/domain/*-prompt.ts, prompt-sections.ts, transcript-context.ts)
// FORBIDDEN IMPORTS: src/infrastructure/real/*; process.env; network
// INPUTS: built config, sample profiles, sample transcripts including crisisFlagged entries
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED

import { describe, expect, it } from 'vitest';
import type { Interaction } from '../../src/contracts/beat';
import type { CharacterProfile, Roster } from '../../src/contracts/character';
import type { PromptRequest } from '../../src/contracts/prompt';
import type { MemoryNote } from '../../src/contracts/memory';
import type { SafetyLevel } from '../../src/contracts/safety';
import type { EntryKind, Speaker, TranscriptEntry } from '../../src/contracts/transcript';
import type { UserIntake } from '../../src/contracts/intake';
import { buildTestConfig } from '../../src/wiring/test-wiring';
import { buildCharacterSharePrompt } from '../../src/domain/character-share-prompt';
import { buildCloseSummaryPrompt } from '../../src/domain/close-summary-prompt';
import { buildExpansionPrompt } from '../../src/domain/expansion-prompt';
import { buildMemoryExtractionPrompt } from '../../src/domain/memory-extraction-prompt';
import { buildQualityScorePrompt } from '../../src/domain/quality-score-prompt';
import { formatContext } from '../../src/domain/transcript-context';

const { catalog, promptCopy, aiCalls, roomCopy, intakeOptions, limits } = buildTestConfig().core;
const H = promptCopy.sectionHeadings;
const INTERACTIONS: readonly Interaction[] = ['opening', 'reading', 'introduction', 'topic_ask', 'topic_ack', 'respond_to', 'crosstalk', 'question', 'hard_question', 'reflect_back', 'heavy_ack', 'closing', 'goodbye', 'farewell'];
const PROFILES: readonly CharacterProfile[] = [...catalog.core, ...catalog.visitorPool];
const MARCUS = catalog.core[0] as CharacterProfile;
const ROSTER: Roster = { schemaVersion: 1, seats: catalog.core.map((p, i) => ({ slug: p.slug, seatOrder: i, role: i === 0 ? 'chair' : 'member' })), visitorProfiles: [], speakingOrder: [] };
const INTAKE: UserIntake = { schemaVersion: 1, displayName: 'Sam', cleanTime: 'under_year', mood: 'numb', mindText: 'My brother stopped returning calls', listeningOnly: false };
const CRISIS_SHARE = 'Some nights I think about ending it all';
const SCRIPT = 'Hold on. We are stopping the meeting right here.';
const USER_SHARE = 'I drove past the old spot and kept going tonight';
const ROOM_LINE = 'This chair stays empty for everyone who could not make it.';
const entry = (n: number, kind: EntryKind, speaker: Speaker, text: string, crisisFlagged = false): TranscriptEntry => ({
	schemaVersion: 1, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, meetingId: '00000000-0000-4000-8000-000000000999', beatId: `${n}:x`,
	sequence: n, speaker, kind, text, crisisFlagged, parentEntryId: null, interaction: kind === 'character_share' ? 'respond_to' : null, quality: null, createdAt: 1
});
const MARCUS_SAYS = (n: number): TranscriptEntry => entry(n, 'character_share', { kind: 'character', slug: 'marcus' }, `Marcus line number ${n} about the coffee`);
const ENTRIES: readonly TranscriptEntry[] = [
	entry(1, 'room_line', { kind: 'room' }, ROOM_LINE), MARCUS_SAYS(2), entry(3, 'user_share', { kind: 'user' }, USER_SHARE),
	entry(4, 'user_share', { kind: 'user' }, CRISIS_SHARE, true), entry(5, 'crisis_script', { kind: 'character', slug: 'marcus' }, SCRIPT, true), MARCUS_SAYS(6)
];
const context = (entries: readonly TranscriptEntry[], includeUserLines = true, maxEntries: number | null = limits.contextEntryCount) =>
	formatContext(entries, ROSTER, catalog, INTAKE.displayName, { maxEntries, includeUserLines }, promptCopy.roomSpeakerLabel);
const NOTE: MemoryNote = { schemaVersion: 1, id: '00000000-0000-4000-8000-000000000777', ownerId: '11111111-1111-4111-8111-111111111111', meetingId: '00000000-0000-4000-8000-000000000998', kind: 'theme', aboutSlug: null, text: 'The room keeps circling back to driving routes', createdAt: 1, timesUsed: 0, lastUsedAt: null };
function share(interaction: Interaction, more: { profile?: CharacterProfile; level?: SafetyLevel; notes?: readonly MemoryNote[]; heavy?: string | null; answered?: string | null } = {}): PromptRequest {
	return buildCharacterSharePrompt({
		profile: more.profile ?? MARCUS, interaction, contextLines: context(ENTRIES), intake: INTAKE, intakeSafetyLevel: more.level ?? 'normal', topic: roomCopy.topicOptions[0] ?? null,
		notes: more.notes ?? [], heavyAckEntryText: more.heavy ?? null, answeredShareText: more.answered ?? null
	}, promptCopy, aiCalls, roomCopy, intakeOptions);
}
const summary = (entries: readonly TranscriptEntry[] = ENTRIES) => buildCloseSummaryPrompt(context(entries, true, null), roomCopy.topicOptions[0] ?? null, 'Sam', promptCopy, aiCalls);
const expansion = (profile: CharacterProfile = MARCUS) => buildExpansionPrompt(profile, MARCUS_SAYS(6), context(ENTRIES), promptCopy, aiCalls);
const score = (profile: CharacterProfile = MARCUS) => buildQualityScorePrompt(profile, 'respond_to', 'A candidate line about the parking lot.', promptCopy, aiCalls);
const memory = () => buildMemoryExtractionPrompt({ characterLines: context(ENTRIES, false, null), userThemeHints: [roomCopy.topicOptions[0] ?? '', 'Numb'], seatedSlugs: ROSTER.seats.map((s) => s.slug) }, promptCopy, aiCalls, limits);
const text = (p: PromptRequest): string => `${p.system}\n\n${p.user}`;
const ALL = (): PromptRequest[] => [...INTERACTIONS.map((i) => share(i)), summary(), expansion(), score(), memory()];
/** The body under one heading, up to the next blank-line-separated heading. */
const section = (p: PromptRequest, heading: string): string | null => {
	const block = text(p).split('\n\n').find((b) => b.startsWith(`${heading}\n`));
	return block === undefined ? null : block.slice(heading.length + 1);
};
const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

describe('prompt rules', () => {
// STEP 1: Given every Interaction, When a character share prompt is built, Then no text matches a sentence-count pattern in digits or words, including forms like one-sentence.
	it('STEP 1: no sentence count in digits or words', () => {
		const counted = /\b(\d+|a|one|two|three|four|five|six|seven|eight|nine|ten|single)[\s-]+sentences?\b/i;
		for (const profile of PROFILES) for (const interaction of INTERACTIONS) expect([profile.slug, interaction, counted.test(text(share(interaction, { profile })))]).toEqual([profile.slug, interaction, false]);
		for (const p of ALL()) expect(counted.test(text(p))).toBe(false);
		expect(counted.test('Keep it to a one-sentence reply.')).toBe(true);
	});
// STEP 2: Given every Interaction, Then no prompt contains "include a physical action".
	it('STEP 2: no prompt asks for a physical action', () => {
		for (const p of ALL()) expect(text(p).toLowerCase()).not.toContain('include a physical action');
	});
// STEP 3: Given any profile, Then no prompt contains its archetypeLabel.
	it('STEP 3: no prompt carries an archetype label', () => {
		for (const profile of PROFILES) {
			for (const p of [...INTERACTIONS.map((i) => share(i, { profile })), expansion(profile), score(profile)]) expect([profile.slug, text(p).includes(profile.archetypeLabel)]).toEqual([profile.slug, false]);
		}
	});
// STEP 4: Given no memory notes, Then the memory section and its heading are absent; no prompt contains "none" as a section body.
	it('STEP 4: no notes means no memory section and no "none" body', () => {
		for (const p of ALL()) {
			expect(text(p)).not.toContain(H.memory);
			expect(text(p).split('\n').filter((line) => line.trim().toLowerCase() === 'none')).toEqual([]);
		}
		expect(section(share('respond_to', { notes: [NOTE] }), H.memory)).toBe(NOTE.text);
	});
// STEP 5: Given any prompt, Then voiceExamples appear exactly three times as written.
	it('STEP 5: the three voice examples appear verbatim, once each', () => {
		for (const profile of PROFILES) {
			for (const p of [share('respond_to', { profile }), expansion(profile), score(profile)]) {
				expect(profile.voiceExamples.map((line) => count(text(p), line))).toEqual([1, 1, 1]);
				expect(section(p, H.voice_examples)).toBe(profile.voiceExamples.join('\n'));
			}
		}
	});
// STEP 6: Crisis text (D12): Given a transcript holding a crisisFlagged user_share and a crisis_script entry, Then neither text appears in any character share, close summary or expansion prompt.
	it('STEP 6: crisis text reaches no share, summary or expansion prompt', () => {
		expect(context(ENTRIES).join('\n')).toContain(USER_SHARE);
		for (const p of [...INTERACTIONS.map((i) => share(i)), summary(), expansion()]) {
			expect([text(p).includes(CRISIS_SHARE), text(p).includes(SCRIPT)]).toEqual([false, false]);
		}
	});
// STEP 7: Intake text (D12): Given intakeSafetyLevel 'heavy' or 'crisis', Then mindText appears in no prompt; given 'normal', Then it may appear in the character share prompt's user_context section only.
	it('STEP 7: mind text appears only in user_context, and only at the normal level', () => {
		for (const level of ['heavy', 'crisis'] as const) {
			for (const p of [...INTERACTIONS.map((i) => share(i, { level })), summary(), expansion(), score(), memory()]) expect(text(p)).not.toContain(INTAKE.mindText);
		}
		const normal = share('respond_to');
		expect(section(normal, H.user_context)?.split('\n')).toContain(INTAKE.mindText);
		expect([normal.system.includes(INTAKE.mindText), count(text(normal), INTAKE.mindText)]).toEqual([false, 1]);
		for (const p of [summary(), expansion(), score(), memory()]) expect(text(p)).not.toContain(INTAKE.mindText);
	});
// STEP 8: Room labels (D30): Given room_line entries in the context, Then they are labelled with PromptCopyConfig.roomSpeakerLabel, never with the person's display name.
	it('STEP 8: room lines carry the room label, never the person\'s name', () => {
		const lines = context(ENTRIES);
		expect(lines).toContain(`${promptCopy.roomSpeakerLabel}: ${ROOM_LINE}`);
		expect(lines).toContain(`Sam: ${USER_SHARE}`);
		expect(lines.filter((l) => l.includes(ROOM_LINE) && l.startsWith('Sam'))).toEqual([]);
		expect(section(summary(), H.room_so_far)?.split('\n')).toContain(`${promptCopy.roomSpeakerLabel}: ${ROOM_LINE}`);
	});
// STEP 9: Heavy and reflect (D18): Given a heavy_ack beat, Then the heavy share's text is under the heavy_share heading; given reflect_back, hard_question or question, Then the latest meaningful user share is in the prompt.
	it('STEP 9: heavy_ack carries the heavy share; reflect, hard question and question carry the answered share', () => {
		const heavy = 'My kid is in foster care since the custody thing';
		expect(section(share('heavy_ack', { heavy }), H.heavy_share)).toBe(heavy);
		expect(section(share('respond_to', { heavy }), H.heavy_share)).toBeNull();
		for (const interaction of ['reflect_back', 'hard_question', 'question'] as const) {
			expect(section(share(interaction, { answered: 'The latest meaningful share text' }), H.user_context)).toContain('The latest meaningful share text');
		}
		expect(text(share('respond_to', { answered: 'The latest meaningful share text' }))).not.toContain('The latest meaningful share text');
	});
// STEP 10: Scoring and expansion: Given the scoring prompt, Then the candidate sits under the candidate heading and it asks for the three JSON fields only; given the expansion prompt, Then the parent share sits under the parent_share heading.
	it('STEP 10: the scorer judges the candidate under its heading and asks for three fields; expansion carries the parent', () => {
		expect(section(score(), H.candidate)).toBe('A candidate line about the parking lot.');
		const fields = new Set([...score().system.matchAll(/^(\w+):/gm)].map((m) => m[1]));
		expect([...fields].sort()).toEqual(['authenticity', 'therapySpeakDetected', 'voiceConsistency']);
		expect(score().purpose).toBe('quality_score');
		expect(section(expansion(), H.parent_share)).toBe(MARCUS_SAYS(6).text);
	});
// STEP 11: Summary context (D19): Given a meeting longer than contextEntryCount, Then the close summary prompt holds the whole meeting minus crisisFlagged entries.
	it('STEP 11: the summary holds the whole meeting minus flagged entries', () => {
		const long = [...ENTRIES, ...Array.from({ length: limits.contextEntryCount + 8 }, (_, i) => MARCUS_SAYS(10 + i))];
		const body = section(summary(long), H.room_so_far) ?? '';
		for (const e of long) expect([e.sequence, body.includes(e.text)]).toEqual([e.sequence, !e.crisisFlagged]);
		expect(body.split('\n')).toHaveLength(long.filter((e) => !e.crisisFlagged).length);
	});
// STEP 12: Memory prompt (D19): Given the memory-extraction prompt, Then it contains no user_share text and no mindText, contains the instruction forbidding quotes, has maxNotesToken and maxNoteCharsToken filled from LimitsConfig, and asks for {"notes":[...]}.
	it('STEP 12: the memory prompt quotes nobody, has its limits filled and asks for notes', () => {
		const p = memory();
		expect([text(p).includes(USER_SHARE), text(p).includes(INTAKE.mindText), text(p).includes(CRISIS_SHARE)]).toEqual([false, false, false]);
		expect(text(p).toLowerCase()).toContain('never quote');
		expect([text(p).includes(promptCopy.maxNotesToken), text(p).includes(promptCopy.maxNoteCharsToken)]).toEqual([false, false]);
		expect(p.system).toContain(`at most ${limits.maxNotesPerMeeting} notes`);
		expect(p.system).toContain(`at most ${limits.maxNoteChars} characters`);
		expect(text(p)).toContain('{"notes":[');
	});
// STEP 13: Given the same inputs twice, Then the prompt text is identical (no clock or randomness).
	it('STEP 13: the same inputs build the same prompt', () => {
		expect(ALL()).toEqual(ALL());
		expect(share('respond_to', { notes: [NOTE] })).toEqual(share('respond_to', { notes: [NOTE] }));
	});
});
