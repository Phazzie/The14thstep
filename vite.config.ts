// FILE: vite.config.ts
// LAYER: 5 - Composition root (framework config)
// PURPOSE: Load the SvelteKit plugin and tell Vitest where the tests live.
// ALLOWED IMPORTS: @sveltejs/kit/vite, vite (types), vitest/config (types)
// FORBIDDEN IMPORTS: anything under src/
// INPUTS: none
// OUTPUTS: the Vite config object (default export)
// STATUS: TRANSLATED (added 2026-12-10, AUDIT Gate 4 P4)

import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
// STEP 1: The SvelteKit plugin reads svelte.config.js (routes and hooks live under src/presentation and src/wiring).
	plugins: [sveltekit()],
// STEP 2: Vitest runs only files named *.test.ts under tests/; the scripts narrow this to tests/offline or tests/parity. Parity tests skip themselves when TEST_DATABASE_URL or XAI_API_KEY is missing.
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node'
	}
});
