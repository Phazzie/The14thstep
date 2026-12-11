<!--
FILE: src/presentation/components/SetupForm.svelte
LAYER: 4 - Presentation
PURPOSE: Collect the person's intake answers.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: cleanTimeOptions, moodOptions ({ value, label }[]), issues (readonly IntakeIssue[]), submitting (boolean), limits (InputLimitsCopyConfig; added 2026-12-11, AUDIT X1)
OUTPUTS: Form fields named exactly as RawIntakeForm: displayName, cleanTime, mood, mindText, listeningOnly, inside the parent page's POST form
STATUS: TRANSLATED

STEP 1: Render a labelled text input named displayName with autocomplete="off". No client length cap: no input limit reaches the browser in v1, so the server's IntakeIssue TOO_LONG is the only length check.
        (Changed 2026-12-11, AUDIT X1) The limits now reach the browser: under the name box and the mindText box show limits.counterTemplate
        filled by client/length-counter.ts, and limits.overLimitLine while the box is over its limit. Still no maxlength and nothing blocks
        submit: the server checks the length, and it listens for safety in an over-long answer first.
STEP 2: Render clean time (name cleanTime) as a radio group built from cleanTimeOptions; no free text.
STEP 3: Render mood (name mood) as a radio group built from moodOptions.
STEP 4: Render mindText as an optional textarea.
STEP 5: Render listeningOnly as a checkbox with a one-line explanation: you will still introduce yourself; the room will not ask you to share.
STEP 6: Show each IntakeIssue next to its field (IntakeIssue.field is a RawIntakeForm key), tied with aria-describedby; set aria-invalid on that field.
STEP 7: Disable the submit button while submitting is true, so a double press cannot start two meetings.
STEP 8: Hold no state that leaves the form: no localStorage, no URL params.
-->

<script lang="ts">
	import type { CleanTimeChoice, IntakeIssue, MoodChoice, RawIntakeForm } from '../../contracts/intake';
	import type { InputLimitsCopyConfig } from '../../contracts/config';
	import { counterLine, isOverLimit } from '../client/length-counter';

	interface SetupLabels {
		displayName: string;
		cleanTime: string;
		mood: string;
		mindText: string;
		listeningOnly: string;
		listeningOnlyHint: string;
		submit: string;
		submitting: string;
		issues: Readonly<Record<IntakeIssue['code'], string>>;
	}

	interface Props {
		cleanTimeOptions: readonly { value: CleanTimeChoice; label: string }[];
		moodOptions: readonly { value: MoodChoice; label: string }[];
		issues: readonly IntakeIssue[];
		submitting: boolean;
		labels: SetupLabels; // Page chrome passed down; option labels come from IntakeOptionsConfig.
		limits: InputLimitsCopyConfig; // AUDIT X1: the counters' numbers and copy, from the server.
	}

	let { cleanTimeOptions, moodOptions, issues, submitting, labels, limits }: Props = $props();

	// (STEP 1, AUDIT X1) The typed words, held only to count them; the fields still post by name.
	let nameText = $state('');
	let mindText = $state('');
	const nameOver = $derived(isOverLimit(nameText, limits.maxNameChars));
	const mindOver = $derived(isOverLimit(mindText, limits.maxMindChars));

	// (STEP 6) IntakeIssue.field is a RawIntakeForm key; one message per field.
	function issueText(field: keyof RawIntakeForm): string | null {
		const issue = issues.find((i) => i.field === field);
		return issue === undefined ? null : labels.issues[issue.code];
	}

	const displayNameIssue = $derived(issueText('displayName'));
	const cleanTimeIssue = $derived(issueText('cleanTime'));
	const moodIssue = $derived(issueText('mood'));
	const mindTextIssue = $derived(issueText('mindText'));
	const listeningOnlyIssue = $derived(issueText('listeningOnly'));
</script>

