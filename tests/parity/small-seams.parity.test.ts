// FILE: tests/parity/small-seams.parity.test.ts
// LAYER: Tests - Parity
// PURPOSE: Prove each small seam fake matches the shape of its real adapter.
// ALLOWED IMPORTS: vitest, src/contracts/* (test-controls.ts included), src/infrastructure/fakes/*, src/infrastructure/real/*
// FORBIDDEN IMPORTS: src/application/*; src/presentation/*; src/wiring/app-wiring.ts
// INPUTS: an identity test secret (real side, defined in the test)
// OUTPUTS: pass/fail per case
// STATUS: TRANSLATED
// NOTE: Each case runs twice: once against the fake, once against the real adapter, with identical expectations; real runs skip with a named reason when their env variables are absent.
// The identity, clock and random seams need no env variables on the real side (the signing secret is a test literal), so nothing here skips.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClockSeam } from '../../src/contracts/seams/clock';
import type { IdentitySeam } from '../../src/contracts/seams/identity';
import type { RandomSeam } from '../../src/contracts/seams/random';
import type { TelemetryEvent, TelemetrySeam } from '../../src/contracts/seams/telemetry';
import { FixedClock } from '../../src/infrastructure/fakes/fixed-clock';
import { FixedIdentity } from '../../src/infrastructure/fakes/fixed-identity';
import { RecordingTelemetry } from '../../src/infrastructure/fakes/recording-telemetry';
import { SequenceRandom } from '../../src/infrastructure/fakes/sequence-random';
import { ConsoleTelemetry } from '../../src/infrastructure/real/console-telemetry';
import { CryptoRandom } from '../../src/infrastructure/real/crypto-random';
import { SignedCookieIdentity } from '../../src/infrastructure/real/signed-cookie-identity';
import { SystemClock } from '../../src/infrastructure/real/system-clock';

const START = 1_800_000_000_000;
const MAX_AGE_SECONDS = 3600;
const LIFETIME_MS = MAX_AGE_SECONDS * 1000;
const TEST_SECRET = 'parity-test-signing-secret-not-a-real-key-0123456789';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SEED = /^[0-9a-f]{64}$/;
const FAKE_FRESH = { viewerId: '11111111-1111-4111-8111-111111111111', credential: 'fake-fresh' };
const FAKE_AGED = { viewerId: '22222222-2222-4222-8222-222222222222', credential: 'fake-aged' };

/** One identity side: how to mint a fresh, a past-half and an expired credential, the same way for every case. */
interface IdentitySide {
	identity: IdentitySeam;
	fresh(): Promise<string>;
	aged(): Promise<string>;
	expired(): Promise<string>;
	dead: IdentitySeam;
}

async function issued(identity: IdentitySeam): Promise<string> {
	const r = await identity.issueCredential();
	if (!r.ok) throw new Error(`issueCredential failed: ${r.error.code}`);
	return r.value.credential;
}

function fakeIdentity(): IdentitySide {
	const identity = new FixedIdentity({ known: { [FAKE_AGED.credential]: FAKE_AGED.viewerId }, nextIssued: [FAKE_FRESH], renewals: { 'fake-aged': 'fake-aged-renewed' } });
	return {
		identity,
		fresh: () => issued(identity),
		aged: async () => FAKE_AGED.credential, // issued earlier: already in known, with a renewals entry
		expired: async () => 'fake-never-issued',
		dead: new FixedIdentity({ known: { 'fake-fresh': FAKE_FRESH.viewerId }, nextIssued: [FAKE_FRESH], unavailable: true })
	};
}

function realIdentity(): IdentitySide {
	const clock = new FixedClock({ startAt: START });
	const cookie = { cookieName: 'parity_viewer', signingSecret: TEST_SECRET, maxAgeSeconds: MAX_AGE_SECONDS, secureCookies: false };
	const identity = new SignedCookieIdentity(cookie, clock);
	const later = async (ms: number) => { const c = await issued(identity); clock.advanceBy(ms); return c; };
	return {
		identity,
		fresh: () => issued(identity),
		aged: () => later(LIFETIME_MS / 2),
		expired: () => later(LIFETIME_MS + 1),
		dead: new SignedCookieIdentity(cookie, new FixedClock({ startAt: START, unavailable: true }))
	};
}

