import { expect, test, vi } from 'vitest';
import { Diagnostics, formatDiagnosticRequest } from '../src/diagnostics';
import { backgroundInputBudget, connectionTestBody, createCompletion, fallbackBackgroundInputBudget, MissingAIConnection, resolveModel, testAIConnection, wire } from '../src/provider';
import { initialGlobals, type Model } from '../src/domain';
import { normalizeCustomUrl, parallelAnalysisLimit, parseParameters, providerIds, providers, recommendedModel, recommendedModels } from '../src/providerConfig';

test.each([
  ['venice', 'https://api.venice.ai/api/v1/chat/completions'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
  ['huggingface', 'https://router.huggingface.co/v1/chat/completions'],
] as const)('adapter %s preserves selected ID and ignores hidden reasoning', async (provider, url) => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ choices: [{ message: {
    content: '<think>invisible test</think>Usable visible content.', reasoning_content: 'also invisible',
  }, finish_reason: 'stop' }] })));
  const model = { provider, id: 'test-model-id' };
  const messages = [{ role: 'user' as const, content: 'Test payload' }];
  let visible = '';
  expect(await createCompletion(fetcher)({
    model, messages, task: 'narrative', key: 'test-key', signal: new AbortController().signal, onText: text => { visible = text; },
  })).toBe('Usable visible content.');
  expect(visible).toBe('Usable visible content.');
  expect(fetcher.mock.calls[0][0]).toBe(url);
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual(wire(model, 'narrative', messages));
});

test('model resolver takes internal identity, diagnostic export omits content and exact secrets', () => {
  const settings = initialGlobals().settings;
  const other: Model = { provider: 'huggingface', id: 'test-structured' };
  expect(resolveModel(settings, 'summary', { coauthor: other })).toEqual(other);
  expect(resolveModel(settings, 'narrative', { coauthor: other })).toEqual(settings.model);
  const chain = new Diagnostics();
  const trace = { id: '1', chain: 'a', task: 'narrative' as const, model: settings.model, started: 0, outcome: 'requested',
    omitted: [], request: 'Sensitive fictional text with test-key', response: '' };
  chain.start(trace, ['test-key']);
  trace.response = chain.clean('Echo of test-key in a reply', ['test-key']);
  expect(chain.copy('a', false)).not.toMatch(/Sensitive|Echo|test-key/);
  expect(chain.copy('a', true)).toContain('Sensitive fictional text');
  expect(chain.copy('a', true)).not.toContain('test-key');
  chain.clear();
  expect(chain.copy('a', true)).toBe('[]');
});

test.each([
  ['openrouter', { usage: { cost: 0 } }, { costUsd: 0 }],
  ['nanogpt', { usage: { cost: 0.0012, currency: 'USD' } }, { costUsd: 0.0012 }],
  ['nanogpt', { usage: { cost: 0.0012, currency: 'XNO', prompt_tokens: 30 } }, { input: 30, cost: { amount: 0.0012, currency: 'XNO' } }],
  ['venice', { cost: { usd: -1 }, usage: { prompt_tokens: 30 } }, { input: 30 }],
] as const)('reports billed amounts in their reported currency for %s', async (provider, metadata, expected) => {
  const onUsage = vi.fn();
  const completion = createCompletion(async () => Response.json({ ...metadata, choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }));
  await completion({ model: { provider, id: 'synthetic-model' }, task: 'background-analysis', messages: [], key: 'test-key',
    signal: new AbortController().signal, onUsage });
  expect(onUsage.mock.calls).toEqual([[expected]]);
});

test('a final Venice stream event can report a cost separately from token counts', async () => {
  const onUsage = vi.fn();
  const fetcher = vi.fn<typeof fetch>(async () => new Response([
    'data: {"choices":[{"finish_reason":"stop","delta":{"content":"Story."}}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":18,"completion_tokens":2}}',
    'data: {"choices":[],"cost":{"usd":0.00042,"diem":0}}',
    'data: [DONE]',
  ].join('\n\n'), { headers: { 'Content-Type': 'text/event-stream' } }));
  expect(await createCompletion(fetcher)({ model: { provider: 'venice', id: 'synthetic-model' }, task: 'narrative', messages: [], key: 'test-key',
    signal: new AbortController().signal, onUsage })).toBe('Story.');
  expect(onUsage.mock.calls).toEqual([[{ input: 18, output: 2 }], [{ costUsd: 0.00042 }]]);
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string).stream_options).toEqual({ include_usage: true });
});

