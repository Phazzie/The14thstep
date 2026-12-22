#!/usr/bin/env node

import { writeFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';

const fixture = new URL('../src/lib/seams/database/fixtures/probe.sample.json', import.meta.url);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class ProbeFailure extends Error {}

/**
 * Provider errors can contain private data. Only expose the operation name.
 * @param {{ data: unknown, error: unknown }} response
 * @param {string} label
 */
function readRows(response, label) {
	if (response.error || !Array.isArray(response.data))
		throw new ProbeFailure(`${label} query failed`);
	return response.data;
}

/** @typedef {{meeting_id: string, significance_score: number, is_user_share: boolean}} ShareMetadata */

/** @param {ShareMetadata} row */
function validMetadata(row) {
	return (
		typeof row.meeting_id === 'string' &&
		row.meeting_id.length > 0 &&
		Number.isInteger(row.significance_score) &&
		row.significance_score >= 1 &&
		row.significance_score <= 10 &&
		typeof row.is_user_share === 'boolean'
	);
}

/**
 * Use the same newest-first window as getHeavyMemory. A single row can
 * satisfy several inclusion rules but contributes once to the merged total.
 * @param {ShareMetadata[]} rows
 */
function summarize(rows) {
	const recent = new Set();
	let heavyRows = 0;
	let userHeavyRows = 0;
	let recentSharesRows = 0;
	let mergedRows = 0;
	for (const row of rows) {
		if (!validMetadata(row)) throw new ProbeFailure('Invalid share metadata');
		if (recent.size < 3) recent.add(row.meeting_id);
		const heavy = row.significance_score >= 7;
		const userHeavy = row.is_user_share && row.significance_score >= 6;
		const inRecent = recent.has(row.meeting_id);
		if (heavy) heavyRows++;
		if (userHeavy) userHeavyRows++;
		if (inRecent) recentSharesRows++;
		if (heavy || userHeavy || inRecent) mergedRows++;
	}
	return { heavyRows, userHeavyRows, recentSharesRows, mergedRows };
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {typeof fetch} request
 */
export async function probeMemory(env, request) {
	const url = env.SUPABASE_URL?.trim();
	const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
	const owner = env.PROBE_USER_ID?.trim().toLowerCase();
	const thresholdMs = Number(env.SUPABASE_MEMORY_PROBE_MAX_MS ?? 800);
	if (!url) throw new ProbeFailure('SUPABASE_URL is required');
	if (!key) throw new ProbeFailure('SUPABASE_SERVICE_ROLE_KEY is required');
	if (!owner || !uuid.test(owner)) throw new ProbeFailure('A valid PROBE_USER_ID is required');
	if (!Number.isSafeInteger(thresholdMs) || thresholdMs <= 0) {
		throw new ProbeFailure('SUPABASE_MEMORY_PROBE_MAX_MS must be a positive integer');
	}

	const supabase = createClient(url, key, {
		auth: { autoRefreshToken: false, persistSession: false },
		global: { fetch: request }
	});

	// Service-role reads bypass row policies. Filter parent rows on the server
	// and check the returned owner on every path before accepting evidence.
	const startedAt = Date.now();
	const [profile, shares, callbacks] = await Promise.all([
		supabase.from('users').select('id').eq('id', owner).limit(1),
		supabase
			.from('shares')
			.select('meeting_id, significance_score, is_user_share, meetings!inner(user_id)')
			.eq('meetings.user_id', owner)
			.order('created_at', { ascending: false })
			.limit(500),
		supabase
			.from('callbacks')
			.select('shares!inner(meetings!inner(user_id))')
			.eq('shares.meetings.user_id', owner)
			.limit(30)
	]);

	const users = readRows(profile, 'Profile');
	if (users.length !== 1 || users[0]?.id !== owner)
		throw new ProbeFailure('Missing or unexpected profile');
	const rows = readRows(shares, 'Shares');
	if (rows.some((row) => row?.meetings?.user_id !== owner))
		throw new ProbeFailure('Unexpected share owner');
	const origins = readRows(callbacks, 'Callbacks');
	if (origins.some((row) => row?.shares?.meetings?.user_id !== owner)) {
		throw new ProbeFailure('Unexpected callback owner');
	}

	const totals = summarize(rows);
	const elapsedMs = Date.now() - startedAt;
	if (elapsedMs > thresholdMs) {
		throw new ProbeFailure(
			`Query bundle exceeded target latency (${thresholdMs}ms): ${elapsedMs}ms`
		);
	}

	return {
		probedAt: new Date().toISOString(),
		environment: 'live',
		probe: 'supabase-memory',
		status: 'PASS',
		thresholdMs,
		elapsedMs,
		...totals
	};
}

if (import.meta.main) {
	try {
		const result = await probeMemory(process.env, fetch);
		await writeFile(fixture, JSON.stringify(result, null, 2) + '\n');
		console.log(`[supabase-memory-probe] PASS in ${result.elapsedMs}ms`);
	} catch (error) {
		console.error(
			'[supabase-memory-probe] FAIL',
			error instanceof ProbeFailure ? error.message : 'Capture failed'
		);
		process.exitCode = 1;
	}
}
