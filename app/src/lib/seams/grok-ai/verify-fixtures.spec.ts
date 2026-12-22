import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const recent = new Date(Date.now() - 60_000).toISOString();
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
const sample = { probedAt: recent, environment: 'live', status: 200, text: 'I stayed.' };
const fault = { probedAt: recent, environment: 'live', status: 400, error: 'Invalid model' };

function check(success: object, failure: object) {
	const root = mkdtempSync(join(tmpdir(), 'grok-evidence-'));
	try {
		const cwd = join(root, 'app');
		mkdirSync(cwd);
		const seam = {
			id: 'grok-ai',
			io: true,
			freshnessDays: 30,
			freshnessFixtures: ['probe.fault.json', 'probe.sample.json']
		};
		writeFileSync(join(root, 'seam-registry.json'), JSON.stringify({ seams: [seam] }));
		writeFileSync(join(root, 'probe.sample.json'), JSON.stringify(success));
		writeFileSync(join(root, 'probe.fault.json'), JSON.stringify(failure));
		return spawnSync(process.execPath, [resolve('scripts/verify-fixtures.mjs')], {
			cwd,
			encoding: 'utf8'
		});
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

describe('grok fixture verification', () => {
	it('accepts a fresh live pair in either registry order', () => {
		const result = check(sample, fault);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain('PASS (2 fixture file(s)');
	});

	it.each([
		['redated denial', { ...sample, status: 403 }, fault, 'HTTP 200'],
		['empty share', { ...sample, text: '  ' }, fault, 'HTTP 200'],
		['simulated call', { ...sample, environment: 'local' }, fault, 'live'],
		['simulated fault', sample, { ...fault, environment: 'local' }, 'live'],
		['unexpected fault', sample, { ...fault, error: 'Rate limited' }, 'Invalid model'],
		['fault status', sample, { ...fault, status: 401 }, 'HTTP 400'],
		['partial write', sample, { ...fault, probedAt: new Date().toISOString() }, 'same probedAt'],
		['future date', { ...sample, probedAt: tomorrow }, { ...fault, probedAt: tomorrow }, 'future'],
		['expired date', { ...sample, probedAt: old }, { ...fault, probedAt: old }, 'is stale']
	] as const)(
		'rejects %s without marking either capture as passing',
		(_, success, failure, reason) => {
			const result = check(success, failure);
			expect(result.status).toBe(1);
			expect(result.stderr).toContain(reason);
			expect(result.stdout).not.toContain('PASS');
		}
	);
});
