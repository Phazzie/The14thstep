<!--
FILE: src/presentation/components/MeetingCircle.svelte
LAYER: 4 - Presentation
PURPOSE: Draw the meeting circle.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: seats (readonly SeatView[]), speakingSlug (CharacterSlug | null), userDisplayName (string)
OUTPUTS: A ring of seats with the user's seat; the speaking seat highlighted
STATUS: AUDITED

STEP 1: Lay out seats in seat order around a circle, plus the user's own seat labelled with userDisplayName.
STEP 2: Each seat shows avatarInitials on its colorToken, the name and cleanTimeLabel. Never an archetype label (SeatView carries none).
STEP 3: Highlight the seat whose slug equals speakingSlug. The highlight comes from the server snapshot only, never a client timer.
STEP 4: Expose the speaking seat to assistive tech with aria-current="true"; no motion for the highlight under prefers-reduced-motion.
-->
