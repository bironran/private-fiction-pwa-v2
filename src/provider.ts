import type { Model, Settings, Task } from './domain';
import { normalizeCustomUrl, providers, recommendedModel, validApiKey, validatedModel, type Provider } from './providerConfig';
import type { Prompt } from './prompts';

type Responsibility = 'narrative' | 'coauthor' | 'memory';
export function resolveModel(settings: Settings, task: Task, internal: Partial<Record<Responsibility, Model>> = {}): Model {
  const responsibility = task === 'memory' || task === 'foundation' ? 'memory' : task === 'narrative' ? 'narrative' : 'coauthor';
  return validatedModel(internal[responsibility] ?? settings.model);
}

export function completionAllowance(task: Task) {
  if (task === 'situation-marker') return 1024;
  return task === 'summary' || task === 'memory' || task === 'foundation' ? 3072 : 8192;
}

export const fallbackBackgroundInputBudget = 24_000;

// Published windows for exact provider and model IDs, independent of the recommendations.
const contextWindows: Partial<Record<Provider, ReadonlyMap<string, number>>> = {
  venice: new Map([[providers.venice.model, 256_000], ['kimi-k3-2-flash', 1_000_000], ['mistral-5-flash', 1_000_000]]),
  openrouter: new Map([[providers.openrouter.model, 262_144], ['moonshotai/kimi-k3.2-flash', 1_000_000], ['mistralai/mistral-5-flash', 1_000_000]]),
  nanogpt: new Map([[providers.nanogpt.model, 1_000_000], ['moonshotai/kimi-k3.2-flash', 1_000_000], ['mistralai/mistral-5-flash', 1_000_000]]),
  hypercove: new Map([[providers.hypercove.model, 1_000_000], ['hypercove-pro-3.5', 1_000_000], ['mistral-5-flash', 1_000_000], ['kimi-k3.2-flash', 1_000_000]]),
};

// Exact manual routes with provider-published windows. Preserve their prior
// Post selection when it already fits in the old allowance.
const additionalContextWindows: Partial<Record<Provider, ReadonlyMap<string, number>>> = {
  venice: new Map([
    ['kimi-k2-6', 256_000],
    ['deepseek-v4-1-flash-1017-uncensored', 1_000_000],
    ['deepseek-v4-1-flash-1214-unrestricted', 1_000_000],
    ['glm-5-3-flash-uncensored', 1_000_000],
  ]),
  nanogpt: new Map([
    ['Gemma-4-31B-SDFT-Heretic-RP', 262_144],
    ['Gemma-4-31B-Cognitive-Unshackled', 262_144],
  ]),
};

export function preferredPostBudget(model: Model | undefined, budget: number) {
  return model && additionalContextWindows[model.provider]?.has(model.id) ? Math.min(budget, fallbackBackgroundInputBudget) : budget;
}

export function backgroundInputBudget(model: Model, task: Task) {
  const window = contextWindows[model.provider]?.get(model.id) ?? additionalContextWindows[model.provider]?.get(model.id);
  return window ? Math.floor(window * 0.9) - completionAllowance(task) : fallbackBackgroundInputBudget;
}

export function wire(model: Model, task: Task, messages: Prompt) {
  return completionBody(model, messages, task === 'narrative', completionAllowance(task));
}

function completionBody(model: Model, messages: Prompt, stream: boolean, maxTokens: number) {
  const selected = validatedModel(model);
  const requiredEfforts = recommendedModel(selected.provider, selected.id)?.reasoningEfforts;
  const { reasoning, ...parameters } = selected.parameters ?? {};
  const defaultEffort = requiredEfforts && !reasoning ? 'low' : undefined;
  const effort = reasoning?.effort ?? parameters.reasoning_effort ?? defaultEffort;
  const enabled = reasoning?.enabled ?? (effort !== undefined && effort !== 'none');
  const body = { model: selected.id, messages, stream, max_tokens: maxTokens, ...parameters };
  return {
    ...body,
    ...(model.provider === 'venice' ? {
      store: false,
      ...(requiredEfforts && effort ? { reasoning_effort: effort }
        : { reasoning: reasoning?.effort ? { effort, ...(reasoning.enabled !== undefined && { enabled }) } : { enabled } }),
      ...(stream && { stream_options: { include_usage: true } }),
      venice_parameters: {
        enable_web_search: 'off', enable_web_scraping: false, enable_web_citations: false,
        include_search_results_in_stream: false, include_venice_system_prompt: false,
        disable_thinking: !enabled, strip_thinking_response: false,
      },
    } : model.provider === 'openrouter' ? {
      reasoning: { ...(effort ? { effort } : { enabled }), exclude: true },
      provider: { allow_fallbacks: false },
    } : model.provider === 'hypercove' ? {
      include_deepshi_system_prompt: false, reasoning_effort: effort ?? 'none',
    } : requiredEfforts ? { reasoning_effort: effort } : reasoning ? { reasoning } : {}),
  };
}

