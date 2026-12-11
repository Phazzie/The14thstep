<!--
FILE: src/presentation/routes/memory/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Show what the room remembers about the person.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; $app/forms (enhance)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts: notes (readonly MemoryNoteView[]: id, kind, aboutName, text, createdAt), confirming (boolean, from ?confirm=1); form: { deletedCount } | null
OUTPUTS: The memory page: note list, delete-all form, confirmation
STATUS: TRANSLATED

STEP 1: Render a heading and one plain sentence saying these are paraphrased themes and callbacks, never the person's own words. This is page chrome written in this file; the load returns no copy.
STEP 2: List each note with its kind and aboutName (the character it is about; nothing when null). Show nothing else about the meeting it came from.
STEP 3: Render an empty state when there are no notes.
STEP 4: Render one "forget everything" form posting to ?/forget, with a confirm step (a second button press, not a browser dialog). The confirm step works with no script: the first button is a GET form to ?confirm=1 (the load returns confirming), the second posts ?/forget, and "Keep them" is a link back to /memory. With script, the first button and "Keep them" switch the step in place without a navigation. (Changed 2026-12-10, AUDIT Gate 4 P13) (Changed 2026-12-11, AUDIT W4: the buttons say "Forget all notes", and the confirm text says exactly what is deleted (every note listed, and notes from any meeting already started) and what is not (past meetings and what was said in them, including what the person wrote when they joined). Whether that should be deleted too is an open owner decision, BLUEPRINT 7.3 #8.)
STEP 5: Disable the button while the request is in flight (double-submit guard).
STEP 6: After success, announce "{deletedCount} notes deleted" in a polite live region and show the empty state.
-->

<script lang="ts">
	import { enhance } from '$app/forms';
	import type { MemoryNoteView } from '../../../contracts/memory';

	interface Props {
		data: { notes: readonly MemoryNoteView[]; confirming: boolean };
		form: { deletedCount: number } | null;
	}

	let { data, form }: Props = $props();

	// Page chrome written in this file (STEP 1).
	const KIND_LABELS: Readonly<Record<MemoryNoteView['kind'], string>> = {
		theme: 'Something the room talked about',
		callback: 'Something to bring back'
	};

	/** null until the person presses a confirm-step button on this page; then their choice wins over the URL's ?confirm=1. */
	let confirmChoice = $state<boolean | null>(null);
	const confirming = $derived(confirmChoice ?? data.confirming);
	let busy = $state(false);

	function startConfirm(event: SubmitEvent): void {
		event.preventDefault(); // With script: switch in place. Without script the GET form loads ?confirm=1.
		confirmChoice = true;
	}

	function keepNotes(event: MouseEvent): void {
		event.preventDefault(); // With script: switch back in place. Without script the link loads /memory.
		confirmChoice = false;
	}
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

	<!-- (STEPs 4, 5) A second press confirms; it works with no script. The submit button is disabled while the request is in flight. -->
	{#if confirming}
		<form
			method="POST"
			action="?/forget"
			use:enhance={() => {
				busy = true;
				return async ({ update }) => {
					await update();
					busy = false;
					confirmChoice = false;
				};
			}}
		>
			<p id="forget-confirm">
				This deletes every note listed above, and the room won't keep notes from any meeting you've already started. It doesn't delete your
				past meetings or what was said in them, including what you wrote when you joined. It can't be undone.
			</p>
			<button type="submit" disabled={busy} aria-describedby="forget-confirm">Yes, forget all notes</button>
			<a class="keep" href="/memory" onclick={keepNotes}>Keep them</a>
		</form>
	{:else}
		<form method="GET" action="/memory" onsubmit={startConfirm}>
			<input type="hidden" name="confirm" value="1" />
			<button type="submit">Forget all notes</button>
		</form>
	{/if}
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
