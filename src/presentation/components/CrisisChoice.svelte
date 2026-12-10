<!--
FILE: src/presentation/components/CrisisChoice.svelte
LAYER: 4 - Presentation
PURPOSE: Offer resume or stay after crisis support.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: choice (CrisisChoiceView from RoomSnapshot.crisisChoice: promptText, resumeLabel, stayLabel), inFlight (boolean); callbacks onResume(), onStay()
OUTPUTS: The scripted question with two buttons
STATUS: TRANSLATED

STEP 1: Render choice.promptText as plain text.
STEP 2: Render a button labelled choice.resumeLabel -> onResume() and a button labelled choice.stayLabel -> onStay(). All copy comes from the snapshot (CrisisScriptConfig, owner-reviewed); this component holds no copy. Neither button is styled as the default.
STEP 3: Disable both while inFlight is true.
STEP 4: Move focus to the prompt when the choice opens.
-->

<script lang="ts">
	import type { CrisisChoiceView } from '../../contracts/snapshot';

	interface Props {
		choice: CrisisChoiceView;
		inFlight: boolean;
		onResume: () => void;
		onStay: () => void;
	}

	let { choice, inFlight, onResume, onStay }: Props = $props();
	let prompt = $state<HTMLElement | null>(null);

	// (STEP 4) Focus the scripted prompt when the choice opens.
	$effect(() => {
		prompt?.focus();
	});
</script>

<!-- (STEPs 1-3) Scripted copy from the snapshot only; neither button is the default; both disabled while in flight. -->
<section class="crisis-choice" aria-labelledby="crisis-choice-prompt">
	<p id="crisis-choice-prompt" class="prompt" tabindex="-1" bind:this={prompt}>{choice.promptText}</p>
	<div class="actions">
		<button type="button" disabled={inFlight} onclick={() => onResume()}>{choice.resumeLabel}</button>
		<button type="button" disabled={inFlight} onclick={() => onStay()}>{choice.stayLabel}</button>
	</div>
</section>

<style>
	.crisis-choice {
		padding: 1rem;
		border: 1px solid #c9d3dd;
		border-radius: 0.5rem;
		background: #fbfcfd;
	}

	.prompt {
		margin: 0 0 1rem;
		font-size: 1.05rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}

	button {
		padding: 0.6rem 1rem;
		border: 1px solid #44525e;
		border-radius: 0.375rem;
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
