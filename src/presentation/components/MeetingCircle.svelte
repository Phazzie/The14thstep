<!--
FILE: src/presentation/components/MeetingCircle.svelte
LAYER: 4 - Presentation
PURPOSE: Draw the meeting circle.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: seats (readonly SeatView[]), speakingSlug (CharacterSlug | null), userDisplayName (string)
OUTPUTS: A ring of seats with the user's seat; the speaking seat highlighted
STATUS: TRANSLATED

STEP 1: Lay out seats in seat order around a circle, plus the user's own seat labelled with userDisplayName.
STEP 2: Each seat shows avatarInitials on its colorToken, the name and cleanTimeLabel. Never an archetype label (SeatView carries none).
STEP 3: Highlight the seat whose slug equals speakingSlug. The highlight comes from the server snapshot only, never a client timer.
STEP 4: Expose the speaking seat to assistive tech with aria-current="true"; no motion for the highlight under prefers-reduced-motion.
-->

<script lang="ts">
	import type { CharacterSlug } from '../../contracts/character';
	import type { SeatView } from '../../contracts/snapshot';

	interface CircleLabels {
		circle: string; // Accessible name of the seat list.
		you: string; // Marks the person's own seat.
	}

	interface Props {
		seats: readonly SeatView[];
		speakingSlug: CharacterSlug | null;
		userDisplayName: string;
		labels: CircleLabels; // Page chrome passed down; this component holds no copy.
	}

	let { seats, speakingSlug, userDisplayName, labels }: Props = $props();

	const RADIUS_PERCENT = 40;
	const CENTER_PERCENT = 50;
	const LIGHT_TEXT_BELOW = 0.55;
	const HEX_COLOR = /^#[0-9a-f]{6}$/i;

	/** Dark or light initials, whichever reads on the seat colour. */
	function textOn(color: string): string {
		if (!HEX_COLOR.test(color)) return '#ffffff';
		const channel = (at: number): number => parseInt(color.slice(at, at + 2), 16) / 255;
		const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
		return luminance < LIGHT_TEXT_BELOW ? '#ffffff' : '#111111';
	}

	// (STEP 1) Seats in seat order around the circle, then the person's own seat.
	const placed = $derived.by(() => {
		const total = seats.length + 1;
		const at = (index: number): string => {
			const angle = (index / total) * 2 * Math.PI - Math.PI / 2;
			const x = CENTER_PERCENT + RADIUS_PERCENT * Math.cos(angle);
			const y = CENTER_PERCENT + RADIUS_PERCENT * Math.sin(angle);
			return `left: ${x}%; top: ${y}%;`;
		};
		return { seats: seats.map((seat, index) => ({ seat, position: at(index) })), userPosition: at(seats.length) };
	});
</script>

<!-- (STEPs 2-4) Initials on the seat colour, name and clean time; the server's speakingSlug alone sets aria-current. -->
<ol class="circle" aria-label={labels.circle}>
	{#each placed.seats as item (item.seat.slug)}
		<li class="seat" class:speaking={item.seat.slug === speakingSlug} style={item.position} aria-current={item.seat.slug === speakingSlug ? 'true' : undefined}>
			<span class="avatar" style="background: {item.seat.colorToken}; color: {textOn(item.seat.colorToken)};" aria-hidden="true">{item.seat.avatarInitials}</span>
			<span class="name">{item.seat.name}</span>
			<span class="clean-time">{item.seat.cleanTimeLabel}</span>
		</li>
	{/each}
	<li class="seat user" style={placed.userPosition}>
		<span class="avatar user-avatar" aria-hidden="true"></span>
		<span class="name">{userDisplayName}</span>
		<span class="clean-time">{labels.you}</span>
	</li>
</ol>

<style>
	.circle {
		position: relative;
		width: min(100%, 26rem);
		aspect-ratio: 1;
		margin: 1rem auto;
		padding: 0;
		list-style: none;
		border-radius: 50%;
		background: radial-gradient(circle, #f6f8fa 55%, transparent 56%);
	}

	.seat {
		position: absolute;
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 6rem;
		transform: translate(-50%, -50%);
		text-align: center;
		font-size: 0.8rem;
		line-height: 1.2;
	}

	.avatar {
		display: grid;
		place-items: center;
		width: 2.6rem;
		height: 2.6rem;
		margin-bottom: 0.2rem;
		border-radius: 50%;
		font-weight: 700;
		outline: 3px solid transparent;
		outline-offset: 2px;
		transition: outline-color 200ms ease;
	}

	.user-avatar {
		border: 2px dashed #7f8f9c;
		background: #ffffff;
	}

	.speaking .avatar {
		outline-color: #1d2730;
	}

	.speaking .name {
		font-weight: 700;
	}

	.clean-time {
		color: #4a5661;
	}

	@media (prefers-reduced-motion: reduce) {
		.avatar {
			transition: none;
		}
	}
</style>