test('the parallel analysis limit survives settings resolution and stays out of the provider body', () => {
  const settings = initialGlobals().settings;
  const messages = [{ role: 'user' as const, content: 'Synthetic prompt' }];
  const configured = resolveModel({ ...settings, model: { ...settings.model, parallelAnalysis: 2 } }, 'background-analysis');
  expect(parallelAnalysisLimit(configured)).toBe(2);
  expect(parallelAnalysisLimit(settings.model)).toBe(4);
  expect(wire(configured, 'background-analysis', messages)).toEqual(wire(settings.model, 'background-analysis', messages));
});

const testEnvelope = (content: unknown, finish_reason = 'stop') => ({
  choices: [{ message: { content, reasoning_content: 'hidden-canary' }, finish_reason }],
});

test.each([
  ['venice', 'https://api.venice.ai/api/v1/chat/completions'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
  ['huggingface', 'https://router.huggingface.co/v1/chat/completions'],
] as const)('%s dispatches one bounded completion with the production route and privacy settings', async (provider, url) => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(testEnvelope('<think>hidden-canary</think> {"status":"ok"} ')));
  const model = { provider, id: providers[provider].model };
  const signal = new AbortController().signal;
  const messages = [{ role: 'user' as const, content: 'This is a connection test.\nReturn only this JSON object:\n{"status":"ok"}' }];
  expect(await testAIConnection(model, 'synthetic-test-key', signal, fetcher)).toBe('Connection and JSON response verified.');
  expect(fetcher.mock.calls).toEqual([[url, expect.objectContaining({
    method: 'POST', headers: { Authorization: 'Bearer synthetic-test-key', 'Content-Type': 'application/json' },
    cache: 'no-store', redirect: 'error', body: JSON.stringify({ ...wire(model, 'discuss', messages), max_tokens: 128 }),
  })]]);
});

test.each([
  [401, 'rejected this key or denied access'], [403, 'rejected this key or denied access'],
  [404, 'Check the model ID'], [400, 'HTTP 400'], [429, 'HTTP 429'], [503, 'HTTP 503'],
] as const)('connection test reports HTTP %s without exposing response details', async (status, expected) => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response('response-secret-canary', { status }));
  const message = await testAIConnection(initialGlobals().settings.model, 'synthetic-test-key', new AbortController().signal, fetcher);
  expect(message).toContain(expected);
  expect(message).not.toContain('response-secret-canary');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test.each([
  testEnvelope('{"status":"ok"', 'stop'),
  testEnvelope({ status: 'ok' }), testEnvelope('{"status":"wrong"}'), testEnvelope('{"status":"ok","extra":1}'),
  testEnvelope("{status:'ok'}"), testEnvelope('{"status":"ok"} trailing prose'),
  { ...testEnvelope('{"status":"ok"}'), error: 'response-secret-canary' }, { choices: {} }, {},
].map(payload => [payload]))('connection test rejects malformed or unusable output %j', async (payload) => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload));
  expect(await testAIConnection(initialGlobals().settings.model, 'synthetic-test-key', new AbortController().signal, fetcher))
    .toBe('Connected, but the model did not return the expected JSON.');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test.each([
  testEnvelope('{"status":"ok"}', 'length'),
  testEnvelope(null, 'length'),
  testEnvelope('<think>{"status":"ok"}</think>'),
])('a truncated or reasoning-only Test reports a connected but incomplete reply', async payload => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload));
  const response = vi.fn();
  const model = { provider: 'hypercove', id: 'kimi-k3.2-flash' } as const;
  expect(await testAIConnection(model, 'synthetic-test-key', new AbortController().signal, fetcher, undefined,
    { begin() {}, usage() {}, response, result() {} })).toBe('Connected, but the model did not finish a visible JSON reply within the test allowance.');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][1]?.body).toBe(JSON.stringify(connectionTestBody(model)));
  expect(JSON.stringify(response.mock.calls)).not.toContain('hidden-canary');
});

