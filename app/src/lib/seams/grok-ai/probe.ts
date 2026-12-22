import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { CORE_CHARACTERS } from '../../core/characters';
import { buildCharacterSharePrompt } from '../../core/prompt-templates';

const FIXTURES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const DEFAULT_MODEL = 'grok-4-1-fast-reasoning';

type ProbeEnv = { XAI_API_KEY?: string; XAI_MODEL?: string };
type SavePair = (sample: object, fault: object) => Promise<void>;
class ProbeFailure extends Error {}

async function loadConfig(): Promise<ProbeEnv> {
	const env: ProbeEnv = { XAI_API_KEY: process.env.XAI_API_KEY, XAI_MODEL: process.env.XAI_MODEL };
	for (const path of ['.env.local', '.env']) {
		if (env.XAI_API_KEY && env.XAI_MODEL) break;
		try {
			const file = parseEnv(await readFile(path, 'utf8'));
			env.XAI_API_KEY ??= file.XAI_API_KEY;
			env.XAI_MODEL ??= file.XAI_MODEL;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
		}
	}
	return env;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function messageChunks(item: unknown): string[] {
	if (!isRecord(item) || !Array.isArray(item.content)) return [];
	if (item.type !== undefined && item.type !== 'message') return [];
	const chunks: string[] = [];
	for (const part of item.content) {
		if (isRecord(part) && part.type === 'output_text' && typeof part.text === 'string') {
			chunks.push(part.text.trim());
		}
	}
	return chunks;
}

function sampleText(body: Record<string, unknown>): string {
	if (body.error != null || body.incomplete_details != null) return '';
	if (body.status !== undefined && body.status !== 'completed') return '';
	if (!Array.isArray(body.output)) return '';
	return body.output.flatMap(messageChunks).join('\n').trim();
}

function usageCounts(usage: unknown) {
	if (!isRecord(usage)) return null;
	const counts: Record<string, number> = {};
	for (const field of ['input_tokens', 'output_tokens', 'total_tokens']) {
		const n = usage[field];
		if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) counts[field] = n;
	}
	return Object.keys(counts).length ? counts : null;
}

function isModelRejection(error: unknown): boolean {
	const message = isRecord(error) ? error.message : error;
	if (isRecord(error) && (error.code === 'model_not_found' || error.code === 'invalid_model'))
		return true;
	return (
		typeof message === 'string' &&
		/^(?:model not found|invalid model)(?:[:.]|$)/i.test(message.trim())
	);
}

async function callResponsesApi(
	request: typeof fetch,
	apiKey: string,
	model: string,
	systemPrompt: string,
	userPrompt: string
): Promise<Record<string, unknown>> {
	const label = model ? 'Sample' : 'Fault';
	const expectedStatus = model ? 200 : 400;
	let response: Response;
	try {
		response = await request('https://api.x.ai/v1/responses', {
			method: 'POST',
			headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model,
				store: false,
				input: [
					{ role: 'system', content: [{ type: 'input_text', text: systemPrompt }] },
					{ role: 'user', content: [{ type: 'input_text', text: userPrompt }] }
				]
			}),
			redirect: 'error',
			signal: AbortSignal.timeout(30_000)
		});
	} catch {
		throw new ProbeFailure(`${label} probe request failed`);
	}

	if (response.status !== expectedStatus) {
		throw new ProbeFailure(
			`${label} probe received HTTP ${response.status}, expected ${expectedStatus}`
		);
	}
	const body: unknown = await response.json().catch(() => null);
	if (!isRecord(body)) throw new ProbeFailure(`${label} probe received invalid JSON`);
	return body;
}

export async function runGrokProbe(env: ProbeEnv, request: typeof fetch, save: SavePair) {
	const apiKey = env.XAI_API_KEY?.trim();
	const model = env.XAI_MODEL ?? DEFAULT_MODEL;
	if (!apiKey) throw new ProbeFailure('XAI_API_KEY is required in environment or .env.local/.env');
	if (!model.trim()) throw new ProbeFailure('XAI_MODEL cannot be blank');
	const marcus = CORE_CHARACTERS.find((character) => character.id === 'marcus');
	if (!marcus) throw new ProbeFailure('Marcus profile not found');

	const topic = 'Staying clean when everything falls apart';
	const prompt = buildCharacterSharePrompt(marcus, {
		topic,
		userName: 'probe-user',
		userMood: 'overwhelmed',
		recentShares: [
			{ speaker: 'User', content: 'I keep wanting to disappear when life piles up.' },
			{ speaker: 'Heather', content: 'Listen, run if you want, pain still rides shotgun.' }
		]
	});

	const sample = await callResponsesApi(
		request,
		apiKey,
		model,
		'Generate one realistic recovery meeting share with no therapy-speak.',
		prompt
	);
	const text = sampleText(sample);
	if (!text || text.includes(apiKey))
		throw new ProbeFailure('Sample probe returned no safe, completed share');

	const fault = await callResponsesApi(
		request,
		apiKey,
		'',
		'invalid request',
		'trigger a validation error'
	);
	if (!isModelRejection(fault.error))
		throw new ProbeFailure('Fault probe did not reject the invalid model');

	// Neither timestamp moves unless both probes passed. Retain only the relevant
	// response fields. Provider metadata and error messages can contain credentials.
	const metadata = { probedAt: new Date().toISOString(), environment: 'live' };
	const usage = usageCounts(sample.usage);
	const raw = { output: [{ type: 'message', content: [{ type: 'output_text', text }] }], usage };
	const error = 'Invalid model';
	await save(
		{ ...metadata, topic, status: 200, text, usage, raw },
		{ ...metadata, status: 400, error, raw: { error } }
	);
}

async function main() {
	await runGrokProbe(await loadConfig(), fetch, async (sample, fault) => {
		await mkdir(FIXTURES_DIR, { recursive: true });
		await writeFile(resolve(FIXTURES_DIR, 'probe.sample.json'), JSON.stringify(sample, null, 2));
		await writeFile(resolve(FIXTURES_DIR, 'probe.fault.json'), JSON.stringify(fault, null, 2));
	});
	console.log('Wrote grok-ai sample and fault fixtures.');
}

if (import.meta.main) {
	main().catch((error) => {
		console.error(
			'grok-ai probe failed:',
			error instanceof ProbeFailure ? error.message : 'Capture failed'
		);
		process.exitCode = 1;
	});
}