export type Usage = { input?: number; output?: number; cachedInput?: number; costUsd?: number; cost?: { amount: number; currency: string } };
export type CustomDispatch = { endpoint: string; check: (endpoint: string, key: string) => void };
type Options = { custom?: CustomDispatch; model: Model; task: Task; key: string; messages: Prompt; signal: AbortSignal;
  onText?: (text: string) => void; onErrorText?: (text: string) => void; onUsage?: (usage: Usage) => void; onDispatch?: () => void };

export type Completion = (options: Options) => Promise<string>;
const trackedCompletions = new WeakSet<Completion>();
export const tracksProviderDispatch = (complete: Completion) => trackedCompletions.has(complete);
export class IncompleteStructuredResponse extends Error {}
export class ProviderHttpError extends Error {
  constructor(readonly status: number, model: Model) { super(providerHttpStatus(status, model)); }
}
export class MissingAIConnection extends Error {
  constructor(message = 'Add an API key in Settings to use Coauthor') { super(message); }
}
type WireResponse = {
  error?: unknown; cost?: { usd?: unknown }; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; cost?: unknown; currency?: unknown; prompt_tokens_details?: { cached_tokens?: unknown } };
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
  if (status === 402 && model.provider === 'hypercove') return 'Hypercove returned HTTP 402. Check your available API credits.';
  if (status === 404) return model.provider === 'custom'
    ? 'Provider returned HTTP 404. Check the endpoint URL, model ID and availability.'
    : 'Provider returned HTTP 404. Check the model ID and its availability.';
  if (status === 413) return 'Provider returned HTTP 413. The provider could not accept a request this large. Shorten the current request or use a model with a larger context.';
  if (status === 429) return 'Provider returned HTTP 429. Wait and try again, or check your provider allowance.';
  return `Provider returned HTTP ${status}. Check provider settings.`;
}

function completionChoice(payload: WireResponse, onErrorText?: (text: string) => void) {
  if (payload.error) {
    captureProviderError(payload.error, onErrorText);
    throw new Error('Provider returned a completion error');
  }
  const choice = payload.choices?.[0];
  if (choice?.finish_reason && !['stop', 'length'].includes(choice.finish_reason)) {
    const content = choice.message?.content;
    if (typeof content === 'string') onErrorText?.(visibleText(content));
    throw new Error('Provider did not return a usable completion');
  }
  return choice;
}

const connectionTestPrompt: Prompt = [{ role: 'user', content: 'This is a connection test.\nReturn only this JSON object:\n{"status":"ok"}' }];
const invalidTestResponse = 'Connected, but the model did not return the expected JSON.';
const incompleteTestResponse = 'Connected, but the model did not finish a visible JSON reply within the test allowance.';
const unreachableProvider = 'Could not reach the provider to complete the test. Try again.';

export const connectionTestAllowance = 128;
export const connectionTestBody = (model: Model) => completionBody(model, connectionTestPrompt, false, connectionTestAllowance);
type TestOutcome = 'completed' | 'invalid payload' | 'timeout' | 'cancelled' | 'network failure' | 'skipped' | `HTTP ${number}`;
export async function testAIConnection(model: Model, key: string, signal: AbortSignal, fetcher: typeof fetch = fetch, custom?: CustomDispatch,
  observer?: { begin: () => void; usage: (usage: Usage) => void; response: (text: string) => void; result: (outcome: TestOutcome) => void }): Promise<string> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  let outcome: TestOutcome = 'invalid payload';
  try {
    requestSignal.throwIfAborted();
    let body: ReturnType<typeof connectionTestBody>;
    try { body = connectionTestBody(model); }
    catch { outcome = 'skipped'; return 'Review the model ID and advanced parameters before testing.'; }
    const response = await requestCompletion(fetcher, model, key, body, requestSignal, custom, observer?.begin);
    requestSignal.throwIfAborted();
    if (!response.ok) {
      outcome = `HTTP ${response.status}`;
      await readProviderError(response, model, observer?.usage, observer?.response);
      requestSignal.throwIfAborted();
      return providerHttpStatus(response.status, model);
    }
    try {
      const payload: WireResponse = await response.json();
      requestSignal.throwIfAborted();
      reportedUsage(payload, model, observer?.usage);
      const content = payload?.choices?.[0]?.message?.content;
      const visible = typeof content === 'string' ? visibleText(content) : undefined;
      if (payload?.error) captureProviderError(payload.error, observer?.response);
      else if (visible !== undefined) observer?.response(visible);
      if (!payload || !Array.isArray(payload.choices)) return invalidTestResponse;
      const choice = completionChoice(payload);
      if (choice?.finish_reason === 'length' || (choice && (content == null || visible?.trim() === ''))) return incompleteTestResponse;
      if (visible === undefined || (choice?.finish_reason != null && choice.finish_reason !== 'stop')) return invalidTestResponse;
      const parsed: unknown = JSON.parse(visible.trim());
      if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length !== 1 || !('status' in parsed) || parsed.status !== 'ok') return invalidTestResponse;
      outcome = 'completed';
      return 'Connection and JSON response verified.';
    } catch (error) {
      if (requestSignal.aborted || error instanceof TypeError) throw error;
      return invalidTestResponse;
    }
  } catch (error) {
    outcome = signal.aborted ? 'cancelled' : requestSignal.aborted ? 'timeout' : error instanceof MissingAIConnection ? 'skipped' : 'network failure';
    if (signal.aborted) return 'Test cancelled.';
    if (error instanceof MissingAIConnection) return error.message;
    return model.provider === 'custom' ? customNetworkFailure : unreachableProvider;
  } finally { observer?.result(outcome); }
}

