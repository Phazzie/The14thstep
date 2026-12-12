# BLUEPRINT.md — The 14th Step (clean rebuild)

Status: Gate 2 (skeletons). Contracts locked 2026-11-05. No executable code exists yet.
Branch: the rebuild branch only (see Section 7). Old app: `Phazzie/The14thstep`, folder `app/`, read as reference only.

How to read this file: Section 0 is the system as data. Sections 1–5 list every file in each layer with one-line purpose,
inputs and outputs. Section 6 is the dependency audit matrix. Section 7 is Phase 0 notes, assumptions and open decisions.
Each file's own header and STEP comments are the detailed spec; this file is the index and the reasons.

---

## Section 0 — System as data

### 0.1 Contracts (Gate 1, locked)

| File | Holds |
|---|---|
| `result.ts` | `Result<T,E>`, `Failure<E>{code, message, retryAfterMs}` |
| `ids.ts` | MeetingId, ViewerId, EntryId, NoteId, LeaseToken (UUID v4), MeetingSeed (64 hex), EpochMs, BeatId format |
| `character.ts` | CoreCharacterSlug (6), VisitorSlug, CharacterProfile (schemaVersion 1, voiceExamples 3-tuple), SeatRole, RosterSeat, Roster |
| `intake.ts` | CleanTimeChoice (8), MoodChoice (8), RawIntakeForm (all unknown), UserIntake, IntakeIssue |
| `beat.ts` | MeetingPhase, Interaction (14), RoomLineKey (9), GatePromptKey (4), ConditionKey (3), SpeakerRule, PlannedStep, Beat, PendingHeavyAck |
| `safety.ts` | SafetyLevel, SafetyAssessment, CrisisTrigger, CrisisState |
| `quality.ts` | QualityScore, StyleViolation, SkipReason, GateVerdict |
| `transcript.ts` | Speaker, EntryKind, TranscriptEntry, DraftEntry, BeatOutcome |
| `memory.ts` | MemoryNoteKind, DraftNote, MemoryNote |
| `prompt.ts` | PromptPurpose (5), PromptRequest |
| `meeting.ts` | MeetingStatus, GateOutcomeFact, MeetingState, MeetingRecord, BeatClaimResult, ClaimKey |
| `intents.ts` | UserIntent (9 kinds) |
| `snapshot.ts` | SeatView, EntryView, ComposerMode, CrisisPanelView, RoomSnapshot, RoomEvent |
| `errors.ts` | Storage, Ai, Clock, Random, Identity, Broadcast, Telemetry, Domain, Workflow, Boot error codes |
| `config.ts` | Every config slice (flow, pauses, quality, safety, style, crisis, room copy, prompt copy, limits, lease, ai calls, intake options, seed hash, adapter slices) |
| `workflows.ts` | RoomActions (the 5 bound actions), StartMeetingValue, IntentValue, ListMemoryValue, ForgetMemoryValue, WorkflowDeps |
| `boot.ts` | AppMode, AppEnvironment, BuiltConfig, AppServices, RequestLocals |
| `test-controls.ts` | Fixture scenario names and the fake-only control handles (TestServices) |
| `index.ts` | Type re-exports |
| `../app.d.ts` | SvelteKit's App.Locals = RequestLocals (framework bridge, no shape of its own) |
| `seams/meeting-store.ts` | MeetingStoreSeam, CommitBeatInput (incl. skipOutcomes), CommitBeatValue, ClaimBeatInput |
| `seams/memory-store.ts` | MemoryStoreSeam |
| `seams/ai.ts` | AiSeam |
| `seams/clock.ts` | ClockSeam |
| `seams/random.ts` | RandomSeam |
| `seams/identity.ts` | IdentitySeam |
| `seams/broadcast.ts` | BroadcastSeam, BroadcastStream |
| `seams/telemetry.ts` | TelemetrySeam, TelemetryEvent, TelemetryEventName |

### 0.2 Seams (the only doors to the outside)

| Seam | Methods | Fake | Real |
|---|---|---|---|
| MeetingStoreSeam | createMeeting, loadMeeting, loadTranscript, loadEntry, loadOutcome, claimBeat, releaseClaim, commitBeat | in-memory-meeting-store | postgres-meeting-store (+ postgres-beat-commit, postgres-row-codec) |
| MemoryStoreSeam | listNotes, saveMeetingNotes, markNotesUsed, deleteAllNotes | in-memory-memory-store | postgres-memory-store |
| AiSeam | generateText, scoreShare, extractNotes | fixture-ai | xai-ai (+ xai-response-parser) |
| ClockSeam | now | fixed-clock | system-clock |
| RandomSeam | newId, newSeed | sequence-random | crypto-random |
| IdentitySeam | resolveViewer, issueCredential | fixed-identity | signed-cookie-identity |
| BroadcastSeam | publish | recording-broadcast | sse-broadcast (one per HTTP request) |
| TelemetrySeam | record | recording-telemetry | console-telemetry |

### 0.3 The meeting loop (one beat per HTTP request)

1. The browser POSTs an intent to `/meeting/[meetingId]/intent`. The route resolves the viewer from the cookie, opens an SSE
   response, builds a per-request `BroadcastSeam`, and calls `RoomActions.handleIntent`.
2. `handle-intent.ts` loads the meeting, compares `ownerId` (a stranger gets `MEETING_NOT_FOUND`), checks the intent against
   `state.activeBeat` with `intent-guard.ts`, and routes to one workflow.
3. For `advance`: if `activeBeat` is null, resolve the beat at the cursor and commit it first (persist before broadcast).
   Then run it: fast beats (room lines, actions, crisis script) commit with `recordOutcomeWithoutClaim`; slow beats
   (character shares, close summary, expansion) claim a lease, call the model, and commit with `completeClaim`.
4. Every commit computes the next state in `beat-completion.ts`, resolves and stores the next `activeBeat` in the same
   commit, then `commit-then-broadcast.ts` publishes `entries_committed` and `beat_changed` only after storage says ok.
5. The browser renders, waits `beat.pauseAfterMs` (cosmetic), and POSTs `advance` with `expectedBeatId`. A user gate stops the
   loop until the person speaks, passes, picks a topic, or asks for help.
6. Replays (double click, second tab, lost response) find the stored outcome by `ClaimKey` and return `replayed: true`.

### 0.4 The locked beat sequence (written once by `plan-builder.ts`)

Square brackets mark a step that may be absent: seeded chance (decided at creation) or a runtime condition (decided when the
cursor reaches it). `order` is the seeded speaking order of every non-chair seat: the five non-chair core seats plus
`visitorSeatCount` visitors, `roundSeatCount` seats in all (v1 6, so `order[0..5]`, one visitor). Boot rejects any config
where visitorSeatCount ≠ roundSeatCount − 5. Across rounds 1 to 3 every seat in `order` gives exactly one `respond_to`
share, two per round, as the table below shows.
Seed labels are exactly the `SeedLabel` union in `beat.ts`: speaking_order, visitors, greet_character, crosstalk,
action_line, action_index, hard_question, asker. The asker's candidates are the non-chair seats in speaking order minus
the speaker of the next planned step; an empty list (or empty hardQuestionSlugs) is PLAN_INVALID.

| Phase | Steps |
|---|---|
| opening | room_line `empty_chair` → marcus `opening` → room_line `moment_of_silence` → room_line `reading_setup` → chrystal `reading` |
| introductions | room_line `introductions_header` → each seat `introduction` (seat order), each followed by [room_line `greet_character`, 50%] → room_line `room_settles` → user_gate `introduction` (prompt `introduce`, no pass) → room_line `greet_user` → [cond `user_is_newcomer` → room_line `newcomer_nod`] |
| topic | marcus `topic_ask` → topic_choice → marcus `topic_ack` |
| round_1 | order[0] `respond_to` → [order[1] `crosstalk`, 40%] → [action, 30%] → order[1] `respond_to` → user_gate share `what_comes_up` |
| round_2 | parallel_story_or(order[2]) `respond_to` → [order[3] `crosstalk`, 40%] → order[3] `respond_to` → seeded asker `question` → user_gate share `how_does_this_land` → [cond `hard_question_due` → seeded meechie/marcus `hard_question`] |
| round_3 | order[4] `respond_to` → [action, 30%] → order[5] `respond_to` → marcus `respond_to` → user_gate share `anything_before_close` |
| closing | [cond `user_last_turn_meaningful` → marcus `reflect_back`] → marcus `closing` → heather `goodbye` → room_line `keep_coming_back` → last_non_chair_speaker `farewell` → close_meeting → finished |

Interrupts that do not change the plan:
- **Heavy share.** A user share classified `heavy` sets `pendingHeavyAck`. The resolver serves a chair `heavy_ack` beat at
  that cursor before the planned step, then clears it (skipped too if the chair is skipped).
