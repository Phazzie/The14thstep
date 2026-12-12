// FILE: src/wiring/hooks.server.ts
// LAYER: 5 - Composition root
// PURPOSE: Prepare every request's locals before any route runs.
// ALLOWED IMPORTS: @sveltejs/kit (ServerInit, Handle types), src/contracts/*, src/wiring/app-wiring.ts; src/wiring/environment.ts (readOriginNotice and readAddressNotice only; added 2026-12-10, AUDIT Gate 4 P11 and R7-2); src/wiring/content/crisis-script.data.ts (crisisScript, static data only; added 2026-12-11, AUDIT whole-app review 2); src/wiring/dev-wiring.ts ONLY through a dynamic import inside an import.meta.env.DEV branch
// FORBIDDEN IMPORTS: src/domain/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/test-wiring.ts and src/wiring/harness-loader.ts (dev-wiring reaches them)
// INPUTS: the SvelteKit request event (cookies, url, route id, locals)
// OUTPUTS: init (boots eagerly, before any request); handle (fills event.locals to the RequestLocals contract: viewerId, mode, actions, makeBroadcast, intakeOptions, collapsedCrisisPanel, clientTuning, harness; returns the resolved response)
//          (Changed 2026-12-11, AUDIT X1) locals also carry inputLimits.
//          (Changed 2026-12-12, AUDIT R6-1) locals also carry requestLimits. (Changed 2026-12-12, AUDIT R7-1) No longer: the workflows hold it.
//          (Changed 2026-12-12, AUDIT R7-2) init also logs readAddressNotice() at boot of a production build.
//          (Changed 2026-12-12, AUDIT R18-11) handle also sets frame, sniffing and referrer headers on every response.
// STATUS: TRANSLATED
// NOTE: svelte.config.js points kit.files.hooks.server at this file, so the hook lives in wiring, not presentation.

// SIGNATURE: init: ServerInit
// SIGNATURE: handle: Handle
// Resolved ambiguity: init and handle share one memoized boot promise. init rejects on a failed boot (STEP 2), so in production no request
// is served. handle awaits the same promise and answers 503 if it ever finds no booted app (a framework that skipped init, or a dev server
// that keeps serving after init failed), and never runs a route without services.
// GAP: with no booted app there is no config, and this file may not import the crisis content, so that 503 page carries no crisis lines.
//      (Closed 2026-12-11, AUDIT whole-app review 2) This file now imports crisis-script.data.ts directly (static data, no boot needed), so
//      the 503 page shows its resourceTitle and resourceLines even when boot failed.
// GAP: bootApp returns no ClockSeam, so request_failed (STEP 10) is stamped with Date.now(); the composition root is outside the determinism rule.

import type { Cookies, Handle, ServerInit } from '@sveltejs/kit';
import type { AppServices, RequestLocals } from '../contracts/boot';
import type { BootErrorCode } from '../contracts/errors';
import type { ViewerId } from '../contracts/ids';
import type { Result } from '../contracts/result';
import { bootApp, type BootedApp } from './app-wiring';
import { readAddressNotice, readOriginNotice } from './environment';
import { crisisScript } from './content/crisis-script.data';

type BootResult = Result<BootedApp, BootErrorCode>;
type Panel = AppServices['collapsedCrisisPanel'];

const UNAVAILABLE_STATUS = 503;
const NOT_FOUND_STATUS = 404;
const SERVER_ERROR_MIN = 500;
const UNAVAILABLE_LINE = 'The room is unavailable for a moment. Please try again.';
const NOT_FOUND_LINE = 'Not found';
// (Added 2026-12-12, AUDIT R18-11) Every response refuses to be framed by another site, refuses type sniffing and sends no full referrer.
const SECURITY_HEADERS = {
	'x-frame-options': 'DENY',
	'content-security-policy': "frame-ancestors 'none'",
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'same-origin'
};
const PLAIN_HEADERS = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS };
const DEV_PREFIX = '/dev/';
const RESERVED_ACTION = '/default'; // (AUDIT R17-6) SvelteKit's reserved form action name, as it appears in the query string
const DEV_ROOT = '/dev';
const NO_ROUTE = '';

