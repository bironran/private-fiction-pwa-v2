import { expect, test, vi } from 'vitest';
import { Diagnostics } from '../src/diagnostics';
import { createCompletion, resolveModel, testAIConnection, wire } from '../src/provider';
import { defaultProviderModels, initialGlobals, type Model } from '../src/domain';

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

const testEnvelope = (content: unknown, finish_reason = 'stop') => ({
  choices: [{ message: { content, reasoning_content: 'hidden-canary' }, finish_reason }],
});

test.each([
  ['venice', 'https://api.venice.ai/api/v1/chat/completions'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
  ['huggingface', 'https://router.huggingface.co/v1/chat/completions'],
] as const)('%s dispatches one bounded completion with the production route and privacy settings', async (provider, url) => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(testEnvelope('<think>hidden-canary</think> {"status":"ok"} ')));
  const model = { provider, id: defaultProviderModels[provider] };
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
  expect(copy.request.messages[0].content).toEqual({ payload: [{ text: 'a secret [redacted] with prose' }], ordinary: 'true' });
  expect(copy.response).toBe(trace.response);
  expect(chain.copy('a', false)).not.toContain('prose');
});
