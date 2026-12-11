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
STEP 3: Render phone numbers as tel: links and the text line as an sms: link. Every number in a line is linked, not only the first: each number takes the verb that leads up to it since the previous number (or the line start): "text" without "call" makes an sms: link, anything else a tel: link ("Call 1-800-799-7233 or text START to 88788" gives one tel: and one sms:). A digit run of one or two ("press 2") is not a number to dial and stays text. (Changed 2026-12-10, AUDIT Gate 4 P14)
STEP 4: The helpline numbers are ALWAYS visible, collapsed or not. Collapsed (crisisPanel.expanded false): a compact single block with the title and every resource line. Expanded (true): the same lines with the expanded crisis styling and title emphasis, role="region" with an accessible name. Collapsing may shorten surrounding text only; it never puts a number behind a click.
STEP 5: Once expanded is true for this meeting, keep it expanded (the server value is monotonic; the component never collapses it on its own).
-->

<script lang="ts">
	import type { CrisisPanelView } from '../../contracts/snapshot';

	interface Props {
		crisisPanel: CrisisPanelView;
	}

	let { crisisPanel }: Props = $props();

	// (STEP 3) A line keeps its exact wording; every phone-like number in it becomes a link, tel: or sms: by the verb leading up to it.
	type LinePart = { text: string; href: string | null };

	const PHONE_LIKE = /(?:1-)?\d{3}-\d{3}-\d{4}|\b\d{3,6}\b/g;
	const TEXT_WORD = /\btext\b/i;
	const CALL_WORD = /\bcall\b/i;

	function parts(line: string): LinePart[] {
		const out: LinePart[] = [];
		let at = 0;
		for (const match of line.matchAll(PHONE_LIKE)) {
			const number = match[0];
			const start = match.index ?? 0;
			const lead = line.slice(at, start);
			const textOnly = TEXT_WORD.test(lead) && !CALL_WORD.test(lead);
			if (lead !== '') out.push({ text: lead, href: null });
			out.push({ text: number, href: `${textOnly ? 'sms' : 'tel'}:${number.replace(/\D/g, '')}` });
			at = start + number.length;
		}
		if (at < line.length) out.push({ text: line.slice(at), href: null });
		return out;
	}

	const lines = $derived(crisisPanel.resourceLines.map((line) => parts(line)));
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
				{#each item as part, partIndex (partIndex)}{#if part.href === null}{part.text}{:else}<a href={part.href}>{part.text}</a>{/if}{/each}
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
