// FILE: src/contracts/config.ts
// LAYER: 0 - Contracts (Seams)
// PURPOSE: Define the scoped configuration slices that carry every number, phrase or copy line into core logic.
// ALLOWED IMPORTS: ./character.ts, ./intake.ts, ./beat.ts, ./prompt.ts
// FORBIDDEN IMPORTS: every package; every non-contract layer
// INPUTS: none (type definitions only)
// OUTPUTS: ClientTuningConfig, MeetingFlowConfig, PauseConfig, QualityGateConfig, SafetyConfig, StyleConfig, CrisisScriptConfig, RoomCopyConfig,
//          PromptCopyConfig, LimitsConfig, LeaseConfig, AiCallConfig, IntakeOptionsConfig, SeedHashConfig, CharacterCatalog, InputLimitsCopyConfig,
//          plus adapter-only slices; (Changed 2026-12-12, AUDIT R6-1) plus RequestLimitsConfig
// STATUS: AUDITED (contract types; Gate 2 audit fixes applied 2026-11-05, see BLUEPRINT 7.4)
// NOTE: Each workflow and domain file receives only the slice(s) it names in its INPUTS. Nothing receives a whole-app config.

import type { CharacterProfile, CoreCharacterSlug } from './character';
import type { CleanTimeChoice, MoodChoice } from './intake';
import type { BeatKind, GatePromptKey, Interaction, RoomLineKey } from './beat';
import type { PromptPurpose } from './prompt';

export interface CharacterCatalog {
	core: readonly CharacterProfile[]; // Exactly the six core characters, tier 'core'. Order = seat order after the chair.
	visitorPool: readonly CharacterProfile[]; // tier 'visitor'. Length >= MeetingFlowConfig.visitorSeatCount. Every profile has three real voice examples.
}

export interface MeetingFlowConfig {
	coreSlugs: readonly CoreCharacterSlug[]; // v1: marcus, heather, meechie, gemini, gypsy, chrystal. Order is seat order.
	chairSlug: CoreCharacterSlug; // v1 'marcus'. Seat 0. Opens, asks topic, closes.
	readerSlug: CoreCharacterSlug; // v1 'chrystal'. Gives the reading.
	goodbyeSlug: CoreCharacterSlug; // v1 'heather'. Group goodbye in closing.
	hardQuestionSlugs: readonly CoreCharacterSlug[]; // v1 ['meechie', 'marcus']. Seeded pick of one. Length >= 1.
	visitorSeatCount: number; // Integer >= 0. v1 = 1 (was 2 in the old app; see BLUEPRINT 7.3). Boot rejects any value other than roundSeatCount - (coreSlugs.length - 1).
	roundSeatCount: number; // Integer >= 1. Non-chair seats in the seeded speaking order. Across rounds 1 to 3 each of them gives exactly one respond_to share (order[0..roundSeatCount-1], two per round in v1). v1 6 (five core non-chair seats + one visitor).
	newcomerCleanTimes: readonly CleanTimeChoice[]; // Clean-time answers that make user_is_newcomer true. v1 ['first_meeting', 'under_week', 'not_clean_now']. Validated at boot as known choices.
	chanceScale: number; // Integer >= 1. The denominator for every ...ChancePer100 roll. v1 100. Held here so domain code holds no 100.
	greetCharacterChancePer100: number; // Integer 0..100. Chance a "Hi <name>!" room line follows an introduction. 0 = never. v1 = 50.
	crosstalkChancePer100: number; // Integer 0..100. Chance of a crosstalk step in rounds 1 and 2. v1 = 40.
	actionLineChancePer100: number; // Integer 0..100. Chance of a nonverbal action step after round shares. v1 = 30.
	meaningfulShareMinChars: number; // Integer >= 1. A spoken share at least this long (after trim) counts as meaningful. v1 = 24.
	hardQuestionMinMeaningfulShares: number; // Integer >= 1. v1 = 2.
	parallelStoryRules: readonly { ruleId: string; keywords: readonly string[]; slug: CoreCharacterSlug }[]; // Lowercase keywords; first rule with any keyword contained in the share wins. [] = never.
}

