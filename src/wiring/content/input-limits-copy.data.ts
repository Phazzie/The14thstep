// FILE: src/wiring/content/input-limits-copy.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the words the browser shows beside a text box about its length limit (added 2026-12-11, AUDIT X1).
// ALLOWED IMPORTS: src/contracts/config.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: the copy fields of InputLimitsCopyConfig (counterTemplate, overLimitLine, usedToken, maxToken); config-builder.ts adds the three numbers from LimitsConfig
// STATUS: TRANSLATED

import type { InputLimitsCopyConfig } from '../../contracts/config';

// STEP 1: counterTemplate: a short counter shown under each text box, containing usedToken and maxToken exactly once each.
// STEP 2: overLimitLine: one plain sentence shown when a box holds more than its limit. It never blocks sending: the server answers, and still
//         listens for safety in whatever was written.
// STEP 3: usedToken '{used}' and maxToken '{max}'; content-validator.ts checks the template against them at boot.
export const inputLimitsCopy: Pick<InputLimitsCopyConfig, 'counterTemplate' | 'overLimitLine' | 'usedToken' | 'maxToken'> = {
	counterTemplate: '{used} of {max} characters',
	overLimitLine: "That's longer than this box can hold. Try saying it in fewer words.",
	usedToken: '{used}',
	maxToken: '{max}'
};
