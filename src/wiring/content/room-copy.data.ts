// FILE: src/wiring/content/room-copy.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold every scripted line the room says that is not a character share.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: Omit<RoomCopyConfig, 'topicOptions'> (topicOptions comes from topics.data.ts)
// STATUS: TRANSLATED

import type { RoomCopyConfig } from '../../contracts/config';

// STEP 1: roomLines: one non-empty string per RoomLineKey, carried from the old meeting page copy:
//   - empty_chair
//   - moment_of_silence
//   - reading_setup
//   - introductions_header
//   - greet_character (contains {name})
//   - room_settles
//   - greet_user (contains {name})
//   - newcomer_nod
//   - keep_coming_back
// Every line is carried verbatim from the old app/src/routes/meeting/[id]/+page.svelte (pushSystem / pushAction / pushRitual calls).
const roomLines: RoomCopyConfig['roomLines'] = {
	empty_chair: "This chair stays empty for everyone who couldn't make it tonight.",
	moment_of_silence: '— moment of silence —',
	reading_setup: 'Chrystal pulls out a folded paper.',
	introductions_header: '— introductions —',
	greet_character: 'Hi {name}!',
	room_settles: 'The room settles. Everyone is waiting.',
	greet_user: 'Hi {name}.',
	newcomer_nod: 'A couple people nod like they knew this might be your first time.',
	keep_coming_back: '— Keep coming back —'
};
// STEP 2: gatePrompts: one per GatePromptKey:
//   - introduce
//   - what_comes_up
//   - how_does_this_land
//   - anything_before_close
// The three share prompts are carried verbatim from the old page; 'Introduce yourself.' is the old button label as a prompt.
const gatePrompts: RoomCopyConfig['gatePrompts'] = {
	introduce: 'Introduce yourself.',
	what_comes_up: 'What comes up for you?',
	how_does_this_land: 'How does this land?',
	anything_before_close: 'Anything else before we close?'
};
// STEP 3: introductionTemplate: the person's introduction, containing {name} and optionally {clean_time}.
// Carried from the old introText(): "I'm <name>. I'm an addict. <clean time>."
const introductionTemplate = "I'm {name}. I'm an addict.{clean_time}";
// STEP 4: cleanTimePhrases: a Record keyed by every CleanTimeChoice (first_meeting, under_week, not_clean_now, under_month, under_year, one_to_five_years, over_five_years, prefer_not_to_say), so a missing phrase fails to compile; prefer_not_to_say maps to ''.
// The old intro spoke the clean-time answer itself plus a period; the first three are the old newcomer answers verbatim,
// the other four are new spoken forms of the new fixed choices (authored, owner to review).
const cleanTimePhrases: RoomCopyConfig['cleanTimePhrases'] = {
	first_meeting: 'This is my first meeting.',
	under_week: 'Less than a week.',
	not_clean_now: "I'm not clean right now.",
	under_month: 'Less than a month.',
	under_year: 'Less than a year.',
	one_to_five_years: 'A few years now.',
	over_five_years: 'More than five years.',
	prefer_not_to_say: ''
};
// STEP 5: introductionPartSeparator: ' ' (joins the name part and the clean-time part of the introduction).
const introductionPartSeparator = ' ';
// STEP 6: closeSummaryFallback: scripted closing reflection used when generation fails; never ''.
// Trimmed from the old "listened only" reflection; its "held space" and "That matters" lines were dropped (therapy-speak, lesson ending).
const closeSummaryFallback =
	"You were here tonight, start to finish. If there's something you wanted to say but couldn't, it'll still be there next time. Keep coming back.";
// STEP 7: nameToken '{name}' and cleanTimeToken '{clean_time}'; no other brace token appears in this file.
export const roomCopy: Omit<RoomCopyConfig, 'topicOptions'> = {
	roomLines,
	gatePrompts,
	introductionTemplate,
	cleanTimePhrases,
	introductionPartSeparator,
	closeSummaryFallback,
	nameToken: '{name}',
	cleanTimeToken: '{clean_time}',
	// (Added 2026-12-11, AUDIT Z1) Used in place of a typed name that classifies heavy or crisis. Owner to confirm the word.
	withheldName: 'Friend'
};
// STEP 8: No therapy-speak, no lesson endings: content-validator.ts checks these lines against the same style rules as generated shares.
// Checked against style-rules.data.ts by the Gate 3 smoke run; content-validator repeats the check at boot.