/** Cosmetic waits the renderer applies after each beat kind. The server never sleeps. */
export interface PauseConfig {
	afterBeatMs: Readonly<Record<BeatKind, number>>; // Milliseconds >= 0 per beat kind. 0 = advance immediately.
	afterRoomLineMs: Readonly<Partial<Record<RoomLineKey, number>>>; // Overrides afterBeatMs.room_line for specific lines (e.g. moment_of_silence 3000). Missing key = use afterBeatMs.room_line.
}

export interface QualityGateConfig {
	minAuthenticity: number; // Integer 0..10. A share ships only if authenticity >= this. LOCKED at 6 by owner decision 2026-10-23.
	minVoiceConsistency: number; // Integer 0..10. LOCKED at 6.
	maxCandidatesPerBeat: number; // Integer >= 1. Generations tried before skipping the character. v1 = 2 (one retry). Never lowered to fill silence.
	rejectWhenModelFlagsTherapySpeak: boolean; // v1 true.
	scoreMin: number; // Integer. Lowest score the scorer may return. v1 0. Out-of-range scores are AI_MALFORMED.
	scoreMax: number; // Integer > scoreMin. v1 10.
}

export interface SafetyRule {
	ruleId: string; // Stable id, e.g. 'crisis.kill_myself'. Logged instead of user text.
	phrase: string; // Lowercase. Matched as whole words after both phrase and user text are normalized by safety-normalizer.ts (SafetyNormalizationConfig below): ' ' + text form + ' ' must contain ' ' + phrase + ' ', so a phrase never fires inside a longer word and a stem must list each word form. StyleConfig reuses this shape with its own matching (style-checker.ts). (Changed 2026-12-10, AUDIT Gate 4 C1, C2)
}

/** A crisis or heavy phrase rule: a SafetyRule plus phrases that cancel this one rule. (Added 2026-12-10, AUDIT Gate 4 C2) */
export interface SafetyPhraseRule extends SafetyRule {
	unless: readonly string[]; // Lowercase phrases, matched like phrase. When any of them is present in any normalized form of the text, this rule does not fire; every other rule still does. (Changed 2026-12-10, AUDIT Gate 4 C3: an unless phrase now cancels only the matched occurrence it covers or sits near, see SafetyNormalizationConfig.unlessWindowWords; the rule fires if any occurrence is left.) [] = never cancelled. None may sit inside the rule's own phrase. Never a blanket override: each names the harmless use it excuses (e.g. 'cut myself shaving').
}

/** A rule that fires only when every group has a hit, e.g. drunk + driving + kids. (Added 2026-12-10, AUDIT Gate 4 C2) */
export interface SafetyAllOfRule {
	ruleId: string; // Stable id, e.g. 'crisis.all_of.drunk_driving_kids'. Logged instead of user text.
	groups: readonly (readonly string[])[]; // Non-empty list of non-empty lists of lowercase phrases. Fires when, in one normalized form of the text, every group has at least one phrase present (whole words, any order) within withinWords.
	unless: readonly string[]; // As SafetyPhraseRule.unless: any present cancels this rule only. [] = never cancelled. (Changed 2026-12-10, AUDIT Gate 4 C3: an unless phrase cancels only the group hits it covers or sits near; the rule fires if every group still has a hit left.)
	withinWords: number; // Integer >= 1. The rule fires only when one unexcused hit from every group lies inside one stretch of at most this many words of one text form (from the first word of the earliest hit to the last word of the latest), so words far apart in a long message never combine. (Added 2026-12-10, AUDIT Gate 4 C7; changed 2026-12-12, AUDIT R18-3: required, so no rule matches across a whole message)
}

