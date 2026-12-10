// FILE: src/wiring/content/topics.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the topic options the person picks from.
// ALLOWED IMPORTS: src/contracts/character.ts, src/contracts/config.ts, src/contracts/beat.ts, src/contracts/intake.ts (types only)
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: readonly string[] (RoomCopyConfig.topicOptions), 1..12 unique non-empty options
// STATUS: TRANSLATED

import type { RoomCopyConfig } from '../../contracts/config';

// STEP 1: The ten topic strings from the old app, carried verbatim (including "Staying clean when everything falls apart").
// Source: TOPIC_OPTIONS in the old app/src/routes/meeting/[id]/+page.svelte.
export const topicOptions: RoomCopyConfig['topicOptions'] = [
	'Staying clean when everything falls apart',
	"People who don't understand what we've been through",
	'Trusting yourself again',
	'The difference between being alone and being lonely',
	"When the people closest to you don't believe you've changed",
	'Dealing with the things you did',
	'Finding reasons to stay',
	'Coming back after relapse',
	'The people we lost',
	'When staying clean feels harder than using'
];
// STEP 2: Order is display order; choose_topic requires an exact match, so editing a string never breaks a stored meeting (the meeting stores the chosen text).