let booting: Promise<BootResult> | null = null;

/** The one boot of this process, shared by init and handle. */
function boot(): Promise<BootResult> {
	booting ??= startBoot();
	return booting;
}

async function startBoot(): Promise<BootResult> {
// STEP 1: init (SvelteKit's ServerInit hook, run once before the server serves): when import.meta.env.DEV is true, await import('./dev-wiring') and call bootDevApp(); otherwise call app-wiring's bootApp(). The production build drops the DEV branch, so no fake is bundled.
	if (import.meta.env.DEV) {
		const dev = await import('./dev-wiring');
		return dev.bootDevApp();
	}
	// A production build only (the DEV branch returned above): warn in the boot log when ORIGIN is unset, because behind a proxy the
	// intent route's Origin check would then refuse every intent (environment.ts STEP 8; AUDIT Gate 4 P11). Never halts boot.
	const booted = await bootApp();
	const originWarning = booted.ok ? readOriginNotice() : null;
	if (originWarning !== null) console.warn(`boot warning: ${originWarning}`);
	// (Changed 2026-12-12, AUDIT R7-2) Also warn when ADDRESS_HEADER is unset: behind a proxy every visitor would share one address limit.
	const addressWarning = booted.ok ? readAddressNotice() : null;
	if (addressWarning !== null) console.warn(`boot warning: ${addressWarning}`);
	return booted;
}

export const init: ServerInit = async () => {
	const booted = await boot();
// STEP 2: init: on a boot failure, log the BootErrorCode and the failing names only (never values), then reject, so startup halts and no request is ever served by a half-booted app. On success keep { services, telemetry } for handle.
	// Boot failure messages hold variable names and rule ids only (environment.ts, content-validator.ts, tuning-validator.ts, app-wiring.ts).
	if (!booted.ok) {
		console.error(`boot failed: ${booted.error.code}: ${booted.error.message}`);
		throw new Error(`boot failed: ${booted.error.code}`);
	}
	// The memoized promise in boot() keeps { services, telemetry } for handle.
};

/** The booted app, or null when boot failed or the boot promise rejected (init has already logged and halted in that case). */
async function bootedApp(): Promise<BootedApp | null> {
	try {
		const booted = await boot();
		return booted.ok ? booted.value : null;
	} catch {
		return null; // A rejected dynamic import of the dev entry: no services exist, so the request gets the 503 page.
	}
}

export const handle: Handle = async ({ event, resolve }) => {
//          (Added 2026-12-12, AUDIT R18-11) Set the security headers on every routed response; the plain pages below carry them in PLAIN_HEADERS.
	event.setHeaders(SECURITY_HEADERS);
	const app = await bootedApp();
	if (app === null) return unavailable(null);
	const { services, telemetry } = app;
	const viewerId = await resolveViewerId(event.cookies, services);
// STEP 7: handle: on IDENTITY_UNAVAILABLE (or an issueCredential failure), respond 503 with a minimal plain page that still lists services.collapsedCrisisPanel's title and resource lines, and do not run the route.
	if (viewerId === null) return unavailable(services.collapsedCrisisPanel);
// STEP 8: handle: copy every AppServices field except identity and cookie onto event.locals, then set event.locals.viewerId, so locals matches RequestLocals exactly (harness included). Never put the credential or intake data on locals.
	const locals: RequestLocals = {
		mode: services.mode,
		actions: services.actions,
		makeBroadcast: services.makeBroadcast,
		intakeOptions: services.intakeOptions,
		collapsedCrisisPanel: services.collapsedCrisisPanel,
		clientTuning: services.clientTuning,
		inputLimits: services.inputLimits, // AUDIT X1
		harness: services.harness,
		viewerId
	};
	Object.assign(event.locals, locals);
// STEP 9: handle: refuse /dev/* paths with 404 when locals.harness is null (the route also checks).
	const path = event.url.pathname;
	if (locals.harness === null && (path === DEV_ROOT || path.startsWith(DEV_PREFIX))) {
		return new Response(NOT_FOUND_LINE, { status: NOT_FOUND_STATUS, headers: PLAIN_HEADERS });
	}
//          (Added 2026-12-12, AUDIT R17-6) A form action named "default" is reserved by SvelteKit and throws inside its action routing (a 500
//          with a stack trace); no page has such an action, so any request naming it answers 404 before routing.
	if (event.url.searchParams.has(RESERVED_ACTION)) return new Response(NOT_FOUND_LINE, { status: NOT_FOUND_STATUS, headers: PLAIN_HEADERS });
// STEP 10: handle: resolve the request; when the response status is 5xx, record telemetry request_failed with fields { routeId, status } only, never body text.
//          (Changed 2026-12-11, AUDIT X6) A 5xx also starts app.recheckSchema() without awaiting it: a schema that was missing or unknown at
//          boot is looked at again (rate-limited in app-wiring), so a migration run after boot is noticed and logged without a restart.
	const response = await resolve(event);
	if (response.status >= SERVER_ERROR_MIN) {
		void app.recheckSchema();
		await telemetry.record({ name: 'request_failed', at: Date.now(), meetingId: null, fields: { routeId: event.route.id ?? NO_ROUTE, status: response.status } });
	}
	return response;
};