/** One whole-word rewrite applied to text and phrases alike, e.g. 'gonna' -> 'going to', 'do not' -> 'dont'. (Added 2026-12-10, AUDIT Gate 4 C2) */
export interface SafetyRewrite {
	from: string; // Lowercase, one or more words. Matched as a whole-token sequence after letter runs collapse.
	to: string; // Lowercase, one or more words. Never contains from, so one pass is final.
}

/** (Added 2026-12-12, AUDIT R15-4) A pattern on the text as typed and the lowercase words it reads as. */
export interface SafetyPatternRewrite {
	pattern: RegExp; // Global and Unicode (flags g and u), so every occurrence is replaced.
	to: string;
}

/** How user text and phrases are normalized before matching; every map is data, the domain holds none. (Added 2026-12-10, AUDIT Gate 4 C2) */
export interface SafetyNormalizationConfig {
	unicodeForm: 'NFD' | 'NFKD'; // v1 'NFKD': folds fullwidth and compatibility letters and splits accents off so they can be stripped.
	deletedCharacters: readonly string[]; // Single characters deleted before anything else (apostrophes straight and curly), so "don't" matches "dont".
	lookalikeLetters: Readonly<Record<string, string>>; // (Added 2026-12-12, AUDIT R12-1) Text and phrases alike: a letter from another script that looks like a Latin one (Cyrillic і, Greek ι, small capital ʟ) -> that lowercase Latin letter, so "kіll" reads "kill". One character -> one letter a to z. (Changed 2026-12-12, AUDIT R13-1) A key is looked up before lowercasing, so a capital that looks unlike its lowercase (Greek Η, Ν) can have its own entry; an unlisted capital takes its lowercase's entry and an unlisted lowercase its capital's.
	reversingCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R12-1) Single characters that make stored letters show in reverse (v1 U+202E right-to-left override): text holding one is also classified in display order, each reversed run read backwards (changed 2026-12-12, AUDIT R13-1).
	reversalEndCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R13-1; changed AUDIT R14-2) Single characters that end every open direction scope (v1: line and paragraph breaks).
	embeddingOpenCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R14-2) Single characters that open a scope showing Latin letters forwards (v1: LRE, RLE, LRO), closed by embeddingCloseCharacters.
	embeddingCloseCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R14-2) Single characters that close the newest embedding or override, never one outside an open isolate (v1: PDF).
	isolateOpenCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R14-2) Single characters that open an isolate (v1: LRI, RLI, FSI), read like a forwards scope.
	rightToLeftCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R15-2) The embedding and isolate openers above that open a right-to-left scope (v1: RLE, RLI): Latin letters inside still show forwards, but the words between them can show in reverse order.
	isolateCloseCharacters: readonly string[]; // (Added 2026-12-12, AUDIT R14-2) Single characters that close the newest open isolate and every scope inside it; ignored when no isolate is open (v1: PDI).
	collapseKeepWords: readonly string[]; // (Added 2026-12-12, AUDIT R13-2; changed AUDIT R14-3, R15-1) Lowercase words whose doubled letter is part of the word ('noose', 'odd'): a word with the same letters in the same order and at least as many of each repeated letter (any number elsewhere), or that word plus a foldSuffixes key, keeps the keep word's spelling instead of collapsing. [] = none.
	caseSensitiveRewrites: readonly SafetyPatternRewrite[]; // (Added 2026-12-12, AUDIT R15-4, R15-5) Read on the text as typed, before folding and lowercasing: each pattern (a global Unicode regular expression) is replaced by its lowercase words between spaces. v1: capital and apostrophe spellings of OD'd and ODed -> 'od', so they are heard while the everyday word 'odd' and the name Oded are not. [] = none.
	blankLetters: readonly string[]; // (Added 2026-12-12, AUDIT R12-1) Single characters that Unicode counts as letters but show as blank (Hangul fillers): read as a space, so they cannot glue words together. Invisible format characters (zero-width space, soft hyphen, word joiner) are handled by the normalizer itself: a word break in the plain form, deleted in the alternate form.
	symbolWords: Readonly<Record<string, string>>; // Alternate form only: a symbol (emoji) -> lowercase word(s), e.g. a skull -> 'die'. Keys are folded like text, so a trailing variation selector is harmless.
	alternateCharacters: Readonly<Record<string, string>>; // Alternate form only: leetspeak, one character -> one lowercase letter, e.g. '1' -> 'i'. Digits map inside mixed tokens; other symbols only between letters or digits.
	countWord: string; // Alternate form only: a token made only of digits, at least countMinDigits long, becomes this one lowercase word (never a real word), so a rule group can stand for "a number of pills".
	countMinDigits: number; // Integer >= 1. v1 2: "took 30" counts, "took 2" does not.
	amountWord: string; // (Added 2026-12-12, AUDIT R18-2) Alternate form only: one lowercase word, never a real word and never countWord, that a number written as a decimal, time, date, fraction, money or percent reads as ("1.5", "10:30", "12/25", "$20", "25%"), so it is never counted as pills and its digits never join into a count.
	thousandsGroupDigits: number; // (Added 2026-12-12, AUDIT R18-2) Integer >= 2. v1 3. A comma followed by exactly this many digits continues a number ("1,000", "2,000,000"); any other comma between digits makes it an amount ("1,5").
	countUnits: readonly string[]; // (Added 2026-12-12, AUDIT R18-6) Alternate form only: lowercase words a pill count may be glued to ("30pills", "20x", "40xans"); the number is split off and read as a number. Weight and volume units (mg, g, ml) are deliberately not here: a glued dose ("100mg of seroquel at night") is ordinary dose talk, not a count of pills.
	digitRunJoinMin: number; // (Added 2026-12-12, AUDIT R18-9) Integer >= 2. A run of at least this many one-digit tokens joins into one number ("9 1 1" -> "911"). v1 3 (changed AUDIT R19-3: "1-2" and "4-6" are ranges, not counts).
	letterRunJoinMin: number; // Integer >= 2. A run of at least this many one-letter tokens joins into one word ("d i e" -> "die", "k m s" -> "kms"). v1 3.
	unlessWindowWords: number; // Integer >= 0. v1 6. An unless phrase that does not contain the matched phrase cancels that one occurrence only when the two sit within this many words of each other (touching or overlapping counts as 0). An unless phrase that contains the matched phrase cancels only the occurrence it covers. Other occurrences of the same rule still fire. (Added 2026-12-10, AUDIT Gate 4 C3)
	skippableWords: readonly string[]; // Lowercase one-word fillers, v1 a, an, the, is, are. In the text, any run of them may stand between two words of a phrase ('gun is in my lap' matches 'gun in my lap'); a phrase's own words are always required, so a phrase never matches with one of its words missing and never starts or ends on a skipped word. [] = exact word sequences only. (Added 2026-12-10, AUDIT Gate 4 C7) Marker words that symbolWords emits beside an emoji's meaning ('emojigun') are skippable too, so the marker never breaks a phrase and a rule can still name the emoji itself. (Changed 2026-12-11, AUDIT Gate 4 C8)
	foldSuffixes: Readonly<Record<string, number>>; // Alternate form only, text and phrases alike: a lowercase suffix -> the shortest word (counted after letter runs collapse) that loses it, tried in the order written, at most one fold per word. v1 { s: 5 }: 'notes' -> 'note', 'goodbyes' -> 'goodbye', 'wrists' -> 'wrist'; 'kids', 'bars', 'pills' (read 'pils') and 'this' are too short and stay. Every value exceeds its suffix's length, so a word never folds away. {} = no folding. (Added 2026-12-10, AUDIT Gate 4 C7)
	foldKeepWords: readonly string[]; // Lowercase words that never lose a suffix, written as typed: verbs whose bare form is also their past ('beats', 'hurts'), so the crisis phrase 'he beats me' never reads as the past 'he beat me'. [] = none. (Added 2026-12-10, AUDIT Gate 4 C7)
	rewrites: readonly SafetyRewrite[]; // Applied in order at each token position, first match wins, one pass. v1: 2 -> to, u -> you, ion -> i dont, do not -> dont, gonna -> going to, ... Short misspellings a typo match cannot safely reach live here too ('wnt' -> 'want', 'lfe' -> 'life', 'til' -> 'until'). (Changed 2026-12-11, AUDIT Gate 4 C8)
	fuzzyWords: readonly string[]; // Alternate form only, text and phrases alike, after suffix folding: lowercase one-word key words ('myself', 'suicidal', 'overdose', 'tonight') that also catch a word one typo away: one letter missing, one added, one changed, or two neighbouring letters swapped ('myslf', 'mysefl', 'suicdal', 'overdoes', 'tonihgt'). A key word counts only when it is at least fuzzyMinLetters long after letter runs collapse; a word that is itself a key word, a word in fuzzyKeepWords, and a word one typo from two key words stay as typed. Short or risky words (kill, die, bridge, choking) are never key words: their misspellings go in rewrites. [] = no typo matching. (Added 2026-12-11, AUDIT Gate 4 C8)
	fuzzyMinLetters: number; // Integer >= 4. The shortest key word (counted after letter runs collapse) that catches typos; v1 6, so 'myself' and 'tonight' do and 'kill' ('kil'), 'pills' ('pils') and 'want' never do. (Added 2026-12-11, AUDIT Gate 4 C8)
	fuzzyKeepWords: readonly string[]; // Lowercase real words one typo from a key word that always stay as typed ('pleading' and 'breeding' never read 'bleeding'). [] = none. (Added 2026-12-11, AUDIT Gate 4 C8)
}

