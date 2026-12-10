// FILE: svelte.config.js
// LAYER: 5 - Composition root (framework config)
// PURPOSE: Tell SvelteKit where this six-layer layout keeps its framework entry points.
// ALLOWED IMPORTS: @sveltejs/kit, @sveltejs/vite-plugin-svelte (vitePreprocess), one adapter package (OPEN)
// FORBIDDEN IMPORTS: anything under src/
// INPUTS: none
// OUTPUTS: the SvelteKit config object (default export)
// STATUS: TRANSLATED

import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
// STEP 1: Set preprocess to vitePreprocess for TypeScript in .svelte files.
	preprocess: vitePreprocess(),
	kit: {
		files: {
// STEP 2: Set kit.files.routes to 'src/presentation/routes'.
			routes: 'src/presentation/routes',
// STEP 3: Set kit.files.hooks.server to 'src/wiring/hooks.server'. That one file holds both the init hook (eager boot) and the handle hook.
			hooks: { server: 'src/wiring/hooks.server' }
// STEP 4: Leave kit.files.lib unset; there is no $lib folder in this layout (a lib folder is banned by AGENTS.md).
		},
// STEP 5: Set kit.adapter: OPEN DECISION (depends on where the database lives; e.g. adapter-vercel or adapter-node). Gate 3 waits for the owner. (Default applied 2026-12-10: adapter-node, BLUEPRINT 7.3)
		adapter: adapter()
// STEP 6: Keep alias entries out; every import uses a relative path so check-boundaries can read the direction. The development-only wiring entry is chosen by an import.meta.env.DEV branch in hooks.server.ts, not by an alias.
	}
};

export default config;