/** STEPs 3-6: the request's viewer, issuing or renewing the cookie as needed; null when identity is unavailable (STEP 7). */
async function resolveViewerId(cookies: Cookies, services: AppServices): Promise<ViewerId | null> {
// STEP 3: handle: read the identity cookie named services.cookie.cookieName; absent = null.
	const credential = cookies.get(services.cookie.cookieName) ?? null;
// STEP 4: handle: call services.identity.resolveViewer(credential).
	const resolved = await services.identity.resolveViewer(credential);
// STEP 5: handle: on NO_CREDENTIAL or CREDENTIAL_INVALID, call services.identity.issueCredential() and set the cookie: httpOnly, secure = services.cookie.secureCookies, sameSite 'lax', path '/', maxAge = services.cookie.maxAgeSeconds. Use the new viewerId.
	if (!resolved.ok) {
		if (resolved.error.code === 'IDENTITY_UNAVAILABLE') return null;
		const issued = await services.identity.issueCredential();
		if (!issued.ok) return null;
		setIdentityCookie(cookies, services.cookie, issued.value.credential);
		return issued.value.viewerId;
	}
// STEP 6: handle: when resolveViewer succeeded, call services.identity.renewCredential(credential). A returned IssuedCredential (less than half the lifetime was left) re-sets the cookie with the same attributes as STEP 5 for the same viewer; null keeps the current cookie. A renewal failure is not fatal: keep the resolved viewer and the current cookie.
	if (credential !== null) {
		const renewed = await services.identity.renewCredential(credential);
		// Only a credential for the same viewer may replace the cookie; anything else keeps the current one.
		if (renewed.ok && renewed.value !== null && renewed.value.viewerId === resolved.value) {
			setIdentityCookie(cookies, services.cookie, renewed.value.credential);
		}
	}
	return resolved.value;
}

function setIdentityCookie(cookies: Cookies, cookie: AppServices['cookie'], credential: string): void {
	cookies.set(cookie.cookieName, credential, {
		httpOnly: true, secure: cookie.secureCookies, sameSite: 'lax', path: '/', maxAge: cookie.maxAgeSeconds
	});
}

/** STEP 7 page: plain text, the standard unavailable line, then the crisis resources when a booted config holds them. */
// (Changed 2026-12-11, AUDIT whole-app review 2) With no booted app (panel null) the resources come straight from crisis-script.data.ts,
// so a failed boot's 503 page still lists every crisis number.
function unavailable(panel: Panel | null): Response {
	const shown = panel ?? { resourceTitle: crisisScript.resourceTitle, resourceLines: crisisScript.resourceLines };
	const lines = [UNAVAILABLE_LINE, '', shown.resourceTitle, ...shown.resourceLines];
	return new Response(lines.join('\n'), { status: UNAVAILABLE_STATUS, headers: PLAIN_HEADERS });
}
