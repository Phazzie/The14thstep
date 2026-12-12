// FILE: src/wiring/content/intake-options.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the setup form's option labels.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: IntakeOptionsConfig
// STATUS: TRANSLATED

import type { IntakeOptionsConfig } from '../../contracts/config';

// STEP 1: cleanTimeOptions: every CleanTimeChoice exactly once with its form label, in display order (first_meeting first, prefer_not_to_say last).
// The three newcomer labels are the old app's NEWCOMER_CLEAN_TIME strings verbatim. The old form took clean time as
// free text, so the other five labels are new (authored, owner to review).
const cleanTimeOptions: IntakeOptionsConfig['cleanTimeOptions'] = [
	{ value: 'first_meeting', label: 'This is my first meeting' },
	{ value: 'under_week', label: 'Less than a week' },
	{ value: 'under_month', label: 'Less than a month' },
	{ value: 'under_year', label: 'Less than a year' },
	{ value: 'one_to_five_years', label: 'One to five years' },
	{ value: 'over_five_years', label: 'More than five years' },
	{ value: 'not_clean_now', label: "I'm not clean right now" },
	{ value: 'prefer_not_to_say', label: "I'd rather not say" }
];
// STEP 2: moodOptions: every MoodChoice exactly once (anxious, hopeful, angry, numb, grateful, burned_out, restless, ashamed) with its label.
// Labels carried verbatim from the old app/src/lib/components/SetupFlow.svelte moodOptions.
const moodOptions: IntakeOptionsConfig['moodOptions'] = [
	{ value: 'anxious', label: 'Anxious' },
	{ value: 'hopeful', label: 'Hopeful' },
	{ value: 'angry', label: 'Angry' },
	{ value: 'numb', label: 'Numb' },
	{ value: 'grateful', label: 'Grateful' },
	{ value: 'burned_out', label: 'Burned Out' },
	{ value: 'restless', label: 'Restless' },
	{ value: 'ashamed', label: 'Ashamed' }
];
// STEP 3: Labels are plain words; no clinical terms.
// STEP 4: crisisFallback (added 2026-12-12, AUDIT R9-2): the answers used in place of a blank or invalid clean time or mood when the intake
//         holds crisis words, so a person in crisis is never sent back to pick a radio. Provisional; the owner may choose others.
const crisisFallback: IntakeOptionsConfig['crisisFallback'] = { cleanTime: 'prefer_not_to_say', mood: 'anxious' };
export const intakeOptions: IntakeOptionsConfig = { cleanTimeOptions, moodOptions, crisisFallback };
