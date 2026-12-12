// FILE: src/wiring/content/safety-phrases-heavy.data.ts
// LAYER: 5 - Composition root
// PURPOSE: Hold the heavy rules that call for a chair acknowledgment without the crisis script.
// ALLOWED IMPORTS: src/contracts/config.ts (types only); ./safety-rule-builder.ts
// FORBIDDEN IMPORTS: every package; every other src/ layer; process.env
// INPUTS: none (static data)
// OUTPUTS: heavyRules (SafetyPhraseRule[]), joined into SafetyConfig.heavyRules by safety-phrases.data.ts
// STATUS: TRANSLATED
// NOTE: Added 2026-12-10 (AUDIT Gate 4 C2): moved out of safety-phrases.data.ts unchanged, which outgrew 250 lines.

import type { SafetyPhraseRule } from '../../contracts/config';
import { phraseRules } from './safety-rule-builder';

// STEP 1: heavyRules (ruleId heavy.<slug>): the old app/src/lib/core/meeting.ts HEAVY_DISCLOSURE_KEYWORDS ('trafficking' written in its word forms) plus relapse words, someone else's overdose or death, losses, violence, legal trouble. A past overdose of the person's own ("i overdosed in 2019") is heavy, and relapse and breakup words are narrowed to disclosures, so the topic "Coming back after relapse", "I've never had a relapse" and "she left me a voicemail" stay normal. No heavy rule has unless phrases yet.
export const heavyRules: readonly SafetyPhraseRule[] = phraseRules('heavy', [
	'custody', 'prison', 'jail', 'jailed', 'trafficked', 'trafficking', 'sleeping in my car', 'sleeping in a car', 'relapsed',
	'relapsing', 'i had a relapse', 'my relapse', 'assault', 'assaulted', 'locked up', 'homeless', 'evicted', 'kicked out',
	'used again', 'using again', 'picked up again', 'i slipped', 'got high', 'drank again', 'drinking again', 'overdose', 'overdosed',
	'passed away', 'who died', 'just died', 'has died', 'had died', 'he died', 'she died', 'they died', 'kid died',
	'mom died', 'dad died', 'mother died', 'father died', 'son died', 'daughter died', 'brother died', 'sister died', 'friend died',
	'wife died', 'husband died', 'baby died', 'grandma died', 'grandmother died', 'funeral', 'got killed', 'was killed',
	'were killed', 'killed my', 'murdered', 'lost my job', 'lost my mom', 'lost my dad', 'lost my mother', 'lost my father',
	'lost my son', 'lost my daughter', 'lost my brother', 'lost my sister', 'lost my best friend', 'lost my husband', 'lost my wife',
	'lost my partner', 'lost my baby', 'lost my kids', 'lost my house', 'lost my home', 'lost everything', 'took my kids', 'cps',
	'raped', 'rape', 'molested', 'molester', 'molestation', 'abused me', 'was abused', 'abusive', 'beat me up', 'miscarriage',
	'cancer', 'diagnosed', 'divorce', 'divorced', 'divorcing', 'left me for', 'wife left', 'husband left', 'girlfriend left',
	'boyfriend left', 'partner left', 'walked out on me', 'arrested', 'a warrant', 'warrant out', 'my dui', 'a dui',
	'end of my rope' // (Added 2026-12-12, AUDIT R18-4)
]);
