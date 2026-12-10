// FILE: src/domain/intent-guard.ts
// LAYER: 1 - Domain
// PURPOSE: Check that one user intent fits the current beat of the meeting.
// ALLOWED IMPORTS: ../contracts/intents.ts, ../contracts/meeting.ts, ../contracts/beat.ts, ../contracts/result.ts, ../contracts/errors.ts
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: intent: UserIntent; state: MeetingState
// OUTPUTS: Result<void, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>
// STATUS: AUDITED

// SIGNATURE: guardIntent(intent: UserIntent, state: MeetingState): Result<void, Extract<DomainErrorCode, 'STALE_BEAT' | 'WRONG_BEAT_KIND' | 'PASS_NOT_ALLOWED' | 'MEETING_FINISHED' | 'NOT_IN_CRISIS'>>

// STEP 1: Order of checks: the workflow looks up a stored outcome by ClaimKey first (a double click, a lost response, a repeat Stay press) and replays it; this guard runs only when no outcome is stored.
// STEP 2: status 'finished' (a completed plan or a Stay close): every intent -> MEETING_FINISHED. This is the only place MEETING_FINISHED comes from; beat-resolver serves the finished beat and never returns it.
// STEP 3: ask_for_help: allowed while not finished; no beat id needed. While crisis.active is already true it is still ok: the workflow sees crisis.active and replays without a commit. After a resume, a new press enters a new crisis with new beat ids (beat-id.crisisSupportId uses the next supportCount).
// STEP 4: expand_share: shape-only here; ok in every non-finished state. expand-share.ts checks the entry, crisis.active and expansionAttemptedEntryIds itself and returns EXPANSION_NOT_ALLOWED, so the message is specific.
// STEP 5: advance: expectedBeatId null is valid only when activeBeat is null; otherwise expectedBeatId must equal activeBeat.id -> else STALE_BEAT. Advancing a user_gate that is not autoPass, a topic_choice or a crisis_choice -> WRONG_BEAT_KIND (those wait for the person).
// STEP 6: Every other intent: expectedBeatId must equal activeBeat?.id -> else STALE_BEAT.
// STEP 7: introduce: active beat must be user_gate gate 'introduction' -> else WRONG_BEAT_KIND.
// STEP 8: share: active beat must be user_gate gate 'share' with autoPass false -> else WRONG_BEAT_KIND.
// STEP 9: pass: user_gate gate 'introduction' -> PASS_NOT_ALLOWED; gate 'share' -> ok; any other kind -> WRONG_BEAT_KIND.
// STEP 10: choose_topic: active beat must be topic_choice -> else WRONG_BEAT_KIND. (Topic validity is user-text-validator.ts.)
// STEP 11: resume_meeting / stay_with_support: crisis.active false -> NOT_IN_CRISIS; active beat not crisis_choice -> WRONG_BEAT_KIND.
// STEP 12: No text is inspected here; the guard never sees or logs the person's words.
