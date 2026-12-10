// FILE: src/domain/style-checker.ts
// LAYER: 1 - Domain
// PURPOSE: List every style rule a generated share breaks before it may be scored.
// ALLOWED IMPORTS: ../contracts/quality.ts (StyleViolation), ../contracts/config.ts (StyleConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: text: string (raw generated text, trimmed by the AI adapter); style: StyleConfig (therapyPhrases, lessonEndingPhrases, namedEmotionWords, promptEchoPhrases, maxShareChars, emptyRuleId, overLengthRuleId)
// OUTPUTS: readonly StyleViolation[] ([] = clean)
// STATUS: AUDITED

// SIGNATURE: checkStyle(text: string, style: StyleConfig): readonly StyleViolation[]

// STEP 1: Empty after trim -> [{ ruleId: style.emptyRuleId, kind: 'empty_text' }] and stop.
// STEP 2: Length > style.maxShareChars -> add { ruleId: style.overLengthRuleId, kind: 'too_long' } (reject, never truncate; truncation would cut a share mid-thought).
// STEP 3: Lowercase and whitespace-collapse a copy for matching. Each therapyPhrases hit -> therapy_phrase with that rule's ruleId.
// STEP 4: Each promptEchoPhrases hit -> prompt_echo (the model repeated a section heading or instruction).
// STEP 5: Each namedEmotionWords hit -> names_emotion (the share labels the feeling instead of showing it).
// STEP 6: Split into sentences on terminal punctuation; check ONLY the last sentence against lessonEndingPhrases -> ends_with_lesson. This is the 'cut the last sentence' rule made mechanical; the scoring model judges the rest.
// STEP 7: Return all violations in rule order, de-duplicated by ruleId. Any violation means quality-gate.ts rejects without spending a scoring call.
// STEP 8: No sentence-count rule exists here or anywhere: a share is never judged by how many sentences it has. No rule id is written in this file; every id comes from StyleConfig.