- **Crisis.** A share or intake classified `crisis`, or the `ask_for_help` intent, saves `resumeCursor`, sets status
  `in_crisis`, and serves `crisis_support` (scripted lines from `crisis-script.data.ts`) then `crisis_choice`. Resume
  returns to `resumeCursor`. Stay ends the meeting gently in the same commit: scripted `stayClosingLines`, status
  `finished`, `closeReason: 'stayed_with_support'`, no AI summary and no memory extraction (default; see 7.3).
  `resourcesExpanded` never turns off once on, and the helpline numbers are visible on every page at all times.
  Crisis-flagged shares, crisis scripts and non-normal intake text never enter any prompt.
  Every CrisisState field has one meaning, written in `safety.ts`; only `crisis-transition.ts` changes them.
- **Listening only.** The introduction gate still runs (a name is required, no pass). Share gates are served with
  `autoPass: true` and the server records `auto_passed` on the next advance; the composer never opens.
- **Tell me more.** `expand_share{entryId}` on a character share runs once per entry under the claim key from
  `beat-id.expansionClaimId` and adds one `expansion` entry under its parent. Added or rejected, the parent goes into
  `expansionAttemptedEntryIds`, so the button disappears either way. Allowed only outside crisis and before `finished`.

### 0.5 Failure policy for generated text

| Model result | Meeting effect |
|---|---|
| Transient (`AI_TIMEOUT`, `AI_RATE_LIMITED`, `AI_UNAVAILABLE`) | Release the claim; return `BEAT_RETRYABLE` with `retryAfterMs`. The beat stays active. Nothing is written. |
| `AI_REFUSED`, `AI_EMPTY`, `AI_MALFORMED`, or quality rejected after `maxCandidatesPerBeat` | Commit `character_skipped{reason}`; advance the cursor. Nothing is shown for that character. |
| `AI_AUTH_FAILED` / `AI_BAD_REQUEST` | Release the claim; return `SERVICE_UNAVAILABLE`; record telemetry. |
| Close summary fails or is rejected | Use `RoomCopyConfig.closeSummaryFallback`. The meeting always finishes. |
| Memory extraction fails | Save no notes. The meeting still finishes. |

### 0.6 What moved since the old app

| Old app | Rebuild |
|---|---|
| `routes/meeting/+page.svelte` (1,295 lines) owns the sequence, timers and branching | Server owns the plan (`plan-builder`) and the next beat (`beat-resolver`); the page only renders and asks for the next beat |
| Intake answers ride in the URL | Intake is stored with the meeting, server-side; the URL holds only the meeting id |
| Character slug and database UUID both used as identity | Slug is the only identity; characters are data in `src/wiring/content/` |
| Share route 1,123 lines, DB adapter 1,275 lines | No file over 250 executable lines; one responsibility each |
| Free-text clean time | A choice list (`CleanTimeChoice`) |
| Crisis copy partly model-written | Crisis copy is a scripted data file, reviewed by the owner |
| Retries and double clicks could duplicate shares | Beat claims with leases, compare-and-set versions, stored outcomes |
| Admin and character editing paths | No admin panel in v1 |

---

## Section 1 — Domain (Layer 1, `src/domain/`)

Pure functions. Inputs are contract types and config slices; outputs are contract types or `Result<_, DomainErrorCode>`.
No seams, no clock, no randomness except the stored seed through `seeded-choice.ts`.

| File | Purpose | Inputs | Outputs |
|---|---|---|---|
| `seeded-choice.ts` | Derive a stable, replayable pick from the stored meeting seed. | MeetingSeed, label, SeedHashConfig, MeetingFlowConfig.chanceScale | `pickIndex`, `roll`, `shuffle` |
| `intake-validator.ts` | Turn an untrusted setup form into a stored UserIntake or a list of field issues. | RawIntakeForm, LimitsConfig, IntakeOptionsConfig | `{intake}` or `{issues}` |
| `user-text-validator.ts` | Validate one untrusted text field carried by a user intent. | unknown, LimitsConfig, RoomCopyConfig | Result<string, DomainErrorCode> |
| `roster-builder.ts` | Build the fixed seating for one meeting, including its seeded speaking order. | CharacterCatalog, MeetingFlowConfig, seed, SeedHashConfig | Roster |
| `plan-builder.ts` | Write the full ordered step list for one meeting from the locked beat sequence. | Roster, seed, listeningOnly, MeetingFlowConfig, SeedHashConfig, catalog action counts | PlannedStep[] |
| `beat-id.ts` | Format the stable beat id for one moment of one meeting. | cursor, BeatKind, subject | BeatId |
| `condition-evaluator.ts` | Decide whether a conditional plan step applies, using only persisted facts. | ConditionKey, MeetingRecord facts, MeetingFlowConfig | boolean |
| `speaker-rule-resolver.ts` | Decide which seated character speaks for one speaker rule. | SpeakerRule, state, latest meaningful user text, MeetingFlowConfig, next planned speaker | CharacterSlug |
| `beat-resolver.ts` | Resolve the step at the cursor into the one beat the room shows next. | MeetingRecord, latest meaningful user text, MeetingFlowConfig, PauseConfig | Beat |
| `beat-completion.ts` | Compute the next meeting state after one plan beat reaches its terminal outcome. | MeetingState, Beat, BeatOutcome, new entries, now, MeetingFlowConfig | MeetingState (version unchanged; commit-then-broadcast stamps it) |
| `crisis-transition.ts` | Apply one crisis lifecycle transition to meeting state. | MeetingState, CrisisTrigger or choice, now | MeetingState |
| `intent-guard.ts` | Check that one user intent fits the current beat of the meeting. | UserIntent, MeetingState | Result<void, DomainErrorCode> |
| `safety-classifier.ts` | Classify user text as normal, heavy or crisis by configured phrase rules. | text, SafetyConfig | SafetyAssessment |
| `safety-normalizer.ts` | Turn user text or a safety phrase into the word forms the safety classifier matches against. | text, SafetyNormalizationConfig | text forms |
| `safety-scan.ts` | Classify user text of any length within a bounded amount of work (AUDIT X1). | text, SafetyConfig, LimitsConfig | SafetyAssessment |
| `style-checker.ts` | List every style rule a generated share breaks before it may be scored. | text, StyleConfig | StyleViolation[] |
| `quality-gate.ts` | Decide whether a scored, style-checked share may enter the room. | QualityScore, StyleViolation[], QualityGateConfig | GateVerdict |
| `prompt-sections.ts` | Render titled prompt sections in a fixed order, leaving out any empty section entirely. | section map, PromptCopyConfig.sectionHeadings | string |
| `transcript-context.ts` | Turn transcript entries into the labelled context lines a prompt may see. | TranscriptEntry[], Roster, LimitsConfig | string |
| `character-share-prompt.ts` | Build the generation request for one character's share at one beat. | profile, interaction, context, intake facts, topic, notes, PromptCopyConfig, AiCallConfig | PromptRequest |
| `quality-score-prompt.ts` | Build the scoring request that judges one candidate share against its character. | profile, candidate, PromptCopyConfig, AiCallConfig | PromptRequest |
| `close-summary-prompt.ts` | Build the request for the closing reflection the person reads after the meeting. | transcript context, topic, PromptCopyConfig, AiCallConfig | PromptRequest |
| `memory-extraction-prompt.ts` | Build the request that drafts paraphrased memory notes from a finished meeting. | transcript context (characters only + user themes), PromptCopyConfig, AiCallConfig | PromptRequest |
| `expansion-prompt.ts` | Build the request that lets one character say more about a share they just gave. | profile, parent entry, context, PromptCopyConfig, AiCallConfig | PromptRequest |
| `memory-note-filter.ts` | Drop drafted memory notes that quote the person or leak their intake text. | DraftNote[], user texts, UserIntake, LimitsConfig | DraftNote[] |
| `room-line-renderer.ts` | Render one scripted room line with its name tokens filled in. | RoomLineKey, subject name, display name, RoomCopyConfig | string |
| `introduction-composer.ts` | Compose the person's introduction line from the configured template. | UserIntake, RoomCopyConfig | string |
| `crisis-copy-renderer.ts` | Render the owner-written crisis copy the person sees, filled with their name. | display name, CrisisState, CrisisScriptConfig | lines + CrisisPanelView |
| `meeting-factory.ts` | Assemble a brand-new meeting record at state version 0. | ids, seed, now, UserIntake, Roster, PlannedStep[] | MeetingRecord |
| `snapshot-projector.ts` | Project a stored meeting into the only view the browser may see. | MeetingRecord, TranscriptEntry[], CharacterCatalog, RoomCopyConfig, CrisisScriptConfig | RoomSnapshot |

## Section 2 — Application (Layer 2, `src/application/`)

Each workflow takes `deps: Pick<WorkflowDeps, ...>` naming only what it uses, plus a per-request `BroadcastSeam` where it
publishes. Every workflow returns `Result<_, WorkflowErrorCode>`.

