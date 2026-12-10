<!--
FILE: src/presentation/components/Transcript.svelte
LAYER: 4 - Presentation
PURPOSE: List the committed transcript entries.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; ./EntryCard.svelte
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: entries (readonly EntryView[]), onExpand (entryId) => void, expandingIds (set of entry ids with an expansion request in flight)
OUTPUTS: An ordered list of EntryCard, expansions nested under their parent
STATUS: TRANSLATED

STEP 1: Render entries in sequence order. Place an entry with parentEntryId directly under its parent.
STEP 2: Render each with EntryCard. Pass the entry (canExpand included) and whether an expansion request is in flight for it.
STEP 3: Keep the list in an aria-live="polite" region owned by the page so each new entry is announced once; do not re-announce on resync or when entry_updated replaces an entry.
STEP 4: Scroll the newest entry into view unless the person has scrolled up; use instant scroll under prefers-reduced-motion.
STEP 5: Render only what EntryView carries. Rejected or skipped generations never reach this list because the server never commits them.
-->

<script lang="ts">
	import type { EntryId } from '../../contracts/ids';
	import type { EntryView } from '../../contracts/snapshot';
	import EntryCard from './EntryCard.svelte';

	interface Props {
		entries: readonly EntryView[];
		expandingIds: ReadonlySet<EntryId>;
		tellMeMoreLabel: string; // Page chrome passed down to EntryCard.
		onExpand: (entryId: EntryId) => void;
	}

	let { entries, expandingIds, tellMeMoreLabel, onExpand }: Props = $props();

	interface Row {
		entry: EntryView;
		children: readonly EntryView[];
	}

	// (STEP 1) Sequence order; an entry with a known parent sits directly under it.
	function arrange(list: readonly EntryView[]): readonly Row[] {
		const sorted = [...list].sort((a, b) => a.sequence - b.sequence);
		const ids = new Set(sorted.map((e) => e.id));
		const children = new Map<EntryId, EntryView[]>();
		const top: EntryView[] = [];
		for (const entry of sorted) {
			const parent = entry.parentEntryId;
			if (parent !== null && ids.has(parent)) children.set(parent, [...(children.get(parent) ?? []), entry]);
			else top.push(entry);
		}
		return top.map((entry) => ({ entry, children: children.get(entry.id) ?? [] }));
	}

	const rows = $derived(arrange(entries));
	const count = $derived(entries.length);

	// (STEP 4) Follow the newest entry unless the person scrolled up; instant under reduced motion.
	const NEAR_BOTTOM_PX = 120;
	let following = true;
	let end = $state<HTMLElement | null>(null);

	function onScroll(): void {
		following = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - NEAR_BOTTOM_PX;
	}

	$effect(() => {
		if (count === 0 || !following || end === null) return;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		end.scrollIntoView({ block: 'end', behavior: reduced ? 'instant' : 'smooth' });
	});
</script>

<svelte:window onscroll={onScroll} />

<!-- (STEPs 2, 3, 5) Keyed rows keep their DOM nodes across resyncs and entry_updated, so the page's polite live region announces only new entries. -->
<ol class="transcript">
	{#each rows as row (row.entry.id)}
		<li>
			<EntryCard entry={row.entry} expanding={expandingIds.has(row.entry.id)} {tellMeMoreLabel} {onExpand} />
			{#if row.children.length > 0}
				<ol class="children">
					{#each row.children as child (child.id)}
						<li>
							<EntryCard entry={child} expanding={expandingIds.has(child.id)} {tellMeMoreLabel} {onExpand} />
						</li>
					{/each}
				</ol>
			{/if}
		</li>
	{/each}
</ol>
<div class="end" bind:this={end}></div>

<style>
	.transcript,
	.children {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.transcript > li {
		margin-bottom: 0.5rem;
	}
</style>