/** Changes the first character: on the real side that rewrites the viewerId under an unchanged signature. */
const tamper = (credential: string): string => (credential.startsWith('a') ? 'b' : 'a') + credential.slice(1);
const code = (r: { ok: boolean; error?: { code: string } }): string => (r.ok ? 'ok' : (r.error as { code: string }).code);

const sides = [
	{ name: 'fake', clock: (): ClockSeam => new FixedClock({ startAt: START }), random: (): RandomSeam => new SequenceRandom(), identity: fakeIdentity },
	{ name: 'real', clock: (): ClockSeam => new SystemClock(), random: (): RandomSeam => new CryptoRandom(), identity: realIdentity }
];

for (const side of sides) {
	describe(`small seams parity (${side.name})`, () => {
// STEP 1: Clock: Given both clocks, Then now returns an integer EpochMs > 0; the fixed clock moves only through advanceBy. Given the fake built with unavailable true, Then CLOCK_UNAVAILABLE.
		it('STEP 1: now is a positive integer and never goes backwards', () => {
			const clock = side.clock();
			const a = clock.now();
			const b = clock.now();
			if (!a.ok || !b.ok) throw new Error('clock failed');
			expect(Number.isSafeInteger(a.value)).toBe(true);
			expect(a.value).toBeGreaterThan(0);
			expect(b.value).toBeGreaterThanOrEqual(a.value);
		});

// STEP 2: Random: Given both, Then newId is a lowercase UUID v4 and newSeed is 64 lowercase hex; real values never repeat across 10,000 draws. Given the fake built with unavailable true, Then ENTROPY_UNAVAILABLE.
		it('STEP 2: newId is a lowercase UUID v4 and newSeed is 64 lowercase hex, with no repeats', () => {
			const random = side.random();
			const ids = new Set<string>();
			const seeds = new Set<string>();
			const draws = side.name === 'real' ? 10_000 : 50;
			for (let i = 0; i < draws; i += 1) {
				const id = random.newId();
				const seed = random.newSeed();
				if (!id.ok || !seed.ok) throw new Error('random failed');
				expect(id.value).toMatch(UUID_V4);
				expect(seed.value).toMatch(SEED);
				ids.add(id.value);
				seeds.add(seed.value);
			}
			expect(ids.size).toBe(draws);
			expect(seeds.size).toBe(draws);
		});

		describe('identity', () => {
			let s: IdentitySide;
			beforeEach(() => {
				s = side.identity();
			});

// STEP 3: Identity: Given issueCredential then resolveViewer with that credential, Then the same viewerId on both sides.
			it('STEP 3: an issued credential resolves to the viewerId it was issued for', async () => {
				const r = await s.identity.issueCredential();
				if (!r.ok) throw new Error('issue failed');
				expect(r.value.viewerId).toMatch(UUID_V4);
				const back = await s.identity.resolveViewer(r.value.credential);
				expect(back).toEqual({ ok: true, value: r.value.viewerId });
			});

// STEP 4: Identity: Given a tampered credential, Then CREDENTIAL_INVALID; given null, Then NO_CREDENTIAL.
			it('STEP 4: a tampered credential is CREDENTIAL_INVALID and null or empty is NO_CREDENTIAL', async () => {
				const credential = await s.fresh();
				expect(code(await s.identity.resolveViewer(credential))).toBe('ok');
				expect(code(await s.identity.resolveViewer(tamper(credential)))).toBe('CREDENTIAL_INVALID');
				expect(code(await s.identity.resolveViewer(`${credential}x`))).toBe('CREDENTIAL_INVALID');
				expect(code(await s.identity.resolveViewer(null))).toBe('NO_CREDENTIAL');
				expect(code(await s.identity.resolveViewer(''))).toBe('NO_CREDENTIAL');
			});

// STEP 5: Identity: Given an expired signed credential on the real side, Then CREDENTIAL_INVALID; the fake reaches the same result for a credential not in its known map.
			it('STEP 5: an expired (real) or unknown (fake) credential is CREDENTIAL_INVALID', async () => {
				const credential = await s.expired();
				expect(code(await s.identity.resolveViewer(credential))).toBe('CREDENTIAL_INVALID');
				expect(code(await s.identity.renewCredential(credential))).toBe('CREDENTIAL_INVALID');
			});

// STEP 6: Identity renewal: Given a credential with more than half its lifetime left, Then renewCredential returns null; past half on the real side, Then a new credential for the SAME viewerId; given a tampered credential, Then CREDENTIAL_INVALID and no new viewer. Given the fake built with unavailable true, Then IDENTITY_UNAVAILABLE.
			it('STEP 6: renew keeps a fresh credential and re-signs a past-half one for the same viewer', async () => {
				const fresh = await s.fresh();
				expect(await s.identity.renewCredential(fresh)).toEqual({ ok: true, value: null });
				const aged = await s.aged();
				const viewer = await s.identity.resolveViewer(aged);
				if (!viewer.ok) throw new Error('aged credential did not resolve');
				const renewed = await s.identity.renewCredential(aged);
				if (!renewed.ok || renewed.value === null) throw new Error('expected a renewed credential');
				expect(renewed.value.viewerId).toBe(viewer.value);
				expect(renewed.value.credential).not.toBe(aged);
				expect(await s.identity.resolveViewer(renewed.value.credential)).toEqual({ ok: true, value: viewer.value });
			});

			it('STEP 6: a tampered credential never renews into a new viewer', async () => {
				const aged = await s.aged();
				expect(code(await s.identity.renewCredential(tamper(aged)))).toBe('CREDENTIAL_INVALID');
				expect(code(await s.identity.renewCredential(''))).toBe('NO_CREDENTIAL');
			});

			it('STEP 6: an unavailable identity (fake built unavailable; real with a dead clock) is IDENTITY_UNAVAILABLE', async () => {
				expect(code(await s.dead.resolveViewer('fake-fresh'))).toBe('IDENTITY_UNAVAILABLE');
				expect(code(await s.dead.renewCredential('fake-fresh'))).toBe('IDENTITY_UNAVAILABLE');
			});
		});
	});
}

