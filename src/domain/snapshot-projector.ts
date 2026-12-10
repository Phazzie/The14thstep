// FILE: src/domain/snapshot-projector.ts
// LAYER: 1 - Domain
// PURPOSE: Project a stored meeting into the only view the browser may see.
// ALLOWED IMPORTS: ../contracts/snapshot.ts, ../contracts/meeting.ts, ../contracts/transcript.ts, ../contracts/character.ts, ../contracts/beat.ts, ../contracts/config.ts (CharacterCatalog, RoomCopyConfig, CrisisScriptConfig), ./crisis-copy-renderer.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: record: MeetingRecord; entries: readonly TranscriptEntry[]; catalog: CharacterCatalog; roomCopy: RoomCopyConfig (gatePrompts, topicOptions); script: CrisisScriptConfig
// OUTPUTS: projectSnapshot -> RoomSnapshot; projectEntries -> readonly EntryView[] (for entries_committed and entry_updated); projectBeatChange -> the 'beat_changed' RoomEvent fields; projectCrisisPanel -> CrisisPanelView; composerFor -> ComposerMode
// STATUS: AUDITED
// NOTE: Planned ~130 executable lines; if composer/entry mapping grows, split entry-view-projector.ts out.

// SIGNATURE: projectSnapshot(record: MeetingRecord, entries: readonly TranscriptEntry[], catalog: CharacterCatalog, roomCopy: RoomCopyConfig, script: CrisisScriptConfig): RoomSnapshot; projectEntries(record: MeetingRecord, entries: readonly TranscriptEntry[], catalog: CharacterCatalog): readonly EntryView[]; projectBeatChange(record: MeetingRecord, roomCopy: RoomCopyConfig, script: CrisisScriptConfig): { beat; composer; gatePromptText; topicOptions; crisisChoice }; projectCrisisPanel(record: MeetingRecord, script: CrisisScriptConfig): CrisisPanelView; composerFor(state: MeetingState): ComposerMode

// STEP 1: seats: for each roster seat in seatOrder, look up the profile (core from catalog by slug, visitor from roster.visitorProfiles) and copy ONLY slug, name, role, colorToken, avatarInitials, cleanTimeLabel. Never wound, lie, voice examples, or archetypeLabel.
// STEP 2: entries: map each TranscriptEntry to EntryView by speaker.kind: 'character' -> that character's name (crisis_script entries are spoken by the responder character, so they get its name); 'user' -> intake.displayName; 'room' -> '' (room lines and the closing_summary). kind, text and parentEntryId pass through; quality scores and crisisFlagged never leave the server.
// STEP 3: canExpand = kind 'character_share' AND the entry id is NOT in state.expansionAttemptedEntryIds AND !crisis.active AND status !== 'finished'. A rejected expansion is in that list too, so the button disappears either way; commit-then-broadcast re-projects the parent through projectEntries and sends it as entry_updated.
// STEP 4: composer (composerFor): status 'finished' -> 'reflection'; crisis.active and activeBeat crisis_choice -> 'crisis_choice'; crisis.active otherwise -> 'waiting'; user_gate introduction -> 'introduce'; user_gate share with autoPass false -> 'share'; topic_choice -> 'topic'; everything else -> 'waiting'.
// STEP 5: gatePromptText = roomCopy.gatePrompts[activeBeat.promptKey] when composer is introduce/share, else ''. topicOptions = roomCopy.topicOptions only when composer is 'topic', else [].
// STEP 6: crisisChoice = crisis-copy-renderer.renderChoice(script) when composer is 'crisis_choice', else null. The crisis question and both button labels reach the browser only this way.
// STEP 7: speakingSlug from activeBeat: character_share or character_action slug; crisis_support -> script.responderSlug; otherwise null. Never from any timer.
// STEP 8: crisisPanel = crisis-copy-renderer.renderPanel(state.crisis, script); always present, numbers always included.
// STEP 9: summaryText = the text of the closing_summary entry with id state.summaryEntryId when closeReason is 'plan_completed'; null otherwise (a Stay close has no summary; its scripted closing lines are already a room_line entry in the transcript).
// STEP 10: projectBeatChange returns exactly the fields of the 'beat_changed' RoomEvent except type and version (beat = state.activeBeat, composer, gatePromptText, topicOptions, crisisChoice), built by the same rules as STEPs 4 to 6, so a live event and a reload agree.
// STEP 11: From intake, ONLY displayName and listeningOnly leave the server. mindText, cleanTime, mood and intakeSafetyLevel are never projected. Rejected generations do not exist in the transcript, so they can never be projected.
// STEP 12: version = state.version. Return the snapshot. Pure; the same record and entries always give the same snapshot.
