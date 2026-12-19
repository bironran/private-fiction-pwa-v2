import { expect, test, vi } from 'vitest';
import { Diagnostics, formatDiagnosticRequest } from '../src/diagnostics';
import { createCompletion, MissingAIConnection, resolveModel, testAIConnection, wire } from '../src/provider';
import { initialGlobals, type Model } from '../src/domain';
import { normalizeCustomUrl, parallelAnalysisLimit, parseParameters, providerIds, providers } from '../src/providerConfig';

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
  testEnvelope('{"status":"ok"', 'stop'), testEnvelope('{"status":"ok"}', 'length'),
  testEnvelope({ status: 'ok' }), testEnvelope('{"status":"wrong"}'), testEnvelope('{"status":"ok","extra":1}'),
  testEnvelope("{status:'ok'}"), testEnvelope('{"status":"ok"} trailing prose'),
  { ...testEnvelope('{"status":"ok"}'), error: 'response-secret-canary' }, { choices: {} }, {},
].map(payload => [payload]))('connection test rejects malformed or unusable output %j', async (payload) => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload));
  expect(await testAIConnection(initialGlobals().settings.model, 'synthetic-test-key', new AbortController().signal, fetcher))
    .toBe('Connected, but the model did not return the expected JSON.');
  expect(fetcher).toHaveBeenCalledTimes(1);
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
