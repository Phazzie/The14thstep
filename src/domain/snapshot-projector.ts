// FILE: src/domain/snapshot-projector.ts
// LAYER: 1 - Domain
// PURPOSE: Project a stored meeting into the only view the browser may see.
// ALLOWED IMPORTS: ../contracts/snapshot.ts, ../contracts/meeting.ts, ../contracts/transcript.ts, ../contracts/character.ts, ../contracts/beat.ts, ../contracts/config.ts (CharacterCatalog, RoomCopyConfig, CrisisScriptConfig), ./crisis-copy-renderer.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: record: MeetingRecord; entries: readonly TranscriptEntry[]; catalog: CharacterCatalog; roomCopy: RoomCopyConfig (gatePrompts, topicOptions); script: CrisisScriptConfig
// OUTPUTS: projectSnapshot -> RoomSnapshot; projectEntries -> readonly EntryView[] (for entries_committed and entry_updated); projectBeatChange -> the 'beat_changed' RoomEvent fields; projectCrisisPanel -> CrisisPanelView; composerFor -> ComposerMode
// STATUS: TRANSLATED
// NOTE: Planned ~130 executable lines; if composer/entry mapping grows, split entry-view-projector.ts out.

// SIGNATURE: projectSnapshot(record: MeetingRecord, entries: readonly TranscriptEntry[], catalog: CharacterCatalog, roomCopy: RoomCopyConfig, script: CrisisScriptConfig): RoomSnapshot; projectEntries(record: MeetingRecord, entries: readonly TranscriptEntry[], catalog: CharacterCatalog): readonly EntryView[]; projectBeatChange(record: MeetingRecord, roomCopy: RoomCopyConfig, script: CrisisScriptConfig): { beat; composer; gatePromptText; topicOptions; crisisChoice }; projectCrisisPanel(record: MeetingRecord, script: CrisisScriptConfig): CrisisPanelView; composerFor(state: MeetingState): ComposerMode

import type { ComposerMode, CrisisChoiceView, CrisisPanelView, EntryView, RoomSnapshot, SeatView } from '../contracts/snapshot';
import type { MeetingRecord, MeetingState } from '../contracts/meeting';
import type { TranscriptEntry } from '../contracts/transcript';
import type { CharacterProfile, CharacterSlug, Roster } from '../contracts/character';
import type { Beat } from '../contracts/beat';
import type { CharacterCatalog, CrisisScriptConfig, RoomCopyConfig } from '../contracts/config';
import { renderChoice, renderPanel } from './crisis-copy-renderer';

// STEP 1: seats: for each roster seat in seatOrder, look up the profile (core from catalog by slug, visitor from roster.visitorProfiles) and copy ONLY slug, name, role, colorToken, avatarInitials, cleanTimeLabel. Never wound, lie, voice examples, or archetypeLabel.
function projectSeats(roster: Roster, catalog: CharacterCatalog): readonly SeatView[] {
	const views: SeatView[] = [];
	for (const seat of [...roster.seats].sort((x, y) => x.seatOrder - y.seatOrder)) {
		const profile = findProfile(seat.slug, roster, catalog);
		if (profile === undefined) continue;
		const { slug, name, colorToken, avatarInitials, cleanTimeLabel } = profile;
		views.push({ slug, name, role: seat.role, colorToken, avatarInitials, cleanTimeLabel });
	}
	return views;
}

