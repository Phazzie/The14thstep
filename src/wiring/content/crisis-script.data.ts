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
// STEP 2: responderLines: the lines Marcus says when crisis is detected, shown verbatim, never model-written; may contain {name}. No line contains a newline: one support beat stores all its lines joined by '\n' in one entry and the renderer splits on '\n'.
// DRAFT, UNAPPROVED. The old app had Marcus's crisis reply model-written, so it holds no scripted crisis lines except the
// last one below, carried verbatim from the owner's plan (plans/the-14th-step-execplan.md, Phase 8). The first four are
// new drafts in Marcus's voice, built on that plan's beats: stop the meeting, say he has been there too, no panic,
// nothing clinical, and the old prompt's "call/text 988, and call 911 if in immediate danger".
const responderLines: CrisisScriptConfig['responderLines'] = [
	"Hold up. We're stopping the meeting right here.",
	"{name}, I'm glad you said that out loud.",
	"I've been where it feels like there's no way through. I'm still here.",
	"If you might hurt yourself, call or text 988 right now. If you're in danger this minute, call 911.",
	"{name}, you don't gotta say anything else. But we ain't going nowhere. What do you need right now?"
];
// STEP 3: resourceTitle and resourceLines: 988 Suicide & Crisis Lifeline (call or text 988), Crisis Text Line (text HOME to 741741), SAMHSA National Helpline 1-800-662-4357, 911 for immediate danger. These lines are always visible in the banner on every page.
// Title and the 988, 741741 and 911 lines are the old app's CRISIS_RESOURCES verbatim. The SAMHSA line is new (the old
// banner lacked it). The old fourth line "You can stay here with us." is left out: the banner shows on every page,
// including setup, where it does not fit.
const resourceTitle = "If you're in crisis";
const resourceLines: CrisisScriptConfig['resourceLines'] = [
	'Call or text 988 - Suicide & Crisis Lifeline',
	'Text HOME to 741741 - Crisis Text Line',
	'Call 1-800-662-4357 - SAMHSA National Helpline',
	'If you are in immediate danger, call 911.'
];
// STEP 4: choicePromptText: the resume-or-stay question, projected into RoomSnapshot.crisisChoice.promptText.
// DRAFT. "Take your time. We're here." is the old composer's crisis-mode placeholder; the rest is new.
const choicePromptText = "Take your time. We're here. When you're ready, you can go back to the meeting or stay here with support.";
// STEP 5: resumeLabel ('Go back to the meeting' as draft) and stayLabel ('Stay here with support' as draft): the two button labels CrisisChoice.svelte shows. Never hardcoded in a component.
const resumeLabel = 'Go back to the meeting';
const stayLabel = 'Stay here with support';
// STEP 6: stayClosingLines: the scripted gentle close shown when the person chooses Stay (the meeting then ends with no summary and no memory); may contain {name}; no line contains a newline.
// DRAFT, UNAPPROVED. The old app had no Stay close; all three lines are new.
const stayClosingLines: CrisisScriptConfig['stayClosingLines'] = [
	"Okay, {name}. We'll stop here for tonight.",
	"The numbers stay on your screen. Call or text 988 any time, and if you're in danger, call 911.",
	"You don't have to carry this by yourself tonight. Come back whenever you want."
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
// STATUS OF THE COPY: unapproved draft. No line promises confidentiality or says what a helpline responder will do.