test('connection test sanitizes network and timeout errors and honors cancellation', async () => {
  const model = initialGlobals().settings.model;
  const controller = new AbortController();
  const failed = vi.fn<typeof fetch>(async () => { throw new TypeError('response-secret-canary'); });
  const timedOut = vi.fn<typeof fetch>(async () => { throw new DOMException('synthetic timeout', 'TimeoutError'); });
  for (const fetcher of [failed, timedOut]) {
    expect(await testAIConnection(model, 'synthetic-test-key', controller.signal, fetcher))
      .toBe('Could not reach the provider to complete the test. Try again.');
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
  const late = vi.fn<typeof fetch>(async () => {
    controller.abort();
    return Response.json(testEnvelope('{"status":"ok"}'));
  });
  expect(await testAIConnection(model, 'synthetic-test-key', controller.signal, late)).toBe('Test cancelled.');
  expect(late).toHaveBeenCalledTimes(1);
});

test('diagnostics display nested JSON request values and keep raw visible replies', () => {
  const chain = new Diagnostics();
  const trace = { id: '1', chain: 'a', task: 'discuss' as const, model: initialGlobals().settings.model, started: 0, outcome: 'requested',
    omitted: [], request: { messages: [{ role: 'user', content: JSON.stringify({
      payload: JSON.stringify(JSON.stringify([{ text: 'a secret \\"token\\" with prose' }])), ordinary: 'true',
    }) }] }, response: "a raw reply's exact spelling" };
  chain.start(trace, ['\\"token\\"']);
  const [copy] = JSON.parse(chain.copy('a', true));
  expect(JSON.parse(formatDiagnosticRequest(copy.request)).messages[0].content).toEqual({ payload: [{ text: 'a secret [redacted] with prose' }], ordinary: 'true' });
  expect(copy.response).toBe(trace.response);
  expect(chain.copy('a', false)).not.toContain('prose');
});

test('the original adapters keep their exact default controls and named reasoning overrides preserve protected defaults', () => {
  const messages = [{ role: 'user' as const, content: 'Synthetic' }];
  const base = { messages, stream: false, max_tokens: 8192 };
  const defaults = {
    store: false, reasoning: { enabled: false },
    venice_parameters: {
      enable_web_search: 'off', enable_web_scraping: false, enable_web_citations: false, include_search_results_in_stream: false,
      include_venice_system_prompt: false, disable_thinking: true, strip_thinking_response: false,
    },
  };
  expect(wire({ provider: 'venice', id: 'v', parameters: {} }, 'discuss', messages)).toEqual({ ...base, model: 'v', ...defaults });
  expect(wire({ provider: 'openrouter', id: 'o' }, 'discuss', messages)).toEqual({
    ...base, model: 'o', reasoning: { enabled: false, exclude: true }, provider: { allow_fallbacks: false },
  });
  expect(wire({ provider: 'huggingface', id: 'h' }, 'discuss', messages)).toEqual({ ...base, model: 'h' });
  expect(wire({ provider: 'venice', id: 'v', parameters: { temperature: 0.85, reasoning: { enabled: true } } }, 'discuss', messages)).toEqual({
    ...base, model: 'v', ...defaults, temperature: 0.85, reasoning: { enabled: true },
    venice_parameters: { ...defaults.venice_parameters, disable_thinking: false },
  });
  expect(wire({ provider: 'openrouter', id: 'o', parameters: { reasoning: { effort: 'low' } } }, 'discuss', messages)).toEqual({
    ...base, model: 'o', reasoning: { effort: 'low', exclude: true }, provider: { allow_fallbacks: false },
  });
  for (const provider of providerIds) {
    expect(wire({ provider, id: 'sampling-model', parameters: { top_p: 0.9 } }, 'memory', messages)).toMatchObject({ top_p: 0.9, max_tokens: 3072 });
  }
});

test('advanced JSON accepts only typed generation controls and a compatible reasoning dialect', () => {
  expect(parseParameters(' ', 'venice')).toEqual({});
  expect(parseParameters('{"reasoning_effort":"low"}', 'nanogpt')).toEqual({ reasoning_effort: 'low' });
  expect(parseParameters('{"reasoning":{"effort":"low"}}', 'nanogpt')).toEqual({ reasoning: { effort: 'low' } });
  expect(parseParameters('{"thinking":{"type":"disabled"}}', 'custom')).toEqual({ thinking: { type: 'disabled' } });
  for (const text of ['[]', 'null', '{', '{"temperature":-1}', '{"temperature":1e999}', '{"top_p":2}', '{"seed":2.5}',
    '{"model":"wrong"}', '{"messages":[]}', '{"n":2}', '{"max_completion_tokens":500}', '{"extra_body":{}}', '{"provider":{}}',
    '{"venice_parameters":{"enable_web_search":"on"}}', '{"__proto__":{}}', '{"reasoning":{"constructor":{}}}',
    '{"reasoning":{"enabled":false,"effort":"high"}}', '{"reasoning":{"effort":"low"},"reasoning_effort":"low"}',
    '{"thinking":{"type":"enabled"},"reasoning":{"enabled":true}}', ' '.repeat(4097)]) {
    expect(() => parseParameters(text, 'custom'), text.slice(0, 80)).toThrow();
  }
  expect(() => parseParameters('{"reasoning_effort":"low"}', 'openrouter')).toThrow('For OpenRouter');
  expect(() => parseParameters('{"reasoning":{"enabled":true}}', 'nanogpt')).toThrow('For NanoGPT');
});

test('Custom canonicalizes the exact endpoint and rejects ambiguous URLs', () => {
  expect(normalizeCustomUrl('  HTTPS://Endpoint.invalid:443/Case/chat/completions/  ')).toEqual({
    baseUrl: 'https://endpoint.invalid/Case', endpoint: 'https://endpoint.invalid/Case/chat/completions',
  });
  expect(normalizeCustomUrl('https://Endpoint.invalid:9443/tenant/')).toEqual({
    baseUrl: 'https://endpoint.invalid:9443/tenant', endpoint: 'https://endpoint.invalid:9443/tenant/chat/completions',
  });
  for (const input of ['http://localhost:9000', 'https:///endpoint.invalid', 'https://user@endpoint.invalid',
    'https://@endpoint.invalid', 'https://endpoint.invalid/#', 'https://endpoint.invalid/?', 'https://endpoint.invalid/../api',
    'https://endpoint.invalid/a%2fb', 'https://endpoint.invalid/%252e%252e', 'https://endpoint.invalid/%2e/p',
    'https://endpoint.invalid//p', 'https://127.1/p', 'https://endpoint.invalid/char\tliteral',
    'https://endpoint.invalid/chat/completions/chat/completions', 'https://endpoint.invalid/%63hat/completions/chat/completions']) {
    expect(() => normalizeCustomUrl(input), input).toThrow();
  }
});

test('Custom on the common transport checks the exact captured credential and destination before sending', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(testEnvelope('{"status":"ok"}')));
  const model: Model = { provider: 'custom', id: 'fixture-model', parameters: { thinking: { type: 'disabled' } } };
  const signal = new AbortController().signal;
  const endpoint = 'https://host.invalid:8443/tenant/chat/completions';
  const key = 'fixture-custom-key';
  const request = { model, key, signal, task: 'memory' as const, messages: [{ role: 'user' as const, content: 'Synthetic memory' }] };
  await expect(createCompletion(fetcher)(request)).rejects.toThrow('Authorize');
  const deny = { endpoint, check: () => { throw new MissingAIConnection('Authorize first.'); } };
  expect(await testAIConnection(model, key, signal, fetcher, deny)).toBe('Authorize first.');
  expect(fetcher).not.toHaveBeenCalled();
  const custom = { endpoint, check: vi.fn() };
  expect(await testAIConnection(model, key, signal, fetcher, custom)).toBe('Connection and JSON response verified.');
  await createCompletion(fetcher)({ ...request, custom });
  expect(custom.check.mock.calls).toEqual([[endpoint, key], [endpoint, key]]);
  for (const [url, options] of fetcher.mock.calls) {
    expect(url).toBe(endpoint);
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    expect(JSON.parse(options!.body as string)).toMatchObject({ thinking: { type: 'disabled' }, stream: false });
  }
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string).max_tokens).toBe(128);
  expect(JSON.parse(fetcher.mock.calls[1][1]!.body as string).max_tokens).toBe(3072);
});

