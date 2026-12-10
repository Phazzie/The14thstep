// FILE: src/domain/memory-note-filter.ts
// LAYER: 1 - Domain
// PURPOSE: Drop drafted memory notes that quote the person or leak their intake text.
// ALLOWED IMPORTS: ../contracts/memory.ts (DraftNote), ../contracts/intake.ts (UserIntake), ../contracts/character.ts (CharacterSlug), ../contracts/config.ts (LimitsConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: drafts: readonly DraftNote[] (untrusted model output); userTexts: readonly string[] (every user_share text from this meeting, crisis-flagged ones included); intake: UserIntake; seatedSlugs: readonly CharacterSlug[] (every roster seat); limits: LimitsConfig (maxNoteChars, verbatimRunWords, maxNotesPerMeeting)
// OUTPUTS: readonly DraftNote[] (accepted notes, in draft order, at most limits.maxNotesPerMeeting)
// STATUS: AUDITED
// NOTE: Word-run matching over all user texts is O(words); expected ~70 executable lines.

// SIGNATURE: filterNotes(drafts: readonly DraftNote[], userTexts: readonly string[], intake: UserIntake, seatedSlugs: readonly CharacterSlug[], limits: LimitsConfig): readonly DraftNote[]

// STEP 1: For each draft: trim text; reject if '' or longer than limits.maxNoteChars (reject, never truncate).
// STEP 2: Reject when kind is not 'theme' or 'callback', or aboutSlug is non-null and not in seatedSlugs.
// STEP 3: Tokenize the note and every user text into lowercase word lists (letters, digits, apostrophes). Reject the note if it shares any run of limits.verbatimRunWords consecutive words with any user text. Crisis-flagged shares are checked too: they never reach the prompt, but the filter still guards against them.
// STEP 4: Reject if intake.mindText is non-empty and the note shares a verbatimRunWords run with it. Reject if the note contains intake.displayName, compared case-insensitively (the room remembers themes, not identities).
// STEP 5: Reject exact or case-insensitive duplicates of an earlier accepted note.
// STEP 6: Keep the first limits.maxNotesPerMeeting accepted notes. Rejections are counted for telemetry by the caller; the rejected text itself is never logged or stored.
// STEP 7: limits.maxNotesPerViewer = 0 means memory is off; the caller (save-meeting-memory.ts) skips extraction entirely, so this filter is never reached.
