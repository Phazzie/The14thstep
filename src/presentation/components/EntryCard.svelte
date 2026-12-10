<!--
FILE: src/presentation/components/EntryCard.svelte
LAYER: 4 - Presentation
PURPOSE: Render one transcript entry.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: entry (EntryView), expanding (boolean), onExpand (entryId) => void
OUTPUTS: One entry: speaker label, text, optional "tell me more" button
STATUS: TRANSLATED

STEP 1: Render speakerLabel (empty for room lines, which render in the room-line style instead).
STEP 2: Render text as plain text only (Svelte text binding, never {@html}). For kinds crisis_script and room_line, split text on '\n' and render each part as its own line (one crisis_script entry holds every responder line of a support beat; the Stay close is one room_line entry of joined lines).
STEP 3: Style by kind, one style per EntryKind: character_share, user_share, room_line, action, crisis_script, expansion, closing_summary.
STEP 4: Show a "tell me more" button only when entry.canExpand is true; disable it while expanding is true (double-click guard); call onExpand(entry.id).
-->

<script lang="ts">
	import type { EntryId } from '../../contracts/ids';
	import type { EntryView } from '../../contracts/snapshot';

	interface Props {
		entry: EntryView;
		expanding: boolean;
		tellMeMoreLabel: string; // Page chrome passed down; this component holds no copy.
		onExpand: (entryId: EntryId) => void;
	}

	let { entry, expanding, tellMeMoreLabel, onExpand }: Props = $props();

	// (STEP 2) Scripted room and crisis entries hold several lines joined by '\n'.
	const lines = $derived(entry.kind === 'crisis_script' || entry.kind === 'room_line' ? entry.text.split('\n') : [entry.text]);
	const speakerId = $derived(`speaker-${entry.id}`);
</script>

<!-- (STEP 3) One style per EntryKind through the kind-* class. Text is plain text bindings only, never {@html}. -->
<article class="entry kind-{entry.kind}">
	<!-- (STEP 1) -->
	{#if entry.speakerLabel !== ''}
		<p class="speaker" id={speakerId}>{entry.speakerLabel}</p>
	{/if}
	{#each lines as line, index (index)}
		<p class="line">{line}</p>
	{/each}
	<!-- (STEP 4) -->
	{#if entry.canExpand}
		<button
			type="button"
			class="expand"
			disabled={expanding}
			aria-describedby={entry.speakerLabel !== '' ? speakerId : undefined}
			onclick={() => onExpand(entry.id)}>{tellMeMoreLabel}</button
		>
	{/if}
</article>

<style>
	.entry {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border-left: 3px solid transparent;
	}

	.speaker {
		margin: 0 0 0.15rem;
		font-weight: 600;
	}

	.line {
		margin: 0 0 0.25rem;
		white-space: pre-line;
	}

	.kind-character_share {
		border-left-color: #7f8f9c;
	}

	.kind-user_share {
		border-left-color: #2f6f8f;
		background: #f1f7fa;
	}

	.kind-room_line {
		color: #4a5661;
		font-style: italic;
	}

	.kind-action {
		color: #4a5661;
		font-style: italic;
		font-size: 0.95rem;
	}

	.kind-crisis_script {
		border-left-color: #b85c00;
		background: #fff4e0;
	}

	.kind-expansion {
		margin-left: 1.25rem;
		border-left-color: #b4c0ca;
	}

	.kind-closing_summary {
		border-left-color: #5c7f5c;
		background: #f3f8f3;
	}

	.expand {
		margin-top: 0.25rem;
		padding: 0.3rem 0.7rem;
		border: 1px solid #7f8f9c;
		border-radius: 0.375rem;
		background: #ffffff;
		color: #1d2730;
		font: inherit;
		font-size: 0.9rem;
		cursor: pointer;
	}

	.expand:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