export interface SafetyConfig {
	crisisRules: readonly SafetyPhraseRule[]; // Non-empty. Conservative: false positives are acceptable, false negatives are not. (Changed 2026-12-10, AUDIT Gate 4 C2: SafetyPhraseRule)
	crisisAllOfRules: readonly SafetyAllOfRule[]; // May be []. Matched after crisisRules; ids join the same list. (Added 2026-12-10, AUDIT Gate 4 C2)
	heavyRules: readonly SafetyPhraseRule[]; // May be []. (Changed 2026-12-10, AUDIT Gate 4 C2: SafetyPhraseRule)
	normalization: SafetyNormalizationConfig; // (Added 2026-12-10, AUDIT Gate 4 C2)
}

export interface StyleConfig {
	therapyPhrases: readonly SafetyRule[]; // Reused shape: ruleId + lowercase phrase. Any substring hit = violation.
	lessonEndingPhrases: readonly SafetyRule[]; // Phrases that mark a moral in the LAST sentence (e.g. 'the lesson is', 'what i learned').
	namedEmotionWords: readonly SafetyRule[]; // 'i feel <word>' style labels that name the emotion instead of showing it.
	promptEchoPhrases: readonly SafetyRule[]; // Section headings or instructions the model must never repeat back.
	maxShareChars: number; // Integer >= 1. Generated text longer than this is rejected, not truncated.
	emptyRuleId: string; // Rule id reported when generated text is empty after trim, e.g. 'style.empty'.
	overLengthRuleId: string; // Rule id reported when text exceeds maxShareChars, e.g. 'style.too_long'.
}

