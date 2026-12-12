<!--
FILE: src/presentation/routes/+page.svelte
LAYER: 4 - Presentation
PURPOSE: Show the setup form.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/; $app/forms (enhance)
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: data from ./+page.server.ts load: cleanTimeOptions, moodOptions (labels from IntakeOptionsConfig); form: ActionData with issues (readonly IntakeIssue[]) or null
        (Changed 2026-12-11, AUDIT X1) data.inputLimits (InputLimitsCopyConfig), passed to SetupForm for its length counters; form may carry crisisPanel, read by the root layout
OUTPUTS: The setup page: heading, SetupForm, field errors
STATUS: TRANSLATED

STEP 1: Render the page heading and one short welcome line. This is page chrome written in this file, not scripted room or crisis copy.
STEP 2: Render SetupForm with the option lists from page data and any IntakeIssue[] returned by the form action.
STEP 3: Submit with method="POST" to the default action only, using enhance. Never encode any answer in a query string or route param.
STEP 4: While the submission is in flight, pass submitting=true to SetupForm so the button is disabled (double-submit guard).
STEP 5: On returned issues, move focus to the first field with an issue and announce the count in a polite live region.
STEP 6: (Added 2026-12-12, AUDIT R6-1) When form.limited is true (too many meetings started from here in a short time), show one calm line
        above the form in a polite live region saying to wait a little and try again. The root layout already shows the crisis panel open.
-->

<script lang="ts">
	import { enhance } from '$app/forms';
	import type { CleanTimeChoice, IntakeIssue, MoodChoice, RawIntakeForm } from '../../contracts/intake';
	import type { InputLimitsCopyConfig } from '../../contracts/config';
	import SetupForm from '../components/SetupForm.svelte';

	interface Props {
		data: {
			cleanTimeOptions: readonly { value: CleanTimeChoice; label: string }[];
			moodOptions: readonly { value: MoodChoice; label: string }[];
			inputLimits: InputLimitsCopyConfig;
		};
		form: { issues: readonly IntakeIssue[]; limited?: boolean } | null;
	}

	let { data, form }: Props = $props();

	// Page chrome written in this file (STEP 1); option labels come from the server.
	const LABELS = {
		displayName: 'What should the room call you?',
		cleanTime: 'How much clean time do you have?',
		mood: 'How are you doing right now?',
		mindText: "What's on your mind? (optional)",
		listeningOnly: "I'd rather just listen tonight",
		listeningOnlyHint: "You'll still introduce yourself. The room won't ask you to share.",
		submit: 'Take a seat',
		submitting: 'Finding a seat...',
		limited: 'A few meetings have started from here in a short time. Please wait a little while, then try again.', // STEP 6
		issues: {
			REQUIRED: 'Please answer this one.',
			TOO_LONG: "That's a little long. Please shorten it.",
			NOT_AN_OPTION: 'Please pick one of the choices.',
			INVALID_CHARACTERS: 'Please leave out the { and } characters.'
		}
	} as const;
	const FIELD_ORDER: readonly (keyof RawIntakeForm)[] = ['displayName', 'cleanTime', 'mood', 'mindText', 'listeningOnly'];

	let submitting = $state(false);
	let formElement = $state<HTMLFormElement | null>(null);
	const issues = $derived(form?.issues ?? []);
	const issueCountLine = $derived(
		issues.length === 0 ? '' : issues.length === 1 ? '1 answer needs a look.' : `${issues.length} answers need a look.`
	);

	// (STEP 5) Focus the first field (in form order) that has an issue.
	$effect(() => {
		const first = FIELD_ORDER.find((field) => issues.some((issue) => issue.field === field));
		if (first === undefined || formElement === null) return;
		formElement.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
	});
</script>

<svelte:head>
	<title>The 14th Step</title>
</svelte:head>

<!-- (STEP 1) -->
<h1>The 14th Step</h1>
<p class="welcome">A meeting is already going. Answer a few questions and take a seat.</p>

<!-- (STEP 6) -->
{#if form?.limited}
	<p class="limited" role="status">{LABELS.limited}</p>
{/if}

<!-- (STEPs 2-4) POST to the default action with enhance; the button is disabled while the request is in flight. No answer goes in a URL. -->
<form
	method="POST"
	bind:this={formElement}
	use:enhance={() => {
		submitting = true;
		return async ({ update }) => {
			await update();
			submitting = false;
		};
	}}
>
	<SetupForm cleanTimeOptions={data.cleanTimeOptions} moodOptions={data.moodOptions} {issues} {submitting} labels={LABELS} limits={data.inputLimits} />
</form>
<p class="visually-hidden" aria-live="polite">{issueCountLine}</p>

<style>
	h1 {
		margin: 1rem 0 0.25rem;
		font-size: 1.6rem;
	}

	.limited {
		margin: 0 0 1rem;
		padding: 0.75rem 1rem;
		border-left: 4px solid #8a6d1f;
		background: #fbf6e6;
	}

	.welcome {
		margin: 0 0 1.5rem;
		color: #4a5661;
	}
</style>