test('diagnostics redact JSON-escaped fragments of credentials even in a malformed reply', () => {
  const diagnostics = new Diagnostics();
  const escaped = String.raw`old-cu\u0073tom-ke\u0079`;
  expect(diagnostics.clean(`{"reply":"${escaped}"`, ['old-custom-key'])).toBe('{"reply":"[redacted]"');
});

test.each(recommendedModels.hypercove)('$label uses the native endpoint and accounting for Test, structured and streaming requests', async ({ id, reasoningEfforts }) => {
  const model: Model = { provider: 'hypercove', id };
  const onUsage = vi.fn();
  const response = vi.fn();
  const onText = vi.fn();
  const signal = new AbortController().signal;
  const key = 'synthetic-hypercove-key';
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 402 }));
  const json = (content: string, cost: unknown) => Response.json({
    ...testEnvelope(content), usage: { prompt_tokens: 12, completion_tokens: 4,
      prompt_tokens_details: { cached_tokens: 3 }, cost },
  });
  fetcher.mockResolvedValueOnce(json('{"status":"ok"}', { total_cost: 0 }));
  fetcher.mockResolvedValueOnce(json('{"reply":"Consider the buttons."}', { total_cost: '0.02' }));
  const chunk = (value: unknown) => 'data: ' + JSON.stringify(value) + '\r\n\r\n';
  const stream = [
    chunk({ choices: [{ delta: { role: 'assistant', reasoning_content: 'hidden first' } }] }),
    chunk({ choices: [{ delta: { content: '<think>hidden second</think>She waited.' }, finish_reason: 'stop' }] }),
    chunk({ choices: [], usage: { prompt_tokens: 24, completion_tokens: 6, prompt_tokens_details: { cached_tokens: 6 } } }),
    chunk({ choices: [], usage: { cost: { total_cost: 0.001 } } }),
    'data: [DONE]\n\n',
  ].join('');
  fetcher.mockResolvedValueOnce(new Response(new ReadableStream({
    start(controller) {
      for (const piece of [stream.slice(0, 9), stream.slice(9, 112), stream.slice(112)]) controller.enqueue(new TextEncoder().encode(piece));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } }));
  expect(await testAIConnection(model, key, signal, fetcher, undefined,
    { begin() {}, usage: onUsage, response, result() {} })).toMatch(/verified/);
  const complete = createCompletion(fetcher);
  const messages = [{ role: 'user' as const, content: 'Two spare buttons.' }];
  const options = { model, key, signal, messages, onUsage, onText };
  await expect(complete({ ...options, task: 'discuss' })).resolves.toBe('{"reply":"Consider the buttons."}');
  await expect(complete({ ...options, task: 'narrative' })).resolves.toBe('She waited.');
  await expect(complete({ ...options, task: 'discuss' })).rejects.toThrow(/402.*credits/);
  expect(response.mock.calls).toEqual([['{"status":"ok"}']]);
  expect(onText.mock.calls).toEqual([['{"reply":"Consider the buttons."}'], ['She waited.']]);
  expect(onUsage.mock.calls).toEqual([
    [{ input: 12, output: 4, cachedInput: 3, costUsd: 0 }],
    [{ input: 12, output: 4, cachedInput: 3 }],
    [{ input: 24, output: 6, cachedInput: 6 }],
    [{ costUsd: 0.001 }],
  ]);
  for (const [index, [url, init]] of fetcher.mock.calls.entries()) {
    expect(url).toBe('https://api.deepshi.ai/v1/chat/completions');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' });
    const body = JSON.parse(init!.body as string);
    expect(body).toEqual({ model: id, messages: index ? messages : [{ role: 'user', content: 'This is a connection test.\nReturn only this JSON object:\n{"status":"ok"}' }],
      stream: index === 2, max_tokens: index ? 8192 : 128, include_deepshi_system_prompt: false, reasoning_effort: reasoningEfforts ? 'low' : 'none' });
  }
  expect(backgroundInputBudget(model, 'narrative')).toBe(900_000 - 8192);
  expect(backgroundInputBudget({ ...model, id: id + '-unknown' }, 'narrative')).toBe(fallbackBackgroundInputBudget);
  expect(backgroundInputBudget({ ...model, provider: 'custom' }, 'narrative')).toBe(fallbackBackgroundInputBudget);
});

