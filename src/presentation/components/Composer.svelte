<!--
FILE: src/presentation/components/Composer.svelte
LAYER: 4 - Presentation
PURPOSE: Collect the person's answer at a user gate.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: mode ('introduce' | 'share'), beat (the active user_gate Beat), gatePromptText, listeningOnly, inFlight (boolean), lastReply (the latest IntentReply for this gate, or null); callbacks onIntroduce(), onShare(text), onPass()
OUTPUTS: The gate control; calls exactly one callback per press
STATUS: TRANSLATED

STEP 1: If listeningOnly is true and mode is share, render nothing: the server auto-passes share gates and the composer never opens.
STEP 2: Show gatePromptText from the snapshot as the label (copy lives on the server).
STEP 3: mode introduce: render one "Introduce me" button (the server composes the line from intake; no text box). Never render a pass button here (beat.passAllowed is false).
STEP 4: mode share: render a labelled textarea and a Share button (no client length cap: no input limit reaches the browser in v1; the server answers an over-long share with SHARE_TEXT_INVALID and the text stays); render Pass only when beat.passAllowed is true.
STEP 5: Disable every button while inFlight is true, and disable Share while the trimmed text is empty (the server still validates).
STEP 6: Keep the typed text until the server confirms it: clear it only when lastReply is settled for this share. On failed (STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, any 409), rejected or transport_error, keep the text so the person can send it again.
STEP 7: Move focus to the composer when it opens at a gate; return focus to the transcript end after a settled reply.
STEP 8: Hold the text in component state only; never write it to localStorage, sessionStorage or the URL.
-->

<script lang="ts">
	import type { Beat } from '../../contracts/beat';
	import type { IntentReply } from '../client/intent-client';

	type GateBeat = Extract<Beat, { kind: 'user_gate' }>;

	interface ComposerLabels {
		introduce: string;
		share: string;
		pass: string;
		notSent: string; // Shown when a send failed; the text stays.
		textInvalid: string; // Shown for SHARE_TEXT_INVALID; the text stays.
	}

	interface Props {
		mode: 'introduce' | 'share';
		beat: GateBeat;
		gatePromptText: string;
		listeningOnly: boolean;
		inFlight: boolean;
		lastReply: IntentReply | null;
		labels: ComposerLabels; // Page chrome passed down; this component holds no copy.
		onIntroduce: () => void;
		onShare: (text: string) => void;
		onPass: () => void;
	}

	let { mode, beat, gatePromptText, listeningOnly, inFlight, lastReply, labels, onIntroduce, onShare, onPass }: Props = $props();

	// (STEP 8) The text lives in component state only.
	let text = $state('');
	let field = $state<HTMLTextAreaElement | null>(null);
	let introduceButton = $state<HTMLButtonElement | null>(null);

	// (STEP 1) A listening-only person never sees a share composer.
	const hidden = $derived(listeningOnly && mode === 'share');
	// (STEP 5) The server still validates; the client only refuses an empty share.
	const canShare = $derived(!inFlight && text.trim() !== '');
	const failureLine = $derived.by(() => {
		if (lastReply === null || lastReply.status === 'settled') return '';
		return lastReply.status === 'failed' && lastReply.code === 'SHARE_TEXT_INVALID' ? labels.textInvalid : labels.notSent;
	});

	// (STEP 6) Clear only once the server confirmed this share; every failure keeps the text.
	$effect(() => {
		if (lastReply?.status === 'settled') text = '';
	});

	// (STEP 7) Focus the control when the gate opens. The page returns focus to the transcript end after a settled reply.
	$effect(() => {
		(mode === 'share' ? field : introduceButton)?.focus();
	});

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		if (canShare) onShare(text);
	}
</script>

{#if !hidden}
	<section class="composer" aria-labelledby="composer-prompt">
		{#if mode === 'introduce'}
			<!-- (STEPs 2, 3) The server composes the introduction from intake; no text box and never a pass. -->
			<p id="composer-prompt" class="prompt">{gatePromptText}</p>
			<button type="button" class="primary" disabled={inFlight} bind:this={introduceButton} onclick={() => onIntroduce()}>{labels.introduce}</button>
		{:else}
			<!-- (STEPs 2, 4) No client length cap; Pass only when the beat allows it. -->
			<form onsubmit={submit}>
				<label id="composer-prompt" class="prompt" for="composer-text">{gatePromptText}</label>
				<textarea
					id="composer-text"
					rows="4"
					bind:this={field}
					bind:value={text}
					aria-describedby={failureLine !== '' ? 'composer-failure' : undefined}
				></textarea>
				<div class="actions">
					<button type="submit" class="primary" disabled={!canShare}>{labels.share}</button>
					{#if beat.passAllowed}
						<button type="button" disabled={inFlight} onclick={() => onPass()}>{labels.pass}</button>
					{/if}
				</div>
			</form>
		{/if}
		{#if failureLine !== ''}
			<p id="composer-failure" class="failure" role="status">{failureLine}</p>
		{/if}
	</section>
{/if}

<style>
	.composer {
		padding: 1rem;
		border: 1px solid #c9d3dd;
		border-radius: 0.5rem;
		background: #fbfcfd;
	}

	.prompt {
		display: block;
		margin: 0 0 0.5rem;
		font-weight: 600;
	}

	textarea {
		box-sizing: border-box;
		width: 100%;
		padding: 0.5rem;
		border: 1px solid #7f8f9c;
		border-radius: 0.375rem;
		font: inherit;
		resize: vertical;
	}

	.actions {
		display: flex;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}

	button {
		padding: 0.55rem 1rem;
		border: 1px solid #44525e;
		border-radius: 0.375rem;
		background: #ffffff;
		color: #1d2730;
		font: inherit;
		cursor: pointer;
	}

	.primary {
		background: #2f4f63;
		border-color: #2f4f63;
		color: #ffffff;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.failure {
		margin: 0.5rem 0 0;
		color: #8a3b00;
	}
</style>
