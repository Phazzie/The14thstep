import { expect, test, type Page } from '@playwright/test';

const ids = (page: Page) =>
	page
		.locator('[data-beat]')
		.evaluateAll((nodes) => nodes.map((n) => [n.getAttribute('data-beat'), n.textContent]));

test('a silent listener keeps every turn across a mid-round refresh and a finished reload', async ({
	page
}) => {
	test.setTimeout(55000);
	const posts: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'POST') posts.push(new URL(r.url()).pathname);
	});
	await page.goto('/');
	await page.getByRole('button', { name: 'Playback speed 1×' }).click();
	await expect(page.locator('[data-phase="sharing_round_1"]').first()).toBeVisible({
		timeout: 20000
	});
	await page.getByRole('button', { name: 'Pause' }).click();
	const first = await ids(page);
	await page.reload();
	await expect.poll(async () => (await ids(page)).slice(0, first.length)).toEqual(first);
	await page.getByRole('button', { name: 'Playback speed 1×' }).click();
	await expect(page.getByRole('heading', { name: 'Meeting Reflection' })).toBeVisible({
		timeout: 20000
	});
	const all = await ids(page);
	expect(all).toHaveLength(26);
	expect(new Set(all.map(([id]) => id)).size).toBe(26);
	expect(all.slice(0, first.length)).toEqual(first);
	expect(all.at(-3)?.[1]).toContain('Heather');
	expect(all.at(-2)?.[1]).toContain('Keep coming back');
	expect(new Set(posts)).toEqual(new Set(['/next']));
	const count = posts.length;
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Meeting Reflection' })).toBeVisible();
	expect(await ids(page)).toEqual(all);
	expect(posts).toHaveLength(count);
});

test('mobile recovers a lost response without a duplicate opening', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 740 });
	await page.route(
		'**/next',
		async (route) => {
			const accepted = await route.fetch();
			expect(accepted.ok()).toBe(true);
			await route.abort();
		},
		{ times: 1 }
	);
	await page.goto('/');
	await page.getByRole('button', { name: 'Retry' }).click();
	await expect(page.locator('[data-beat]')).toHaveCount(1);
	await page.getByRole('button', { name: 'Pause' }).click();
	expect((await ids(page))[0][1]).toContain('Marcus');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('the client cannot supply the room, speaker, phase or a future position', async ({
	request,
	baseURL
}) => {
	const post = (data: object) => request.post('/next', { data, headers: { origin: baseURL! } });
	expect((await post({ cursor: 0 })).status()).toBe(401);
	await request.get('/');
	expect((await request.post('/next', { data: { cursor: 0 } })).status()).toBe(403);
	for (const data of [
		{ cursor: 1 },
		{ cursor: 0, characterId: 'gypsy' },
		{ cursor: 0, phase: 'closing' },
		{ cursor: 0, meetingId: 'test' }
	]) {
		expect((await post(data)).status()).toBe(400);
	}
	const [a, b] = await Promise.all([post({ cursor: 0 }), post({ cursor: 0 })]);
	expect(a.ok() && b.ok()).toBe(true);
	const snapshot = await a.json();
	expect(snapshot).toEqual(await b.json());
	expect(snapshot.entries).toHaveLength(1);
	expect(snapshot.entries[0].speaker).toBe('Marcus');
});

test('the full meeting completes at normal speed with zero interaction', async ({ page }) => {
	test.setTimeout(120000);
	const requests: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'POST') requests.push(new URL(r.url()).pathname);
	});
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Meeting Reflection' })).toBeVisible({
		timeout: 110000
	});
	expect(requests).toEqual(Array(26).fill('/next'));
	await expect(page.locator('[data-beat]')).toHaveCount(26);
	await expect(
		page.getByText(/I’ll pass|I'll pass|Introduce yourself|Bring that into the room/)
	).toHaveCount(0);
});

test('two browser contexts enter different rooms', async ({ request, playwright, baseURL }) => {
	const guest = await playwright.request.newContext({ baseURL });
	try {
		await request.get('/');
		await guest.get('/');
		const options = { data: { cursor: 0 }, headers: { origin: baseURL! } };
		expect((await request.post('/next', options)).ok()).toBe(true);
		const next = { data: { cursor: 1 }, headers: { origin: baseURL! } };
		expect((await guest.post('/next', next)).status()).toBe(400);
		expect((await request.post('/next', next)).ok()).toBe(true);
	} finally {
		await guest.dispose();
	}
});
