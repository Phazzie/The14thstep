<!--
FILE: src/presentation/routes/dev/harness/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Render named scenarios against the fakes in development.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; ../../../harness/scenario-catalog.ts (names only)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: scenarioNames (readonly string[]), selected (string | null), snapshot (RoomSnapshot | null), inputLimits (InputLimitsCopyConfig; added 2026-12-12, AUDIT G6-1)
OUTPUTS: A scenario picker plus the same room components rendering the selected snapshot
STATUS: TRANSLATED

STEP 1: Render a clear "DEVELOPMENT HARNESS - fake data" banner at the top.
STEP 2: Render a list of scenario links (?scenario=<name>) from scenarioNames, each with its catalog description.
STEP 3: When a snapshot is present, render MeetingCircle, Transcript and the composer control (Composer, TopicPicker, CrisisChoice from snapshot.crisisChoice, ReflectionPanel) exactly as the meeting page does, and write snapshot.crisisPanel into the layout's crisis panel store, so every visual state can be checked without a model or database.
STEP 4: Never call the intent route from here; every control is read-only (callbacks are no-ops) in the harness. (Changed 2026-12-12, AUDIT G6-1) The Composer gets an empty notice and the server's inputLimits, matching its props since AUDIT Gate 4 P1 and X1.
-->

<script lang="ts">
	import type { Beat } from '../../../../contracts/beat';
	import type { RoomSnapshot } from '../../../../contracts/snapshot';
	import type { InputLimitsCopyConfig } from '../../../../contracts/config';
	import MeetingCircle from '../../../components/MeetingCircle.svelte';
	import Transcript from '../../../components/Transcript.svelte';
	import Composer from '../../../components/Composer.svelte';
	import TopicPicker from '../../../components/TopicPicker.svelte';
	import CrisisChoice from '../../../components/CrisisChoice.svelte';
	import ReflectionPanel from '../../../components/ReflectionPanel.svelte';
	import { useCrisisPanel } from '../../../client/crisis-panel-context';
	import { HARNESS_SCENARIOS } from '../../../harness/scenario-catalog';

	interface Props {
		data: { scenarioNames: readonly string[]; selected: string | null; snapshot: RoomSnapshot | null; inputLimits: InputLimitsCopyConfig };
	}

	let { data }: Props = $props();

	// Development chrome; the meeting page holds the same labels for the real room.
	const CHROME = {
		banner: 'DEVELOPMENT HARNESS - fake data',
		scenarios: 'Scenarios',
		none: 'Pick a scenario to render it.',
		circle: { circle: 'Who is in the room', you: 'you' },
		composer: { introduce: 'Introduce me', share: 'Share', pass: 'Pass', notSent: "That didn't go through.", textInvalid: 'That is too long.' },
		topic: 'Pick a topic for tonight',
		tellMeMore: 'Tell me more',
		reflection: { heading: 'After the meeting', memoryLink: 'What the room remembers', startOver: 'Start a new meeting' },
		talking: 'The room is talking.'
	} as const;

	const descriptions = new Map(HARNESS_SCENARIOS.map((s) => [s.name, s.description]));
	const livePanel = useCrisisPanel();
	const gateBeatOf = (beat: Beat | null): Extract<Beat, { kind: 'user_gate' }> | null => (beat?.kind === 'user_gate' ? beat : null);
	const snap = $derived(data.snapshot);
	const gateBeat = $derived(snap === null ? null : gateBeatOf(snap.activeBeat));
	const gateMode = $derived(snap !== null && (snap.composer === 'introduce' || snap.composer === 'share') ? snap.composer : null);

	// (STEP 4) Every control is read-only here: the callbacks do nothing and no intent is ever sent.
	const ignore = (): void => undefined;

	// (STEP 3) The scenario's crisis panel goes to the layout's banner; null when none is shown or on destroy.
	$effect(() => {
		livePanel.set(snap?.crisisPanel ?? null);
		return () => livePanel.set(null);
	});
</script>

<!-- (STEP 1) -->
<p class="dev-banner" role="note">{CHROME.banner}</p>

<!-- (STEP 2) -->
<nav aria-labelledby="scenario-heading">
	<h1 id="scenario-heading">{CHROME.scenarios}</h1>
	<ul>
		{#each data.scenarioNames as name (name)}
			<li>
				<a href="?scenario={name}" aria-current={data.selected === name ? 'page' : undefined}>{name}</a>
				<span class="description">{descriptions.get(name) ?? ''}</span>
			</li>
		{/each}
	</ul>
</nav>

<!-- (STEP 3) The same components the meeting page renders, fed the scenario snapshot. -->
{#if snap === null}
	<p>{CHROME.none}</p>
{:else}
	<MeetingCircle seats={snap.seats} speakingSlug={snap.speakingSlug} userDisplayName={snap.userDisplayName} labels={CHROME.circle} />
	<section aria-label={data.selected ?? ''}>
		<Transcript entries={snap.entries} expandingIds={new Set()} tellMeMoreLabel={CHROME.tellMeMore} onExpand={ignore} />
	</section>
	{#if gateMode !== null && gateBeat !== null}
		<Composer
			mode={gateMode}
			beat={gateBeat}
			gatePromptText={snap.gatePromptText}
			listeningOnly={snap.listeningOnly}
			inFlight={false}
			notice=""
			limits={data.inputLimits}
			labels={CHROME.composer}
			onIntroduce={ignore}
			onShare={ignore}
			onPass={ignore}
		/>
	{:else if snap.composer === 'topic'}
		<TopicPicker topicOptions={snap.topicOptions} inFlight={false} label={CHROME.topic} onChoose={ignore} />
	{:else if snap.composer === 'crisis_choice' && snap.crisisChoice !== null}
		<CrisisChoice choice={snap.crisisChoice} inFlight={false} onResume={ignore} onStay={ignore} />
	{:else if snap.composer === 'reflection'}
		<ReflectionPanel summaryText={snap.summaryText} labels={CHROME.reflection} />
	{:else}
		<p>{CHROME.talking}</p>
	{/if}
{/if}

<style>
	.dev-banner {
		margin: 0 0 1rem;
		padding: 0.5rem 0.75rem;
		background: #fde8e8;
		border: 2px dashed #a12c2c;
		color: #7a1f1f;
		font-weight: 700;
	}

	h1 {
		font-size: 1.2rem;
	}

	.description {
		display: block;
		color: #4a5661;
		font-size: 0.9rem;
	}
</style>
