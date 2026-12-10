// FILE: src/domain/speaker-rule-resolver.ts
// LAYER: 1 - Domain
// PURPOSE: Decide which seated character speaks for one speaker rule.
// ALLOWED IMPORTS: ../contracts/beat.ts (SpeakerRule), ../contracts/character.ts (CharacterSlug, Roster), ../contracts/meeting.ts (MeetingState), ../contracts/config.ts (MeetingFlowConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: rule: SpeakerRule; state: MeetingState (lastNonChairSpeaker); roster: Roster; latestMeaningfulUserText: string | null (loaded by the caller from the last meaningful gate outcome's entry); nextPlannedSpeaker: CharacterSlug | null; flow: MeetingFlowConfig (chairSlug, goodbyeSlug, parallelStoryRules)
// OUTPUTS: CharacterSlug (always a seated slug)
// STATUS: AUDITED

// SIGNATURE: resolveSpeaker(rule: SpeakerRule, state: MeetingState, roster: Roster, latestMeaningfulUserText: string | null, nextPlannedSpeaker: CharacterSlug | null, flow: MeetingFlowConfig): CharacterSlug

// STEP 1: by 'slug': return rule.slug unchanged (plan-builder already proved it is seated).
// STEP 2: by 'parallel_story_or': if latestMeaningfulUserText is null -> fallback. Lowercase the text. Walk flow.parallelStoryRules in order; the first rule with any keyword contained in the text wins. If none -> fallback.
// STEP 3: parallel_story_or guard: if the winning slug is not seated, or equals nextPlannedSpeaker (would speak twice in a row), or equals the chair -> fallback.
// STEP 4: by 'last_non_chair_speaker' (farewell): state.lastNonChairSpeaker holds the last non-chair speaker from before the closing phase began (beat-completion.ts stops updating it in phase 'closing'). Return it when it is non-null, seated, and not flow.goodbyeSlug (who already said the group goodbye); else rule.fallback, which plan-builder proved is neither the chair nor the goodbye seat.
// STEP 5: The person's text is read in memory only for keyword matching. It is never logged, stored in the beat, or returned; the beat carries only the resolved slug.
// STEP 6: Pure and deterministic: identical inputs give the identical slug on replay. Keywords and rule order come only from MeetingFlowConfig.parallelStoryRules.