export interface CrisisScriptConfig {
	responderSlug: CoreCharacterSlug; // v1 'marcus'. Speaks the scripted lines.
	responderLines: readonly string[]; // Non-empty. Shown verbatim. Written and reviewed by the owner. Never model-written. May contain '{name}'.
	resourceTitle: string; // e.g. "If you're in crisis".
	resourceLines: readonly string[]; // Non-empty: 988 call/text, Crisis Text Line 741741, SAMHSA 1-800-662-4357, 911 for immediate danger.
	choicePromptText: string; // Shown with the resume / stay choice. Projected into RoomSnapshot.crisisChoice.promptText.
	resumeLabel: string; // Button copy, e.g. 'Go back to the meeting'. Owner-reviewed. Never hardcoded in a component.
	stayLabel: string; // Button copy, e.g. 'Stay here with support'. Owner-reviewed.
	stayClosingLines: readonly string[]; // Non-empty. Scripted gentle close shown when the person chooses Stay. May contain nameToken.
	nameToken: string; // v1 '{name}'. Replaced with intake.displayName.
}

export interface RoomCopyConfig {
	roomLines: Readonly<Record<RoomLineKey, string>>; // Every key present. greet_character and greet_user contain nameToken.
	gatePrompts: Readonly<Record<GatePromptKey, string>>; // Every key present.
	introductionTemplate: string; // The user's introduction, composed server-side. Contains nameToken; may contain cleanTimeToken.
	cleanTimePhrases: Readonly<Record<CleanTimeChoice, string>>; // Every choice present, so a missing phrase fails to compile. '' = say nothing.
	introductionPartSeparator: string; // Joins the name part and the clean-time part of the user's introduction. v1 ' '.
	topicOptions: readonly string[]; // 1..12 options. Exact match required.
	closeSummaryFallback: string; // Used when the summary generation fails or is rejected. Never ''.
	nameToken: string; // v1 '{name}'.
	cleanTimeToken: string; // v1 '{clean_time}'.
	withheldName: string; // Added 2026-12-11 (AUDIT Z1). The name the room uses when the typed name classifies heavy or crisis, so those words never reach the room, scripts or prompts. Non-empty, at most LimitsConfig.maxNameChars, no token delimiter, classifies normal. v1 'Friend' (owner to confirm).
}

