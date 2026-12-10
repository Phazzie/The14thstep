// FILE: src/wiring/content/prompt-copy.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the fixed prompt copy that domain prompt builders assemble.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: PromptCopyConfig
// STATUS: AUDITED

// STEP 1: styleGuardrails: style constitution lines (no therapy-speak, no lessons, show do not name, stay in this character's voice).
// STEP 2: editorialChecks: cut-the-last-sentence check and the "could any character say this" check.
// STEP 3: interactionInstructions: one per Interaction (14 keys); NONE states a sentence count in any form and NONE says "include a physical action".
// STEP 4: sectionHeadings: one per PromptSectionKey (character, voice_examples, room_so_far, user_context, topic, memory, instruction, style, candidate, parent_share, heavy_share); rendered only when the section has content.
// STEP 5: scoringRubric: asks for JSON {authenticity, voiceConsistency, therapySpeakDetected} on the scoreMin..scoreMax scale and nothing else.
// STEP 6: summaryInstruction; expansionInstruction; memoryInstruction (forbids quoting the person or their intake, asks for JSON {"notes":[...]}, and contains maxNotesToken and maxNoteCharsToken).
// STEP 7: maxNotesToken '{max_notes}'; maxNoteCharsToken '{max_note_chars}'; roomSpeakerLabel 'Room' (how room lines are labelled in every prompt; never the person's name).
// STEP 8: Carried from the old app's prompt text where it obeys these rules; any old text breaking a rule is dropped, not rephrased silently.
