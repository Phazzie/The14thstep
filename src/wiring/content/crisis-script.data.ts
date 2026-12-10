// FILE: src/wiring/content/crisis-script.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the owner-reviewed crisis copy.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: CrisisScriptConfig
// STATUS: TRANSLATED
// NOTE: No agent may rewrite these lines to improve them; changes come from the owner only.

import type { CrisisScriptConfig } from '../../contracts/config';

// STEP 1: responderSlug: marcus.
const responderSlug: CrisisScriptConfig['responderSlug'] = 'marcus';
// STEP 2: responderLines: the lines Marcus says when crisis is detected, shown verbatim, never model-written; may contain {name}. No line contains a newline: one support beat stores all its lines joined by '\n' in one entry and the renderer splits on '\n'. The lines promise nothing the room cannot do: no "we ain't going nowhere" (Stay ends the meeting), no question (the person only has two buttons), no claim that anyone in the room is with them, and one plain line that nobody in this room can call for help for them and the people at these numbers can. Marcus speaks in his measured voice from characters.data.ts, not dialect. (Changed 2026-12-10, AUDIT Gate 4 C4, C5, C6, C10) The emergency lines come first: 911 for someone who took too much or is in danger, then Narcan, then 988 and 741741. (Changed 2026-12-10, AUDIT Gate 4 D)
// DRAFT, UNAPPROVED, rewritten for the content review. Built on the owner's plan's beats (plans/the-14th-step-execplan.md,
// Phase 8): stop the meeting, no panic, nothing clinical, the old prompt's "call/text 988, and call 911 if in immediate
// danger". The old last line was the plan's own line, verbatim ("{name}, you don't gotta say anything else. But we ain't
// going nowhere. What do you need right now?"); it is rewritten here because Stay ends the meeting and the person cannot
// answer a question, so the owner must approve the new wording. Also dropped: "I've been where it feels like there's no
// way through. I'm still here." (an AI character claiming presence at an emergency). Since an overdose now
// and danger from another person also reach this script, the 911 line names taking too much, theirs or someone's with them.
// Round 3 (2026-12-10, AUDIT Gate 4 D): 911 comes first, right after the stop, with a Narcan line, because the script now also
// fires for an overdose happening now and for danger from another person. Still DRAFT, UNAPPROVED.
const responderLines: CrisisScriptConfig['responderLines'] = [
	"Now hold on. We're stopping the meeting right here.",
	"If someone took too much or you're in danger, call 911 now.",
	'If you have Narcan, give it now and call 911.',
	"{name}, I'm glad you said that out loud.",
	'See, nobody in this room can call for help for you. The people at these numbers can.',
	'If you might hurt yourself, call or text 988 right now, or text HOME to 741741.',
	"You don't have to say anything else here, {name}. Reach one of them first."
];
// STEP 3: resourceTitle and resourceLines: 988 Suicide & Crisis Lifeline (call or text 988), Crisis Text Line (text HOME to 741741), SAMHSA National Helpline 1-800-662-4357, 911 for immediate danger. These lines are always visible in the banner on every page. 911 and Narcan come first, then 988 (with its Spanish option, said once), 741741, the National Domestic Violence Hotline (1-800-799-7233, text START to 88788) and SAMHSA. (Changed 2026-12-10, AUDIT Gate 4 D)
// Title and the 988 and 741741 lines are the old app's CRISIS_RESOURCES (the 911 line was reworded in round 3). The SAMHSA line is new (the old
// banner lacked it). The old fourth line "You can stay here with us." is left out: the banner shows on every page,
// including setup, where it does not fit.
const resourceTitle = "If you're in crisis";
// Round 3 (2026-12-10, AUDIT Gate 4 D): the 911 and Narcan lines move to the top, the National Domestic Violence Hotline is added,
// and the one mention that 988 answers in Spanish sits on the 988 line. DRAFT, UNAPPROVED.
const resourceLines: CrisisScriptConfig['resourceLines'] = [
	"If someone took too much or you're in danger, call 911 now.",
	'If you have Narcan, give it now and call 911.',
	'Call or text 988 - Suicide & Crisis Lifeline (in Spanish: call 988, press 2)',
	'Text HOME to 741741 - Crisis Text Line',
	'Call 1-800-799-7233 or text START to 88788 - National Domestic Violence Hotline',
	'Call 1-800-662-4357 - SAMHSA National Helpline'
];
// STEP 4: choicePromptText: the resume-or-stay question, projected into RoomSnapshot.crisisChoice.promptText. It is a statement, not a question, and it says plainly that the second choice ends the meeting. (Changed 2026-12-10, AUDIT Gate 4 C4, C5) It never says "take your time" before the emergency line; 911 comes first. (Changed 2026-12-10, AUDIT Gate 4 D)
// DRAFT. "Take your time." is from the old composer's crisis-mode placeholder; "We're here." is dropped (the room is not).
// Round 3: no "take your time" ahead of the emergency line; 911 is named first. DRAFT.
const choicePromptText = "If you're in danger, call 911 first. When you're ready, you can go back to the meeting or end it for tonight. The numbers stay on your screen either way.";
// STEP 5: resumeLabel ('Go back to the meeting' as draft) and stayLabel ('Stay here with support' as draft): the two button labels CrisisChoice.svelte shows. Never hardcoded in a component. The stay label now says what the button does, because Stay ends the meeting (BLUEPRINT 0.4, 7.3 item 7): 'End the meeting for tonight'. (Changed 2026-12-10, AUDIT Gate 4 C4)
const resumeLabel = 'Go back to the meeting';
const stayLabel = 'End the meeting for tonight';
// STEP 6: stayClosingLines: the scripted gentle close shown when the person chooses Stay (the meeting then ends with no summary and no memory); may contain {name}; no line contains a newline. The close hands off to the numbers instead of implying the room stays with them. (Changed 2026-12-10, AUDIT Gate 4 C4, C6) 911 comes first in the numbers line and the last line says "now", not "tonight". (Changed 2026-12-10, AUDIT Gate 4 D)
// DRAFT, UNAPPROVED. The old app had no Stay close; all three lines are new.
const stayClosingLines: CrisisScriptConfig['stayClosingLines'] = [
	"Okay, {name}. We'll stop here for tonight.",
	"The numbers stay on your screen. If you're in danger, call 911. Call or text 988 any time, or text HOME to 741741.",
	'Reach one of those numbers now, {name}. Come back whenever you want.'
];
// STEP 7: nameToken: '{name}'.
export const crisisScript: CrisisScriptConfig = {
	responderSlug,
	responderLines,
	resourceTitle,
	resourceLines,
	choicePromptText,
	resumeLabel,
	stayLabel,
	stayClosingLines,
	nameToken: '{name}'
};
// STEP 8: OWNER REVIEW REQUIRED (BLUEPRINT 7.3 item 6): every line in this file is reviewed and approved by the owner before launch; Gate 3 copies draft wording from the old app and keeps it marked unapproved until the owner signs off.
// STATUS OF THE COPY: unapproved draft (lines rewritten 2026-12-10 for the Gate 4 content review, owner to approve). No line
// promises confidentiality or says what a helpline responder will do.
