<!--
FILE: src/presentation/components/Composer.svelte
LAYER: 4 - Presentation
PURPOSE: Collect the person's answer at a user gate.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: mode ('introduce' | 'share'), beat (the active user_gate Beat), gatePromptText, listeningOnly, inFlight (boolean), notice (the page's scripted line for this gate, '' for none), text (bindable: the page owns the typed words), labels, limits (InputLimitsCopyConfig; added 2026-12-11, AUDIT X1); callbacks onIntroduce(), onShare(text), onPass(). (Changed 2026-12-10, AUDIT Gate 4 P1, P10: lastReply replaced by notice and a bindable text)
OUTPUTS: The gate control; calls exactly one callback per press
STATUS: TRANSLATED

STEP 1: If listeningOnly is true and mode is share, render nothing: the server auto-passes share gates and the composer never opens.
STEP 2: Show gatePromptText from the snapshot as the label (copy lives on the server).
STEP 3: mode introduce: render one "Introduce me" button (the server composes the line from intake; no text box). Never render a pass button here (beat.passAllowed is false).
STEP 4: mode share: render a labelled textarea and a Share button (no client length cap: no input limit reaches the browser in v1; the server answers an over-long share with SHARE_TEXT_INVALID and the text stays); render Pass only when beat.passAllowed is true.
        (Changed 2026-12-11, AUDIT X1) The limit now reaches the browser: under the textarea show limits.counterTemplate filled by
        client/length-counter.ts for limits.maxShareInputChars, and limits.overLimitLine while over. Still no cap and Share stays enabled: the
        server listens for safety in an over-long share before refusing it.
STEP 5: Disable every button while inFlight is true, and disable Share while the trimmed text is empty (the server still validates).
STEP 6: Keep the typed text until the server confirms it: clear it only when lastReply is settled for this share. On failed (STALE_BEAT, STATE_CHANGED, BEAT_RETRYABLE, any 409), rejected or transport_error, keep the text so the person can send it again. The text is now a bindable prop the page owns, and the page clears it only when client/person-intent.ts says the share is 'recorded': a settled reply that was a replay of a different answer ('not_recorded') keeps it, and it survives the gate closing under it, so it is never lost as "sent". The page passes the scripted line to show as notice, tied to this gate's beat id. (Changed 2026-12-10, AUDIT Gate 4 P1, P10)
STEP 7: Move focus to the composer when it opens at a gate; return focus to the transcript end after a settled reply.
STEP 8: Hold the text in component state only; never write it to localStorage, sessionStorage or the URL. Component state now means the page's state, bound into this component. (Changed 2026-12-10, AUDIT Gate 4 P1)
-->

<script lang="ts">
	import type { Beat } from '../../contracts/beat';
	import type { InputLimitsCopyConfig } from '../../contracts/config';
	import { counterLine, isOverLimit } from '../client/length-counter';

	type GateBeat = Extract<Beat, { kind: 'user_gate' }>;

	interface ComposerLabels {
		introduce: string;
		share: string;
		pass: string;
	}

	interface Props {
		mode: 'introduce' | 'share';
		beat: GateBeat;
		gatePromptText: string;
		listeningOnly: boolean;
		inFlight: boolean;
		notice: string; // The page's scripted line for this gate ('' for none): not sent, too long, or not recorded. The text stays in every case.
		text?: string; // Bindable. The page owns the words and clears them only once the room recorded them.
		labels: ComposerLabels; // Page chrome passed down; this component holds no copy.
		limits: InputLimitsCopyConfig; // AUDIT X1: the share counter's limit and copy, from the server.
		onIntroduce: () => void;
		onShare: (text: string) => void;
		onPass: () => void;
	}

	// (STEP 8) The text lives in the page's state, bound here; nothing writes it to storage or the URL.
	let { mode, beat, gatePromptText, listeningOnly, inFlight, notice, text = $bindable(''), labels, limits, onIntroduce, onShare, onPass }: Props = $props();

	let field = $state<HTMLTextAreaElement | null>(null);
	let introduceButton = $state<HTMLButtonElement | null>(null);

	// (STEP 1) A listening-only person never sees a share composer.
	const hidden = $derived(listeningOnly && mode === 'share');
	// (STEP 5) The server still validates; the client only refuses an empty share.
	const canShare = $derived(!inFlight && text.trim() !== '');
	// (STEP 6) The page decides the line and when the text clears; every failure keeps the text.
	const failureLine = $derived(notice);
	// (STEP 4, AUDIT X1) Advisory only: the counter never disables Share.
	const over = $derived(isOverLimit(text, limits.maxShareInputChars));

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
					aria-describedby={failureLine !== '' ? 'composer-count composer-failure' : 'composer-count'}
				></textarea>
				<p id="composer-count" class="counter" class:over>{counterLine(limits, text, limits.maxShareInputChars)}</p>
				{#if over}<p class="counter over" role="status">{limits.overLimitLine}</p>{/if}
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

	.counter {
		margin: 0.25rem 0 0;
		color: #4a5661;
		font-size: 0.85rem;
	}

	.counter.over {
		color: #8a3b00;
		font-weight: 600;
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
