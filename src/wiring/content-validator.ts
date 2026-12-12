// FILE: src/wiring/content-validator.ts
// LAYER: 5 - Composition root
// PURPOSE: Check the text content in the built config against its contract rules.
// ALLOWED IMPORTS: src/contracts/boot.ts (BuiltConfig), src/contracts/config.ts, src/contracts/character.ts, src/contracts/beat.ts, src/contracts/intake.ts, src/contracts/errors.ts, src/contracts/result.ts, src/domain/safety-classifier.ts (added 2026-12-11, AUDIT Z1: the stand-in name must classify normal)
// FORBIDDEN IMPORTS: process.env, $env/*; src/infrastructure/*; src/application/*; src/presentation/*
// INPUTS: BuiltConfig from config-builder.ts (reads core.catalog, core.flow slug fields, core.roomCopy, core.promptCopy, core.crisis, core.safety, core.style, core.intakeOptions; inputLimits added 2026-12-11, AUDIT X1; core.limits.maxNameChars added 2026-12-11, AUDIT Z1)
// OUTPUTS: Result<void, BootErrorCode>; on failure code CONTENT_INVALID and a message listing every rule id that failed (never content text)
// STATUS: TRANSLATED
// NOTE: Numeric ranges, seat counts and the lease budget are checked by tuning-validator.ts; this file checks text and identity only.

// SIGNATURE: validateContent(config: BuiltConfig): Result<void, BootErrorCode>
// Each STEP below is one function; STEP 9 is the exported entry point that runs them all.

import type { BuiltConfig } from '../contracts/boot';
import type { CharacterProfile, CoreCharacterSlug } from '../contracts/character';
import type { InputLimitsCopyConfig, PromptSectionKey, SafetyNormalizationConfig, SafetyRule, StyleConfig } from '../contracts/config';
import type { GatePromptKey, Interaction, RoomLineKey } from '../contracts/beat';
import type { CleanTimeChoice, MoodChoice } from '../contracts/intake';
import type { BootErrorCode } from '../contracts/errors';
import type { Result } from '../contracts/result';
import { classifySafety } from '../domain/safety-classifier';

type Need = (ok: boolean, ruleId: string) => void;
type Core = BuiltConfig['core'];

// Every member of each union, written as a Record so the compiler rejects a missing or an extra key.
const CORE_SLUGS: Readonly<Record<CoreCharacterSlug, true>> = { marcus: true, heather: true, meechie: true, gemini: true, gypsy: true, chrystal: true };
const ROOM_LINE_KEYS: Readonly<Record<RoomLineKey, true>> = {
	empty_chair: true, moment_of_silence: true, reading_setup: true, introductions_header: true, greet_character: true,
	room_settles: true, greet_user: true, newcomer_nod: true, keep_coming_back: true
};
const GATE_PROMPT_KEYS: Readonly<Record<GatePromptKey, true>> = { introduce: true, what_comes_up: true, how_does_this_land: true, anything_before_close: true };
const CLEAN_TIMES: Readonly<Record<CleanTimeChoice, true>> = {
	first_meeting: true, under_week: true, not_clean_now: true, under_month: true, under_year: true,
	one_to_five_years: true, over_five_years: true, prefer_not_to_say: true
};
const MOODS: Readonly<Record<MoodChoice, true>> = {
	anxious: true, hopeful: true, angry: true, numb: true, grateful: true, burned_out: true, restless: true, ashamed: true, prefer_not_to_say: true
};
const INTERACTIONS: Readonly<Record<Interaction, true>> = {
	opening: true, reading: true, introduction: true, topic_ask: true, topic_ack: true, respond_to: true, crosstalk: true,
	question: true, hard_question: true, reflect_back: true, heavy_ack: true, closing: true, goodbye: true, farewell: true
};
const SECTION_KEYS: Readonly<Record<PromptSectionKey, true>> = {
	character: true, voice_examples: true, room_so_far: true, user_context: true, topic: true, memory: true, instruction: true,
	style: true, candidate: true, parent_share: true, heavy_share: true
};

