<!--
FILE: src/presentation/components/ReflectionPanel.svelte
LAYER: 4 - Presentation
PURPOSE: Show the closing reflection.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: summaryText (string | null)
OUTPUTS: The closing panel: summary text when present, a link to /memory, a link to start over
STATUS: TRANSLATED

STEP 1: Render summaryText as plain text when present. When null (a Stay close, which has no summary) render nothing in its place; the scripted closing lines are already in the transcript.
STEP 2: Render a link to /memory ("What the room remembers").
STEP 3: Render a link back to / to start a new meeting.
STEP 4: Move focus to the panel heading when it opens.
-->

<script lang="ts">
	interface ReflectionLabels {
		heading: string;
		memoryLink: string;
		startOver: string;
	}

	interface Props {
		summaryText: string | null;
		labels: ReflectionLabels; // Page chrome passed down; this component holds no copy.
	}

	let { summaryText, labels }: Props = $props();
	let heading = $state<HTMLElement | null>(null);

	// (STEP 4) Focus the heading when the panel opens.
	$effect(() => {
		heading?.focus();
	});
</script>

<section class="reflection" aria-labelledby="reflection-heading">
	<h2 id="reflection-heading" tabindex="-1" bind:this={heading}>{labels.heading}</h2>
	<!-- (STEP 1) Nothing in place of a null summary: a Stay close has its scripted lines in the transcript. -->
	{#if summaryText !== null}
		<p class="summary">{summaryText}</p>
	{/if}
	<!-- (STEPs 2, 3) -->
	<nav class="links">
		<a href="/memory">{labels.memoryLink}</a>
		<a href="/">{labels.startOver}</a>
	</nav>
</section>

<style>
	.reflection {
		padding: 1rem;
		border-top: 1px solid #c9d3dd;
	}

	h2 {
		margin: 0 0 0.75rem;
		font-size: 1.2rem;
	}

	.summary {
		white-space: pre-line;
	}

	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 1.25rem;
	}
</style>
