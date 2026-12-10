import { defaultProviderModels, type Model, type Provider, type Settings, type Task } from './domain';
import type { Prompt } from './prompts';

const endpoints: Record<Provider, string> = {
  venice: 'https://api.venice.ai/api/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
};
type Responsibility = 'narrative' | 'coauthor' | 'memory';
export function resolveModel(settings: Settings, task: Task, internal: Partial<Record<Responsibility, Model>> = {}): Model {
  const responsibility = task === 'memory' || task === 'foundation' ? 'memory' : task === 'narrative' ? 'narrative' : 'coauthor';
  return { ...(internal[responsibility] ?? settings.model) };
}

function completionAllowance(task: Task) {
  return task === 'narrative' || task === 'post' || task === 'discuss' || task === 'brainstorm' || task === 'background-analysis' ? 8192 : 3072;
}

export const fallbackBackgroundInputBudget = 24_000;

export function backgroundInputBudget(model: Model, task: Task) {
  // Published service windows for these exact IDs. Arbitrary models and routed Hugging Face deployments use the app fallback.
  const window = model.id === defaultProviderModels[model.provider]
    ? { venice: 256_000, openrouter: 262_144, huggingface: undefined }[model.provider] : undefined;
  return window ? Math.floor(window * 0.9) - completionAllowance(task) : fallbackBackgroundInputBudget;
}

export function wire(model: Model, task: Task, messages: Prompt) {
  return completionBody(model, messages, task === 'narrative', completionAllowance(task));
}

function completionBody(model: Model, messages: Prompt, stream: boolean, maxTokens: number) {
  return {
    model: model.id, messages, stream, max_tokens: maxTokens,
    ...(model.provider === 'venice' ? {
      store: false, reasoning: { enabled: false },
      venice_parameters: {
        enable_web_search: 'off', enable_web_scraping: false, enable_web_citations: false,
        include_search_results_in_stream: false, include_venice_system_prompt: false,
        disable_thinking: true, strip_thinking_response: false,
      },
    } : model.provider === 'openrouter' ? { reasoning: { enabled: false, exclude: true }, provider: { allow_fallbacks: false } } : {}),
  };
}

export type Usage = { input?: number; output?: number };
type Options = { model: Model; task: Task; key: string; messages: Prompt; signal: AbortSignal;
  onText?: (text: string) => void; onUsage?: (usage: Usage) => void };

export type Completion = (options: Options) => Promise<string>;
export class IncompleteStructuredResponse extends Error {}
export class MissingAIConnection extends Error {
  constructor(message = 'Add an API key in Settings to use Coauthor') { super(message); }
}
type WireResponse = {
  error?: unknown; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }; choices?: { finish_reason?: string | null; message?: { content?: unknown }; delta?: { content?: unknown } }[];
};
export const visibleText = (text: string) => text.replace(/<(?:think|thinking|reasoning)\b[^>]*>[\s\S]*?(?:<\/(?:think|thinking|reasoning)>|$)/gi, '')
  .replace(/<(?:th(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?|rea(?:s(?:o(?:n(?:i(?:n(?:g)?)?)?)?)?)?)?$/i, '');

function requestCompletion(fetcher: typeof fetch, model: Model, key: string, body: ReturnType<typeof wire>, signal: AbortSignal) {
  return fetcher(endpoints[model.provider], {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal, redirect: 'error', cache: 'no-store',
  });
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

export async function testAIConnection(model: Model, key: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<string> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  try {
    requestSignal.throwIfAborted();
    const response = await requestCompletion(fetcher, model, key, completionBody(model, connectionTestPrompt, false, 128), requestSignal);
    requestSignal.throwIfAborted();
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      if (response.status === 401 || response.status === 403) return 'The provider rejected this key or denied access. Check the key and permissions.';
      if (response.status === 404) return 'Check the model ID and its availability.';
      return `Provider returned HTTP ${response.status}. Try again or check provider settings.`;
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
  } catch {
    return signal.aborted ? 'Test cancelled.' : unreachableProvider;
  }
}

function reportedUsage(response: WireResponse, capture?: (usage: Usage) => void) {
  if (!capture || !response.usage) return;
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const input = count(response.usage.prompt_tokens), output = count(response.usage.completion_tokens);
  if (input !== undefined || output !== undefined) capture({ input, output });
}

export function createCompletion(fetcher: typeof fetch = fetch): Completion {
  return async ({ model, task, key, messages, signal, onText, onUsage }) => {
    if (!key.trim()) throw new MissingAIConnection();
    const response = await requestCompletion(fetcher, model, key, wire(model, task, messages),
      AbortSignal.any([signal, AbortSignal.timeout(150_000)]));
    if (response.status === 413) throw new Error('The provider could not accept a request this large. Shorten the current request or use a model with a larger context.');
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
    if (task !== 'narrative' || !response.headers.get('Content-Type')?.includes('text/event-stream')) {
      const payload: WireResponse = await response.json();
      reportedUsage(payload, onUsage);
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
      reportedUsage(payload, onUsage);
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
}