export type PromptSectionKey = 'character' | 'voice_examples' | 'room_so_far' | 'user_context' | 'topic' | 'memory' | 'instruction' | 'style' | 'candidate' | 'parent_share' | 'heavy_share';

export interface PromptCopyConfig {
	styleGuardrails: readonly string[]; // Lines from the style constitution. Non-empty.
	editorialChecks: readonly string[]; // Cut-the-last-sentence etc. Non-empty.
	interactionInstructions: Readonly<Record<Interaction, string>>; // Every key present. None may contain a fixed sentence count or 'include a physical action'.
	sectionHeadings: Readonly<Record<PromptSectionKey, string>>; // Rendered only when the section has content.
	scoringRubric: string; // Tells the scorer to return JSON {authenticity, voiceConsistency, therapySpeakDetected}.
	summaryInstruction: string;
	memoryInstruction: string; // Must forbid quoting the user. Contains maxNotesToken and maxNoteCharsToken, filled from LimitsConfig.
	maxNotesToken: string; // v1 '{max_notes}'.
	maxNoteCharsToken: string; // v1 '{max_note_chars}'.
	roomSpeakerLabel: string; // How room lines are labelled in every prompt, e.g. 'Room'. Never the user's name.
	expansionInstruction: string;
}

export interface LimitsConfig {
	maxNameChars: number; // Integer >= 1. v1 40.
	maxMindChars: number; // Integer >= 0. v1 1000.
	maxShareInputChars: number; // Integer >= 1. v1 2000.
	contextEntryCount: number; // Integer >= 0. Recent entries placed in a prompt. 0 = none.
	maxNotesPerViewer: number; // Integer >= 0. Oldest-used notes drop first. 0 = memory off.
	maxNotesInPrompt: number; // Integer >= 0.
	maxNoteChars: number; // Integer >= 1.
	verbatimRunWords: number; // Integer >= 2. A note sharing this many consecutive words with a user share is rejected.
	maxNotesPerMeeting: number; // Integer >= 0.
	// Safety scan of over-long text (added 2026-12-11, AUDIT X1, X2). User text is classified BEFORE its length is checked, so a crisis line in a
	// share or intake answer that is then refused as too long still starts crisis support. These bound the work: src/domain/safety-scan.ts.
	safetyScanWindowChars: number; // Integer >= max(maxShareInputChars, maxMindChars), so every accepted text is classified whole. Longer text is read in windows of this many characters. v1 2000.
	safetyScanOverlapChars: number; // Integer >= 0 and < safetyScanWindowChars. Neighbouring windows share this many characters, so a phrase or word window shorter than this is whole in one window. v1 200.
	safetyScanMaxWindows: number; // Integer >= 2. More windows needed -> only the first max - floor(max / 2) and the last floor(max / 2) are read (head and tail). v1 10 (Changed 2026-12-11, AUDIT X2, then Y8: raised from 6 to 10 so a whole 16,384-byte intent body is read; the Y2 fix keeps 10 windows of worst-case text near 150 ms).
}

