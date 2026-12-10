<!--
FILE: src/presentation/components/TopicPicker.svelte
LAYER: 4 - Presentation
PURPOSE: Offer the topic options.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: topicOptions (readonly string[]), inFlight (boolean); callback onChoose(topic)
OUTPUTS: A list of topic buttons; calls onChoose with the exact option string
STATUS: TRANSLATED

STEP 1: Render one button per topicOptions entry, in order, as a radio-style group with a visible label.
STEP 2: Send the option string exactly as received (no trimming or rewording); the server requires an exact match.
STEP 3: Disable all buttons while inFlight is true.
STEP 4: Move focus to the first option when the picker opens.
-->

<script lang="ts">
	interface Props {
		topicOptions: readonly string[];
		inFlight: boolean;
		label: string; // The group's visible label: page chrome passed down.
		onChoose: (topic: string) => void;
	}

	let { topicOptions, inFlight, label, onChoose }: Props = $props();
	let group = $state<HTMLElement | null>(null);

	// (STEP 4) Focus the first option when the picker opens.
	$effect(() => {
		group?.querySelector('button')?.focus();
	});
</script>

<!-- (STEPs 1-3) One button per option, in order; the exact option string goes back to the server. -->
<div class="topics" role="group" aria-labelledby="topic-label" bind:this={group}>
	<p id="topic-label" class="label">{label}</p>
	<ul>
		{#each topicOptions as option, index (index)}
			<li>
				<button type="button" disabled={inFlight} onclick={() => onChoose(option)}>{option}</button>
			</li>
		{/each}
	</ul>
</div>

<style>
	.label {
		margin: 0 0 0.5rem;
		font-weight: 600;
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	button {
		padding: 0.5rem 0.9rem;
		border: 1px solid #44525e;
		border-radius: 1rem;
		background: #ffffff;
		color: #1d2730;
		font: inherit;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