describe('small seams: fake-only controls', () => {
	it('STEP 1: the fixed clock moves only through advanceBy and its unavailable build fails', () => {
		const clock = new FixedClock({ startAt: START });
		expect(clock.now()).toEqual({ ok: true, value: START });
		expect(clock.now()).toEqual({ ok: true, value: START });
		clock.advanceBy(250);
		clock.advanceBy(-5);
		clock.advanceBy(1.5);
		expect(clock.now()).toEqual({ ok: true, value: START + 250 });
		expect(code(new FixedClock({ startAt: START, unavailable: true }).now())).toBe('CLOCK_UNAVAILABLE');
	});

	it('STEP 2: the fake random built unavailable gives ENTROPY_UNAVAILABLE', () => {
		const random = new SequenceRandom({ unavailable: true });
		expect(code(random.newId())).toBe('ENTROPY_UNAVAILABLE');
		expect(code(random.newSeed())).toBe('ENTROPY_UNAVAILABLE');
	});

	it('STEP 6: the fake built unavailable refuses to issue', async () => {
		expect(code(await fakeIdentity().dead.issueCredential())).toBe('IDENTITY_UNAVAILABLE');
	});
});

// Telemetry is named in the parity brief but has no STEP of its own here; this case checks both sides accept the same event.
describe('telemetry parity (no STEP in the skeleton)', () => {
	const event: TelemetryEvent = { name: 'beat_completed', at: START, meetingId: null, fields: { beatKind: 'share', retries: 0, crisis: false } };
	const lines: string[] = [];
	const original = console.info;
	beforeEach(() => {
		lines.length = 0;
		console.info = (line: string) => { lines.push(line); };
	});
	afterEach(() => {
		console.info = original;
	});

	it('both record the event as ok; the real one writes it as one JSON line and the fake keeps a copy', async () => {
		const fake = new RecordingTelemetry();
		const both: TelemetrySeam[] = [fake, new ConsoleTelemetry()];
		for (const t of both) expect(await t.record(event)).toEqual({ ok: true, value: undefined });
		expect(fake.events()).toEqual([event]);
		expect(lines).toHaveLength(1);
		expect(JSON.parse(lines[0] as string)).toEqual(event);
	});
});
