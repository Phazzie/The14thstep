// FILE: src/wiring/content/visitors.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the visitor pool the guest seats are drawn from.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: readonly CharacterProfile[] with tier visitor, slugs visitor-<key>, length >= MeetingFlowConfig.visitorSeatCount (v1 1), checked by tuning-validator.ts
// STATUS: TRANSLATED

import type { CharacterProfile } from '../../contracts/character';

// STEP 1: One CharacterProfile per visitor, same field rules as characters.data.ts, slug visitor-<lowercase key>.
// STEP 2: Values carried over verbatim from the old repo's visitor definitions; three real voiceExamples each; nothing invented.
// Source: old app/src/lib/core/characters.ts visitor pools (VISITOR_NAME_POOL, VISITOR_ARCHETYPES, VISITOR_WOUNDS,
// VISITOR_CONTRADICTIONS, VISITOR_LIES, VISITOR_DISCOMFORT_REGISTERS, VISITOR_PROGRAM_RELATIONSHIPS, VISITOR_LOST_THINGS,
// VISITOR_VOICE_EXAMPLE_SETS, VISITOR_COLORS, VISITOR_CLEAN_TIMES) and character-selector.ts, whose generated visitors
// all used voice 'Concrete, specific, emotionally raw.' and quirk 'Looks down before saying hard truths.'.
// The old app drew each field at random per meeting; here each pool value is pinned into one fixed profile (four
// profiles, one per complete voice-example set). Which values sit together is an editorial pairing for the owner to
// review; no line was written new. avatarInitials = first two letters of the name, as the old app did.
export const visitorPool: readonly CharacterProfile[] = [
	{
		schemaVersion: 1,
		slug: 'visitor-danny',
		tier: 'visitor',
		name: 'Danny',
		wound: 'lost custody last month',
		contradiction: 'wants connection but pushes everyone away',
		lie: 'If I sound fine, maybe I do not have to admit how bad it got.',
		voiceNotes: 'Concrete, specific, emotionally raw.',
		voiceExamples: [
			'I keep saying I am fine like that word still means something.',
			'I know exactly where the lie starts and I still catch myself halfway through it.',
			'I came in here wanting to leave and I am still here, so that has to count for something.'
		],
		discomfortRegister: 'Voice gets flatter the closer they get to the truth.',
		programRelationship: 'Does not trust the room yet, but keeps showing up because being alone is worse.',
		lostThing: 'custody time, steady sleep, and the feeling of being welcome at home',
		quirk: 'Looks down before saying hard truths.',
		archetypeLabel: 'The Newcomer',
		cleanTimeLabel: '6 days barely holding on',
		colorToken: '#EF4444',
		avatarInitials: 'Da',
		actionLines: []
	},
	{
		schemaVersion: 1,
		slug: 'visitor-keisha',
		tier: 'visitor',
		name: 'Keisha',
		wound: 'best friend overdosed this year',
		contradiction: 'gives perfect advice they never follow',
		lie: 'If I disappear first, nobody gets to leave me.',
		voiceNotes: 'Concrete, specific, emotionally raw.',
		voiceExamples: [
			'Everybody says one day at a time and I am over here trying to survive the next hour.',
			'I can hear myself making excuses while I am making them.',
			'I do not need a miracle tonight. I need to not disappear.'
		],
		discomfortRegister: 'Laughs once with no joy in it, then grips the coffee cup harder.',
		programRelationship: 'Wants what the room has, resents how slowly it comes.',
		lostThing: 'months they cannot get back and the version of them that used to feel easy',
		quirk: 'Looks down before saying hard truths.',
		archetypeLabel: 'The Relapse',
		cleanTimeLabel: 'relapsed 11 days back',
		colorToken: '#3B82F6',
		avatarInitials: 'Ke',
		actionLines: []
	},
	{
		schemaVersion: 1,
		slug: 'visitor-ray',
		tier: 'visitor',
		name: 'Ray',
		wound: 'sleeping in a car right now',
		contradiction: 'seems tough but one thing cracks them open',
		lie: 'If I keep moving, nobody gets close enough to see how scared I am.',
		voiceNotes: 'Concrete, specific, emotionally raw.',
		voiceExamples: [
			'I got real good at acting normal right up until my life fell through the floor.',
			'I want help and I hate that those two words fit in the same mouth.',
			'I am tired of calling fear a plan.'
		],
		discomfortRegister: 'Looks at the floor, starts twice, then says the part they were trying to skip.',
		programRelationship: 'Needs structure and hates needing it.',
		lostThing: 'a job they liked, people who answered the phone, and any clean sense of time',
		quirk: 'Looks down before saying hard truths.',
		archetypeLabel: 'The Quiet One',
		cleanTimeLabel: '19 days still shaky',
		colorToken: '#22C55E',
		avatarInitials: 'Ra',
		actionLines: []
	},
	{
		schemaVersion: 1,
		slug: 'visitor-tina',
		tier: 'visitor',
		name: 'Tina',
		wound: 'family cut them off completely',
		contradiction: 'hates the program but keeps showing up',
		lie: 'I can keep one foot out the door and still call this honest.',
		voiceNotes: 'Concrete, specific, emotionally raw.',
		voiceExamples: [
			'I keep showing up mad and somehow that still counts as showing up.',
			'I know how to leave before anybody can ask the real question.',
			'I am trying not to confuse shame with truth tonight.'
		],
		discomfortRegister: 'Shoulders tense, eyes drift to the door, then they stay and finish the sentence.',
		programRelationship: 'Still testing whether honesty here gets used against them.',
		lostThing: 'trust from family, a place to land, and the story they told about who they were',
		quirk: 'Looks down before saying hard truths.',
		archetypeLabel: 'The Angry One',
		cleanTimeLabel: '2 months white-knuckling',
		colorToken: '#F97316',
		avatarInitials: 'Ti',
		actionLines: []
	}
];
// STEP 3: If the old repo has fewer complete visitors than visitorSeatCount, Gate 3 stops and asks the owner for profiles rather than writing them.
// Four complete profiles exist (one per old voice-example set), more than the v1 visitorSeatCount of 1. The old app
// had no visitor action lines, so every visitor has [] and never gets an action beat.
// STEP 4: A seated visitor's profile is snapshotted into Roster.visitorProfiles at creation, so editing this file never changes a meeting already started.
