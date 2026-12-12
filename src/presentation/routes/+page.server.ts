// FILE: src/presentation/routes/+page.server.ts
// LAYER: 4 - Presentation
// PURPOSE: Serve the setup page.
// ALLOWED IMPORTS: src/contracts/* (types only); the bound services on event.locals (set by src/wiring/hooks.server.ts); @sveltejs/kit (redirect, error, fail, json)
// FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, direct imports of src/wiring/* (services arrive only through event.locals), $env/*, process.env
// INPUTS: event.locals.viewerId (ViewerId), event.locals.actions (RoomActions), event.locals.intakeOptions (IntakeOptionsConfig labels for the form), event.request FormData;
//         event.locals.inputLimits and event.locals.collapsedCrisisPanel (added 2026-12-11, AUDIT X1);
//         event.locals.requestLimits and event.getClientAddress() (added 2026-12-12, AUDIT R6-1)
//         (Changed 2026-12-12, AUDIT R7-1) event.locals.requestLimits no longer: start-meeting asks the limits after validating the form.
// OUTPUTS: load: { cleanTimeOptions, moodOptions }; actions.default: redirect 303 to /meeting/{meetingId}, or fail(400, { issues }), or error(503)
//          (Changed 2026-12-11, AUDIT X1) load also returns inputLimits; fail(400) also carries crisisPanel (expanded) when crisisSupport is true.
//          (Changed 2026-12-12, AUDIT R6-1) actions.default may also answer fail(429, { issues: [], limited: true, crisisPanel }) with the panel expanded.
//          (Changed 2026-12-12, AUDIT R7-3) That 429 now answers startMeeting's ok({ limitedForMs }), so a refused form never uses up the limit.
// STATUS: TRANSLATED

import { error, fail, redirect, type Actions, type ServerLoad } from '@sveltejs/kit';
import type { WorkflowErrorCode } from '../../contracts/errors';
import type { InputLimitsCopyConfig, IntakeOptionsConfig } from '../../contracts/config';
import type { CrisisPanelView } from '../../contracts/snapshot';
import type { RawIntakeForm } from '../../contracts/intake';

type SetupPageData = Pick<IntakeOptionsConfig, 'cleanTimeOptions' | 'moodOptions'> & { inputLimits: InputLimitsCopyConfig };

const SEE_OTHER = 303;
const BAD_REQUEST = 400;
const TOO_MANY = 429; // AUDIT R6-1
const SERVER_ERROR = 500;
const UNAVAILABLE = 503;
const UNAVAILABLE_LINE = 'The room is unavailable for a moment. Please try again.';
const GENERIC_ERROR_LINE = 'Something went wrong. Please try again.';
const INVALID_FORM_LINE = 'The form could not be read. Please try again.';

// STEP 1: load: read the option lists from event.locals.intakeOptions (wiring put them there). Return only labels and values; nothing about any meeting. The crisis banner copy comes from +layout.server.ts.
//         (Changed 2026-12-11, AUDIT X1) Also return locals.inputLimits, so the form can show each box's length and limit.
export const load: ServerLoad = ({ locals }): SetupPageData => ({
	cleanTimeOptions: locals.intakeOptions.cleanTimeOptions,
	moodOptions: locals.intakeOptions.moodOptions,
	inputLimits: locals.inputLimits
});

export const actions: Actions = {
	default: async ({ locals, request, getClientAddress }) => {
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
//         (Changed 2026-12-12, AUDIT R6-1) Before starting, ask locals.requestLimits.allowMeetingStart(viewerId, getClientAddress()). Refused ->
//         fail(429, { issues: [], limited: true, crisisPanel }) with the crisis panel expanded, because the words were not read and may hold a
//         crisis; the page says to wait a little and try again. A limiter error lets the request through (fail open).
//         (Changed 2026-12-12, AUDIT R7-1 and R7-3) The limit moved into start-meeting, after the words are read and the form is valid, and a
//         crisis intake is never limited. Here only the client address is read: getClientAddress() throws when ADDRESS_HEADER is set but the
//         request lacks that header (AUDIT R7-2), and then the address is null (the viewer's limit alone applies) rather than a 500.
// STEP 4: actions.default: call actions.startMeeting(viewerId, form).
//         (Changed 2026-12-12, AUDIT R7-1) with the requester address as the third argument.
		const result = await locals.actions.startMeeting(viewerId, form, addressOf(getClientAddress));
// STEP 5: ok + { meetingId } -> redirect(303, `/meeting/${meetingId}`). The URL carries the meeting id only; no intake field is ever added to it.
		if (result.ok) {
			if ('meetingId' in result.value) redirect(SEE_OTHER, `/meeting/${result.value.meetingId}`);
//         (Added 2026-12-12, AUDIT R7-3) ok + { limitedForMs } -> fail(429, { issues: [], limited: true, crisisPanel }) with the panel expanded,
//         as STEP 3 described; the page says to wait a little and try again. Nothing was created.
			if ('limitedForMs' in result.value) {
				const { resourceTitle, resourceLines } = locals.collapsedCrisisPanel;
				return fail(TOO_MANY, { issues: [], limited: true, crisisPanel: { expanded: true, title: resourceTitle, resourceLines } satisfies CrisisPanelView });
			}
// STEP 6: ok + { issues } -> fail(400, { issues }). Return the issues only; never echo the submitted mindText back in the response.
//         (Changed 2026-12-11, AUDIT X1) When crisisSupport is true (crisis words in an answer that could not start a meeting), also return
//         crisisPanel = the collapsed panel's title and resource lines with expanded true; the root layout shows it open. Still no answer echoed.
			if (!result.value.crisisSupport) return fail(BAD_REQUEST, { issues: result.value.issues });
			const { resourceTitle, resourceLines } = locals.collapsedCrisisPanel;
			const crisisPanel: CrisisPanelView = { expanded: true, title: resourceTitle, resourceLines };
			return fail(BAD_REQUEST, { issues: result.value.issues, crisisPanel });
		}
// STEP 7: error SERVICE_UNAVAILABLE or BEAT_RETRYABLE (storage timeout or outage at setup) -> error(503) with the standard "the room is unavailable for a moment, please try again" message. Any other WorkflowErrorCode -> error(500) with a generic message. Never put Failure.message in the page; log nothing here (the workflow already recorded telemetry).
		const code: WorkflowErrorCode = result.error.code;
		if (code === 'SERVICE_UNAVAILABLE' || code === 'BEAT_RETRYABLE') error(UNAVAILABLE, UNAVAILABLE_LINE);
		error(SERVER_ERROR, GENERIC_ERROR_LINE);
	}
};

/** STEP 3 (AUDIT R7-2): the client address, or null when adapter-node cannot read it (it throws when ADDRESS_HEADER's header is missing). */
function addressOf(getClientAddress: () => string): string | null {
	try {
		return getClientAddress();
	} catch {
		return null;
	}
}

/** A missing field stays undefined, as RawIntakeForm expects in practice; a present one stays the raw entry. */
function fieldOf(data: FormData, name: keyof RawIntakeForm): unknown {
	return data.get(name) ?? undefined;
}
// STEP 8: Double submits are blocked by the form disabling its button while submitting (+page.svelte, SetupForm). There is no server idempotency key for setup in v1.
