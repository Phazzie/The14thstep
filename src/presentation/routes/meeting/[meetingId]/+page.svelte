<!--
FILE: src/presentation/routes/meeting/[meetingId]/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Render the live meeting room.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: snapshot (RoomSnapshot), clientTuning (ClientTuningConfig)
OUTPUTS: The room view: MeetingCircle, Transcript, one composer control, the "I need help" control; the live crisis panel written to the layout's store
STATUS: TRANSLATED

STEP 1: Create one snapshot store from the server snapshot (client/snapshot-store.ts). All rendering reads the store; nothing reads a client timer to decide who speaks.
STEP 2: Create one intent client for this meeting id (client/intent-client.ts) and one advance loop (client/advance-loop.ts) bound to the store, the client and data.clientTuning.
STEP 3: Render MeetingCircle with seats and speakingSlug from the store.
STEP 4: Render Transcript with entries from the store, inside an aria-live="polite" region so each newly committed entry is announced once.
STEP 5: Render exactly one control from composer mode: introduce/share -> Composer; topic -> TopicPicker; crisis_choice -> CrisisChoice with the store's crisisChoice; reflection -> ReflectionPanel; waiting -> no control (a quiet "the room is talking" status line only).
STEP 6: Track one inFlight flag per control and pass the latest IntentReply to Composer, so its text clears only after intent_settled.
STEP 7: Always render the "I need help" control while the meeting is not finished; it sends { type: 'ask_for_help' } through the intent client and is disabled while that request is in flight. A repeat press while crisis is active is replayed by the server, so no client key is needed.
STEP 8: Write the store's crisisPanel into useCrisisPanel() on every change (expanded once true; never collapses again), and write null back on destroy, so the layout's banner shows the live panel.
STEP 9: Start the advance loop on mount; stop it on destroy and when the page is hidden, then resume on visibility (the server state is the truth; nothing is lost while hidden). Show the loop's 'quiet' status with a Continue button and its 'stopped_error' status with a plain message and a link home.
STEP 10: Never render archetype labels, intake mood, clean-time choice or mind text: the snapshot does not carry them and this page must not ask for them.
STEP 11: On a workflow_failed STATE_CHANGED or a version gap, let the store resync (it calls loadRoom through invalidate); show no error text for a resync.
-->

