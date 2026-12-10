// FILE: src/wiring/content/crisis-script.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the owner-reviewed crisis copy.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: CrisisScriptConfig
// STATUS: AUDITED
// NOTE: No agent may rewrite these lines to improve them; changes come from the owner only.

// STEP 1: responderSlug: marcus.
// STEP 2: responderLines: the lines Marcus says when crisis is detected, shown verbatim, never model-written; may contain {name}. No line contains a newline: one support beat stores all its lines joined by '\n' in one entry and the renderer splits on '\n'.
// STEP 3: resourceTitle and resourceLines: 988 Suicide & Crisis Lifeline (call or text 988), Crisis Text Line (text HOME to 741741), SAMHSA National Helpline 1-800-662-4357, 911 for immediate danger. These lines are always visible in the banner on every page.
// STEP 4: choicePromptText: the resume-or-stay question, projected into RoomSnapshot.crisisChoice.promptText.
// STEP 5: resumeLabel ('Go back to the meeting' as draft) and stayLabel ('Stay here with support' as draft): the two button labels CrisisChoice.svelte shows. Never hardcoded in a component.
// STEP 6: stayClosingLines: the scripted gentle close shown when the person chooses Stay (the meeting then ends with no summary and no memory); may contain {name}; no line contains a newline.
// STEP 7: nameToken: '{name}'.
// STEP 8: OWNER REVIEW REQUIRED (BLUEPRINT 7.3 item 6): every line in this file is reviewed and approved by the owner before launch; Gate 3 copies draft wording from the old app and keeps it marked unapproved until the owner signs off.