| File | Purpose | Seams | Output |
|---|---|---|---|
| `start-meeting.ts` | Create a meeting from a validated setup form. | meetings, random, clock, telemetry | StartMeetingValue |
| `load-room.ts` | Return the room snapshot for the meeting's owner. | meetings | RoomSnapshot |
| `handle-intent.ts` | Route one owner-checked intent to its workflow. | meetings | IntentValue |
| `advance-room.ts` | Run the active beat, persisting a freshly resolved beat first when none is stored. | meetings, clock | IntentValue |
| `run-character-beat.ts` | Produce one quality-gated character share under a beat claim. | ai, meetings, memory, clock, random, telemetry | BeatOutcome + entries |
| `run-scripted-beat.ts` | Turn a room line or action beat into transcript entries without a model. | none | BeatOutcome + entries |
| `submit-introduction.ts` | Record the person's introduction at the introduction gate. | meetings, clock, random | IntentValue |
| `submit-user-share.ts` | Record the person's spoken share at a share gate. | meetings, clock, random, telemetry | IntentValue |
| `pass-user-gate.ts` | Record a pass (or listening-only auto pass) at a share gate. | meetings, clock | IntentValue |
| `choose-topic.ts` | Record the chosen topic at the topic beat. | meetings, clock | IntentValue |
| `enter-crisis.ts` | Move the meeting into crisis support when the person asks for help. | meetings, clock, telemetry | IntentValue |
| `run-crisis-beat.ts` | Commit the scripted crisis support lines. | meetings, clock, random | IntentValue |
| `resolve-crisis-choice.ts` | Apply the person's resume or stay choice after crisis support. | meetings, clock, telemetry | IntentValue |
| `close-meeting.ts` | Finish the meeting at its close_meeting beat. | ai, meetings, memory, clock, random, telemetry | IntentValue |
| `expand-share.ts` | Add one tell-me-more expansion under a character share. | ai, meetings, clock, random | IntentValue |
| `beat-claim-guard.ts` | Ask storage for the right to run one slow beat. | meetings, clock, random | claim result |
| `commit-then-broadcast.ts` | Persist one meeting change before any room event about it is published. | meetings + per-request broadcast | CommitBeatValue |
| `list-memory.ts` | Return the memory notes one viewer may see on the memory page. | memory | ListMemoryValue |
| `load-memory-context.ts` | Load the notes a prompt may use for one viewer. | memory | MemoryNote[] |
| `forget-memory.ts` | Delete every memory note for one viewer. | memory, telemetry | ForgetMemoryValue |
| `save-meeting-memory.ts` | Save the paraphrased memory notes one finished meeting leaves behind. | deps: Pick<WorkflowDeps, 'memory' | 'ai' | 'random' | 'catalog' | 'promptCopy' | 'limits' | 'aiCalls' | 'intak… | Promise<Result<{ notesSaved: number; notesRejected: number }, WorkflowErrorCode>>; never fails the caller: eve… |

## Section 3 — Infrastructure (Layer 3)

### 3.1 Fakes (`src/infrastructure/fakes/`)

| File | Implements | Notes |
|---|---|---|
| `in-memory-meeting-store.ts` | MeetingStoreSeam | Same version, lease and outcome rules as Postgres; deep-copies on read and write |
| `in-memory-memory-store.ts` | MemoryStoreSeam | Idempotent per meeting; cap per viewer |
| `fixture-ai.ts` | AiSeam | Replays `fixtures/*.fixture.md` cases by purpose and scenario; can force any AiErrorCode |
| `fixed-clock.ts` | ClockSeam | Manual time; `advanceBy` for lease tests |
| `sequence-random.ts` | RandomSeam | Deterministic ids and seeds from a list |
| `fixed-identity.ts` | IdentitySeam | One known viewer, or none |
| `recording-broadcast.ts` | BroadcastSeam | Records events in order; can simulate CHANNEL_CLOSED |
| `recording-telemetry.ts` | TelemetrySeam | Records events; asserts no user text in fields |
| `fixtures/xai-generate.fixture.md` | — | Happy, edge (refusal/empty), failure (429, timeout) for text generation |
| `fixtures/xai-score.fixture.md` | — | Happy, edge (out-of-range), failure (malformed JSON) for scoring |
| `fixtures/xai-extract.fixture.md` | — | Happy, edge ([] notes), failure (quotes the user) for memory extraction |
| `fixtures/postgres-meeting.fixture.md` | — | Happy commit, version conflict, expired-lease takeover |
| `fixtures/postgres-memory.fixture.md` | — | Happy save, duplicate meeting save, delete-all |

### 3.2 Real adapters (`src/infrastructure/real/`)

| File | Implements | External |
|---|---|---|
| `postgres-meeting-store.ts` | MeetingStoreSeam (reads, claims) | `postgres` driver |
| `postgres-beat-commit.ts` | The single commit transaction | `postgres` driver |
| `postgres-memory-store.ts` | MemoryStoreSeam | `postgres` driver |
| `postgres-row-codec.ts` | Row ↔ contract validation at the border | none |
| `migrations/0001-initial-schema.sql` | Tables: meetings, transcript_entries, beat_claims, memory_notes, memory_saves (which meetings already saved notes; survives delete-all so a late retry cannot restore deleted notes) | Postgres |
| `migrations/0002-memory-forgets.sql` | Table memory_forgets: each owner's latest delete-all time, so a meeting started before it stores no notes (AUDIT W3) | Postgres |
| `migrations/0003-forget-generation.sql` | Columns memory_forgets.generation and meetings.forget_generation: a counter, not a clock, decides whether a meeting may still store notes (AUDIT X4) | Postgres |
| `postgres-schema-check.ts` | Helper: Report at boot whether the database holds every table the Postgres stores need (AUDIT W5). | `postgres` driver |
| `xai-ai.ts` | AiSeam | xAI HTTPS API via `fetch` |
| `xai-response-parser.ts` | Response JSON ↔ contract validation at the border | none |
| `system-clock.ts` | ClockSeam | `Date.now` |
| `crypto-random.ts` | RandomSeam | `node:crypto` |
| `signed-cookie-identity.ts` | IdentitySeam | `node:crypto` HMAC |
| `sse-broadcast.ts` | BroadcastSeam | SSE `ReadableStream` controller |
| `console-telemetry.ts` | TelemetrySeam | structured `console` lines |
| `postgres-error-map.ts` | Helper: Translate one Postgres driver failure into a storage error result. | — |
| `postgres-state-codec.ts` | Helper: Validate the MeetingState value held in the meetings.state jsonb column at the border. | — |
| `uuid-shape.ts` | Helper: Decide whether a value is a lowercase UUID v4 string. | — |

## Section 4 — Presentation (Layer 4, `src/presentation/`)

| File | Purpose |
|---|---|
| `routes/+layout.svelte` | Frame every page with the always-visible crisis line. |
| `routes/+page.svelte` | Show the setup form. |
| `routes/+page.server.ts` | Serve the setup page. |
| `routes/meeting/[meetingId]/+page.svelte` | Render the live meeting room. |
| `routes/meeting/[meetingId]/+page.server.ts` | Load the owner's room snapshot. |
| `routes/meeting/[meetingId]/intent/+server.ts` | Answer one intent request with its event stream. |
| `routes/memory/+page.svelte` | Show what the room remembers about the person. |
| `routes/memory/+page.server.ts` | Serve the memory page. |
| `routes/dev/harness/+page.svelte` | Render named scenarios against the fakes in development. |
| `routes/dev/harness/+page.server.ts` | Serve the development harness page. |
| `components/SetupForm.svelte` | Collect the person's intake answers. |
| `components/MeetingCircle.svelte` | Draw the meeting circle. |
| `components/Transcript.svelte` | List the committed transcript entries. |
| `components/EntryCard.svelte` | Render one transcript entry. |
| `components/Composer.svelte` | Collect the person's answer at a user gate. |
| `components/TopicPicker.svelte` | Offer the topic options. |
| `components/CrisisBanner.svelte` | Show the crisis resources. |
| `components/CrisisChoice.svelte` | Offer resume or stay after crisis support. |
| `components/ReflectionPanel.svelte` | Show the closing reflection. |
| `client/intent-client.ts` | Turn one intent into a validated reply from the intent route. |
| `client/snapshot-store.ts` | Keep the browser's copy of the room snapshot current. |
| `client/advance-loop.ts` | Pace the room by requesting each next beat. |
| `harness/scenario-catalog.ts` | Name the meeting scenarios the dev harness can render. |
| `client/crisis-panel-context.ts` | Share the live crisis panel of the open page with the root layout. |
| `routes/+layout.server.ts` | Give the root layout the collapsed crisis panel on every page. |
| `client/room-shape.ts` | Check untrusted values against the room view contract shapes at the browser border. |
| `client/snapshot-fetch.ts` | Fetch the owner's fresh room snapshot as an explicit result. |
| `client/person-intent.ts` | Settle one intent the person sent against what the room actually recorded. |
| `client/length-counter.ts` | Write the length counter line the browser shows under a text box (AUDIT X1). |
| `routes/meeting/[meetingId]/snapshot/+server.ts` | Answer the owner's snapshot request for a room that is already open. |

