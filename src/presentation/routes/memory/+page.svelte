<!--
FILE: src/presentation/routes/memory/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Show what the room remembers about the person.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; $app/forms (enhance)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: notes (readonly MemoryNoteView[]: id, kind, aboutName, text, createdAt); form: { deletedCount } | null
OUTPUTS: The memory page: note list, delete-all form, confirmation
STATUS: TRANSLATED

STEP 1: Render a heading and one plain sentence saying these are paraphrased themes and callbacks, never the person's own words. This is page chrome written in this file; the load returns no copy.
STEP 2: List each note with its kind and aboutName (the character it is about; nothing when null). Show nothing else about the meeting it came from.
STEP 3: Render an empty state when there are no notes.
STEP 4: Render one "forget everything" form posting to ?/forget, with a confirm step (a second button press, not a browser dialog).
STEP 5: Disable the button while the request is in flight (double-submit guard).
STEP 6: After success, announce "{deletedCount} notes deleted" in a polite live region and show the empty state.
-->

<script lang="ts">
	import { enhance } from '$app/forms';
	import type { MemoryNoteView } from '../../../contracts/memory';

	interface Props {
		data: { notes: readonly MemoryNoteView[] };
		form: { deletedCount: number } | null;
	}

	let { data, form }: Props = $props();

	// Page chrome written in this file (STEP 1).
	const KIND_LABELS: Readonly<Record<MemoryNoteView['kind'], string>> = {
		theme: 'Something the room talked about',
		callback: 'Something to bring back'
	};

	let confirming = $state(false);
	let busy = $state(false);
	const deletedLine = $derived(form === null ? '' : form.deletedCount === 1 ? '1 note deleted.' : `${form.deletedCount} notes deleted.`);
</script>

<svelte:head>
	<title>What the room remembers</title>
</svelte:head>

<!-- (STEP 1) -->
<h1>What the room remembers</h1>
<p>These are short themes and callbacks the room took from your meetings, in the room's own words. They never hold what you said word for word.</p>

<!-- (STEPs 2, 3) Kind and who it is about; nothing about the meeting it came from. -->
{#if data.notes.length === 0}
	<p class="empty">The room doesn't remember anything about you right now.</p>
{:else}
	<ul class="notes">
		{#each data.notes as note (note.id)}
			<li>
				<p class="kind">{KIND_LABELS[note.kind]}{#if note.aboutName !== null}<span> · {note.aboutName}</span>{/if}</p>
				<p class="text">{note.text}</p>
			</li>
		{/each}
	</ul>

	<!-- (STEPs 4, 5) A second press confirms; the submit button is disabled while the request is in flight. -->
	<form
		method="POST"
		action="?/forget"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update();
				busy = false;
				confirming = false;
			};
		}}
	>
		{#if confirming}
			<p id="forget-confirm">This deletes every note. It can't be undone.</p>
			<button type="submit" disabled={busy} aria-describedby="forget-confirm">Yes, forget everything</button>
			<button type="button" disabled={busy} onclick={() => (confirming = false)}>Keep them</button>
		{:else}
			<button type="button" onclick={() => (confirming = true)}>Forget everything</button>
		{/if}
	</form>
{/if}

<!-- (STEP 6) -->
<p class="visually-hidden" aria-live="polite">{deletedLine}</p>
<p><a href="/">Back to the start</a></p>

<style>
	.notes {
		margin: 0 0 1.5rem;
		padding: 0;
		list-style: none;
	}

	.notes li {
		padding: 0.6rem 0;
		border-bottom: 1px solid #e1e7ec;
	}

	.kind {
		margin: 0;
		color: #4a5661;
		font-size: 0.9rem;
	}

	.text {
		margin: 0.15rem 0 0;
	}

	.empty {
		color: #4a5661;
	}

	button {
		margin-right: 0.5rem;
		padding: 0.5rem 1rem;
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
