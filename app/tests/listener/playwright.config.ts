import { defineConfig } from '@playwright/test';

export default defineConfig({
	testMatch: 'listener.spec.ts',
	outputDir: '../../test-results/listener',
	use: { baseURL: 'http://127.0.0.1:4184' },
	webServer: {
		command: 'npm run preview:listener',
		cwd: '../..',
		url: 'http://127.0.0.1:4184',
		timeout: 60000
	}
});
