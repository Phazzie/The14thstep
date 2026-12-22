# Passive meeting rehearsal

Run `npm ci` in `app` with Node 24 and then `npm run preview:listener`. Open the loopback URL printed by Vite. No keys, account, prompts or personal details are needed. This SvelteKit test app runs its own routes and hooks independently of the production app. Keep it local.

## What to watch

Leave the tab visible and do nothing. In about 75 seconds Marcus should open, Chrystal should read, eight people should introduce themselves and Marcus should suggest the topic. Each of three speakers gets a reply and can respond. Heather says goodbye before the room closes. Reflection appears without a user message or a synthetic pass.

Refresh halfway through a round. Earlier text and speakers should be identical. Refresh again at reflection. The room should stay finished. Playback controls change pacing and do not choose who speaks. For another run use a new browser context. Sessions last one hour in this process, with a cap of 64. Restarting the server loses the rooms.

## Reproduce the checks

Run these commands in `app` after installing the dependencies.

```sh
npm run check
npm run check:listener
npm run verify:core
npm run verify:composition
npx playwright install chromium
npm run test:listener
```

The ordinary `npm run test:e2e` also runs these Playwright tests after the original suite. Stop the manual preview before running them so the port is available.

The rehearsal uses the original character selector, beat types, prompt selection, candidate validation loop, circle and reflection components. The model and its quality verdicts are scripted. There is no live provider, durable database, free text, crisis handling, memory or account access in this harness. Its sample lines must never become production fallbacks.

The browser sends a cursor only. A session cookie selects the room. Stale requests receive the accepted snapshot. Requests for the same position share one pending render. A future cursor or a client-selected speaker is rejected. This is a single-process exercise for #77. Production needs ownership checks, atomic distributed persistence, crisis interruption and live quality checks before changing the existing renderer.