## Section 5 — Composition root (Layer 5, `src/wiring/`), tests and tools

| File | Purpose |
|---|---|
| `src/wiring/environment.ts` | Turn the process environment into one validated AppEnvironment. |
| `src/wiring/config-builder.ts` | Assemble every config slice for boot. |
| `src/wiring/content-validator.ts` | Check the text content in the built config against its contract rules. |
| `src/wiring/app-wiring.ts` | Bind the five RoomActions to production adapters built once per process. |
| `src/wiring/test-wiring.ts` | Bind the five RoomActions to fresh fakes for one test or harness run. |
| `src/wiring/hooks.server.ts` | Prepare every request's locals before any route runs. |
| `src/wiring/content/characters.data.ts` | Hold the six core character profiles as data. |
| `src/wiring/content/visitors.data.ts` | Hold the visitor pool the guest seats are drawn from. |
| `src/wiring/content/room-copy.data.ts` | Hold every scripted line the room says that is not a character share. |
| `src/wiring/content/topics.data.ts` | Hold the topic options the person picks from. |
| `src/wiring/content/intake-options.data.ts` | Hold the setup form's option labels. |
| `src/wiring/content/crisis-script.data.ts` | Hold the owner-reviewed crisis copy. |
| `src/wiring/content/safety-phrases.data.ts` | Hold the phrase rules that classify user text as crisis or heavy. |
| `src/wiring/content/safety-phrases-harm.data.ts` | Hold the crisis rules for self-harm with the means people name for it. |
| `src/wiring/content/safety-phrases-emergency.data.ts` | Hold the crisis rules for an overdose or a medical emergency happening now. |
| `src/wiring/content/safety-phrases-danger.data.ts` | Hold the crisis rules for danger to or from another person right now. |
| `src/wiring/content/safety-phrases-heavy.data.ts` | Hold the heavy rules that call for a chair acknowledgment without the crisis script. |
| `src/wiring/content/safety-normalization.data.ts` | Hold the maps the safety classifier uses to normalize user text before matching. |
| `src/wiring/content/safety-rule-builder.ts` | Build safety rules with stable ids from plain phrase lists. |
| `src/wiring/content/style-rules.data.ts` | Hold the style blocklists every generated share is checked against. |
| `src/wiring/content/prompt-copy.data.ts` | Hold the fixed prompt copy that domain prompt builders assemble. |
| `src/wiring/content/flow-tuning.data.ts` | Hold every tuning value the app runs with. |
| `src/wiring/content/input-limits-copy.data.ts` | Hold the words the browser shows beside a text box about its length limit (AUDIT X1). |
| `svelte.config.js` | Tell SvelteKit where this six-layer layout keeps its framework entry points. |
| `vite.config.ts` | Load the SvelteKit plugin and tell Vitest where the tests live. (Added 2026-12-10, AUDIT Gate 4 P4) |
| `src/app.html` | The one HTML shell SvelteKit fills on every page. (Added 2026-12-10, AUDIT Gate 4 P4) |
| `tests/offline/plan.test.ts` | Prove the plan builder writes the locked beat sequence for fixed seeds. |
| `tests/offline/meeting-flow.test.ts` | Prove a whole meeting runs from setup to finished on the fakes. |
| `tests/offline/idempotency.test.ts` | Prove repeated or racing requests never duplicate or lose a beat. |
| `tests/offline/crisis.test.ts` | Prove the crisis lifecycle behaves as scripted. |
| `tests/offline/quality-gate.test.ts` | Prove the ship-or-skip decision holds the 6/6 bar. |
| `tests/offline/prompts.test.ts` | Prove every built prompt obeys the prompt rules. |
| `tests/offline/safety.test.ts` | Prove the safety classifier catches every configured crisis or heavy phrase. |
| `tests/offline/oversized-safety.test.ts` | Prove crisis words are heard in text the room refuses (AUDIT X1; also the X3, X4 cases). |
| `tests/offline/intake.test.ts` | Prove the setup form validator's verdicts. |
| `tests/offline/memory-privacy.test.ts` | Prove the memory notes respect the person's privacy. |
| `tests/offline/snapshot.test.ts` | Prove the browser snapshot exposes only what the person may see. |
| `tests/parity/meeting-store.parity.test.ts` | Prove the Postgres meeting store behaves exactly like the in-memory store. |
| `tests/parity/memory-store.parity.test.ts` | Prove the Postgres memory store behaves exactly like the in-memory store. |
| `tests/parity/ai.parity.test.ts` | Prove the xAI adapter maps each provider response to the same result as the fixture AI. |
| `tests/parity/small-seams.parity.test.ts` | Prove each small seam fake matches the shape of its real adapter. |
| `tests/parity/broadcast.parity.test.ts` | Prove the SSE broadcast emits the same event sequence as the recording broadcast. |
| `tools/check-boundaries.ts` | Fail the build on any boundary rule from AGENTS.md. |
| `tools/count-executable-lines.ts` | Enforce the 250-executable-line ceiling for every file. |
| `tools/migrate.ts` | Apply every pending database migration in file-name order (AUDIT W5, `npm run db:migrate`). |
| `tests/parity/postgres-error-map.test.ts` | Prove the Postgres error map labels each driver failure with the right storage code. |
| `src/wiring/content/seat-assignments.data.ts` | Hold which core character takes each fixed part of the meeting. |
| `src/wiring/dev-wiring.ts` | Attach the scenario harness to the app services in development. |
| `src/wiring/harness-loader.ts` | Drive fresh fakes to one named meeting scenario for the dev harness. |
| `src/wiring/tuning-validator.ts` | Check every numeric config value in the built config against its contract range. |
| `tests/offline/snapshot-store.test.ts` | Prove the client store applies each room event exactly once. |
| `tests/offline/intent-client.test.ts` | Prove the browser intent client parses the intent route's answers exactly as its contract says. |
| `tests/offline/advance-loop.test.ts` | Prove the advance loop paces, retries, resyncs or stops exactly as its STEP comments say. |
| `tests/offline/person-intent.test.ts` | Prove a share the server answered as a replay of another answer is never cleared as sent. |
| `tests/offline/snapshot-route.test.ts` | Prove the snapshot resync path answers only the meeting owner. |

`package.json` (JSON allows no comments, so it is specified here): scripts `dev`, `build`, `check`, `test:offline`
(`vitest run tests/offline`), `test:parity` (`vitest run tests/parity`, needs `TEST_DATABASE_URL` and `XAI_API_KEY`),
`check:boundaries`, `check:lines` (changed 2026-12-11, AUDIT W5: also `db:migrate`, `node tools/migrate.ts`, needs `DATABASE_URL`). Dependencies: `@sveltejs/kit`, `svelte`, `postgres`, `vitest`, `typescript`.
(Changed 2026-12-10, AUDIT Gate 4 P4: also `start` (`node build`) and `preview`; `check` is `svelte-kit sync && svelte-check`.
Runtime dependency `postgres`; dev dependencies add `@sveltejs/adapter-node` (7.3 default), `@sveltejs/vite-plugin-svelte`, `vite`,
`svelte-check`, `@types/node` and `@playwright/test` for the browser walk. Node 22.18 or later runs the tools' .ts directly.
Root files beside svelte.config.js: `vite.config.ts` (SvelteKit plugin, Vitest include `tests/**/*.test.ts`), `tsconfig.json`
(extends the generated SvelteKit config; strict, noUncheckedIndexedAccess, verbatimModuleSyntax), `src/app.html` (lang="en",
link preloading off so hovering never loads a meeting) and `.gitignore`. Versions are caret ranges, to be pinned by the lock file at install.)

---

## Section 6 — Dependency Audit Matrix

### 6.1 Who may call whom

| From \ To | contracts | domain | application | fakes | real | presentation | wiring |
|---|---|---|---|---|---|---|---|
| contracts | — | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| domain | ✓ | ✓ (same layer) | ✗ | ✗ | ✗ | ✗ | ✗ |
| application | ✓ | ✓ | ✓ (same layer) | ✗ | ✗ | ✗ | ✗ |
| fakes | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ |
| real | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| presentation | ✓ (types) | ✗ | ✗ | ✗ | ✗ | ✓ | server files: `app-wiring` via `event.locals` only |
| wiring | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| tests | ✓ | ✓ | ✓ | ✓ | ✓ (parity) | ✗ | `test-wiring` |

### 6.2 Seam-by-workflow matrix

