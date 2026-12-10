// FILE: src/domain/transcript-context.ts
// LAYER: 1 - Domain
// PURPOSE: Turn transcript entries into the labelled context lines a prompt may see.
// ALLOWED IMPORTS: ../contracts/transcript.ts, ../contracts/character.ts (Roster, CharacterProfile), ../contracts/config.ts (CharacterCatalog)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: entries: readonly TranscriptEntry[] (sequence order); roster: Roster; catalog: CharacterCatalog; userDisplayName: string; window: { maxEntries: number | null; includeUserLines: boolean }; roomLabel: string (PromptCopyConfig.roomSpeakerLabel, passed by the caller)
// OUTPUTS: readonly string[] (one line per kept entry, oldest first; [] when nothing is kept)
// STATUS: AUDITED
// NOTE: Callers choose the window. Character share and expansion: { maxEntries: limits.contextEntryCount, includeUserLines: true }. Close summary: { maxEntries: null, includeUserLines: true } (whole meeting). Memory extraction: { maxEntries: null, includeUserLines: false }.

// SIGNATURE: formatContext(entries: readonly TranscriptEntry[], roster: Roster, catalog: CharacterCatalog, userDisplayName: string, window: { maxEntries: number | null; includeUserLines: boolean }, roomLabel: string): readonly string[]

// STEP 1: Drop every entry with crisisFlagged true. That removes crisis-classified user shares and every crisis_script entry, so crisis text never reaches any prompt and no model improvises around a disclosure.
// STEP 2: Drop every closing_summary entry: model text written about the person is never fed back to a model.
// STEP 3: When window.includeUserLines is false, drop every entry whose speaker.kind is 'user' (the person's shares and their introduction), so the memory prompt cannot quote them.
// STEP 4: When window.maxEntries is a number: 0 -> return []; otherwise keep only the last maxEntries remaining entries, in sequence order. null -> keep every remaining entry.
// STEP 5: Label each line by speaker.kind: 'character' -> that character's name (core from catalog by slug, visitor from roster.visitorProfiles); 'user' -> userDisplayName; 'room' -> roomLabel (never the user's name, so the model never thinks the room spoke for the person).
// STEP 6: Format as `${label}: ${text}`. Expansions are labelled with their speaker like any share. Text is placed as plain text; no token replacement runs on it afterwards.
// STEP 7: Never include quality scores, archetype labels, ids, or intake mindText.
// STEP 8: Return the lines; prompt builders hand them to prompt-sections.ts under the 'room_so_far' key, which omits the section when the list is empty.