test.each([
  ['venice', 'kimi-k3-2-flash'],
  ['venice', 'mistral-5-flash'],
  ['openrouter', 'moonshotai/kimi-k3.2-flash'],
  ['openrouter', 'mistralai/mistral-5-flash'],
  ['huggingface', 'mistralai/NemoChonk-Flash-422B-A24B-Preview'],
  ['nanogpt', 'moonshotai/kimi-k3.2-flash'],
  ['nanogpt', 'mistralai/mistral-5-flash'],
  ['hypercove', 'mistral-5-flash'],
  ['hypercove', 'kimi-k3.2-flash'],
] as const)('%s %s uses one reasoning dialect consistently and leaves settings alone', (provider, id) => {
  const model: Model = { provider, id, parameters: { frequency_penalty: 0.25 } };
  const reasoningBody = (effort: 'low' | 'high') => provider === 'openrouter'
    ? { reasoning: { effort, exclude: true } } : { reasoning_effort: effort };
  const fields = ['reasoning_effort', 'reasoning', 'thinking'];
  const expectReasoning = (body: ReturnType<typeof wire>, effort: 'low' | 'high') => {
    expect(Object.fromEntries(Object.entries(body).filter(([name]) => fields.includes(name)))).toEqual(reasoningBody(effort));
    if (provider === 'venice') expect(body).toMatchObject({ store: false, venice_parameters: {
      enable_web_search: 'off', include_venice_system_prompt: false, disable_thinking: false,
    } });
    if (provider === 'openrouter') expect(body).toMatchObject({ provider: { allow_fallbacks: false } });
    if (provider === 'hypercove') expect(body).toMatchObject({ include_deepshi_system_prompt: false });
  };
  expectReasoning(connectionTestBody(model), 'low');
  expect(connectionTestBody(model)).toMatchObject({ model: id, frequency_penalty: 0.25, max_tokens: 128, stream: false });
  for (const [task, max_tokens] of [['narrative', 8192], ['post', 8192], ['background-analysis', 8192], ['memory', 3072],
    ['foundation', 3072], ['summary', 3072], ['situation-marker', 1024]] as const) {
    expectReasoning(wire(model, task, []), 'low');
    expect(wire(model, task, [])).toMatchObject({ max_tokens, stream: task === 'narrative' });
    expect(backgroundInputBudget(model, task)).toBe(provider === 'huggingface' ? 24_000 : 900_000 - max_tokens);
  }
  expect(model.parameters).toEqual({ frequency_penalty: 0.25 });
  const override = provider === 'openrouter' || provider === 'venice' || provider === 'nanogpt'
    ? { reasoning: { effort: 'high' as const } } : { reasoning_effort: 'high' as const };
  expectReasoning(connectionTestBody({ ...model, parameters: { ...model.parameters, ...override } }), 'high');
  const off = provider === 'openrouter' ? { reasoning: { enabled: false } } : { reasoning_effort: 'none' as const };
  expect(() => connectionTestBody({ ...model, parameters: off })).toThrow(/always reasons.*Use/);
  const nearMiss = { provider, id: id + '-other' };
  expect(backgroundInputBudget(nearMiss, 'memory')).toBe(24_000);
  expect(recommendedModel(provider, id.toUpperCase())).toBeUndefined();
  expect(recommendedModel('custom', id)).toBeUndefined();
  expect(wire(nearMiss, 'narrative', [])).not.toMatchObject(reasoningBody('low'));
});

