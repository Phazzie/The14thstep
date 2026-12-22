import { describe, expect, it, vi } from 'vitest';
import { runGrokProbe } from './probe';

const key = 'fake-credential-omitted-from-fixtures';
const valid = {
	status: 'completed',
	output: [{ type: 'message', content: [{ type: 'output_text', text: ' I stayed. ' }] }],
	usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5, private: key },
	unrelated: key
};
const fault = { error: 'Model not found: ', internal: key };
const config = { XAI_API_KEY: key };

function simulate(...responses: Response[]) {
	const save = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
	const request = vi.fn<typeof fetch>();
	for (const response of responses) request.mockResolvedValueOnce(response);
	return { save, request };
}

describe('xAI live evidence capture', () => {
	it('requests the selected model, then an empty model, and saves only validated fields', async () => {
		const { request, save } = simulate(Response.json(valid), Response.json(fault, { status: 400 }));
		await runGrokProbe({ ...config, XAI_MODEL: 'selected-model' }, request, save);
		expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model)).toEqual([
			'selected-model',
			''
		]);
		expect(save).toHaveBeenCalledTimes(1);
		expect(save).toHaveBeenCalledWith(
			expect.objectContaining({
				probedAt: expect.any(String),
				environment: 'live',
				status: 200,
				text: 'I stayed.',
				usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 }
			}),
			expect.objectContaining({ status: 400, error: expect.stringMatching(/model/i) })
		);
		expect(JSON.stringify(save.mock.calls)).not.toContain(key);
	});

	it('uses the runtime default and handles a structured model rejection', async () => {
		const { request, save } = simulate(
			Response.json(valid),
			Response.json({ error: { code: 'model_not_found', message: key } }, { status: 400 })
		);
		await runGrokProbe(config, request, save);
		expect(JSON.parse(String(request.mock.calls[0][1]?.body)).model).toBe(
			'grok-4-1-fast-reasoning'
		);
		expect(save).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(save.mock.calls)).not.toContain(key);
	});

	it.each([
		['forbidden', Response.json({ error: key }, { status: 403 })],
		['rate limited', Response.json({ error: key }, { status: 429 })],
		['invalid JSON', new Response(key)],
		['empty output', Response.json({ output: [] })],
		['whitespace', Response.json({ output: [{ content: [{ type: 'output_text', text: '  ' }] }] })],
		['malformed', Response.json({ output: 'not an array' })],
		['incomplete', Response.json({ ...valid, status: 'incomplete' })],
		['error with output', Response.json({ ...valid, error: key })],
		[
			'credential echo',
			Response.json({ output: [{ content: [{ type: 'output_text', text: key }] }] })
		]
	] as const)('never refreshes either fixture after a %s sample', async (_, response) => {
		const { request, save } = simulate(response);
		await expect(runGrokProbe(config, request, save)).rejects.toThrow(/^Sample probe/);
		expect(request).toHaveBeenCalledTimes(1);
		expect(save).not.toHaveBeenCalled();
	});

	it.each([
		['unexpected success', Response.json(valid)],
		['blocked key', Response.json(fault, { status: 403 })],
		['upstream outage', Response.json(fault, { status: 503 })],
		['unrelated error', Response.json({ error: key }, { status: 400 })],
		['invalid JSON', new Response(key, { status: 400 })]
	] as const)('discards the successful sample after %s on the fault probe', async (_, response) => {
		const { request, save } = simulate(Response.json(valid), response);
		await expect(runGrokProbe(config, request, save)).rejects.toThrow(/^Fault probe/);
		expect(save).not.toHaveBeenCalled();
	});

	it('does not reveal a transport exception', async () => {
		const { request, save } = simulate();
		request.mockRejectedValueOnce(new Error(key));
		await expect(runGrokProbe(config, request, save)).rejects.toThrow(
			/^Sample probe request failed$/
		);
		expect(save).not.toHaveBeenCalled();
	});

	it.each([{}, { XAI_API_KEY: '  ' }, { ...config, XAI_MODEL: ' ' }])(
		'rejects missing credentials or an empty model before any request',
		async (env) => {
			const { request, save } = simulate();
			await expect(runGrokProbe(env, request, save)).rejects.toThrow(/XAI_/);
			expect(request).not.toHaveBeenCalled();
			expect(save).not.toHaveBeenCalled();
		}
	);
});