| Workflow | meetings | memory | ai | clock | random | telemetry | broadcast |
|---|---|---|---|---|---|---|---|
| start-meeting | write | — | — | read | read | write | — |
| load-room | read | — | — | — | — | — | — |
| handle-intent | read | — | — | — | — | — | pass-through |
| advance-room | read/write | — | — | read | — | — | via commit-then-broadcast |
| run-character-beat | claim/write | read | read | read | read | write | via commit-then-broadcast |
| submit-introduction / submit-user-share / pass / choose-topic | write | — | — | read | read | write (share) | via commit-then-broadcast |
| enter-crisis / run-crisis-beat / resolve-crisis-choice | write | — | — | read | read | write | via commit-then-broadcast |
| close-meeting | claim/write | write | read | read | read | write | via commit-then-broadcast |
| expand-share | claim/write | — | read | read | read | write | via commit-then-broadcast |
| list-memory | — | read | — | — | — | — | — |
| forget-memory | — | delete | — | — | — | write | — |

### 6.3 Parallel build split (Gate 3)

1. Agent A: `src/domain/` (pure; tests in `tests/offline/plan|safety|quality-gate|prompts|intake|snapshot`).
2. Agent B: `src/application/` against fakes (`tests/offline/meeting-flow|idempotency|crisis|memory-privacy`).
3. Agent C: `src/infrastructure/fakes/` first, then `src/infrastructure/real/` with `tests/parity/*`.
4. Agent D: `src/presentation/` against `test-wiring` and the harness.
5. Agent E: `src/wiring/` and `tools/`; owns content data files and boot validation.

Contracts change only through a note here and the owner's go; all five agents rebase on the change.

---

## Section 7 — Phase 0 notes, assumptions and open decisions

### 7.1 Phase 0 steps that could not run here

| Step | Why not | What was assumed instead |
|---|---|---|
| Step 1 live API probes (xAI, Postgres) | No credentials or network to the providers in this session; no code written | Fixture placeholders describe 3 cases per endpoint; responses shapes taken from the old app's adapter and xAI's OpenAI-compatible chat format |
| Step 2 capture real fixtures | Same | `fixtures/*.fixture.md` say what to capture and where it goes |
| Running the old app | No env, no DB | Behavior read from the old source (`app/src`) |
| Pushing to GitHub | No push access this session | Files live in the project folder (and Drive copy) for the owner to commit |

### 7.2 Assumptions (provisional; the owner can overturn any)

- Stack stays SvelteKit + TypeScript on one Postgres database; Grok/xAI stays the model behind `AiSeam`.
- Identity stays one owner per meeting via a signed HMAC cookie; there are no accounts in v1.
- One beat per HTTP request suits serverless timeouts; the pause between beats is cosmetic on the client.
- Seeded chances: greet 50, crosstalk 40, action 30 per 100; pauses per beat kind live in `flow-tuning.data.ts`.
- A "meaningful" share is 24+ characters after trim; the hard question needs 2 meaningful shares.
- Memory notes are capped (viewer, meeting, prompt) and never hold the person's words.

### 7.3 Open decisions for the owner

1. Where the database lives (Supabase, Neon, Vercel Postgres, other).
2. Auth beyond the single-owner cookie (accounts, magic link, none).
3. Abandoned meetings: expire after inactivity, or keep forever.
4. Keep "tell me more" expansion in v1, or cut it.
5. The chance and pause numbers in 7.2.
6. Final wording of the crisis script, the two choice buttons and the Stay closing lines (all owner-reviewed before launch).
7. What "Stay here with support" does. Default chosen: it ends the meeting gently with scripted lines and no summary or
   memory. The alternative is keeping the meeting paused with a later way back in.
8. How long the person's intake "what's on your mind" text is kept in the database (no retention rule yet).
   (2026-12-11, AUDIT W4) "Forget all notes" on the memory page deletes memory notes only; meetings, transcripts and intake text
   stay, and the page now says so. Whether it should also delete meetings and intake text is part of this decision.
9. The v1 lease is 100 seconds, so a stuck beat can block the room that long before another try takes over.
10. Visitor seats. The old app seated two visitors, which left one seat with no round share. Default chosen: one visitor,
    so all six non-chair seats speak once across the three rounds and the meeting keeps its length. The alternative is two
    visitors with longer rounds.

11. Locked sequence edge (AUDIT Gate 3 P1): the parallel_story_or beat can choose a seat that leaves the third speaker with
    no respond_to, and the round-two asker can be the person who just spoke (about one plan in four). The build follows the
    locked sequence as written; changing it is the owner's call.

12. Request limits (added 2026-12-12, AUDIT R6-1). Default chosen: a meeting start is refused past 6 per hour for one person
    (cookie) or 20 per hour for one address, and an intent past 120 per minute per person or 300 per minute per address.
    Asking for help, Stay and Resume are never limited. A refused setup shows a "wait a little" line with the crisis panel
    open; a refused intent waits like a busy beat. Counters live in one app process; several processes would need a shared
    store. Behind a proxy, adapter-node must be told the client address header (ADDRESS_HEADER, XFF_DEPTH), or every person
    shares the proxy's address limit.
    (Changed 2026-12-12, AUDIT R7-1 to R7-4) Only what can spend AI money is counted, and only after the owner check: an advance
    while crisis is not active, and an expand_share (handle-intent), and a valid, non-crisis meeting start (start-meeting). A
    share is never limited, so its words are always read for crisis; a crisis intake and every advance during crisis support are
    never limited; a stranger's or a refused request never counts. IPv6 addresses count by /64 block. When adapter-node cannot
    read the address the viewer's limit alone applies. A production boot logs a warning when ADDRESS_HEADER is unset. Still
    open for the owner: an overall cap on meetings per hour (it would let one person lock everyone out), and a shared store.
    (Changed 2026-12-12, AUDIT R8-1) A crisis intake's start is counted when the person presses Resume; a refused Resume keeps
    the support and the choice on screen. Still open for the owner (AUDIT R8-2, R8-3): an edge rate limit at the proxy for raw
    request volume, and a per-meeting cap on repeated help and Resume.
    ~~(Changed 2026-12-12, AUDIT R9-1) A share is now counted too, but still never refused: past the intent limit, an over-long
    share is read in its first scan window only (limits.safetyScanLimitedWindows, v1 1), which holds more than any accepted share.~~
    (Changed 2026-12-12, AUDIT R10-1, R10-2) Withdrawn: a share is never counted, never refused and always read whole.
13. Crisis intake with a blank or refused clean time or mood (added 2026-12-12, AUDIT R9-2). Default chosen: the meeting still
    starts in crisis support, using intakeOptions.crisisFallback for the missing answers. (Changed 2026-12-12, AUDIT R10-3) The
    fallback is "I'd rather not say" for both, so nothing is made up about the person: the mood form gains an "I'd rather not say"
    option (not in the old app; owner to confirm), and that answer (intakeOptions.unsaidMood) is never named in a prompt or memory
    hint, just as the "rather not say" clean time has an empty spoken phrase.

### 7.4 Contract change log

- 2026-11-05: Added `IntakeOptionsConfig`, `SeedHashConfig` (config.ts) and `WorkflowDeps` (workflows.ts) during Gate 2,
  so intake validation and seeded choice hold no literals and workflows can declare narrow dependencies.
- 2026-11-05: Closed gaps the five layer passes found:
  - errors.ts: `AI_BAD_REQUEST` (400/404/422, surfaces as SERVICE_UNAVAILABLE, never a skip); `CommitErrorCode` for commit-then-broadcast.
  - transcript.ts: BeatOutcome `stayed_with_support`, so a repeated "stay" press replays.
  - safety.ts: CrisisState `supportShown`, so the resolver can tell crisis_support from crisis_choice.
  - config.ts: `chanceScale` (no literal 100 in domain), `emptyRuleId` and `overLengthRuleId` (style), Postgres `defaultRetryAfterMs`,
    `ClientTuningConfig` (pause, retry and body-size caps for the browser).
  - memory.ts + workflows.ts: `MemoryNoteView`, `ListMemoryValue`, and a fifth action `listMemory` (new `src/application/list-memory.ts`).
  - seams/broadcast.ts: `BroadcastStream`, the per-request stream the intent route gets from `locals.makeBroadcast()`.
  - snapshot.ts: RoomEvent `intent_settled`, the route's closing frame.
  - seams/telemetry.ts: `intake_rejected`, `crisis_stayed`.
  - New boot.ts (environment, built config, services, request locals) and test-controls.ts (fake controls), plus src/app.d.ts.
  - ids.ts: BeatIds are formatted only by `src/domain/beat-id.ts`.
