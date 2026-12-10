// FILE: src/domain/memory-note-filter.ts
// LAYER: 1 - Domain
// PURPOSE: Drop drafted memory notes that quote the person or leak their intake text.
// ALLOWED IMPORTS: ../contracts/memory.ts (DraftNote), ../contracts/intake.ts (UserIntake), ../contracts/character.ts (CharacterSlug), ../contracts/config.ts (LimitsConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: drafts: readonly DraftNote[] (untrusted model output); userTexts: readonly string[] (every user_share text from this meeting, crisis-flagged ones included); intake: UserIntake; seatedSlugs: readonly CharacterSlug[] (every roster seat); limits: LimitsConfig (maxNoteChars, verbatimRunWords, maxNotesPerMeeting)
// OUTPUTS: readonly DraftNote[] (accepted notes, in draft order, at most limits.maxNotesPerMeeting)
// STATUS: TRANSLATED
// NOTE: Word-run matching over all user texts is O(words); expected ~70 executable lines.

// SIGNATURE: filterNotes(drafts: readonly DraftNote[], userTexts: readonly string[], intake: UserIntake, seatedSlugs: readonly CharacterSlug[], limits: LimitsConfig): readonly DraftNote[]

import type { DraftNote } from '../contracts/memory';
import type { UserIntake } from '../contracts/intake';
import type { CharacterSlug } from '../contracts/character';
import type { LimitsConfig } from '../contracts/config';

export function filterNotes(
	drafts: readonly DraftNote[],
	userTexts: readonly string[],
	intake: UserIntake,
	seatedSlugs: readonly CharacterSlug[],
	limits: LimitsConfig
): readonly DraftNote[] {
	const userWordLists = userTexts.map(words);
	const mindWords = words(intake.mindText);
	const lowerName = intake.displayName.toLowerCase();
	const nameWords = nameParts(words(intake.displayName));
	const accepted: DraftNote[] = [];
	for (const draft of drafts) {

// STEP 1: For each draft: trim text; reject if '' or longer than limits.maxNoteChars (reject, never truncate).
		const text = typeof draft.text === 'string' ? draft.text.trim() : String();
		if (text.length === 0 || text.length > limits.maxNoteChars) continue;
// STEP 2: Reject when kind is not 'theme' or 'callback', or aboutSlug is non-null and not in seatedSlugs.
		if (draft.kind !== 'theme' && draft.kind !== 'callback') continue;
		if (draft.aboutSlug !== null && !seatedSlugs.includes(draft.aboutSlug)) continue;
// STEP 3: Tokenize the note and every user text into lowercase word lists (letters, digits, apostrophes). Reject the note if it shares any run of limits.verbatimRunWords consecutive words with any user text. Crisis-flagged shares are checked too: they never reach the prompt, but the filter still guards against them.
		const noteWords = words(text);
		if (userWordLists.some((userWords) => sharesRun(noteWords, userWords, limits.verbatimRunWords))) continue;
// STEP 4: Reject if intake.mindText is non-empty and the note shares a verbatimRunWords run with it. Reject if the note contains intake.displayName, compared case-insensitively (the room remembers themes, not identities). (Changed 2026-12-10, AUDIT Gate 3 T4) The name is matched as whole words: the name's words, split also at apostrophes, must appear as a consecutive run of the note's words split the same way (so 'Al' rejects "Al's" but not 'always'). A name with no letters or digits falls back to the plain case-insensitive substring check.
		// A mind text shorter than verbatimRunWords is checked whole (contracts/memory.ts: a note never contains it).
		if (mindWords.length > 0 && sharesRun(noteWords, mindWords, Math.min(limits.verbatimRunWords, mindWords.length))) continue;
		if (nameWords.length > 0 ? sharesRun(nameParts(noteWords), nameWords, nameWords.length) : lowerName.length > 0 && text.toLowerCase().includes(lowerName)) continue;
// STEP 5: Reject exact or case-insensitive duplicates of an earlier accepted note.
		const lowerText = text.toLowerCase();
		if (accepted.some((note) => note.text.toLowerCase() === lowerText)) continue;
		accepted.push({ kind: draft.kind, aboutSlug: draft.aboutSlug, text });
	}
// STEP 6: Keep the first limits.maxNotesPerMeeting accepted notes. Rejections are counted for telemetry by the caller; the rejected text itself is never logged or stored.
	return accepted.slice(0, Math.max(0, limits.maxNotesPerMeeting));
}

/** Lowercase word list: letters, digits and apostrophes (curly apostrophes folded to straight). */
function words(text: string): readonly string[] {
	return text.toLowerCase().replace(/[‘’‛′`´]/gu, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** Word list split again at apostrophes, so a possessive ("al's") still yields the bare name word. */
function nameParts(list: readonly string[]): readonly string[] {
	return list.flatMap((word) => word.split(/'/u)).filter((part) => part.length > 0);
}

/** True when note and source share `run` consecutive words. A run below 1 never matches. */
function sharesRun(note: readonly string[], source: readonly string[], run: number): boolean {
	if (run < 1 || note.length < run || source.length < run) return false;
	for (let i = 0; i + run <= note.length; i += 1) {
		for (let j = 0; j + run <= source.length; j += 1) {
			let k = 0;
			while (k < run && note[i + k] === source[j + k]) k += 1;
			if (k === run) return true;
		}
	}
	return false;
}
// STEP 7: limits.maxNotesPerViewer = 0 means memory is off; the caller (save-meeting-memory.ts) skips extraction entirely, so this filter is never reached.
// The caller skips extraction entirely when limits.maxNotesPerViewer is 0.
