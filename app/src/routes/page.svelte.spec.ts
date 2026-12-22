import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

describe('/+page.svelte', () => {
	it('renders setup flow step 1', async () => {
		render(Page);

		const heading = page.getByText('Step 1 of 4');
		const name = page.getByLabelText('Name');
		const next = page.getByRole('button', { name: 'Next' });

		await expect.element(heading).toBeInTheDocument();
		await expect.element(name).toBeInTheDocument();
		await expect.element(next).toBeInTheDocument();
	});

	it('shows guest and member auth options without supabase wording', async () => {
		render(Page);

		const main = page.getByRole('main');
		const guest = page.getByRole('button', { name: 'Continue as Guest' });
		const signIn = page.getByRole('button', { name: 'Sign In' });

		await expect.element(main).not.toHaveTextContent(/supabase/i);
		await expect.element(guest).toBeEnabled();
		await expect.element(guest).toHaveAccessibleDescription(/Guest meetings are saved/i);
		await expect.element(main).toHaveTextContent(/no account required/i);
		await expect.element(signIn).toBeInTheDocument();
	});

	it('explains the limits of a guest session before sign out', async () => {
		render(Page, {
			data: {
				userId: 'test-guest',
				sessionKind: 'guest',
				authNotice: null,
				authNoticeKind: null,
				clerkPublishableKey: '',
				clerkPublishableKeyConfigured: false
			}
		});
		await expect
			.element(page.getByRole('button', { name: 'Sign Out' }))
			.toHaveAccessibleDescription(/lose access/i);
	});

	it('surfaces a member sign-in loading state while Clerk is booting', async () => {
		render(Page, {
			data: {
				userId: null,
				sessionKind: null,
				authNotice: null,
				authNoticeKind: null,
				clerkPublishableKey: 'pk_test_example',
				clerkPublishableKeyConfigured: true
			}
		});

		const loading = page.getByRole('status').filter({ hasText: 'Loading member sign-in...' });
		const signIn = page.getByRole('button', { name: 'Loading sign in...' });
		const signUp = page.getByRole('button', { name: 'Loading sign up...' });

		await expect.element(loading).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Continue as Guest' })).toBeEnabled();
		await expect.element(signIn).toBeDisabled();
		await expect.element(signUp).toBeDisabled();
	});
});