- 2026-11-05 (Gate 2 audit fixes, see AUDIT.md):
  - meeting.ts: version is stamped once per commit by commit-then-broadcast only; `closeReason`, `intakeSafetyLevel`,
    `expansionAttemptedEntryIds`; cursor moves to the resolved beat's cursor when skips are committed.
  - seams/meeting-store.ts: `CommitBeatInput.skipOutcomes` for skipped conditionals.
  - safety.ts: one written meaning per CrisisState field and who may change it.
  - transcript.ts: `crisisFlagged`; one `crisis_script` entry per support beat (lines joined by newline); EntryKind `closing_summary`.
  - beat.ts: `SeedLabel`; farewell rule and newcomer condition wording.
  - ids.ts: crisis, skip and expansion id formats, all built by beat-id.ts.
  - config.ts: `roundSeatCount`, `newcomerCleanTimes`, quality `scoreMin/scoreMax`, crisis `resumeLabel/stayLabel/stayClosingLines`,
    keyed `cleanTimePhrases`, `introductionPartSeparator`, prompt section keys `candidate/parent_share/heavy_share`,
    `roomSpeakerLabel`, memory instruction tokens, lease `aiCallsPerCandidate/leaseMarginMs`, client
    `reducedMotionMaxPauseMs/defaultRetryAfterMs`; Postgres retry default never 0.
  - snapshot.ts: `CrisisChoiceView` (+ on beat_changed), RoomEvent `entry_updated`, per-(type, version) event dedupe rule.
  - boot.ts: optional env fields, `HarnessLoader`, `AppServices.harness` and `cookie`.
  - seams/telemetry.ts: `boot_completed`, `request_failed`; crisis rule ids sent as one joined string.
  - test-controls.ts: `MeetingScenarioName`, `FakeStoreControls.snapshot`.
  - Later the same day: seams/identity.ts `renewCredential` (cookie renewal for the same viewer); test-controls.ts
    `FakeMemoryStoreControls`; transcript.ts `interaction` on entries (expansions are scored against their parent's);
    intake.ts issue code `INVALID_CHARACTERS`; config.ts v1 seats = one visitor, roundSeatCount 6; meeting.ts
    lastNonChairSpeaker frozen during closing; safety.ts Stay sets cursor to plan.length.
- 2026-12-10 (Gate 3 translation):
  - config.ts: SafetyRule.phrase comment now says phrases and user text are both normalized before substring matching
    (lowercase, apostrophes removed, other non-letters to spaces, whitespace collapsed). AUDIT Gate 3 D1.
  - No type changes. New exports outside contracts: domain/beat-id.ts `ROOM_SUBJECT`, `roomLineSubject`;
    domain/character-share-prompt.ts `notesForSpeaker`, `selectPromptNotes`; application/save-meeting-memory.ts
    `prepareMeetingNotes`, `storeMeetingNotes`; fake-only src/infrastructure/fakes/record-shape-check.ts.
- 2026-12-10 (Gate 4 adapter fixes):
  - config.ts: PostgresAdapterConfig gains `connectTimeoutSeconds` (integer >= 1, v1 10), `idleTimeoutSeconds` (integer >= 1, v1 30) and
    `maxConnections` (integer >= 1 per pool, v1 10). Values live in flow-tuning.data.ts `postgresTuning`, config-builder.ts copies them,
    tuning-validator.ts checks them, and both Postgres stores pass them to the driver as connect_timeout, idle_timeout (SECONDS) and max.
    AUDIT Gate 4 G5.
  - No other type changes. Behaviour notes: user and AI text holding U+0000 or a lone surrogate is refused at the source
    (SHARE_TEXT_INVALID, intake INVALID_CHARACTERS, AI_MALFORMED) and by the codecs and fake shape checks (CORRUPT_RECORD); SQLSTATE
    class 22 maps to CORRUPT_RECORD (G1). claimBeat refuses a malformed newToken with CORRUPT_RECORD in both stores (G3).
- 2026-12-10 (Gate 4 safety round 3):
  - config.ts: new `SafetyPhraseRule` (SafetyRule plus `unless`, phrases that cancel only that rule), `SafetyAllOfRule` (`ruleId`,
    `groups` of phrases where one phrase from every group must appear in the same text form, `unless`), `SafetyRewrite` and
    `SafetyNormalizationConfig` (`unicodeForm`, `deletedCharacters`, `symbolWords`, `alternateCharacters`, `countWord`,
    `countMinDigits`, `letterRunJoinMin`, `rewrites`). SafetyConfig is now `crisisRules` and `heavyRules` as SafetyPhraseRule,
    plus `crisisAllOfRules` and `normalization`. StyleConfig keeps plain SafetyRule. AUDIT Gate 4 C2.
  - New domain/safety-normalizer.ts exports `textForms` (plain form plus an alternate form with symbol words, leetspeak and a
    count word for digit runs) and `phraseForm`. safety-classifier.ts matches a rule when any form holds the phrase and no form
    holds one of its `unless` phrases; crisis ids list phrase rules first, then all-of rules.
  - Wiring: maps live in safety-normalization.data.ts; crisis rules are split into safety-phrases-harm/-emergency/-danger.data.ts,
    heavy rules into safety-phrases-heavy.data.ts, built by safety-rule-builder.ts. content-validator.ts checks unless phrases,
    all-of groups and the normalization maps; tuning-validator.ts checks countMinDigits and letterRunJoinMin. The crisis script
    (still DRAFT) adds 911, Narcan, the National Domestic Violence Hotline and 988 in Spanish; the validator accepts those numbers.
- 2026-12-10 (Gate 4 C3):
  - config.ts: SafetyNormalizationConfig gains `unlessWindowWords` (integer >= 0, v1 6). An `unless` phrase now excuses only the matched
    occurrence it covers (when it is built around the matched phrase) or one within that many words; any other occurrence still fires.
    The same holds for each group hit of an all-of rule. tuning-validator.ts checks it. AUDIT Gate 4 C3.
- 2026-12-10 (Gate 4 presentation fixes):
  - No contract type changes. New presentation files: client/room-shape.ts (shared border guards), client/snapshot-fetch.ts,
    client/person-intent.ts and the GET route `meeting/[meetingId]/snapshot` (owner gets 200 with the snapshot; a malformed id,
    a missing meeting and someone else's meeting get the same 404 `MEETING_NOT_FOUND`; retryable codes get 503). The snapshot
    store's resync loader now answers `Result<RoomSnapshot, WorkflowErrorCode>` and keeps the room on a failure or an older
    snapshot. The meeting page load also returns `crisisPanel` so the layout renders it on the server. AUDIT Gate 4 P1-P15.
  - Deployment (P11): behind a proxy or load balancer, adapter-node needs `ORIGIN` (or both `PROTOCOL_HEADER` and `HOST_HEADER`),
    or the intent route's Origin check refuses every intent. environment.ts `readOriginNotice` returns a notice when neither is set,
    and hooks.server.ts logs it once as a boot warning outside development; boot still succeeds.
- 2026-12-10 (Gate 4 C7):
  - config.ts: `SafetyAllOfRule` gains optional `withinWords` (integer >= 1): the rule fires only when one unexcused hit from every
    group fits inside one stretch of that many words, so a long share never stitches far-apart words into a crisis.
  - config.ts: `SafetyNormalizationConfig` gains `skippableWords` (v1 a, an, the, is, are: may stand between a phrase's words in the
    text, a phrase word is never skipped), `foldSuffixes` (v1 { s: 5 }: in the alternate form only, a word of at least 5 letters (after
    repeated letters collapse) drops a final s, in the text and in phrases alike) and `foldKeepWords` (verbs such as beats and hurts that are never folded).
  - domain/safety-normalizer.ts exports `phraseForms` (a phrase's plain and folded forms; `phraseForm` is its first). The
    classifier compares each phrase form with the text form of the same index.
  - Wiring: safety-rule-builder.ts `allOfRule` takes an optional `withinWords`; content-validator.ts checks `withinWords` and the
    three new normalization lists. Two phrase ids that became alternate-form twins of another were removed (crisis 'wants to die',
    heavy 'overdoses'); their words still match through the twin. AUDIT Gate 4 C7.
- 2026-12-11 (Gate 4 C8):
  - config.ts: `SafetyNormalizationConfig` gains `fuzzyWords` (lowercase one-word key words such as myself, suicidal, overdose,
    tonight), `fuzzyMinLetters` (integer >= 4, v1 6) and `fuzzyKeepWords` (real words one typo from a key word, such as pleading and
    breeding, that stay as typed). In the alternate form only, in the text and in phrases alike, after suffix folding, a word one typo
    (one letter missing, added or changed, or two neighbours swapped) from exactly one key word reads as that key word. Short or risky
    words (kill, die, bridge) are never key words; their misspellings go in `rewrites`. `[]` turns typo matching off.
  - domain/safety-normalizer.ts STEP 11 `fixTypos` does that matching. The emoji `symbolWords` now also emit marker words (emojigun,
    emojiblade, emojigrave, emojipill, emojirope, emojiblood, exported as `EMOJI_MARKERS`), which are `skippableWords` so they never break
    a phrase; rules use them for a lone gun, a blade with blood and a row of pills.
  - Wiring: content-validator.ts checks both word lists are lowercase letters and that no key word is also a keep word; tuning-validator.ts
    checks `fuzzyMinLetters` is an integer >= 4. New data files safety-concepts.data.ts (concept groups such as means, now-time, intent,
    final words, danger at the door, body signs), safety-phrases-concepts.data.ts (all-of rules pairing those groups within a word window,
    each with exceptions around the matched words) and safety-phrases-intent.data.ts (intent, last-word, door, emoji and Spanish phrases).
    The suicide typo phrases share the suicide-loss exceptions, three emergency all-of rules gained a word window, and meeting sign-offs
    and a last meeting before a move are excused around the matched goodbye. AUDIT Gate 4 C8.
- 2026-12-11 (Gate 4 whole-app review):
  - snapshot.ts: no shape change. The RoomEvent dedupe pair for `entry_updated` is (type, version, entry.id), so one commit can update
    several entries. commit-then-broadcast.ts now publishes one `entry_updated` per character share whose `canExpand` flips when a commit
    enters or leaves crisis or finishes the meeting, so "Tell me more" never stays live in the browser. AUDIT W1.
  - seams/meeting-store.ts: `commitBeat` releases every live lease of the meeting (beat_claims rows keep their key, token and expiry
    become null) when the stored state or nextState is in crisis, in both stores. A generation that was in flight when crisis began
    then commits CLAIM_LOST (BEAT_IN_PROGRESS to the client) and can never land after Resume. AUDIT W2.
  - seams/memory-store.ts: `saveMeetingNotes(ownerId, meetingId, notes, meetingCreatedAt)` and `deleteAllNotes(ownerId, at)`. Delete-all
    takes the same per-owner advisory lock as a save and records the forget time; a meeting created at or before it stores no notes
    (ok(0)). New migration `0002-memory-forgets.sql` (table memory_forgets). AUDIT W3. Memory page copy names exactly what is deleted
    (notes) and what is not (meetings, transcripts, intake text); widening it stays owner decision 7.3 #8. AUDIT W4.
  - config.ts + boot.ts: new adapter slice `SseAdapterConfig { heartbeatMs }` (integer >= 1000, v1 15000, `sseTuning` in
    flow-tuning.data.ts) as `BuiltConfig.sse`. `createSseBroadcast(heartbeatMs)` writes `: open` at once and `: heartbeat` every
    heartbeatMs until close or cancel; the intent client skips comment-only blocks. AUDIT W6.
  - Tooling: `tools/migrate.ts` (`npm run db:migrate`) applies pending migrations/*.sql in file-name order in one transaction under an
    advisory lock and records them in `schema_migrations`. Boot runs `postgres-schema-check.ts`: tables missing → boot fails ENV_INVALID
    naming `npm run db:migrate`; database unreachable → boot goes on and `boot_completed` carries `schema: 'unknown'` (else 'ready').
    postgres-error-map.ts maps 42P01 to STORAGE_UNAVAILABLE with a message naming the migration. AUDIT W5.
    (Changed 2026-12-11, AUDIT X6) Tables missing no longer fail boot: see the review 2 entry below for 'missing' and 'skipped'.
  - Behaviour only: xai-response-parser treats `finish_reason: 'length'` as AI_MALFORMED (W7); close-meeting telemetry `notesSaved` is
    the stored count, while the committed `meeting_closed` outcome keeps the accepted count because it is written before notes are
    stored (W8); a share replay is safety-classified, and a crisis share that lost its gate enters crisis with trigger help_request
    unless the stored answer was itself a crisis share (W9); an errno name of letters only is never read as a SQLSTATE (W10).
- 2026-12-11 (Gate 4 whole-app review 2):
  - config.ts: `LimitsConfig` gains `safetyScanWindowChars` (>= maxShareInputChars and maxMindChars, v1 2000), `safetyScanOverlapChars`
    (0 <= overlap < window, v1 200) and `safetyScanMaxWindows` (>= 2, v1 6). New slice `InputLimitsCopyConfig { maxNameChars,
    maxMindChars, maxShareInputChars, counterTemplate, overLimitLine, usedToken, maxToken }`; `PostgresAdapterConfig.schemaRecheckMs`
    (>= 1000, v1 30000). tuning-validator.ts and content-validator.ts check them. AUDIT X1, X6.
  - boot.ts: `BuiltConfig.inputLimits` and `AppServices.inputLimits` (so RequestLocals carries it); built by config-builder.ts from
    LimitsConfig plus the new input-limits-copy.data.ts. The setup and meeting loads send it to the browser for length counters. AUDIT X1.
  - workflows.ts: `StartMeetingValue` is `{ meetingId } | { issues; crisisSupport: boolean }`. New domain file safety-scan.ts
    (`classifyAnyLength`) and `user-text-validator.trimShareText`: intake mindText and every share are classified BEFORE length checks.
    A refused crisis mindText alone still starts the meeting in crisis (mindText stored as ''); beside other issues the page shows the
    expanded crisis panel; a refused crisis share (live or replayed) enters crisis with nothing stored. AUDIT X1.
  - enter-crisis.ts: optional fifth parameter `report { source, ruleIds }`, so a crisis share that lost its gate records crisis_entered
    with source user_share and its rule count (trigger stays help_request). AUDIT X7.
  - meeting.ts: `MeetingRecord.forgetGeneration` (integer >= -1; -1 = unknown, stores no notes), stamped by start-meeting.
    seams/memory-store.ts: new `forgetGeneration(ownerId)`; `saveMeetingNotes`' fourth argument is now that generation (a mismatch stores
    nothing, ok(0)); `deleteAllNotes` adds 1 to it. New migration `0003-forget-generation.sql`; the schema check also requires its
    columns. AUDIT X4.
  - Behaviour only: the safety classifier memoizes phrase occurrences per text and checks exceptions and all-of word windows with sorted
    prefix/suffix extremes, linear-ish and with identical results (X2); run-character-beat reloads the meeting before each model call and
    stops with BEAT_IN_PROGRESS once a crisis began or was resumed since its claim (X3); `tools/migrate.ts` baselines 0001 (and 0002) on a
    database whose tables predate the ledger (X5); a missing schema no longer halts boot: it is logged, rechecked after a 5xx at most once
    per schemaRecheckMs, and APP_MODE=development skips the probe, so `boot_completed.schema` is 'ready', 'missing', 'unknown' or
    'skipped' (X6); the 503 page of a failed boot lists the crisis resources from crisis-script.data.ts (hooks.server.ts imports it).
- 2026-12-11 (Gate 4 whole-app reviews 3 to 5):
  - config.ts: `RoomCopyConfig.withheldName` (v1 'Friend', owner to confirm): the name the room uses when the typed name classifies heavy
    or crisis, or when a crisis intake's name is refused. content-validator.ts checks it is non-empty, trimmed, at most maxNameChars, has no
    token delimiter and classifies normal; for that check it now imports domain/safety-classifier.ts. `LimitsConfig.safetyScanMaxWindows`
    is 10 in v1 (was 6). AUDIT Y8, Z1.
  - Behaviour only: skippable-word matching uses a precomputed next-kept-word index, identical results (Y2); the intake classifies the
    name as well as mindText (first window only) and uses the louder result (Y7, V3); CRLF counts as one character in mindText (Y5); a
    crisis intake whose only refused fields are the name or mindText starts in crisis support (V1); person-intent counts a share as
    recorded only when a NEW entry holds its words, also after a lost reply (Y1, Z3, Z4); held words are hidden during crisis support and
    after the meeting (Z5); a recorded share clears the box only if it still holds the sent text (V5).
- 2026-12-12 (AUDIT R6-1): new seam `RequestLimits` (contracts/seams/request-limits.ts) with `LimitDecision`; `LimiterErrorCode`
  'LIMITER_UNAVAILABLE' in errors.ts; `RequestLimitRule` and `RequestLimitsConfig` in config.ts; `BuiltConfig.requestLimits` and
  `AppServices.requestLimits` (so `RequestLocals` too) in boot.ts. Real: infrastructure/real/in-memory-request-limits.ts; fake:
  infrastructure/fakes/open-request-limits.ts (allows all). Used by the setup action (429 { issues: [], limited: true, crisisPanel })
  and the intent route (503 BEAT_RETRYABLE before any workflow). Numbers in flow-tuning.data.ts requestLimitsTuning; 7.3 item 12.
- 2026-12-12 (AUDIT R7-1, R7-2, R7-3): `RequestLimits` moved from `AppServices`/`RequestLocals` to `WorkflowDeps.requestLimits`
  (excluded from `BuiltConfig.core`); new `RequesterAddress = string | null` in seams/request-limits.ts; `RoomActions.startMeeting` and
  `handleIntent` take an optional last `requester` (omitted = null); `StartMeetingValue` gains `{ limitedForMs }`. handle-intent asks
  the limit after the owner check, replay and guard, for advance outside crisis and expand_share only; start-meeting asks after
  validation, never for a crisis intake. environment.ts adds `readAddressNotice`/`addressNotice`, logged at boot by hooks.server.ts.
- 2026-12-12 (AUDIT R9-1, R9-2, R9-4): ~~`LimitsConfig.safetyScanLimitedWindows` (v1 1, boot-checked in [1, safetyScanMaxWindows]);~~
  `IntakeOptionsConfig.crisisFallback { cleanTime, mood }` (content-checked to name listed options); safety-scan.classifyAnyLength
  ~~takes an optional `maxWindows`; submit-user-share.submitUserShare and replayShare take `scanWindows`, chosen by handle-intent
  (allowIntent counted for every share after the owner check; refused -> safetyScanLimitedWindows).~~ replayShare reads the words only
  for an answered share gate of a meeting that is neither finished nor in crisis. The intent route refuses a beat id holding U+0000
  or a lone surrogate (400). The classifier and normalizer do the same work faster (first-word index, smallest group first, typo
  check by length); answers are unchanged.
- 2026-12-12 (AUDIT R10-1, R10-2, R10-3): the struck parts of the entry above are reverted: no `safetyScanLimitedWindows`, no
  `maxWindows`, no `scanWindows`; handle-intent never counts a share. `MoodChoice` gains `prefer_not_to_say`;
  `IntakeOptionsConfig.unsaidMood` (v1 prefer_not_to_say) is omitted from the character share prompt's user_context and from
  save-meeting-memory's theme hints; content-validator requires `crisisFallback.mood === unsaidMood` and a fallback clean time
  whose cleanTimePhrase is ''. The postgres row codec and the fake record check accept the new mood.
- 2026-12-12 (AUDIT R11-1, R11-2): intake-validator exports `collapseName(raw)`; start-meeting classifies the collapsed name.
  submit-user-share's settleLostShare takes the share's trimmed text and replays only when the stored crisis answer holds the same words.
  Deploy note (AUDIT R11-3): rows with mood prefer_not_to_say cannot be read by builds before bfad34b, so this release is roll-forward only.
- 2026-12-12 (AUDIT R12-1, R12-2, R12-3, R12-5): `SafetyNormalizationConfig` gains `lookalikeLetters` (one character -> one Latin letter),
  `blankLetters` (read as a space) and `reversingCharacters` (text holding one is also classified reversed); the modifier apostrophe joins
  `deletedCharacters`. safety-normalizer reads invisible format characters (\p{Cf}) as a word break in the plain form and deletes them in
  the alternate form. start-meeting classifies the name alone, inside the composed introduction line, and beside the mind text (the last
  only when it is louder than the mind text alone). intake-validator refuses a name with no visible character as REQUIRED.
- 2026-12-12 (AUDIT R13-1 to R13-5): `SafetyNormalizationConfig` gains `reversalEndCharacters` (a reversed run ends there) and
  `collapseKeepWords` (doubled letters kept, v1 'odd'); `lookalikeLetters` keys are looked up before lowercasing and gain Greek capitals,
  Cherokee, Lisu, Armenian and Coptic shapes. The normalizer and the visible-name check treat every default-ignorable code point like a
  format character. safety-classifier reads reversed runs in display order. start-meeting reads the introduction without the clean-time
  phrase and the name beside the mind text only when prompts put them together; submit-user-share also reads a share after the name and
  below the mind text. `louder` moved to safety-scan; character-share-prompt exports `userContextLines`/`userContextText` and
  transcript-context exports `formatLine`.
- 2026-12-12 (AUDIT R14-1 to R14-3): `SafetyNormalizationConfig.reversalEndCharacters` now holds paragraph breaks only, and gains
  `embeddingOpenCharacters`, `embeddingCloseCharacters`, `isolateOpenCharacters` and `isolateCloseCharacters`, which safety-classifier
  uses to read reversed text by embedding level (forward, display order and wholly reversed; loudest wins). `collapseKeepWords` now means
  a letter run that shrinks to a listed word keeps its doubled letter (noose, shoot, been, need, off, soon and others); 'odd' removed.
- 2026-12-12 (AUDIT R15-1 to R15-6): `SafetyNormalizationConfig` gains `rightToLeftCharacters` (RLE, RLI) and `caseSensitiveRewrites`
  (`SafetyPatternRewrite`: a global Unicode RegExp read on the text as typed, and its lowercase words; v1 OD'd/ODed/oded -> 'od').
  `collapseKeepWords` matches by letter runs (same letters, each run at least as long, optional fold suffix) and holds 'odd' again.
  `lookalikeLetters` gains stroke, bar and hook Latin letters. intake-validator and user-text-validator remove direction characters
  (Bidi_Control) before storing; user-text-validator exports `withoutDirectionCharacters`. The classifier reads display order whenever
  any direction character is present.
- 2026-12-12 (AUDIT R16-1 to R16-6): intake-validator `collapseName` removes direction characters and exports `trimMindText`;
  user-text-validator `trimShareText` removes them too, so start-meeting and submit-user-share classify exactly the stored form;
  safety-scan exports `directionReading` (the text as typed, read only when it held direction characters). The normalizer joins runs of
  one-digit words, deletes invisible characters between digits in the plain form, and applies `caseSensitiveRewrites` to a case-kept
  fold; v1 patterns accept dotted and doubled-apostrophe OD spellings and no longer read lowercase "oded".
- 2026-12-12 (AUDIT R17-1 to R17-7): the alternate form counts numbers touching no letter (separators allowed) and joined single-digit
  runs as `countWord`, treats only letter-touching digits and a lone digit between one-letter words as leetspeak; `lookalikeLetters`
  gains enclosed and regional-indicator letters; v1 `caseSensitiveRewrites` add OD's/ODs and drop bare "O.D.". hooks.server answers 404
  to SvelteKit's reserved form action "default".
- 2026-12-12 (AUDIT R18-1 to R18-13): `SafetyAllOfRule.withinWords` is required (builder default 12); `SafetyNormalizationConfig` gains
  `amountWord`, `thousandsGroupDigits`, `countUnits` and `digitRunJoinMin`; the pill-count rules moved to safety-phrases-pills.data.ts.
  safety-normalizer and safety-classifier were reset to skeletons and regenerated blind under the two-strike rule (R18-10). hooks.server
  sends frame, nosniff and referrer headers on every response.
- 2026-12-12 (AUDIT R19-1 to R19-15): v1 `skippableWords` gain swear words and fillers; v1 `digitRunJoinMin` is 3 again; v1
  `countUnits` name every common pill word; safety-concepts.data.ts exports EVERYDAY_COUNT_UNLESS; new rules family_od_now and
  pills_taking_them_all; safety-normalizer STEP 6b i splits a unit only from a number with no letter before it.
- 2026-12-12 (AUDIT R20-1 to R20-12): EVERYDAY_COUNT_UNLESS narrowed to prescribed-dose words; new rule taking_count_now; family_od_now
  excuses only phrases built around the overdose; the OD optometrist rewrite needs a determiner before it; more skippable spellings.
- 2026-12-12 (AUDIT R21-1 to R21-18): unless phrases are built around the word they excuse (everydayFor for medicine schedules, JUMP_IDIOMS
  for jumps, ages and years for a past family overdose); in an all-of rule an unless phrase built around another group's phrase excuses
  nothing by window (safety-classifier STEP 6).
- 2026-12-12 (AUDIT R22-1 to R22-15): the six-word window stays (a zero-word trial added more false alarms than it removed misses); the
  excuses that still reached past their own words are narrowed or built around the word they excuse, the jump idioms get one rule per lead,
  and took_count_day_ago listens for a count taken "a day ago". The word-list approach keeps a long tail (rounds 14 to 22).
- 2026-12-12 (AUDIT R23-1 to R23-15): "as prescribed" excuses are built from each rule's own verbs (asPrescribedFor); clean time and
  regimen words excuse no overdose; new rules family_od_minutes and family_just_od; planning_how_to_do_it has no window excuse left.
- 2026-12-12 (AUDIT R24-1 to R24-15): new rules family_od_urgent and i_od_minutes; family_od_minutes listens for any distance; the
  "a day before i" and "on the next" excuses name what follows them.
- 2026-12-12 (AUDIT R25-1 to R25-12): a distance counts only beside "when i was" (family_od_minutes, i_od_away); real overdoses
  (tiktok challenges, caffeine pills) are not jokes; "we are planning how to do it" is not excused.
- 2026-12-12 (AUDIT R26-1 to R26-13): a distance beside an overdose reads crisis without "when i was"; new rules family_od_signs and
  i_just_od; only a year or more ago or a death excuses a past overdose; bare kid, baby, teen and boo are no longer person words.
- 2026-12-12 (AUDIT R27-1 to R27-17): family_od_signs splits into family_od_again and family_od_signs; no year by nearness excuses
  one's own overdose; "rn" excuses name a nurse; more person words and jump times.
- 2026-12-12 (AUDIT R28-1 to R28-9): new rule family_od_live (signs no past story says, no past excuse); topic excuses; no "cookies"
  joke; "i accidentally overdosed" counts only with a word that says now.
