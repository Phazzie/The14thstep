// FILE: src/wiring/content/intake-options.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the setup form's option labels.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: IntakeOptionsConfig
// STATUS: AUDITED

// STEP 1: cleanTimeOptions: every CleanTimeChoice exactly once with its form label, in display order (first_meeting first, prefer_not_to_say last).
// STEP 2: moodOptions: every MoodChoice exactly once (anxious, hopeful, angry, numb, grateful, burned_out, restless, ashamed) with its label.
// STEP 3: Labels are plain words; no clinical terms.