// Contract rules (contracts/character.ts, contracts/config.ts, AGENTS.md section 4). Rules, not tunables.
const LONG_FIELDS = ['wound', 'contradiction', 'lie', 'voiceNotes', 'discomfortRegister', 'programRelationship', 'lostThing'] as const;
const MAX_LONG_FIELD = 300;
const MAX_QUIRK = 200;
const MAX_SHORT_FIELD = 40;
const MAX_ACTION_LINE = 160;
const MAX_INITIALS = 2;
const MAX_TOPICS = 12;
const COLOR_TOKEN = /^#[0-9A-F]{6}$/;
const PLACEHOLDER = /\b(todo|tbd|lorem|xxx)\b|example line|\.\.\.|\[|\{/i;
const TOKEN_SHAPE = /^\{[a-z_]+\}$/; // Every token uses the delimiters intake-validator rejects in names (AUDIT #47).
const PROMPT_TOKEN = /\{[^{}"\s]*\}/g; // A {word} token; JSON examples like {"notes": ...} are not tokens.
const DELIMITER = /[{}]/;
const SENTENCE_COUNT = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|single|couple|few)[\s-]+sentences?\b/i;
const PHYSICAL_ACTION = /physical action/i;
const FORBIDS_QUOTING = /\b(?:never|do not|don't|must not)\s+quote\b/i;
const HELPLINES = ['988', '741741', '1-800-662-4357', '911', '1-800-799-7233', '88788'];
const LOWER_LETTER = /^\p{Ll}$/u;
const LOWER_LETTERS = /^\p{Ll}+$/u;
const LOWER_WORDS = /^\p{Ll}+(?: \p{Ll}+)*$/u;

const filled = (text: string): boolean => text.trim() !== '';
const has = <K extends string>(set: Readonly<Record<K, true>>, key: string): boolean => Object.hasOwn(set, key);
const keysOf = <K extends string>(set: Readonly<Record<K, true>>): K[] => Object.keys(set) as K[];
const unique = (values: readonly string[]): boolean => new Set(values).size === values.length;
const within = (text: string, max: number): boolean => filled(text) && text.length <= max;

// STEP 1: Characters:
//   - catalog.core has exactly six profiles whose slugs are exactly marcus, heather, meechie, gemini, gypsy, chrystal, no duplicates, tier core
//   - every profile (core and visitor) has schemaVersion 1 and every string field within its length range in character.ts
//   - every voiceExamples is a three-tuple of distinct non-empty lines; none matches a placeholder pattern (TODO, TBD, lorem, "example line", "...", "[", "{", "xxx")
//   - visitor slugs all start with visitor- and are unique
//   - colorToken is uppercase #RRGGBB; avatarInitials 1..2 visible characters; every actionLines entry 1..160 chars
function checkCharacters(core: Core, need: Need): void {
	const slugs = core.catalog.core.map((profile) => profile.slug);
	need(slugs.length === keysOf(CORE_SLUGS).length && unique(slugs) && slugs.every((slug) => has(CORE_SLUGS, slug)), 'characters.core_slugs');
	need(core.catalog.core.every((profile) => profile.tier === 'core'), 'characters.core_tier');
	const visitorSlugs = core.catalog.visitorPool.map((profile) => profile.slug);
	need(visitorSlugs.every((slug) => slug.startsWith('visitor-')) && unique(visitorSlugs), 'characters.visitor_slugs');
	need(core.catalog.visitorPool.every((profile) => profile.tier === 'visitor'), 'characters.visitor_tier');
	for (const profile of [...core.catalog.core, ...core.catalog.visitorPool]) checkProfile(profile, need);
}

function checkProfile(profile: CharacterProfile, need: Need): void {
	const id = 'character.' + profile.slug;
	need(profile.schemaVersion === 1, id + '.schema_version');
	need(within(profile.name, MAX_SHORT_FIELD) && within(profile.cleanTimeLabel, MAX_SHORT_FIELD), id + '.short_fields');
	need(LONG_FIELDS.every((field) => within(profile[field], MAX_LONG_FIELD)) && within(profile.quirk, MAX_QUIRK), id + '.long_fields');
	need(filled(profile.archetypeLabel), id + '.archetype_label');
	const examples: readonly string[] = profile.voiceExamples;
	const real = examples.length === 3 && unique(examples.map((line) => line.trim())) && examples.every((line) => filled(line) && !PLACEHOLDER.test(line));
	need(real, id + '.voice_examples');
	need(COLOR_TOKEN.test(profile.colorToken), id + '.color_token');
	const initials = [...profile.avatarInitials];
	need(initials.length >= 1 && initials.length <= MAX_INITIALS && initials.every((c) => c.trim() !== ''), id + '.avatar_initials');
	need(profile.actionLines.every((line) => within(line, MAX_ACTION_LINE)), id + '.action_lines');
}

// STEP 2: Seat assignments:
//   - flow.coreSlugs equals catalog.core order; chairSlug, readerSlug, goodbyeSlug and every hardQuestionSlugs entry are core slugs; hardQuestionSlugs is non-empty
//   - every parallelStoryRules slug is core, every keyword lowercase and non-empty, ruleIds unique
function checkSeats(core: Core, need: Need): void {
	const flow = core.flow;
	const catalogOrder = core.catalog.core.map((profile) => profile.slug);
	need(flow.coreSlugs.length === catalogOrder.length && flow.coreSlugs.every((slug, i) => slug === catalogOrder[i]), 'seats.core_order');
	const isCore = (slug: string): boolean => has(CORE_SLUGS, slug);
	need([flow.chairSlug, flow.readerSlug, flow.goodbyeSlug].every(isCore), 'seats.fixed_parts_core');
	need(flow.hardQuestionSlugs.length > 0 && flow.hardQuestionSlugs.every(isCore), 'seats.hard_question_slugs');
	for (const rule of flow.parallelStoryRules) {
		const keywordsOk = rule.keywords.length > 0 && rule.keywords.every((k) => filled(k) && k === k.toLowerCase());
		need(isCore(rule.slug) && keywordsOk, 'seats.parallel_story.' + rule.ruleId);
	}
	need(unique(flow.parallelStoryRules.map((rule) => rule.ruleId)), 'seats.parallel_story_rule_ids_unique');
}

// STEP 3: Room copy:
//   - every RoomLineKey present and non-empty; greet_character and greet_user contain nameToken
//   - every GatePromptKey present and non-empty; introductionTemplate contains nameToken
//   - cleanTimePhrases has a string for every CleanTimeChoice; introductionPartSeparator is a string (may be ' ', never containing a token)
//   - topicOptions has 1..12 unique non-empty strings; closeSummaryFallback non-empty
//   - withheldName is non-empty, already trimmed, at most limits.maxNameChars, holds no token delimiter and classifies 'normal' (added 2026-12-11, AUDIT Z1)
//   - every room line, gate prompt, closeSummaryFallback and the introduction template pass the style rules generated shares pass: no StyleConfig.therapyPhrases hit, no lessonEndingPhrases hit in the last sentence, no namedEmotionWords hit
function checkRoomCopy(core: Core, need: Need): void {
	const copy = core.roomCopy;
	for (const key of keysOf(ROOM_LINE_KEYS)) need(typeof copy.roomLines[key] === 'string' && filled(copy.roomLines[key]), 'room_copy.line.' + key);
	need(copy.roomLines.greet_character.includes(copy.nameToken), 'room_copy.greet_character_name');
	need(copy.roomLines.greet_user.includes(copy.nameToken), 'room_copy.greet_user_name');
	for (const key of keysOf(GATE_PROMPT_KEYS)) need(typeof copy.gatePrompts[key] === 'string' && filled(copy.gatePrompts[key]), 'room_copy.gate.' + key);
	need(copy.introductionTemplate.includes(copy.nameToken), 'room_copy.introduction_name');
	// Not required: contracts/config.ts says the template "may contain" the clean-time token. At most once, because the
	// composer splits at its first occurrence and a second one would reach the room unreplaced.
	need(copy.introductionTemplate.split(copy.cleanTimeToken).length <= 2, 'room_copy.introduction_clean_time_once');
	need(keysOf(CLEAN_TIMES).every((choice) => typeof copy.cleanTimePhrases[choice] === 'string'), 'room_copy.clean_time_phrases');
	need(typeof copy.introductionPartSeparator === 'string' && !DELIMITER.test(copy.introductionPartSeparator), 'room_copy.separator');
	const topics = copy.topicOptions;
	need(topics.length >= 1 && topics.length <= MAX_TOPICS && unique(topics) && topics.every(filled), 'room_copy.topic_options');
	need(filled(copy.closeSummaryFallback), 'room_copy.close_summary_fallback');
	// (Added 2026-12-11, AUDIT Z1) The stand-in name must be a name the intake would accept and the classifier hears as normal.
	need(filled(copy.withheldName) && copy.withheldName.trim() === copy.withheldName && copy.withheldName.length <= core.limits.maxNameChars && !DELIMITER.test(copy.withheldName), 'room_copy.withheld_name');
	need(classifySafety(copy.withheldName, core.safety).level === 'normal', 'room_copy.withheld_name_normal');
	const styled: [string, string][] = [
		...keysOf(ROOM_LINE_KEYS).map((key): [string, string] => ['line.' + key, copy.roomLines[key]]),
		...keysOf(GATE_PROMPT_KEYS).map((key): [string, string] => ['gate.' + key, copy.gatePrompts[key]]),
		['close_summary_fallback', copy.closeSummaryFallback],
		['introduction_template', copy.introductionTemplate]
	];
	for (const [where, text] of styled) checkStyleOf('room_copy.' + where, text, core.style, need);
	// Voice examples are real lines a share is scored against, so they must pass the same style rules (Gate 3 review).
	for (const profile of [...core.catalog.core, ...core.catalog.visitorPool]) {
		profile.voiceExamples.forEach((line, i) => checkStyleOf('character.' + profile.slug + '.voice_example_' + i, line, core.style, need));
	}
}

/** The same matching as domain/style-checker.ts: lowercase, curly quotes folded, whitespace collapsed, substring; lessons in the last sentence only. */
function checkStyleOf(where: string, text: string, style: StyleConfig, need: Need): void {
	const normalized = normalizeForMatching(text);
	const sentences = normalized.split(/[.!?\u2026]+/u).map((part) => part.trim()).filter(filled);
	const last = sentences[sentences.length - 1] ?? normalized;
	const hit = (haystack: string, rules: readonly SafetyRule[]): SafetyRule[] =>
		rules.filter((rule) => filled(rule.phrase) && haystack.includes(normalizeForMatching(rule.phrase)));
	for (const rule of [...hit(normalized, style.therapyPhrases), ...hit(normalized, style.namedEmotionWords), ...hit(last, style.lessonEndingPhrases)]) {
		need(false, where + ':' + rule.ruleId);
	}
}

function normalizeForMatching(value: string): string {
	return value.toLowerCase().replace(/[\u2018\u2019\u201a\u201b\u2032`\u00b4]/gu, "'").replace(/\s+/gu, ' ').trim();
}

// STEP 4: Stray tokens (D47): in room copy, crisis copy and prompt copy, every {word} token is a known token for that slice (roomCopy.nameToken and cleanTimeToken; crisis.nameToken; promptCopy.maxNotesToken and maxNoteCharsToken). Any other brace token is a failure, so nothing reaches a renderer unreplaced.
function checkTokens(core: Core, need: Need): void {
	const { roomCopy: room, crisis, promptCopy: prompt } = core;
	const tokens = [room.nameToken, room.cleanTimeToken, crisis.nameToken, prompt.maxNotesToken, prompt.maxNoteCharsToken];
	need(tokens.every((token) => TOKEN_SHAPE.test(token)), 'tokens.shape');
	need(room.nameToken !== room.cleanTimeToken && prompt.maxNotesToken !== prompt.maxNoteCharsToken, 'tokens.distinct');
	// Shown text: after removing the tokens its renderer fills, no delimiter may remain.
	const shown = (where: string, text: string, known: readonly string[]): void =>
		need(!DELIMITER.test(known.reduce((rest, token) => rest.split(token).join(''), text)), 'tokens.stray.' + where);
	for (const key of keysOf(ROOM_LINE_KEYS)) {
		const fills = key === 'greet_character' || key === 'greet_user' ? [room.nameToken] : [];
		shown('room_copy.line.' + key, room.roomLines[key], fills);
	}
	for (const key of keysOf(GATE_PROMPT_KEYS)) shown('room_copy.gate.' + key, room.gatePrompts[key], []);
	shown('room_copy.introduction_template', room.introductionTemplate, [room.nameToken, room.cleanTimeToken]);
	shown('room_copy.close_summary_fallback', room.closeSummaryFallback, []);
	crisis.responderLines.forEach((line, i) => shown('crisis.responder_line_' + i, line, [crisis.nameToken]));
	crisis.stayClosingLines.forEach((line, i) => shown('crisis.stay_closing_line_' + i, line, [crisis.nameToken]));
	const crisisFixed = [crisis.resourceTitle, ...crisis.resourceLines, crisis.choicePromptText, crisis.resumeLabel, crisis.stayLabel];
	crisisFixed.forEach((text, i) => shown('crisis.fixed_copy_' + i, text, []));
	// Values pasted into a template must never carry a delimiter, or they could add a token (AUDIT #47).
	const pasted = [
		...core.catalog.core.map((p) => p.name), ...core.catalog.visitorPool.map((p) => p.name),
		...keysOf(CLEAN_TIMES).map((choice) => room.cleanTimePhrases[choice]), ...room.topicOptions
	];
	need(pasted.every((value) => !DELIMITER.test(value)), 'tokens.pasted_values');
	for (const [where, text] of promptTexts(core)) {
		const known = where === 'memory_instruction' ? [prompt.maxNotesToken, prompt.maxNoteCharsToken] : [];
		need((text.match(PROMPT_TOKEN) ?? []).every((token) => known.includes(token)), 'tokens.stray.prompt_copy.' + where);
	}
}

/** Every prompt copy string, named for rule ids. */
function promptTexts(core: Core): [string, string][] {
	const p = core.promptCopy;
	return [
		...p.styleGuardrails.map((text, i): [string, string] => ['style_guardrail_' + i, text]),
		...p.editorialChecks.map((text, i): [string, string] => ['editorial_check_' + i, text]),
		...keysOf(INTERACTIONS).map((key): [string, string] => ['interaction.' + key, p.interactionInstructions[key] ?? '']),
		...keysOf(SECTION_KEYS).map((key): [string, string] => ['heading.' + key, p.sectionHeadings[key] ?? '']),
		['scoring_rubric', p.scoringRubric], ['summary_instruction', p.summaryInstruction],
		['memory_instruction', p.memoryInstruction], ['expansion_instruction', p.expansionInstruction]
	];
}

// STEP 5: Prompt copy:
//   - every Interaction key present in interactionInstructions and every PromptSectionKey (including candidate, parent_share, heavy_share) in sectionHeadings, each non-empty
//   - no interaction instruction, guardrail or editorial check contains a sentence count: digits or number words followed by "sentence(s)", or hyphenated forms like "one-sentence" / "two-sentence"
//   - none contains "include a physical action" (case-insensitive), and none mentions any archetypeLabel value
//   - memoryInstruction forbids quoting the user and contains both maxNotesToken and maxNoteCharsToken; roomSpeakerLabel is non-empty
function checkPromptCopy(core: Core, need: Need): void {
	const p = core.promptCopy;
	for (const key of keysOf(INTERACTIONS)) need(filled(p.interactionInstructions[key] ?? ''), 'prompt_copy.interaction.' + key);
	for (const key of keysOf(SECTION_KEYS)) need(filled(p.sectionHeadings[key] ?? ''), 'prompt_copy.heading.' + key);
	need(p.styleGuardrails.length > 0 && p.styleGuardrails.every(filled), 'prompt_copy.style_guardrails');
	need(p.editorialChecks.length > 0 && p.editorialChecks.every(filled), 'prompt_copy.editorial_checks');
	need([p.scoringRubric, p.summaryInstruction, p.expansionInstruction].every(filled), 'prompt_copy.instructions');
	const labels = [...core.catalog.core, ...core.catalog.visitorPool].map((profile) => profile.archetypeLabel.toLowerCase()).filter(filled);
	for (const [where, text] of promptTexts(core)) {
		need(!SENTENCE_COUNT.test(text), 'prompt_copy.sentence_count.' + where);
		need(!PHYSICAL_ACTION.test(text), 'prompt_copy.physical_action.' + where);
		need(!labels.some((label) => text.toLowerCase().includes(label)), 'prompt_copy.archetype_label.' + where);
	}
	need(FORBIDS_QUOTING.test(p.memoryInstruction), 'prompt_copy.memory_forbids_quoting');
	need(p.memoryInstruction.includes(p.maxNotesToken) && p.memoryInstruction.includes(p.maxNoteCharsToken), 'prompt_copy.memory_tokens');
	need(filled(p.roomSpeakerLabel), 'prompt_copy.room_speaker_label');
}

// STEP 6: Crisis:
//   - responderSlug is core; responderLines, resourceLines and stayClosingLines are non-empty lists of non-empty lines
//   - no responderLines or stayClosingLines entry contains '\n' (each support beat stores its lines joined by '\n' and the renderer splits on '\n')
//   - resourceLines together contain "988", "741741", "1-800-662-4357" and "911"
//   - (Changed 2026-12-10, AUDIT Gate 4 D) they also contain the National Domestic Violence Hotline "1-800-799-7233" and its text line "88788"
//   - resourceTitle, choicePromptText, resumeLabel and stayLabel are non-empty; resumeLabel differs from stayLabel
function checkCrisis(core: Core, need: Need): void {
	const c = core.crisis;
	need(has(CORE_SLUGS, c.responderSlug), 'crisis.responder_core');
	for (const [name, lines] of [['responder_lines', c.responderLines], ['resource_lines', c.resourceLines], ['stay_closing_lines', c.stayClosingLines]] as const) {
		need(lines.length > 0 && lines.every(filled), 'crisis.' + name);
	}
	need([...c.responderLines, ...c.stayClosingLines].every((line) => !line.includes('\n')), 'crisis.no_newline_in_lines');
	const resources = c.resourceLines.join('\n');
	for (const number of HELPLINES) need(resources.includes(number), 'crisis.helpline.' + number);
	need([c.resourceTitle, c.choicePromptText, c.resumeLabel, c.stayLabel].every(filled), 'crisis.fixed_copy');
	need(c.resumeLabel.trim() !== c.stayLabel.trim(), 'crisis.labels_differ');
}

// STEP 7: Safety and style:
//   - crisisRules non-empty; every rule phrase lowercase and non-empty; ruleIds unique across safety and style
//   - emptyRuleId and overLengthRuleId non-empty and distinct from every other style ruleId
//   - (Changed 2026-12-10, AUDIT Gate 4 C2) every unless phrase and every all-of group phrase lowercase and non-empty, every all-of rule
//     has at least one group and no empty group, crisisAllOfRules ids join the uniqueness check, and no unless phrase sits inside its
//     own rule's phrase (that rule could never fire)
//   - (Changed 2026-12-10, AUDIT Gate 4 C2) normalization: deletedCharacters and alternateCharacters keys are single characters,
//     alternateCharacters values single lowercase letters, symbolWords keys non-empty and values lowercase words, countWord one
//     lowercase word (letters only), every rewrite's from and to lowercase and non-empty with to never containing from
//   - (Changed 2026-12-10, AUDIT Gate 4 C7) every skippableWords entry one lowercase word (letters only); every foldSuffixes key
//     lowercase letters with an integer value longer than the key, so a word never folds away; every foldKeepWords entry one lowercase
//     word (letters only); every all-of rule's withinWords,
//     when present, an integer >= 1
//   - (Changed 2026-12-11, AUDIT Gate 4 C8) every fuzzyWords and fuzzyKeepWords entry one lowercase word (letters only), and no word is in
//     both lists (a kept word would silence its own key word); fuzzyMinLetters is checked by tuning-validator.ts
function checkSafetyAndStyle(core: Core, need: Need): void {
	const { safety, style } = core;
	need(safety.crisisRules.length > 0, 'safety.crisis_rules');
	const rules = [
		...safety.crisisRules, ...safety.heavyRules, ...style.therapyPhrases, ...style.lessonEndingPhrases,
		...style.namedEmotionWords, ...style.promptEchoPhrases
	];
	for (const rule of rules) need(filled(rule.phrase) && rule.phrase === rule.phrase.toLowerCase() && filled(rule.ruleId), 'rules.phrase.' + rule.ruleId);
	const lower = (text: string): boolean => filled(text) && text === text.toLowerCase();
	for (const rule of [...safety.crisisRules, ...safety.heavyRules]) {
		need(rule.unless.every(lower), 'safety.unless.' + rule.ruleId);
		need(rule.unless.every((phrase) => !(' ' + rule.phrase + ' ').includes(' ' + phrase.trim() + ' ')), 'safety.unless_inside_phrase.' + rule.ruleId);
	}
	for (const rule of safety.crisisAllOfRules) {
		need(filled(rule.ruleId) && rule.groups.length > 0 && rule.groups.every((group) => group.length > 0 && group.every(lower)), 'safety.all_of.' + rule.ruleId);
		need(rule.unless.every(lower), 'safety.unless.' + rule.ruleId);
		need(Number.isInteger(rule.withinWords) && rule.withinWords >= 1, 'safety.all_of.within_words.' + rule.ruleId);
	}
	checkNormalization(safety.normalization, need);
	const ids = [...rules.map((rule) => rule.ruleId), ...safety.crisisAllOfRules.map((rule) => rule.ruleId)];
	need(unique(ids), 'rules.ids_unique');
	need(filled(style.emptyRuleId) && filled(style.overLengthRuleId) && style.emptyRuleId !== style.overLengthRuleId, 'style.fixed_rule_ids');
	need(!ids.includes(style.emptyRuleId) && !ids.includes(style.overLengthRuleId), 'style.fixed_rule_ids_distinct');
}

function checkNormalization(norm: SafetyNormalizationConfig, need: Need): void {
	const oneChar = (text: string): boolean => [...text].length === 1;
	need(norm.deletedCharacters.every(oneChar), 'safety.normalization.deleted_characters');
//         (Added 2026-12-12, AUDIT R12-1) lookalikeLetters map one character to one lowercase letter; blankLetters are single characters.
	need(Object.entries(norm.lookalikeLetters).every(([from, to]) => oneChar(from) && LOWER_LETTER.test(to)), 'safety.normalization.lookalike_letters');
	need(norm.blankLetters.every(oneChar) && norm.reversingCharacters.every(oneChar), 'safety.normalization.blank_letters');
	//     (Added 2026-12-12, AUDIT R13-1, R13-2) reversalEndCharacters are single characters; collapseKeepWords are lowercase words.
	need([norm.reversalEndCharacters, norm.embeddingOpenCharacters, norm.embeddingCloseCharacters, norm.isolateOpenCharacters, norm.isolateCloseCharacters].every((list) => list.every(oneChar)), 'safety.normalization.reversal_ends');
	//     (Added 2026-12-12, AUDIT R15-6) No character is in two direction lists, and every right-to-left opener is an embedding or isolate opener.
	const directionLists = [norm.reversingCharacters, norm.reversalEndCharacters, norm.embeddingOpenCharacters, norm.embeddingCloseCharacters, norm.isolateOpenCharacters, norm.isolateCloseCharacters];
	const directionChars = directionLists.flat();
	need(new Set(directionChars).size === directionChars.length && norm.rightToLeftCharacters.every((ch) => norm.embeddingOpenCharacters.includes(ch) || norm.isolateOpenCharacters.includes(ch)), 'safety.normalization.direction_lists');
	need(norm.collapseKeepWords.every((word) => LOWER_LETTERS.test(word)), 'safety.normalization.collapse_keep_words');
	//     (Added 2026-12-12, AUDIT R15-4) Each case-sensitive rewrite is a global Unicode pattern and reads as lowercase words.
	need(norm.caseSensitiveRewrites.every((rw) => rw.pattern.global && rw.pattern.unicode && rw.to.split(' ').every((word) => LOWER_LETTERS.test(word))), 'safety.normalization.case_sensitive_rewrites');
	need(Object.entries(norm.alternateCharacters).every(([from, to]) => oneChar(from) && LOWER_LETTER.test(to)), 'safety.normalization.alternate_characters');
	need(Object.entries(norm.symbolWords).every(([symbol, word]) => filled(symbol) && LOWER_WORDS.test(word)), 'safety.normalization.symbol_words');
	need(LOWER_LETTERS.test(norm.countWord), 'safety.normalization.count_word');
	need(LOWER_LETTERS.test(norm.amountWord) && norm.amountWord !== norm.countWord, 'safety.normalization.amount_word'); // (Added 2026-12-12, AUDIT R18-2)
	need(Number.isInteger(norm.thousandsGroupDigits) && norm.thousandsGroupDigits >= 2, 'safety.normalization.thousands_group_digits');
	need(Number.isInteger(norm.digitRunJoinMin) && norm.digitRunJoinMin >= 2, 'safety.normalization.digit_run_join_min');
	need(norm.countUnits.every((unit) => LOWER_LETTERS.test(unit)), 'safety.normalization.count_units');
	const okRewrite = (from: string, to: string): boolean => filled(from) && filled(to) && from === from.toLowerCase() && to === to.toLowerCase();
	need(norm.rewrites.every((rw) => okRewrite(rw.from, rw.to) && !(' ' + rw.to + ' ').includes(' ' + rw.from + ' ')), 'safety.normalization.rewrites');
	need(norm.skippableWords.every((word) => LOWER_LETTERS.test(word)), 'safety.normalization.skippable_words');
	const okFold = ([suffix, min]: readonly [string, number]): boolean => LOWER_LETTERS.test(suffix) && Number.isInteger(min) && min > suffix.length;
	need(Object.entries(norm.foldSuffixes).every(okFold), 'safety.normalization.fold_suffixes');
	need(norm.foldKeepWords.every((word) => LOWER_LETTERS.test(word)), 'safety.normalization.fold_keep_words');
	need([...norm.fuzzyWords, ...norm.fuzzyKeepWords].every((word) => LOWER_LETTERS.test(word)), 'safety.normalization.fuzzy_words');
	need(norm.fuzzyWords.every((word) => !norm.fuzzyKeepWords.includes(word)), 'safety.normalization.fuzzy_keep_words');
}

// STEP 8: Intake options: cleanTimeOptions lists every CleanTimeChoice exactly once and moodOptions every MoodChoice exactly once, each label non-empty.
function checkIntakeOptions(core: Core, need: Need): void {
	const { cleanTimeOptions, moodOptions } = core.intakeOptions;
	const exactlyOnce = (values: readonly string[], all: readonly string[]): boolean => values.length === all.length && unique(values) && all.every((v) => values.includes(v));
	need(exactlyOnce(cleanTimeOptions.map((o) => o.value), keysOf(CLEAN_TIMES)), 'intake.clean_time_options');
	need(exactlyOnce(moodOptions.map((o) => o.value), keysOf(MOODS)), 'intake.mood_options');
	need([...cleanTimeOptions, ...moodOptions].every((option) => filled(option.label)), 'intake.labels');
//         (Added 2026-12-12, AUDIT R9-2) crisisFallback names one listed clean time and one listed mood.
//         (Changed 2026-12-12, AUDIT R10-3) unsaidMood is listed, and the fallback is the "rather not say" pair: mood === unsaidMood and a
//         clean time whose spoken phrase is '', so nothing made up reaches a prompt.
	const { crisisFallback: fallback, unsaidMood } = core.intakeOptions;
	need(moodOptions.some((o) => o.value === unsaidMood), 'intake.unsaid_mood');
	need(cleanTimeOptions.some((o) => o.value === fallback.cleanTime) && moodOptions.some((o) => o.value === fallback.mood), 'intake.crisis_fallback');
	need(fallback.mood === unsaidMood && core.roomCopy.cleanTimePhrases[fallback.cleanTime] === '', 'intake.crisis_fallback_unsaid');
}

// (Added 2026-12-11, AUDIT X1) Input limit copy: usedToken and maxToken are distinct, non-empty and each appears exactly once in counterTemplate;
// overLimitLine is non-empty and holds neither token. Run by STEP 9 with config.inputLimits.
function checkInputLimitCopy(copy: InputLimitsCopyConfig, need: Need): void {
	const once = (token: string): boolean => filled(token) && copy.counterTemplate.split(token).length === 2;
	need(once(copy.usedToken) && once(copy.maxToken) && copy.usedToken !== copy.maxToken, 'input_limits.counter_template');
	need(filled(copy.overLimitLine) && !copy.overLimitLine.includes(copy.usedToken) && !copy.overLimitLine.includes(copy.maxToken), 'input_limits.over_limit_line');
}

// STEP 9: Collect every failing rule id, then return CONTENT_INVALID with the list, or ok when none failed.
export function validateContent(config: BuiltConfig): Result<void, BootErrorCode> {
	const failed: string[] = [];
	const need: Need = (ok, ruleId) => {
		if (!ok) failed.push(ruleId);
	};
	for (const check of [checkCharacters, checkSeats, checkRoomCopy, checkTokens, checkPromptCopy, checkCrisis, checkSafetyAndStyle, checkIntakeOptions]) {
		check(config.core, need);
	}
	checkInputLimitCopy(config.inputLimits, need); // AUDIT X1
	if (failed.length === 0) return { ok: true, value: undefined };
	const ruleIds = [...new Set(failed)];
	return { ok: false, error: { code: 'CONTENT_INVALID', message: 'content rules failed: ' + ruleIds.join(', '), retryAfterMs: null } };
}