test('the original suggestions retain their defaults, and exact model limits do not leak across providers', () => {
  for (const provider of ['venice', 'openrouter', 'huggingface', 'nanogpt', 'hypercove'] as const) {
    expect(recommendedModels[provider][0].id).toBe(providers[provider].model);
    expect(recommendedModels[provider][0].reasoningEfforts).toBeUndefined();
  }
  expect(backgroundInputBudget({ provider: 'venice', id: providers.venice.model }, 'narrative')).toBe(230_400 - 8192);
  expect(backgroundInputBudget({ provider: 'openrouter', id: providers.openrouter.model }, 'summary')).toBe(235_929 - 3072);
  expect(backgroundInputBudget({ provider: 'nanogpt', id: providers.nanogpt.model }, 'narrative')).toBe(900_000 - 8192);
  expect(connectionTestBody({ provider: 'nanogpt', id: providers.nanogpt.model })).not.toHaveProperty('reasoning_effort');
  for (const id of ['mistral-5-flash', 'moonshotai/kimi-k3.2-flash', 'hypercove-pro-3.5', 'constructor']) {
    expect(recommendedModel('huggingface', id)).toBeUndefined();
    expect(backgroundInputBudget({ provider: 'huggingface', id }, 'narrative')).toBe(24_000);
    expect(wire({ provider: 'huggingface', id }, 'narrative', [])).not.toHaveProperty('reasoning_effort');
  }
  expect(() => parseParameters('{"reasoning_effort":"medium"}', 'venice', 'mistral-5-flash')).toThrow(/low, high, max/);
  expect(() => parseParameters('{"thinking":{"type":"disabled"}}', 'huggingface',
    'mistralai/NemoChonk-Flash-422B-A24B-Preview')).toThrow(/always reasons/);
});

