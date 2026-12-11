<!--
FILE: src/presentation/routes/meeting/[meetingId]/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Render the live meeting room.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/ (client/snapshot-fetch.ts and client/person-intent.ts added 2026-12-10, AUDIT Gate 4 P1, P3; no $app module: the $app/navigation import that the header never listed is gone, P12)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: snapshot (RoomSnapshot), clientTuning (ClientTuningConfig), inputLimits (InputLimitsCopyConfig, passed to Composer; added 2026-12-11, AUDIT X1)
OUTPUTS: The room view: MeetingCircle, Transcript, one composer control, the "I need help" control; the live crisis panel written to the layout's store
STATUS: TRANSLATED

STEP 1: Create one snapshot store from the server snapshot (client/snapshot-store.ts). All rendering reads the store; nothing reads a client timer to decide who speaks.
STEP 2: Create one intent client for this meeting id (client/intent-client.ts) and one advance loop (client/advance-loop.ts) bound to the store, the client and data.clientTuning.
STEP 3: Render MeetingCircle with seats and speakingSlug from the store.
STEP 4: Render Transcript with entries from the store, inside an aria-live="polite" region so each newly committed entry is announced once.
STEP 5: Render exactly one control from composer mode: introduce/share -> Composer; topic -> TopicPicker; crisis_choice -> CrisisChoice with the store's crisisChoice; reflection -> ReflectionPanel; waiting -> no control (a quiet "the room is talking" status line only).
STEP 6: Track one inFlight flag per control and pass the latest IntentReply to Composer, so its text clears only after intent_settled. Every person's intent now goes through client/person-intent.ts: a replayed reply (or one whose version is above the store's) resyncs first; the page owns the share text (bound into Composer) and clears it only on 'recorded'; on 'not_recorded' it keeps the words, shows the scripted not-recorded line, and if the gate closed under them shows them below the room until the next share gate opens with them in the box. A notice belongs to the beat id it answered and is never shown for another beat. (Changed 2026-12-10, AUDIT Gate 4 P1, P10) A crisis share that started support without being stored is also 'not_recorded', so its words stay in the box; the not-recorded line no longer says the room moved on. (Changed 2026-12-11, AUDIT Y1) The held words are not shown below the room while crisis support has been shown or once the meeting has finished, so crisis words are never repeated back during support; they still wait in the box for the next share gate. (Changed 2026-12-11, AUDIT Z5) A recorded share clears the box only when it still holds exactly the sent text, so words typed while the share was in flight are kept. (Changed 2026-12-11, AUDIT V5)
STEP 7: Always render the "I need help" control while the meeting is not finished; it sends { type: 'ask_for_help' } through the intent client and is disabled while that request is in flight. A repeat press while crisis is active is replayed by the server, so no client key is needed. A settled help request or crisis choice restarts the advance loop (start() is a no-op while it runs), so crisis support always appears even after the loop went quiet or stopped. Any reply that is not settled for topic, crisis choice or help shows a scripted "didn't go through, please try again" line; for help it also points to the numbers in the banner, which the layout always renders. (Changed 2026-12-10, AUDIT Gate 4 P2, P5)
STEP 8: Write the store's crisisPanel into useCrisisPanel() on every change (expanded once true; never collapses again), and write null back on destroy, so the layout's banner shows the live panel.
STEP 9: Start the advance loop on mount; stop it on destroy and when the page is hidden, then resume on visibility (the server state is the truth; nothing is lost while hidden). Show the loop's 'quiet' status with a Continue button and its 'stopped_error' status with a plain message and a link home.
STEP 10: Never render archetype labels, intake mood, clean-time choice or mind text: the snapshot does not carry them and this page must not ask for them.
STEP 11: On a workflow_failed STATE_CHANGED or a version gap, let the store resync (it calls loadRoom through invalidate); show no error text for a resync. The store resyncs through client/snapshot-fetch.ts (GET ./snapshot, an explicit result), not invalidate: a 404 or 503 during a resync keeps the room and the live crisis panel on screen and lets the loop's retry paths run. (Changed 2026-12-10, AUDIT Gate 4 P3)
-->