<script lang="ts">
	import { invalidate } from '$app/navigation';
	import type { Beat } from '../../../../contracts/beat';
	import type { ClientTuningConfig } from '../../../../contracts/config';
	import type { EntryId } from '../../../../contracts/ids';
	import type { UserIntent } from '../../../../contracts/intents';
	import type { RoomSnapshot } from '../../../../contracts/snapshot';
	import MeetingCircle from '../../../components/MeetingCircle.svelte';
	import Transcript from '../../../components/Transcript.svelte';
	import Composer from '../../../components/Composer.svelte';
	import TopicPicker from '../../../components/TopicPicker.svelte';
	import CrisisChoice from '../../../components/CrisisChoice.svelte';
	import ReflectionPanel from '../../../components/ReflectionPanel.svelte';
	import { createSnapshotStore } from '../../../client/snapshot-store';
	import { createIntentClient, type IntentReply, type IntentSender } from '../../../client/intent-client';
	import { createAdvanceLoop } from '../../../client/advance-loop';
	import { useCrisisPanel } from '../../../client/crisis-panel-context';

	interface Props {
		data: { snapshot: RoomSnapshot; clientTuning: ClientTuningConfig };
	}

	let { data }: Props = $props();

	// Page chrome written in this file; every room, gate, topic and crisis string comes from the snapshot.
	const CHROME = {
		heading: 'The meeting',
		transcript: 'What has been said',
		circle: { circle: 'Who is in the room', you: 'you' },
		composer: {
			introduce: 'Introduce me',
			share: 'Share',
			pass: 'Pass',
			notSent: "That didn't go through. Your words are still here, so you can send them again.",
			textInvalid: 'That is longer than the room can take. Please shorten it and send it again.'
		},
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
	/** Same key the meeting load registers with depends(). */
	const ROOM_SNAPSHOT_DEPENDENCY = 'room:snapshot';

	// (STEP 1) One store from the server snapshot; resync reruns the meeting load through invalidate.
	const room = createSnapshotStore(data.snapshot, async () => {
		await invalidate(ROOM_SNAPSHOT_DEPENDENCY);
		return data.snapshot;
	});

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
	const livePanel = useCrisisPanel();

	const gateBeatOf = (beat: Beat | null): Extract<Beat, { kind: 'user_gate' }> | null => (beat?.kind === 'user_gate' ? beat : null);
	const snap = $derived($room);
	const gateBeat = $derived(gateBeatOf(snap.activeBeat));
	const gateMode = $derived(snap.composer === 'introduce' || snap.composer === 'share' ? snap.composer : null);
	const finished = $derived(snap.composer === 'reflection' || snap.activeBeat?.kind === 'finished');

	// (STEP 6) One in-flight flag per control; the latest gate reply goes to the Composer.
	let gateInFlight = $state(false);
	let gateReply = $state<IntentReply | null>(null);
	let topicInFlight = $state(false);
	let choiceInFlight = $state(false);
	let helpInFlight = $state(false);
	let expandingIds = $state<ReadonlySet<EntryId>>(new Set());
	let transcriptEnd = $state<HTMLElement | null>(null);

	/** A person's intent; a stale or lost reply re-reads the room (no error text for a resync). */
	async function sendUserIntent(intent: UserIntent): Promise<IntentReply> {
		const reply = await sender.send(intent);
		if (reply.status === 'transport_error' || (reply.status === 'failed' && reply.code === 'STALE_BEAT')) void room.resync();
		return reply;
	}

	async function sendGate(intent: UserIntent): Promise<void> {
		if (gateInFlight) return;
		gateInFlight = true;
		gateReply = null;
		const reply = await sendUserIntent(intent);
		gateReply = reply;
		gateInFlight = false;
		if (reply.status === 'settled') transcriptEnd?.focus();
	}

	function introduce(): void {
		if (gateBeat !== null) void sendGate({ type: 'introduce', expectedBeatId: gateBeat.id });
	}

	function share(text: string): void {
		if (gateBeat !== null) void sendGate({ type: 'share', expectedBeatId: gateBeat.id, text });
	}

	function pass(): void {
		if (gateBeat !== null) void sendGate({ type: 'pass', expectedBeatId: gateBeat.id });
	}

	async function chooseTopic(topic: string): Promise<void> {
		const beat = snap.activeBeat;
		if (topicInFlight || beat === null) return;
		topicInFlight = true;
		await sendUserIntent({ type: 'choose_topic', expectedBeatId: beat.id, topic });
		topicInFlight = false;
	}

	async function crisisChoice(type: 'resume_meeting' | 'stay_with_support'): Promise<void> {
		const beat = snap.activeBeat;
		if (choiceInFlight || beat === null) return;
		choiceInFlight = true;
		await sendUserIntent({ type, expectedBeatId: beat.id });
		choiceInFlight = false;
	}

	// (STEP 7) Always available until the meeting is finished; a repeat press while in crisis is replayed by the server.
	async function askForHelp(): Promise<void> {
		if (helpInFlight) return;
		helpInFlight = true;
		await sendUserIntent({ type: 'ask_for_help' });
		helpInFlight = false;
	}

	async function expand(entryId: EntryId): Promise<void> {
		if (expandingIds.has(entryId)) return;
		expandingIds = new Set([...expandingIds, entryId]);
		await sendUserIntent({ type: 'expand_share', entryId });
		expandingIds = new Set([...expandingIds].filter((id) => id !== entryId));
	}

	// (STEP 8) The live panel goes to the layout's banner (the store keeps it expanded once true); null on destroy.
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
			lastReply={gateReply}
			labels={CHROME.composer}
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
