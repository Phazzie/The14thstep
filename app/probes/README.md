# Checking guest sign-in and external services

Run these checks from the app directory with Node 24. Keep credentials in local environment variables. Review the saved results before committing any changes.

## Guest sign-in

Set a stable, private `APP_SESSION_SECRET` on the server for guest sessions. Rotating it invalidates existing guest sessions. The local probe creates its own signing secret, so a local pass cannot confirm the deployed settings.

Use `npm run probe:auth` to exercise the guest adapter with an ephemeral signing secret. It checks for rejection of a missing cookie and verifies a signed guest session round trip. The result excludes credentials and profile identifiers. Test member sign-in, sign-out and cross-account access separately before release.

## Model responses

Use `npm run probe:grok-contract` with a working `XAI_API_KEY` and API credit. To select a specific model, set `XAI_MODEL` for both the server and the probe. Review the generated text. The capture requires text from a successful request and the expected rejection of a deliberately invalid model in the same run. A rejected key fails this check even with a fresh timestamp.

## Database

Use `npm run probe:supabase-memory` with a dedicated test profile and representative sample meetings. Supply its UUID as `PROBE_USER_ID` and configure the database credentials in the local environment. The probe reads metadata scoped to this profile and records aggregate counts. Run separate tests for isolation between two accounts.

Run `npm run verify:fixtures` after collecting the samples. See issues #71 and #91 for the remaining live checks.
