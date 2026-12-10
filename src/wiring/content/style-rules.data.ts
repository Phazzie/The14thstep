// FILE: src/wiring/content/style-rules.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the style blocklists every generated share is checked against.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: Omit<StyleConfig, 'maxShareChars'> (maxShareChars comes from flow-tuning.data.ts)
// STATUS: AUDITED

// STEP 1: therapyPhrases: therapy-speak blocklist from the old app (e.g. ruleIds style.therapy.<slug>), lowercase.
// STEP 2: lessonEndingPhrases: moral-in-the-last-sentence markers.
// STEP 3: namedEmotionWords: "i feel <emotion>" labels that name instead of show.
// STEP 4: promptEchoPhrases: every PromptCopyConfig section heading and instruction fragment the model must never repeat.
// STEP 5: emptyRuleId 'style.empty' and overLengthRuleId 'style.too_long'.
// STEP 6: Every ruleId unique across this file and safety-phrases.data.ts.
