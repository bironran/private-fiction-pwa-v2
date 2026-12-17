import type { Model, Settings, Task } from './domain';
import { normalizeCustomUrl, providers, validApiKey, validatedModel } from './providerConfig';
import type { Prompt } from './prompts';

type Responsibility = 'narrative' | 'coauthor' | 'memory';
export function resolveModel(settings: Settings, task: Task, internal: Partial<Record<Responsibility, Model>> = {}): Model {
  const responsibility = task === 'memory' || task === 'foundation' ? 'memory' : task === 'narrative' ? 'narrative' : 'coauthor';
  return validatedModel(internal[responsibility] ?? settings.model);
}

export function completionAllowance(task: Task) {
  return task === 'summary' || task === 'memory' || task === 'foundation' ? 3072 : 8192;
}

export const fallbackBackgroundInputBudget = 24_000;

export function backgroundInputBudget(model: Model, task: Task) {
  // Published service windows for these exact IDs. Arbitrary models and routed Hugging Face deployments use the app fallback.
  const window = model.id === providers[model.provider].model
    ? (model.provider === 'venice' ? 256_000 : model.provider === 'openrouter' ? 262_144 : undefined) : undefined;
  return window ? Math.floor(window * 0.9) - completionAllowance(task) : fallbackBackgroundInputBudget;
}

export function wire(model: Model, task: Task, messages: Prompt) {
  return completionBody(model, messages, task === 'narrative', completionAllowance(task));
}

function completionBody(model: Model, messages: Prompt, stream: boolean, maxTokens: number) {
  const selected = validatedModel(model);
  const { reasoning, ...parameters } = selected.parameters ?? {};
  const effort = reasoning?.effort ?? parameters.reasoning_effort;
  const enabled = reasoning?.enabled ?? (effort !== undefined && effort !== 'none');
  return {
    model: selected.id, messages, stream, max_tokens: maxTokens,
    ...parameters,
    ...(model.provider === 'venice' ? {
      store: false, reasoning: reasoning?.effort ? { effort, ...(reasoning.enabled !== undefined && { enabled }) } : { enabled },
      ...(stream && { stream_options: { include_usage: true } }),
      venice_parameters: {
        enable_web_search: 'off', enable_web_scraping: false, enable_web_citations: false,
        include_search_results_in_stream: false, include_venice_system_prompt: false,
        disable_thinking: !enabled, strip_thinking_response: false,
      },
    } : model.provider === 'openrouter' ? {
      reasoning: { ...(reasoning?.effort ? { effort: reasoning.effort } : { enabled }), exclude: true },
      provider: { allow_fallbacks: false },
    } : reasoning ? { reasoning } : {}),
  };
}

export type Usage = { input?: number; output?: number; costUsd?: number };
export type CustomDispatch = { endpoint: string; check: (endpoint: string, key: string) => void };
type Options = { custom?: CustomDispatch; model: Model; task: Task; key: string; messages: Prompt; signal: AbortSignal;
  onText?: (text: string) => void; onUsage?: (usage: Usage) => void; onDispatch?: () => void };

export type Completion = (options: Options) => Promise<string>;
const trackedCompletions = new WeakSet<Completion>();
export const tracksProviderDispatch = (complete: Completion) => trackedCompletions.has(complete);
export class IncompleteStructuredResponse extends Error {}
export class MissingAIConnection extends Error {
  constructor(message = 'Add an API key in Settings to use Coauthor') { super(message); }
}
type WireResponse = {
  error?: unknown; cost?: { usd?: unknown }; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; cost?: unknown; currency?: unknown };
  choices?: { finish_reason?: string | null; message?: { content?: unknown }; delta?: { content?: unknown } }[];
};
export const visibleText = (text: string) => text.replace(/<(?:think|thinking|reasoning)\b[^>]*>[\s\S]*?(?:<\/(?:think|thinking|reasoning)>|$)/gi, '')
  .replace(/<(?:th(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?|rea(?:s(?:o(?:n(?:i(?:n(?:g)?)?)?)?)?)?)?$/i, '');

const customNetworkFailure = 'Could not reach the Custom provider. Check the endpoint URL, browser Network/Console and the provider’s CORS policy.';
export const customAuthorizationRequired = 'Authorize the Custom endpoint in AI connection settings before using it.';

async function requestCompletion(fetcher: typeof fetch, model: Model, key: string, body: ReturnType<typeof wire>, signal: AbortSignal, custom?: CustomDispatch, onDispatch?: () => void) {
  signal.throwIfAborted();
  if (!validApiKey(key)) throw new MissingAIConnection('Enter a valid API key in Settings.');
  let endpoint = providers[model.provider].baseUrl + '/chat/completions';
  if (model.provider === 'custom') {
    if (!custom) throw new MissingAIConnection(customAuthorizationRequired);
    endpoint = normalizeCustomUrl(custom.endpoint).endpoint;
    custom.check(endpoint, key);
  }
  try {
    onDispatch?.();
    return await fetcher(endpoint, {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal, redirect: 'error', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    });
  } catch (error) {
    if (model.provider === 'custom' && !signal.aborted) throw new Error(customNetworkFailure);
    throw error;
  }
}

function providerHttpStatus(status: number, model: Model) {
  if (status === 401 || status === 403) return `Provider returned HTTP ${status}. The provider rejected this key or denied access. Check the key and permissions.`;
  if (status === 404) return model.provider === 'custom'
    ? 'Provider returned HTTP 404. Check the endpoint URL, model ID and availability.'
    : 'Provider returned HTTP 404. Check the model ID and its availability.';
  if (status === 413) return 'Provider returned HTTP 413. The provider could not accept a request this large. Shorten the current request or use a model with a larger context.';
  if (status === 429) return 'Provider returned HTTP 429. Wait and try again, or check your provider allowance.';
  return `Provider returned HTTP ${status}. Check provider settings.`;
}

function completionChoice(payload: WireResponse) {
  if (payload.error) throw new Error('Provider returned a completion error');
  const choice = payload.choices?.[0];
  if (choice?.finish_reason && !['stop', 'length'].includes(choice.finish_reason)) throw new Error('Provider did not return a usable completion');
  return choice;
}

const connectionTestPrompt: Prompt = [{ role: 'user', content: 'This is a connection test.\nReturn only this JSON object:\n{"status":"ok"}' }];
const invalidTestResponse = 'Connected, but the model did not return the expected JSON.';
const unreachableProvider = 'Could not reach the provider to complete the test. Try again.';

export async function testAIConnection(model: Model, key: string, signal: AbortSignal, fetcher: typeof fetch = fetch, custom?: CustomDispatch): Promise<string> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  try {
    requestSignal.throwIfAborted();
    const response = await requestCompletion(fetcher, model, key, completionBody(model, connectionTestPrompt, false, 128), requestSignal, custom);
    requestSignal.throwIfAborted();
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return providerHttpStatus(response.status, model);
    }
    try {
      const payload: WireResponse = await response.json();
      requestSignal.throwIfAborted();
      if (!payload || !Array.isArray(payload.choices)) return invalidTestResponse;
      const choice = completionChoice(payload);
      const content = choice?.message?.content;
      if (typeof content !== 'string' || (choice?.finish_reason != null && choice.finish_reason !== 'stop')) return invalidTestResponse;
      const parsed: unknown = JSON.parse(visibleText(content).trim());
      return parsed && typeof parsed === 'object' && Object.keys(parsed).length === 1 && 'status' in parsed && parsed.status === 'ok'
        ? 'Connection and JSON response verified.' : invalidTestResponse;
    } catch (error) {
      if (requestSignal.aborted || error instanceof TypeError) throw error;
      return invalidTestResponse;
    }
  } catch (error) {
    if (signal.aborted) return 'Test cancelled.';
    if (error instanceof MissingAIConnection) return error.message;
    return model.provider === 'custom' ? customNetworkFailure : unreachableProvider;
  }
}

