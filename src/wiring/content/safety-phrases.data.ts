// FILE: src/wiring/content/safety-phrases.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the phrase rules that classify user text as crisis or heavy.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: SafetyConfig { crisisRules, heavyRules }
// STATUS: AUDITED

// STEP 1: crisisRules: SafetyRule entries (ruleId like crisis.<slug>, lowercase phrase) carried from the old app's crisis detector, then widened toward false positives (a false negative is the worse failure).
// STEP 2: heavyRules: phrases that call for a chair acknowledgment without crisis (relapse, loss, overdose of someone else), ruleId heavy.<slug>.
// STEP 3: Phrases are matched as substrings after safety-classifier STEP 1 normalizing (lowercase, apostrophes removed, other punctuation turned to spaces, whitespace collapsed); ruleIds are what telemetry logs, never the text.