function findProfile(slug: CharacterSlug, roster: Roster, catalog: CharacterCatalog): CharacterProfile | undefined {
	return catalog.core.find((core) => core.slug === slug) ?? roster.visitorProfiles.find((visitor) => visitor.slug === slug);
}
// STEP 2: entries: map each TranscriptEntry to EntryView by speaker.kind: 'character' -> that character's name (crisis_script entries are spoken by the responder character, so they get its name); 'user' -> intake.displayName; 'room' -> '' (room lines and the closing_summary). kind, text and parentEntryId pass through; quality scores and crisisFlagged never leave the server.
export function projectEntries(record: MeetingRecord, entries: readonly TranscriptEntry[], catalog: CharacterCatalog): readonly EntryView[] {
	const state = record.state;
	return entries.map((entry) => {
		const speaker = entry.speaker;
		const speakerSlug = speaker.kind === 'character' ? speaker.slug : null;
		const speakerLabel =
			speaker.kind === 'character'
				? findProfile(speaker.slug, record.roster, catalog)?.name ?? speaker.slug
				: speaker.kind === 'user'
					? record.intake.displayName
					: String(); // '' for room lines and the closing summary (contracts/snapshot.ts), without a string literal.
// STEP 3: canExpand = kind 'character_share' AND the entry id is NOT in state.expansionAttemptedEntryIds AND !crisis.active AND status !== 'finished'. A rejected expansion is in that list too, so the button disappears either way; commit-then-broadcast re-projects the parent through projectEntries and sends it as entry_updated.
		const canExpand =
			entry.kind === 'character_share' &&
			!state.expansionAttemptedEntryIds.includes(entry.id) &&
			!state.crisis.active &&
			state.status !== 'finished';
		return { id: entry.id, sequence: entry.sequence, kind: entry.kind, speakerLabel, speakerSlug, text: entry.text, parentEntryId: entry.parentEntryId, canExpand };
	});
}
// STEP 4: composer (composerFor): status 'finished' -> 'reflection'; crisis.active and activeBeat crisis_choice -> 'crisis_choice'; crisis.active otherwise -> 'waiting'; user_gate introduction -> 'introduce'; user_gate share with autoPass false -> 'share'; topic_choice -> 'topic'; everything else -> 'waiting'.
export function composerFor(state: MeetingState): ComposerMode {
	const beat = state.activeBeat;
	if (state.status === 'finished') return 'reflection';
	if (state.crisis.active) return beat !== null && beat.kind === 'crisis_choice' ? 'crisis_choice' : 'waiting';
	if (beat === null) return 'waiting';
	if (beat.kind === 'user_gate') {
		if (beat.gate === 'introduction') return 'introduce';
		return beat.autoPass ? 'waiting' : 'share';
	}
	return beat.kind === 'topic_choice' ? 'topic' : 'waiting';
}
// STEP 5: gatePromptText = roomCopy.gatePrompts[activeBeat.promptKey] when composer is introduce/share, else ''. topicOptions = roomCopy.topicOptions only when composer is 'topic', else [].
function gatePromptText(state: MeetingState, composer: ComposerMode, roomCopy: RoomCopyConfig): string {
	const beat = state.activeBeat;
	if ((composer === 'introduce' || composer === 'share') && beat !== null && beat.kind === 'user_gate') return roomCopy.gatePrompts[beat.promptKey];
	return String(); // '' when no gate is open, without a string literal.
}
// STEP 6: crisisChoice = crisis-copy-renderer.renderChoice(script) when composer is 'crisis_choice', else null. The crisis question and both button labels reach the browser only this way.
function crisisChoiceFor(composer: ComposerMode, script: CrisisScriptConfig): CrisisChoiceView | null {
	return composer === 'crisis_choice' ? renderChoice(script) : null;
}
// STEP 7: speakingSlug from activeBeat: character_share or character_action slug; crisis_support -> script.responderSlug; otherwise null. Never from any timer.
function speakingSlug(beat: Beat | null, script: CrisisScriptConfig): CharacterSlug | null {
	if (beat === null) return null;
	if (beat.kind === 'character_share' || beat.kind === 'character_action') return beat.slug;
	return beat.kind === 'crisis_support' ? script.responderSlug : null;
}
// STEP 8: crisisPanel = crisis-copy-renderer.renderPanel(state.crisis, script); always present, numbers always included.
export function projectCrisisPanel(record: MeetingRecord, script: CrisisScriptConfig): CrisisPanelView {
	return renderPanel(record.state.crisis, script);
}
// STEP 9: summaryText = the text of the closing_summary entry with id state.summaryEntryId when closeReason is 'plan_completed'; null otherwise (a Stay close has no summary; its scripted closing lines are already a room_line entry in the transcript).
function summaryText(state: MeetingState, entries: readonly TranscriptEntry[]): string | null {
	if (state.closeReason !== 'plan_completed' || state.summaryEntryId === null) return null;
	const summary = entries.find((entry) => entry.id === state.summaryEntryId && entry.kind === 'closing_summary');
	return summary === undefined ? null : summary.text;
}
// STEP 10: projectBeatChange returns exactly the fields of the 'beat_changed' RoomEvent except type and version (beat = state.activeBeat, composer, gatePromptText, topicOptions, crisisChoice), built by the same rules as STEPs 4 to 6, so a live event and a reload agree.
export function projectBeatChange(
	record: MeetingRecord,
	roomCopy: RoomCopyConfig,
	script: CrisisScriptConfig
): { beat: Beat | null; composer: ComposerMode; gatePromptText: string; topicOptions: readonly string[]; crisisChoice: CrisisChoiceView | null } {
	const state = record.state;
	const composer = composerFor(state);
	return {
		beat: state.activeBeat,
		composer,
		gatePromptText: gatePromptText(state, composer, roomCopy),
		topicOptions: composer === 'topic' ? [...roomCopy.topicOptions] : [],
		crisisChoice: crisisChoiceFor(composer, script)
	};
}
// STEP 11: From intake, ONLY displayName and listeningOnly leave the server. mindText, cleanTime, mood and intakeSafetyLevel are never projected. Rejected generations do not exist in the transcript, so they can never be projected.
// From intake only displayName and listeningOnly are read below.
// STEP 12: version = state.version. Return the snapshot. Pure; the same record and entries always give the same snapshot.
export function projectSnapshot(
	record: MeetingRecord,
	entries: readonly TranscriptEntry[],
	catalog: CharacterCatalog,
	roomCopy: RoomCopyConfig,
	script: CrisisScriptConfig
): RoomSnapshot {
	const state = record.state;
	const change = projectBeatChange(record, roomCopy, script);
	return {
		schemaVersion: 1,
		meetingId: record.id,
		version: state.version,
		userDisplayName: record.intake.displayName,
		listeningOnly: record.intake.listeningOnly,
		seats: projectSeats(record.roster, catalog),
		entries: projectEntries(record, entries, catalog),
		activeBeat: change.beat,
		speakingSlug: speakingSlug(state.activeBeat, script),
		composer: change.composer,
		gatePromptText: change.gatePromptText,
		topicOptions: change.topicOptions,
		crisisPanel: projectCrisisPanel(record, script),
		crisisChoice: change.crisisChoice,
		summaryText: summaryText(state, entries)
	};
}
