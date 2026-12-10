<!--
FILE: src/presentation/components/CrisisBanner.svelte
LAYER: 4 - Presentation
PURPOSE: Show the crisis resources.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: crisisPanel (CrisisPanelView)
OUTPUTS: A banner that is always rendered with its title and every resource line visible
STATUS: TRANSLATED

STEP 1: Always render the banner on every page, error pages included. It is never hidden, dismissed or removed.
STEP 2: Render title and every resourceLines entry exactly as given (988 call or text, Crisis Text Line 741741, SAMHSA 1-800-662-4357, 911 for immediate danger). Copy comes from the scripted crisis config via page data; this component holds no numbers of its own.
STEP 3: Render phone numbers as tel: links and the text line as an sms: link.
STEP 4: The helpline numbers are ALWAYS visible, collapsed or not. Collapsed (crisisPanel.expanded false): a compact single block with the title and every resource line. Expanded (true): the same lines with the expanded crisis styling and title emphasis, role="region" with an accessible name. Collapsing may shorten surrounding text only; it never puts a number behind a click.
STEP 5: Once expanded is true for this meeting, keep it expanded (the server value is monotonic; the component never collapses it on its own).
-->

<script lang="ts">
	import type { CrisisPanelView } from '../../contracts/snapshot';

	interface Props {
		crisisPanel: CrisisPanelView;
	}

	let { crisisPanel }: Props = $props();

	// (STEP 3) A line keeps its exact wording; only its first phone-like number becomes a link.
	interface LinkedLine {
		before: string;
		number: string;
		after: string;
		href: string;
	}

	const PHONE_LIKE = /(?:1-)?\d{3}-\d{3}-\d{4}|\b\d{3,6}\b/;
	const TEXT_WORD = /\btext\b/i;
	const CALL_WORD = /\bcall\b/i;

	function linked(line: string): LinkedLine | null {
		const match = PHONE_LIKE.exec(line);
		if (match === null) return null;
		const number = match[0];
		const digits = number.replace(/\D/g, '');
		const textOnly = TEXT_WORD.test(line) && !CALL_WORD.test(line);
		return {
			before: line.slice(0, match.index),
			number,
			after: line.slice(match.index + number.length),
			href: `${textOnly ? 'sms' : 'tel'}:${digits}`
		};
	}

	const lines = $derived(crisisPanel.resourceLines.map((line) => ({ line, link: linked(line) })));
</script>

<!-- (STEPs 1, 4, 5) Always rendered, every line always visible; expanded only adds emphasis. The value comes from the server. -->
<aside
	class="crisis-banner"
	class:expanded={crisisPanel.expanded}
	role={crisisPanel.expanded ? 'region' : 'complementary'}
	aria-labelledby="crisis-banner-title"
>
	<p id="crisis-banner-title" class="title">{crisisPanel.title}</p>
	<ul class="lines">
		{#each lines as item, index (index)}
			<li>
				{#if item.link === null}
					{item.line}
				{:else}
					{item.link.before}<a href={item.link.href}>{item.link.number}</a>{item.link.after}
				{/if}
			</li>
		{/each}
	</ul>
</aside>

<style>
	.crisis-banner {
		position: sticky;
		top: 0;
		z-index: 10;
		margin: 0;
		padding: 0.5rem 1rem;
		background: #f3f6f9;
		border-bottom: 1px solid #c9d3dd;
		color: #1d2730;
		font-size: 0.9rem;
		line-height: 1.4;
	}

	.crisis-banner.expanded {
		background: #fff4e0;
		border-bottom: 3px solid #b85c00;
		font-size: 1rem;
	}

	.title {
		margin: 0 0 0.25rem;
		font-weight: 600;
	}

	.expanded .title {
		font-size: 1.15rem;
		font-weight: 700;
	}

	.lines {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	a {
		color: inherit;
		font-weight: 700;
		text-decoration: underline;
	}
</style>
