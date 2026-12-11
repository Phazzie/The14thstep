<!--
FILE: src/presentation/routes/+layout.svelte
LAYER: 4 - Presentation
PURPOSE: Frame every page with the always-visible crisis line.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; ./+layout.server.ts data (through the data prop, not an import); $app/state (page: the merged page data, read for a page's crisisPanel; added 2026-12-10, AUDIT Gate 4 P7; page.form too, added 2026-12-11, AUDIT X1)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data.collapsedCrisisPanel (CrisisPanelView) from ./+layout.server.ts; the live crisis panel store from client/crisis-panel-context.ts; children (slot)
OUTPUTS: The page frame: skip link, CrisisBanner, main landmark holding the child page (error pages included)
STATUS: TRANSLATED

STEP 1: Create the crisis panel store with provideCrisisPanel() before any child renders.
STEP 2: Render a "skip to main content" link as the first focusable element.
STEP 3: Render CrisisBanner on every page, before the child page: with the live panel when the store holds one (the meeting page writes its snapshot's crisisPanel there), otherwise with data.collapsedCrisisPanel. Never hard-coded here, never generated. The root +error page renders inside this layout, so the banner shows on 404, 500 and 503 too. Between the two sits the page data's crisisPanel (the meeting load returns it), so the server render, before any effect writes the store, already shows a meeting's expanded panel mid-crisis. (Changed 2026-12-10, AUDIT Gate 4 P7)
STEP 4: Render the child page inside one <main> landmark.
STEP 5: Respect prefers-reduced-motion globally: no transitions longer than the CSS token for reduced motion.
STEP 6: Render nothing that reads intake answers.
(Changed 2026-12-11, AUDIT X1) STEP 3's order gains page.form's crisisPanel, after the live panel and before the page data's: the setup
action returns one, expanded, when an answer it refused held crisis words.
-->

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import type { CrisisPanelView } from '../../contracts/snapshot';
	import CrisisBanner from '../components/CrisisBanner.svelte';
	import { provideCrisisPanel } from '../client/crisis-panel-context';
	import { isPanel } from '../client/room-shape';

	interface Props {
		data: { collapsedCrisisPanel: CrisisPanelView };
		children: Snippet;
	}

	let { data, children }: Props = $props();

	// (STEP 1) Created before any child renders; the meeting page writes its live panel here.
	const livePanel = provideCrisisPanel();
	// (STEP 3) The live panel when a page holds one, then a page load's own crisisPanel (the server render of a meeting), else the
	// collapsed panel from the layout load. Never written here.
	const pagePanel = $derived.by((): CrisisPanelView | null => {
		// AUDIT X1: a form action's crisisPanel (the setup page refused an answer that held crisis words) comes before the page data's.
		const fromForm: unknown = (page.form as { crisisPanel?: unknown } | null)?.crisisPanel;
		if (isPanel(fromForm)) return fromForm;
		const candidate: unknown = page.data.crisisPanel;
		return isPanel(candidate) ? candidate : null;
	});
	const panel = $derived($livePanel ?? pagePanel ?? data.collapsedCrisisPanel);
</script>

<!-- (STEP 2) The first focusable element. -->
<a class="skip-link" href="#main">Skip to main content</a>
<CrisisBanner crisisPanel={panel} />
<!-- (STEP 4) One main landmark around every child page, error pages included. (STEP 6) Nothing here reads intake. -->
<main id="main" tabindex="-1">
	{@render children()}
</main>

<style>
	/* (STEP 5) One token caps every transition and animation when the browser prefers reduced motion. */
	:global(:root) {
		--motion-reduced: 0.01ms;
		color-scheme: light;
	}

	:global(body) {
		margin: 0;
		background: #ffffff;
		color: #1d2730;
		font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
		font-size: 1rem;
		line-height: 1.55;
	}

	:global(a) {
		color: #1f4f6b;
	}

	:global(:focus-visible) {
		outline: 3px solid #1f6fa0;
		outline-offset: 2px;
	}

	:global(.visually-hidden) {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
		border: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		:global(*),
		:global(*::before),
		:global(*::after) {
			animation-duration: var(--motion-reduced) !important;
			animation-iteration-count: 1 !important;
			transition-duration: var(--motion-reduced) !important;
			scroll-behavior: auto !important;
		}
	}

	.skip-link {
		position: absolute;
		left: 0.5rem;
		top: -3rem;
		z-index: 20;
		padding: 0.5rem 0.75rem;
		background: #ffffff;
		border: 2px solid #1f6fa0;
	}

	.skip-link:focus {
		top: 0.5rem;
	}

	main {
		max-width: 46rem;
		margin: 0 auto;
		padding: 1rem;
	}

	main:focus {
		outline: none;
	}
</style>
