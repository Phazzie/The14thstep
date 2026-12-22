<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import MeetingCircle from '$lib/components/MeetingCircle.svelte';
	import MeetingReflection from '$lib/components/MeetingReflection.svelte';
	import SystemMessage from '$lib/components/SystemMessage.svelte';
	import type { load } from './+page.server';
	type PageData = ReturnType<typeof load>;

	let { data }: { data: PageData } = $props();
	let snapshot = $state.raw(untrack(() => data.initial));
	let current = $derived(snapshot.entries.at(-1));
	let paused = $state(false);
	let problem = $state('');
	let speed = $state(1);
	let transcript: HTMLOListElement;
	let visible = $state(false);
	let active = $derived(current?.beat.kind === 'character_share' ? current.beat.characterId : null);

	onMount(() => {
		const sync = () => {
			visible = !document.hidden;
		};
		sync();
		document.addEventListener('visibilitychange', sync);
		void tick().then(() => {
			if (transcript) transcript.scrollTop = transcript.scrollHeight;
		});
		return () => document.removeEventListener('visibilitychange', sync);
	});

	$effect(() => {
		if (!visible || paused || problem || snapshot.finished) return;
		const abort = new AbortController();
		const cursor = snapshot.cursor;
		const wait = (current?.beat.pauseAfterMs ?? 400) / speed;
		const timer = setTimeout(async () => {
			try {
				const response = await fetch('/next', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ cursor }),
					signal: abort.signal
				});
				if (!response.ok) {
					problem =
						response.status === 401
							? 'Rehearsal expired. Reload to start over.'
							: 'The room paused. Try again.';
					return;
				}
				const next = await response.json();
				if (abort.signal.aborted) return;
				if (
					!Number.isSafeInteger(next.cursor) ||
					next.cursor <= cursor ||
					next.cursor !== next.entries.length
				) {
					problem = 'The room lost its place. Reload to reconnect.';
					return;
				}
				snapshot = next;
				await tick();
				if (transcript) transcript.scrollTop = transcript.scrollHeight;
			} catch {
				if (!abort.signal.aborted) problem = 'Connection lost. Retry to continue.';
			}
		}, wait);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	});
</script>

<svelte:head><title>The 14th Step · Listening rehearsal</title></svelte:head>

<main>
	<header>
		<div>
			<small>THE 14TH STEP &nbsp; / &nbsp; SCRIPTED REHEARSAL</small>
			<h1>The ride home</h1>
		</div>
		{#if !snapshot.finished}
			<nav aria-label="Playback">
				<button
					disabled={!visible}
					aria-label={`Playback speed ${speed}×`}
					onclick={() => (speed = speed === 1 ? 5 : 1)}>{speed}×</button
				>
				<button disabled={!visible} onclick={() => (paused = !paused)}
					>{paused ? 'Resume' : 'Pause'}</button
				>
			</nav>
		{/if}
	</header>
	<div class="room">
		<aside><MeetingCircle characters={data.characters} activeCharacterId={active} /></aside>
		<section aria-label="Meeting transcript">
			<ol bind:this={transcript} aria-live="polite">
				{#each snapshot.entries as entry (entry.beat.id)}
					<li data-beat={entry.beat.id} data-phase={entry.beat.phase}>
						{#if entry.beat.kind === 'finished'}
							<MeetingReflection summary={entry.text} />
						{:else if entry.speaker}
							<strong>{entry.speaker}</strong>
							<p>{entry.text}</p>
						{:else}
							<SystemMessage message={entry.text} kind="ritual" />
						{/if}
					</li>
				{/each}
			</ol>
			{#if problem}
				<div role="alert">{problem} <button onclick={() => (problem = '')}>Retry</button></div>
			{/if}
		</section>
	</div>
	<footer>
		{snapshot.finished ? 'Meeting complete' : paused ? 'Paused' : 'Listening only'} · Local preview with
		sample dialogue
	</footer>
</main>

<style>
	:global(body) {
		margin: 0;
		background: #101828;
		color: #f5f0e5;
		font-family: system-ui, sans-serif;
	}
	main {
		max-width: 58rem;
		margin: auto;
		height: 100dvh;
		box-sizing: border-box;
		padding: clamp(1rem, 4vw, 2.5rem);
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	header,
	nav {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		justify-content: space-between;
	}
	h1 {
		font-size: clamp(1.35rem, 4vw, 2.2rem);
		margin: 0.25rem 0 0;
		font-family: Georgia, serif;
		font-weight: normal;
	}
	small,
	strong {
		color: #ffd59d;
		font-size: 0.75rem;
		letter-spacing: 0.08em;
	}
	.room {
		flex: 1;
		display: grid;
		grid-template-columns: 13rem minmax(0, 1fr);
		gap: 1.2rem;
		min-height: 0;
	}
	aside {
		overflow: auto;
	}
	section {
		display: flex;
		min-height: 0;
		flex-direction: column;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0 0.45rem 0 0;
		overflow: auto;
		flex: 1;
	}
	li {
		padding: 0.85rem 1rem;
		background: #19263b;
		margin-bottom: 0.55rem;
		border-radius: 0.75rem;
	}
	p {
		margin: 0.25rem 0 0;
		line-height: 1.55;
	}
	button {
		background: #243959;
		color: white;
		border: 1px solid #567195;
		border-radius: 0.65rem;
		padding: 0.65rem 0.85rem;
		cursor: pointer;
		min-height: 44px;
	}
	footer {
		font-size: 0.8rem;
		color: #afc1d9;
	}
	@media (max-width: 640px) {
		.room {
			grid-template-columns: 100%;
			grid-template-rows: auto minmax(0, 1fr);
			gap: 0.7rem;
		}
		aside :global(.circle-panel ul) {
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 0.25rem;
		}
		aside :global(.circle-panel li) {
			padding: 0.3rem;
			min-width: 0;
			overflow-wrap: anywhere;
		}
		aside :global(.circle-panel .name) {
			font-size: 0.78rem;
		}
		aside :global(.circle-panel .meta),
		aside :global(.circle-panel .speaking) {
			display: none;
		}
		small {
			font-size: 0.6rem;
		}
	}
</style>
