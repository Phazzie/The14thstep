// FILE: src/presentation/routes/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Serve the setup page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.locals.viewerId (ViewerId), event.locals.actions (RoomActions), event.locals.intakeOptions (IntakeOptionsConfig labels for the form), event.request FormData
// OUTPUTS: load: { cleanTimeOptions, moodOptions }; actions.default: redirect 303 to /meeting/{meetingId}, or fail(400, { issues }), or error(503)
// STATUS: TRANSLATED

import { error, fail, redirect, type Actions, type ServerLoad } from '@sveltejs/kit';
import type { WorkflowErrorCode } from '../../contracts/errors';
import type { IntakeOptionsConfig } from '../../contracts/config';
import type { RawIntakeForm } from '../../contracts/intake';

type SetupPageData = Pick<IntakeOptionsConfig, 'cleanTimeOptions' | 'moodOptions'>;

const SEE_OTHER = 303;
const BAD_REQUEST = 400;
const SERVER_ERROR = 500;
const UNAVAILABLE = 503;
const UNAVAILABLE_LINE = 'The room is unavailable for a moment. Please try again.';
const GENERIC_ERROR_LINE = 'Something went wrong. Please try again.';
const INVALID_FORM_LINE = 'The form could not be read. Please try again.';

// STEP 1: load: read the option lists from event.locals.intakeOptions (wiring put them there). Return only labels and values; nothing about any meeting. The crisis banner copy comes from +layout.server.ts.
export const load: ServerLoad = ({ locals }): SetupPageData => ({
	cleanTimeOptions: locals.intakeOptions.cleanTimeOptions,
	moodOptions: locals.intakeOptions.moodOptions
});

export const actions: Actions = {
	default: async ({ locals, request }) => {
// STEP 2: actions.default: read viewerId from event.locals. Never read a viewer, owner or user id from the form body, cookies directly, or the URL.
		const viewerId = locals.viewerId;
// STEP 3: actions.default: read FormData into a RawIntakeForm with every field kept as unknown, using the contract field names exactly: displayName, cleanTime, mood, mindText, listeningOnly. Do not trim, coerce or validate here; the domain validator owns that.
		let data: FormData;
		try {
			data = await request.formData();
		} catch {
			error(BAD_REQUEST, INVALID_FORM_LINE); // A body that is not form data at all; nothing to show next to a field.
		}
		const form: RawIntakeForm = {
			displayName: fieldOf(data, 'displayName'),
			cleanTime: fieldOf(data, 'cleanTime'),
			mood: fieldOf(data, 'mood'),
			mindText: fieldOf(data, 'mindText'),
			listeningOnly: fieldOf(data, 'listeningOnly')
		};
// STEP 4: actions.default: call actions.startMeeting(viewerId, form).
		const result = await locals.actions.startMeeting(viewerId, form);
// STEP 5: ok + { meetingId } -> redirect(303, `/meeting/${meetingId}`). The URL carries the meeting id only; no intake field is ever added to it.
		if (result.ok) {
			if ('meetingId' in result.value) redirect(SEE_OTHER, `/meeting/${result.value.meetingId}`);
// STEP 6: ok + { issues } -> fail(400, { issues }). Return the issues only; never echo the submitted mindText back in the response.
			return fail(BAD_REQUEST, { issues: result.value.issues });
		}
// STEP 7: error SERVICE_UNAVAILABLE or BEAT_RETRYABLE (storage timeout or outage at setup) -> error(503) with the standard "the room is unavailable for a moment, please try again" message. Any other WorkflowErrorCode -> error(500) with a generic message. Never put Failure.message in the page; log nothing here (the workflow already recorded telemetry).
		const code: WorkflowErrorCode = result.error.code;
		if (code === 'SERVICE_UNAVAILABLE' || code === 'BEAT_RETRYABLE') error(UNAVAILABLE, UNAVAILABLE_LINE);
		error(SERVER_ERROR, GENERIC_ERROR_LINE);
	}
};

/** A missing field stays undefined, as RawIntakeForm expects in practice; a present one stays the raw entry. */
function fieldOf(data: FormData, name: keyof RawIntakeForm): unknown {
	return data.get(name) ?? undefined;
}
// STEP 8: Double submits are blocked by the form disabling its button while submitting (+page.svelte, SetupForm). There is no server idempotency key for setup in v1.