<script lang="ts">
	import type { Beat } from '../../../../contracts/beat';
	import type { ClientTuningConfig, InputLimitsCopyConfig } from '../../../../contracts/config';
	import type { BeatId, EntryId } from '../../../../contracts/ids';
	import type { UserIntent } from '../../../../contracts/intents';
	import type { RoomSnapshot } from '../../../../contracts/snapshot';
	import MeetingCircle from '../../../components/MeetingCircle.svelte';
	import Transcript from '../../../components/Transcript.svelte';
	import Composer from '../../../components/Composer.svelte';
	import TopicPicker from '../../../components/TopicPicker.svelte';
	import CrisisChoice from '../../../components/CrisisChoice.svelte';
	import ReflectionPanel from '../../../components/ReflectionPanel.svelte';
	import { createSnapshotStore } from '../../../client/snapshot-store';
	import { createSnapshotFetcher } from '../../../client/snapshot-fetch';
	import { createIntentClient, type IntentSender } from '../../../client/intent-client';
	import { createAdvanceLoop } from '../../../client/advance-loop';
	import { createPersonIntents, type PersonOutcome } from '../../../client/person-intent';
	import { useCrisisPanel } from '../../../client/crisis-panel-context';

	interface Props {
		data: { snapshot: RoomSnapshot; clientTuning: ClientTuningConfig; inputLimits: InputLimitsCopyConfig };
	}

	let { data }: Props = $props();

	// Page chrome written in this file; every room, gate, topic and crisis string comes from the snapshot.
	const CHROME = {
		heading: 'The meeting',
		transcript: 'What has been said',
		circle: { circle: 'Who is in the room', you: 'you' },
		composer: { introduce: 'Introduce me', share: 'Share', pass: 'Pass' },
		notices: {
			notSent: "That didn't go through. Your words are still here, so you can send them again.",
			textInvalid: 'That is longer than the room can take. Please shorten it and send it again.',
			notRecorded: "Your words weren't added to the meeting. They're still here.",
			heldHere: "These are your words from before that weren't recorded. You can send them now, change them, or clear the box."
		},
		held: "Your last words weren't recorded. They're kept here, and they'll be in the box the next time the room turns to you.",
		notThrough: "That didn't go through. Please try again.",
		helpNotThrough: "That didn't go through. Please press it again. The numbers at the top of the page work any time, day or night.",
		topic: 'Pick a topic for tonight',
		tellMeMore: 'Tell me more',
		reflection: { heading: 'After the meeting', memoryLink: 'What the room remembers', startOver: 'Start a new meeting' },
		help: 'I need help',
		talking: 'The room is talking.',
		quiet: 'The room is quiet for a moment.',
		continue: 'Continue',
		stopped: "The meeting can't go on right now.",
		home: 'Back to the start'
	} as const;

	// (STEP 1) One store from the server snapshot; resync fetches a fresh snapshot as an explicit result (STEP 11).
	const room = createSnapshotStore(data.snapshot, createSnapshotFetcher(data.snapshot.meetingId));

	// (STEP 2) One intent client for this meeting and one advance loop. Failed replies also reach the store (lastFailure, STEP 11).
	const client = createIntentClient(data.snapshot.meetingId, (event) => room.apply(event));
	const sender: IntentSender = {
		async send(intent) {
			const reply = await client.send(intent);
			if (reply.status === 'failed') {
				const beatId = 'expectedBeatId' in intent ? intent.expectedBeatId : null;
				room.apply({ type: 'workflow_failed', code: reply.code, retryAfterMs: reply.retryAfterMs, beatId });
			}
			return reply;
		}
	};
	const loop = createAdvanceLoop(room, sender, data.clientTuning);
	const loopStatus = loop.status;
	// (STEPs 6, 7) The person's intents resync first when replayed, and a settled one restarts the loop.
	const person = createPersonIntents(room, sender, () => loop.start());
	const livePanel = useCrisisPanel();

	const gateBeatOf = (beat: Beat | null): Extract<Beat, { kind: 'user_gate' }> | null => (beat?.kind === 'user_gate' ? beat : null);
	const didNotGoThrough = (outcome: PersonOutcome): boolean => outcome === 'not_sent' || outcome === 'text_invalid';
	const snap = $derived($room);
	const gateBeat = $derived(gateBeatOf(snap.activeBeat));
	const gateMode = $derived(snap.composer === 'introduce' || snap.composer === 'share' ? snap.composer : null);
	const finished = $derived(snap.composer === 'reflection' || snap.activeBeat?.kind === 'finished');
	const activeBeatId = $derived(snap.activeBeat?.id ?? null);

	// (STEP 6) One in-flight flag per control. The page owns the share text; each notice is tied to the beat it answered.
	let gateInFlight = $state(false);
	let draft = $state('');
	let gateNotice = $state<{ beatId: BeatId; outcome: PersonOutcome } | null>(null);
	let heldUnrecorded = $state(false);
	let topicInFlight = $state(false);
	let choiceInFlight = $state(false);
	let controlFailedFor = $state<BeatId | null>(null);
	let helpInFlight = $state(false);
	let helpFailed = $state(false);
	let expandingIds = $state<ReadonlySet<EntryId>>(new Set());
	let transcriptEnd = $state<HTMLElement | null>(null);

	const composerNotice = $derived.by(() => {
		const notice = gateBeat !== null && gateNotice?.beatId === gateBeat.id ? gateNotice.outcome : null;
		if (notice === 'not_sent') return CHROME.notices.notSent;
		if (notice === 'text_invalid') return CHROME.notices.textInvalid;
		if (notice === 'not_recorded') return CHROME.notices.notRecorded;
		return heldUnrecorded && draft.trim() !== '' ? CHROME.notices.heldHere : '';
	});
	const showHeld = $derived(heldUnrecorded && draft.trim() !== '' && gateMode !== 'share' && !finished && !snap.crisisPanel.expanded);
	const showControlFailed = $derived(controlFailedFor !== null && controlFailedFor === activeBeatId);

	async function sendGate(intent: UserIntent, beatId: BeatId): Promise<void> {
		if (gateInFlight) return;
		gateInFlight = true;
		gateNotice = null;
		const outcome = await person.send(intent);
		gateInFlight = false;
		gateNotice = { beatId, outcome };
		if (outcome === 'not_recorded') heldUnrecorded = true;
		if (outcome !== 'recorded') return;
		// (AUDIT V5) Words typed after pressing Share stay: the box clears only when it still holds exactly what was sent.
		if (intent.type !== 'share' || draft === intent.text) draft = '';
		heldUnrecorded = false;
		transcriptEnd?.focus();
	}

	function introduce(): void {
		if (gateBeat !== null) void sendGate({ type: 'introduce', expectedBeatId: gateBeat.id }, gateBeat.id);
	}

	function share(text: string): void {
		if (gateBeat !== null) void sendGate({ type: 'share', expectedBeatId: gateBeat.id, text }, gateBeat.id);
	}

	function pass(): void {
		if (gateBeat !== null) void sendGate({ type: 'pass', expectedBeatId: gateBeat.id }, gateBeat.id);
	}

	async function chooseTopic(topic: string): Promise<void> {
		const beat = snap.activeBeat;
		if (topicInFlight || beat === null) return;
		topicInFlight = true;
		controlFailedFor = null;
		const outcome = await person.send({ type: 'choose_topic', expectedBeatId: beat.id, topic });
		topicInFlight = false;
		if (didNotGoThrough(outcome)) controlFailedFor = beat.id;
	}

	async function crisisChoice(type: 'resume_meeting' | 'stay_with_support'): Promise<void> {
		const beat = snap.activeBeat;
		if (choiceInFlight || beat === null) return;
		choiceInFlight = true;
		controlFailedFor = null;
		const outcome = await person.send({ type, expectedBeatId: beat.id });
		choiceInFlight = false;
		if (didNotGoThrough(outcome)) controlFailedFor = beat.id;
	}

	// (STEP 7) Always available until the meeting is finished; a repeat press while in crisis is replayed by the server.
	async function askForHelp(): Promise<void> {
		if (helpInFlight) return;
		helpInFlight = true;
		helpFailed = false;
		const outcome = await person.send({ type: 'ask_for_help' });
		helpInFlight = false;
		helpFailed = didNotGoThrough(outcome);
	}

	async function expand(entryId: EntryId): Promise<void> {
		if (expandingIds.has(entryId)) return;
		expandingIds = new Set([...expandingIds, entryId]);
		await person.send({ type: 'expand_share', entryId });
		expandingIds = new Set([...expandingIds].filter((id) => id !== entryId));
	}

	// (STEP 8) The live panel goes to the layout's banner (the store keeps it expanded once true); null on destroy.
	// The server render shows the same panel through the page data (+page.server.ts crisisPanel; AUDIT Gate 4 P7).
	$effect(() => {
		livePanel.set(snap.crisisPanel);
	});
	$effect(() => () => livePanel.set(null));

	// (STEP 9) Start on mount, stop on destroy. The loop itself pauses while the page is hidden and resyncs on return.
	$effect(() => {
		loop.start();
		return () => loop.stop();
	});