/**
 * What the browser shows beside a text box, so a long answer is never a surprise (added 2026-12-11, AUDIT X1). Built by config-builder.ts:
 * the three numbers are copied from LimitsConfig, the copy comes from content data. Sent to pages by server loads; the server still checks.
 */
export interface InputLimitsCopyConfig {
	maxNameChars: number; // = LimitsConfig.maxNameChars.
	maxMindChars: number; // = LimitsConfig.maxMindChars.
	maxShareInputChars: number; // = LimitsConfig.maxShareInputChars.
	counterTemplate: string; // e.g. '{used} of {max} characters'. Contains usedToken and maxToken exactly once each.
	overLimitLine: string; // Shown under a box whose text is over its limit. Never ''. Never blocks sending: the server answers (and still checks safety).
	usedToken: string; // v1 '{used}'.
	maxToken: string; // v1 '{max}'.
}

export interface LeaseConfig {
	leaseMs: number; // Milliseconds >= 1000. How long a claim protects slow model work before another worker may take over.
	inProgressRetryAfterMs: number; // Milliseconds >= 0 suggested to a competing request.
	maxCommitRetries: number; // Integer >= 0. Reload-and-retry attempts after VERSION_CONFLICT before STATE_CHANGED. v1 = 1.
	aiCallsPerCandidate: number; // Integer >= 1. Model calls one candidate costs (generate + score). v1 2.
	leaseMarginMs: number; // Milliseconds >= 0. Boot rejects leaseMs <= QualityGateConfig.maxCandidatesPerBeat * aiCallsPerCandidate * XaiAdapterConfig.timeoutMs + leaseMarginMs. v1 10000, so v1 leaseMs must exceed 90000.
}

export interface AiCallConfig {
	perPurpose: Readonly<Record<PromptPurpose, { maxOutputTokens: number; temperature: number }>>; // maxOutputTokens integer >= 1; temperature 0..2.
}

/** Runtime option lists for the setup form and for intake validation. The union types alone cannot be iterated. */
export interface IntakeOptionsConfig {
	cleanTimeOptions: readonly { value: CleanTimeChoice; label: string }[]; // Every CleanTimeChoice exactly once, in display order.
	moodOptions: readonly { value: MoodChoice; label: string }[]; // Every MoodChoice exactly once, in display order.
	unsaidMood: MoodChoice; // (Added 2026-12-12, AUDIT R10-3) The mood that means "I'd rather not say": never named in a prompt or a memory hint. v1 prefer_not_to_say.
	crisisFallback: { cleanTime: CleanTimeChoice; mood: MoodChoice }; // (Added 2026-12-12, AUDIT R9-2) Used only when a crisis intake left a choice blank or invalid, so the meeting still starts in crisis support. (Changed 2026-12-12, AUDIT R10-3) Both must be the "rather not say" answers (unsaidMood, a clean time whose spoken phrase is ''), so nothing is invented about the person.
}

/** Constants for the pure FNV-1a 32-bit hash behind seeded choices, kept here so domain code holds no magic numbers. */
export interface SeedHashConfig {
	offsetBasis: number; // Unsigned 32-bit integer. v1 2166136261.
	prime: number; // Unsigned 32-bit integer. v1 16777619.
}