test('Hypercove accepts supported sampling and effort only and protects provider controls', () => {
  const provider = 'hypercove';
  const id = providers.hypercove.model;
  for (const reasoning_effort of ['none', 'low', 'medium', 'high']) {
    const supported = { reasoning_effort, temperature: 2, frequency_penalty: -2, presence_penalty: 2, seed: 0 };
    expect(wire({ provider, id, parameters: parseParameters(JSON.stringify(supported), provider) }, 'memory', []))
      .toMatchObject(supported);
  }
  for (const options of [
    { temperature: 2.1 }, { temperature: -1 }, { top_p: 1.1 }, { temperature: 0, top_p: 1 },
    { frequency_penalty: -2.1 }, { presence_penalty: 3 }, { seed: 2.5 }, { top_k: 2 }, { min_p: 0.1 },
    { repetition_penalty: 1 }, { reasoning_effort: 'max' }, { reasoning: { enabled: false } },
    { thinking: { type: 'disabled' } }, { include_deepshi_system_prompt: true }, { messages: [] },
    { stream: true }, { max_tokens: 50 }, { provider: {} },
  ]) expect(() => parseParameters(JSON.stringify(options), provider)).toThrow();
  expect(() => wire({ provider, id: id + ':include_deepshi_system_prompt=true' }, 'post', [])).toThrow(/valid model ID/);
});

test.each(['length', 'disconnected', 'cancelled'] as const)('Hypercove keeps visible partial text when a stream is %s', async reason => {
  const controller = new AbortController();
  const onText = vi.fn(() => { if (reason === 'cancelled') controller.abort(); });
  const model = { provider: 'hypercove', id: providers.hypercove.model } as const;
  const partial = { choices: [{ delta: { content: 'She waited', reasoning_content: 'hidden' },
    ...(reason === 'length' && { finish_reason: 'length' }) }] };
  const body = 'data: ' + JSON.stringify(partial) + '\n\n' + (reason === 'length' ? 'data: [DONE]\n\n' : '');
  const complete = createCompletion(async () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  await expect(complete({ model, task: 'narrative', key: 'synthetic-key', messages: [], signal: controller.signal, onText })).rejects.toThrow();
  expect(onText.mock.calls).toEqual([['She waited']]);
});

test.each([
  ['venice', 'kimi-k2-6', 256_000],
  ['venice', 'deepseek-v4-1-flash-1017-uncensored', 1_000_000],
  ['venice', 'deepseek-v4-1-flash-1214-unrestricted', 1_000_000],
  ['venice', 'glm-5-3-flash-uncensored', 1_000_000],
  ['nanogpt', 'Gemma-4-31B-SDFT-Heretic-RP', 262_144],
  ['nanogpt', 'Gemma-4-31B-Cognitive-Unshackled', 262_144],
] as const)('uses the published window only for the exact %s model %s', (provider, id, window) => {
  const model = { provider, id };
  const budget = Math.floor(window * 0.9);
  expect(backgroundInputBudget(model, 'post')).toBe(budget - 8192);
  expect(backgroundInputBudget(model, 'memory')).toBe(budget - 3072);
  expect(backgroundInputBudget({ provider, id: id.toUpperCase() }, 'post')).toBe(24_000);
  expect(backgroundInputBudget({ provider, id: ' ' + id }, 'post')).toBe(24_000);
  expect(backgroundInputBudget({ provider: 'custom', id }, 'post')).toBe(24_000);
  expect(backgroundInputBudget({ provider: provider === 'venice' ? 'nanogpt' : 'venice', id }, 'post')).toBe(24_000);
  expect(recommendedModel(provider, id)).toBeUndefined();
});