</script>

<svelte:head>
	<title>{CHROME.heading}</title>
</svelte:head>

<h1 class="visually-hidden">{CHROME.heading}</h1>

<!-- (STEP 3) -->
<MeetingCircle seats={snap.seats} speakingSlug={snap.speakingSlug} userDisplayName={snap.userDisplayName} labels={CHROME.circle} />

<!-- (STEP 4) Each newly committed entry is announced once. (STEP 10) Only snapshot fields are rendered; no intake answer is. -->
<section class="transcript" aria-label={CHROME.transcript} aria-live="polite">
	<Transcript entries={snap.entries} {expandingIds} tellMeMoreLabel={CHROME.tellMeMore} onExpand={(id) => void expand(id)} />
</section>
<div class="transcript-end" tabindex="-1" bind:this={transcriptEnd}></div>

<!-- (STEP 5) Exactly one control for the composer mode. -->
<div class="control">
	{#if gateMode !== null && gateBeat !== null}
		<Composer
			mode={gateMode}
			beat={gateBeat}
			gatePromptText={snap.gatePromptText}
			listeningOnly={snap.listeningOnly}
			inFlight={gateInFlight}
			notice={composerNotice}
			bind:text={draft}
			labels={CHROME.composer}
			limits={data.inputLimits}
			onIntroduce={introduce}
			onShare={share}
			onPass={pass}
		/>
	{:else if snap.composer === 'topic'}
		<TopicPicker topicOptions={snap.topicOptions} inFlight={topicInFlight} label={CHROME.topic} onChoose={(topic) => void chooseTopic(topic)} />
	{:else if snap.composer === 'crisis_choice' && snap.crisisChoice !== null}
		<CrisisChoice
			choice={snap.crisisChoice}
			inFlight={choiceInFlight}
			onResume={() => void crisisChoice('resume_meeting')}
			onStay={() => void crisisChoice('stay_with_support')}
		/>
	{:else if snap.composer === 'reflection'}
		<ReflectionPanel summaryText={snap.summaryText} labels={CHROME.reflection} />
	{:else}
		<p class="status">{CHROME.talking}</p>
	{/if}

	<!-- (STEP 6) Words the room never recorded stay on screen until the next share gate opens with them in the box. -->
	{#if showHeld}
		<div class="held">
			<p class="notice" role="status">{CHROME.held}</p>
			<p class="held-words">{draft}</p>
		</div>
	{/if}
	<!-- (STEP 7) A topic or crisis choice that didn't go through, shown only while the same beat is still active. -->
	{#if showControlFailed}
		<p class="notice" role="status">{CHROME.notThrough}</p>
	{/if}

	<!-- (STEP 9) The loop's quiet and stopped states. -->
	{#if $loopStatus === 'quiet'}
		<p class="status">{CHROME.quiet}</p>
		<button type="button" onclick={() => loop.start()}>{CHROME.continue}</button>
	{:else if $loopStatus === 'stopped_error'}
		<p class="status">{CHROME.stopped} <a href="/">{CHROME.home}</a></p>
	{/if}
</div>

{#if !finished}
	<p class="help">
		<button type="button" class="help-button" disabled={helpInFlight} onclick={() => void askForHelp()}>{CHROME.help}</button>
	</p>
	{#if helpFailed}
		<p class="notice help-failed" role="alert">{CHROME.helpNotThrough}</p>
	{/if}
{/if}

<style>
	.transcript {
		margin: 1rem 0;
	}

	.transcript-end:focus {
		outline: none;
	}

	.control {
		margin: 1rem 0;
	}

	.status {
		color: #4a5661;
	}

	button {
		padding: 0.5rem 1rem;
		border: 1px solid #44525e;
		border-radius: 0.375rem;
		background: #ffffff;
		color: #1d2730;
		font: inherit;
		cursor: pointer;
	}

	.help {
		margin: 1.5rem 0;
		text-align: right;
	}

	.notice {
		color: #8a3b00;
	}

	.held-words {
		margin: 0.25rem 0 0;
		padding: 0.5rem 0.75rem;
		border-left: 3px solid #c9d3dd;
		white-space: pre-wrap;
	}

	.help-failed {
		text-align: right;
	}

	.help-button {
		border-color: #b85c00;
		color: #8a3b00;
		font-weight: 600;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