function reportedUsage(response: WireResponse, model: Model, capture?: (usage: Usage) => void) {
  if (!capture) return;
  const { usage } = response;
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const input = count(usage?.prompt_tokens), output = count(usage?.completion_tokens);
  const usd = response.cost?.usd ?? ((typeof usage?.currency === 'string' && usage.currency.toUpperCase() === 'USD') ||
    (model.provider === 'openrouter' && usage?.currency == null) ? usage?.cost : undefined);
  const costUsd = typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? usd : undefined;
  if (input !== undefined || output !== undefined || costUsd !== undefined) capture({
    ...(input !== undefined && { input }), ...(output !== undefined && { output }), ...(costUsd !== undefined && { costUsd }),
  });
}

export function createCompletion(fetcher: typeof fetch = fetch): Completion {
  const complete: Completion = async ({ model, task, key, messages, signal, onText, onUsage, custom, onDispatch }) => {
    if (!key.trim()) throw new MissingAIConnection();
    const response = await requestCompletion(fetcher, model, key, wire(model, task, messages),
      AbortSignal.any([signal, AbortSignal.timeout(150_000)]), custom, onDispatch);
    signal.throwIfAborted();
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error(providerHttpStatus(response.status, model));
    }
    if (task !== 'narrative' || !response.headers.get('Content-Type')?.includes('text/event-stream')) {
      const payload: WireResponse = await response.json();
      signal.throwIfAborted();
      reportedUsage(payload, model, onUsage);
      const choice = completionChoice(payload);
      const content = choice?.message?.content;
      if (task === 'narrative' && (typeof content !== 'string' || choice?.finish_reason === 'length')) throw new Error('Provider response was incomplete');
      const visible = typeof content === 'string' ? visibleText(content) : '';
      onText?.(visible);
      if (choice?.finish_reason === 'length' || typeof content !== 'string') throw new IncompleteStructuredResponse('Provider response was incomplete');
      return visible;
    }
    if (!response.body) throw new Error('Provider stream was missing');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let raw = '';
    let finished = false;
    let truncated = false;
    const line = (value: string) => {
      if (!value.startsWith('data:')) return;
      const event = value.slice(5).trim();
      if (!event) return;
      if (event === '[DONE]') { finished = true; return; }
      const payload: WireResponse = JSON.parse(event);
      reportedUsage(payload, model, onUsage);
      const choice = completionChoice(payload);
      if (choice?.finish_reason === 'stop') finished = true;
      if (choice?.finish_reason === 'length') truncated = true;
      if (typeof choice?.delta?.content === 'string') {
        raw += choice.delta.content;
        if (raw.length > 128_000) throw new Error('Provider response exceeded the display limit');
        onText?.(visibleText(raw));
      }
    };
    try {
      for (;;) {
        const chunk = await reader.read();
        signal.throwIfAborted();
        if (chunk.done) break;
        buffer += chunk.value;
        if (buffer.length > 256_000) throw new Error('Provider event exceeded the display limit');
        const lines = buffer.split('\n');
        buffer = lines.pop()!;
        lines.forEach(line);
      }
      if (buffer) line(buffer);
      if (!finished || truncated) throw new Error('Provider stream ended before a complete reply');
      return visibleText(raw);
    } finally {
      await reader.cancel().catch(() => {});
    }
  };
  trackedCompletions.add(complete);
  return complete;
}