function reportedUsage(response: WireResponse, model: Model, capture?: (usage: Usage) => void) {
  if (!capture || !response) return;
  const { usage } = response;
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const input = count(usage?.prompt_tokens), output = count(usage?.completion_tokens);
  const usd = model.provider === 'hypercove'
    ? (usage?.cost as { total_cost?: unknown } | undefined)?.total_cost
    : response.cost?.usd ?? ((typeof usage?.currency === 'string' && usage.currency.toUpperCase() === 'USD') ||
    (model.provider === 'openrouter' && usage?.currency == null) ? usage?.cost : undefined);
  const costUsd = typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? usd : undefined;
  const currency = typeof usage?.currency === 'string' && /^[A-Z]{3}$/iu.test(usage.currency) ? usage.currency.toUpperCase() : undefined;
  const cost = model.provider !== 'hypercove' && currency && currency !== 'USD' && typeof usage?.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0
    ? { amount: usage.cost, currency } : undefined;
  const cached = count(usage?.prompt_tokens_details?.cached_tokens);
  const cachedInput = cached !== undefined && input !== undefined && cached <= input ? cached : undefined;
  if (input !== undefined || output !== undefined || costUsd !== undefined || cost || cachedInput !== undefined) capture({
    ...(input !== undefined && { input }), ...(output !== undefined && { output }), ...(costUsd !== undefined && { costUsd }),
    ...(cost && { cost }), ...(cachedInput !== undefined && { cachedInput }),
  });
}

function captureProviderError(error: unknown, capture?: (text: string) => void) {
  const message = error && typeof error === 'object' && 'message' in error ? error.message : error;
  if (typeof message === 'string') capture?.(visibleText(message));
}

async function readProviderError(response: Response, model: Model, usage?: (usage: Usage) => void, capture?: (text: string) => void) {
  const limit = 65_536;
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  const json = contentType.includes('json');
  const wanted = json ? usage || capture : contentType.startsWith('text/plain') && capture;
  if (!wanted || Number(response.headers.get('content-length')) > limit) {
    void response.body?.cancel().catch(() => {});
    return;
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  try {
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) return;
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    if (json) {
      const payload: WireResponse = JSON.parse(text);
      reportedUsage(payload, model, usage);
      captureProviderError(payload?.error, capture);
    } else capture?.(visibleText(text));
  }
  catch { /* The HTTP status remains the outcome even if its body is absent or unreadable. */ }
  finally { void reader.cancel().catch(() => {}); }
}

export function createCompletion(fetcher: typeof fetch = fetch): Completion {
  const complete: Completion = async ({ model, task, key, messages, signal, onText, onErrorText, onUsage, custom, onDispatch }) => {
    if (!key.trim()) throw new MissingAIConnection();
    const response = await requestCompletion(fetcher, model, key, wire(model, task, messages),
      AbortSignal.any([signal, AbortSignal.timeout(150_000)]), custom, onDispatch);
    signal.throwIfAborted();
    if (!response.ok) {
      await readProviderError(response, model, onUsage, onErrorText);
      signal.throwIfAborted();
      throw new ProviderHttpError(response.status, model);
    }
    if (task !== 'narrative' || !response.headers.get('Content-Type')?.includes('text/event-stream')) {
      const payload: WireResponse = await response.json();
      signal.throwIfAborted();
      reportedUsage(payload, model, onUsage);
      const choice = completionChoice(payload, onErrorText);
      const content = choice?.message?.content;
      const visible = typeof content === 'string' ? visibleText(content) : '';
      if (task === 'narrative' && (typeof content !== 'string' || choice?.finish_reason === 'length')) {
        onErrorText?.(visible);
        throw new Error('Provider response was incomplete');
      }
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
      const choice = completionChoice(payload, onErrorText);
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
