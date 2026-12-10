// FILE: src/wiring/hooks.server.ts
// LAYER: 5 - Composition root
// PURPOSE: Prepare every request's locals before any route runs.
// ALLOWED IMPORTS: @sveltejs/kit (ServerInit, Handle types), src/contracts/*, src/wiring/app-wiring.ts; src/wiring/dev-wiring.ts ONLY through a dynamic import inside an import.meta.env.DEV branch
// FORBIDDEN IMPORTS: src/domain/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/test-wiring.ts and src/wiring/harness-loader.ts (dev-wiring reaches them)
// INPUTS: the SvelteKit request event (cookies, url, route id, locals)
// OUTPUTS: init (boots eagerly, before any request); handle (fills event.locals to the RequestLocals contract: viewerId, mode, actions, makeBroadcast, intakeOptions, collapsedCrisisPanel, clientTuning, harness; returns the resolved response)
// STATUS: AUDITED
// NOTE: svelte.config.js points kit.files.hooks.server at this file, so the hook lives in wiring, not presentation.

// STEP 1: init (SvelteKit's ServerInit hook, run once before the server serves): when import.meta.env.DEV is true, await import('./dev-wiring') and call bootDevApp(); otherwise call app-wiring's bootApp(). The production build drops the DEV branch, so no fake is bundled.
// STEP 2: init: on a boot failure, log the BootErrorCode and the failing names only (never values), then reject, so startup halts and no request is ever served by a half-booted app. On success keep { services, telemetry } for handle.
// STEP 3: handle: read the identity cookie named services.cookie.cookieName; absent = null.
// STEP 4: handle: call services.identity.resolveViewer(credential).
// STEP 5: handle: on NO_CREDENTIAL or CREDENTIAL_INVALID, call services.identity.issueCredential() and set the cookie: httpOnly, secure = services.cookie.secureCookies, sameSite 'lax', path '/', maxAge = services.cookie.maxAgeSeconds. Use the new viewerId.
// STEP 6: handle: when resolveViewer succeeded, call services.identity.renewCredential(credential). A returned IssuedCredential (less than half the lifetime was left) re-sets the cookie with the same attributes as STEP 5 for the same viewer; null keeps the current cookie. A renewal failure is not fatal: keep the resolved viewer and the current cookie.
// STEP 7: handle: on IDENTITY_UNAVAILABLE (or an issueCredential failure), respond 503 with a minimal plain page that still lists services.collapsedCrisisPanel's title and resource lines, and do not run the route.
// STEP 8: handle: copy every AppServices field except identity and cookie onto event.locals, then set event.locals.viewerId, so locals matches RequestLocals exactly (harness included). Never put the credential or intake data on locals.
// STEP 9: handle: refuse /dev/* paths with 404 when locals.harness is null (the route also checks).
// STEP 10: handle: resolve the request; when the response status is 5xx, record telemetry request_failed with fields { routeId, status } only, never body text.