<!-- (STEP 8) Plain named fields posted by the parent form; nothing goes to storage or the URL. -->
<div class="setup-fields">
	<!-- (STEP 1) -->
	<div class="field">
		<label for="field-displayName">{labels.displayName}</label>
		<input
			id="field-displayName"
			name="displayName"
			type="text"
			autocomplete="off"
			bind:value={nameText}
			aria-invalid={displayNameIssue !== null ? 'true' : undefined}
			aria-describedby={displayNameIssue !== null ? 'count-displayName issue-displayName' : 'count-displayName'}
		/>
		<p id="count-displayName" class="counter" class:over={nameOver}>{counterLine(limits, nameText, limits.maxNameChars)}</p>
		{#if nameOver}<p class="hint" role="status">{limits.overLimitLine}</p>{/if}
		{#if displayNameIssue !== null}<p id="issue-displayName" class="issue">{displayNameIssue}</p>{/if}
	</div>

	<!-- (STEP 2) -->
	<fieldset
		class="field"
		role="radiogroup"
		aria-invalid={cleanTimeIssue !== null ? 'true' : undefined}
		aria-describedby={cleanTimeIssue !== null ? 'issue-cleanTime' : undefined}
	>
		<legend>{labels.cleanTime}</legend>
		{#each cleanTimeOptions as option (option.value)}
			<label class="choice"><input type="radio" name="cleanTime" value={option.value} /> {option.label}</label>
		{/each}
		{#if cleanTimeIssue !== null}<p id="issue-cleanTime" class="issue">{cleanTimeIssue}</p>{/if}
	</fieldset>

	<!-- (STEP 3) -->
	<fieldset
		class="field"
		role="radiogroup"
		aria-invalid={moodIssue !== null ? 'true' : undefined}
		aria-describedby={moodIssue !== null ? 'issue-mood' : undefined}
	>
		<legend>{labels.mood}</legend>
		{#each moodOptions as option (option.value)}
			<label class="choice"><input type="radio" name="mood" value={option.value} /> {option.label}</label>
		{/each}
		{#if moodIssue !== null}<p id="issue-mood" class="issue">{moodIssue}</p>{/if}
	</fieldset>

	<!-- (STEP 4) -->
	<div class="field">
		<label for="field-mindText">{labels.mindText}</label>
		<textarea
			id="field-mindText"
			name="mindText"
			rows="3"
			bind:value={mindText}
			aria-invalid={mindTextIssue !== null ? 'true' : undefined}
			aria-describedby={mindTextIssue !== null ? 'count-mindText issue-mindText' : 'count-mindText'}
		></textarea>
		<p id="count-mindText" class="counter" class:over={mindOver}>{counterLine(limits, mindText, limits.maxMindChars)}</p>
		{#if mindOver}<p class="hint" role="status">{limits.overLimitLine}</p>{/if}
		{#if mindTextIssue !== null}<p id="issue-mindText" class="issue">{mindTextIssue}</p>{/if}
	</div>

	<!-- (STEP 5) -->
	<div class="field">
		<label class="choice">
			<input
				type="checkbox"
				name="listeningOnly"
				aria-describedby={listeningOnlyIssue !== null ? 'hint-listeningOnly issue-listeningOnly' : 'hint-listeningOnly'}
			/>
			{labels.listeningOnly}
		</label>
		<p id="hint-listeningOnly" class="hint">{labels.listeningOnlyHint}</p>
		{#if listeningOnlyIssue !== null}<p id="issue-listeningOnly" class="issue">{listeningOnlyIssue}</p>{/if}
	</div>

	<!-- (STEP 7) -->
	<button type="submit" disabled={submitting}>{submitting ? labels.submitting : labels.submit}</button>
</div>

<style>
	.field {
		margin: 0 0 1.25rem;
		padding: 0;
		border: 0;
	}

	label,
	legend {
		display: block;
		margin-bottom: 0.35rem;
		font-weight: 600;
	}

	.choice {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		font-weight: 400;
	}

	input[type='text'],
	textarea {
		box-sizing: border-box;
		width: 100%;
		padding: 0.5rem;
		border: 1px solid #7f8f9c;
		border-radius: 0.375rem;
		font: inherit;
	}

	.hint {
		margin: 0.25rem 0 0;
		color: #4a5661;
		font-size: 0.9rem;
	}

	.counter {
		margin: 0.25rem 0 0;
		color: #4a5661;
		font-size: 0.85rem;
		text-align: right;
	}

	.counter.over {
		color: #8a3b00;
		font-weight: 600;
	}

	.issue {
		margin: 0.35rem 0 0;
		color: #8a3b00;
	}

	button {
		padding: 0.6rem 1.25rem;
		border: 1px solid #2f4f63;
		border-radius: 0.375rem;
		background: #2f4f63;
		color: #ffffff;
		font: inherit;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