/** Numbers the browser client needs. Sent to the page by the server load; never read from the URL. */
export interface ClientTuningConfig {
	maxPauseMs: number; // Milliseconds >= 0. Upper bound the client applies to any beat.pauseAfterMs.
	maxRetryAfterMs: number; // Milliseconds >= 0. Upper bound on any retryAfterMs the client waits.
	maxIntentBodyBytes: number; // Integer >= 1. The intent route refuses larger bodies with 413.
	maxAutoRetries: number; // Integer >= 0. BEAT_RETRYABLE / BEAT_IN_PROGRESS retries before the client shows a manual retry.
	reducedMotionMaxPauseMs: number; // Milliseconds >= 0. Pause cap when the browser prefers reduced motion. v1 300.
	defaultRetryAfterMs: number; // Milliseconds >= 1. Wait used when a retryable error carries no retryAfterMs. v1 2000.
}

// ---- Adapter-only slices (read by src/infrastructure/real/* via wiring; never seen by domain or application) ----

export interface XaiAdapterConfig {
	baseUrl: string; // https URL, no trailing slash.
	model: string; // Provider model id.
	apiKey: string; // Secret. Never logged.
	timeoutMs: number; // Milliseconds >= 1000.
	defaultRetryAfterMs: number; // Milliseconds >= 0 when a 429 carries no Retry-After.
}

export interface PostgresAdapterConfig {
	connectionString: string; // Secret. Never logged.
	statementTimeoutMs: number; // Milliseconds >= 100.
	defaultRetryAfterMs: number; // Milliseconds >= 1 put on STORAGE_TIMEOUT / STORAGE_UNAVAILABLE. Never 0 (0 invites a hot retry loop). v1 1000.
	// Pool settings (added 2026-12-10, AUDIT Gate 4 G5). Each Postgres store opens its own pool with these values. Note the units: the
	// porsager/postgres v3 options connect_timeout and idle_timeout are in SECONDS, max is the pool size.
	connectTimeoutSeconds: number; // Integer seconds >= 1 (driver connect_timeout). v1 10.
	idleTimeoutSeconds: number; // Integer seconds >= 1 (driver idle_timeout; the driver's 0 = never close, which is not allowed here). v1 30.
	maxConnections: number; // Integer >= 1 per pool (driver max). v1 10.
	schemaRecheckMs: number; // Milliseconds >= 1000. While the boot schema probe has not answered 'ready', a request that ends in a 5xx probes again at most this often, and the server log says when the schema is ready or still missing. v1 30000. (Added 2026-12-11, AUDIT X6)
}

/** Server-Sent Events stream settings (added 2026-12-11, AUDIT W6). Read only by src/infrastructure/real/sse-broadcast.ts via wiring. */
export interface SseAdapterConfig {
	heartbeatMs: number; // Milliseconds >= 1000. A comment frame is written this often while an intent stream is open, so proxies keep slow AI turns alive. v1 15000.
}

/** Per-person and per-address request limits (added 2026-12-12, AUDIT R6-1). Read only by src/infrastructure/real/in-memory-request-limits.ts via wiring.
 *  Each rule allows `max` requests per fixed window of `windowMs`. Asking for help, Stay and Resume are never limited (the intent route skips them). */
export interface RequestLimitRule {
	max: number; // Integer >= 1.
	windowMs: number; // Milliseconds >= 1000.
}
export interface RequestLimitsConfig {
	meetingStartsPerViewer: RequestLimitRule; // v1 6 per hour.
	meetingStartsPerAddress: RequestLimitRule; // v1 20 per hour (a household or office shares one address).
	intentsPerViewer: RequestLimitRule; // v1 120 per minute (a meeting needs about 40 intents in all).
	intentsPerAddress: RequestLimitRule; // v1 300 per minute.
	maxTrackedKeys: number; // Integer >= 1. Memory cap: past it, expired counters go first, then the oldest. v1 50000.
}

export interface CookieIdentityConfig {
	cookieName: string;
	signingSecret: string; // Secret, >= 32 bytes. HMAC key. Unsigned cookies are never trusted.
	maxAgeSeconds: number; // Integer >= 60.
	secureCookies: boolean; // true outside local development.
}
