import type { Model, Settings } from './domain';

export const providers = {
  venice: { label: 'Venice', baseUrl: 'https://api.venice.ai/api/v1', model: 'google-gemma-4-31b-it' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemma-4-31b-it' },
  huggingface: { label: 'Hugging Face', baseUrl: 'https://router.huggingface.co/v1', model: 'google/gemma-4-31B-it' },
  nanogpt: { label: 'NanoGPT', baseUrl: 'https://api.nano-gpt.com/api/v1', model: 'z-ai/glm-5.3' },
  hypercove: { label: 'Hypercove', baseUrl: 'https://api.deepshi.ai/v1', model: 'hypercove-flash-3.5' },
  custom: { label: 'Custom (OpenAI-compatible)', baseUrl: '', model: '' },
} as const;
export type Provider = keyof typeof providers;
export const providerIds = Object.keys(providers) as Provider[];
export const isProvider = (value: unknown): value is Provider => typeof value === 'string' && Object.hasOwn(providers, value);

export const hypercovePrivacyGroups = ['Verifiably Private', 'Incognito'] as const;
export const hypercovePrivacyCatalog = { url: 'https://deepshi.ai/api-integration/models', date: 'December 26, 2026' };
type RecommendedModel = {
  id: string;
  label: string;
  privacy?: typeof hypercovePrivacyGroups[number];
  // Present for routes that require reasoning. Low is the app's request default.
  reasoningEfforts?: readonly Effort[];
};
const mistralEfforts = ['low', 'high', 'max'] as const;
const kimiEfforts = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const recommendedModels: Record<Exclude<Provider, 'custom'>, readonly RecommendedModel[]> = {
  venice: [
    { id: providers.venice.model, label: 'Gemma 4 31B IT' },
    { id: 'kimi-k3-2-flash', label: 'Kimi K3.2 Flash', reasoningEfforts: ['low', 'medium', 'high', 'max'] },
    { id: 'mistral-5-flash', label: 'Mistral 5 Flash', reasoningEfforts: mistralEfforts },
  ],
  openrouter: [
    { id: providers.openrouter.model, label: 'Gemma 4 31B IT' },
    { id: 'moonshotai/kimi-k3.2-flash', label: 'Kimi K3.2 Flash', reasoningEfforts: kimiEfforts },
    { id: 'mistralai/mistral-5-flash', label: 'Mistral 5 Flash', reasoningEfforts: mistralEfforts },
  ],
  huggingface: [
    { id: providers.huggingface.model, label: 'Gemma 4 31B IT' },
    { id: 'mistralai/NemoChonk-Flash-422B-A24B-Preview', label: 'Mistral 5 Flash Preview', reasoningEfforts: mistralEfforts },
  ],
  nanogpt: [
    { id: providers.nanogpt.model, label: 'GLM 5.3' },
    { id: 'moonshotai/kimi-k3.2-flash', label: 'Kimi K3.2 Flash', reasoningEfforts: kimiEfforts },
    { id: 'mistralai/mistral-5-flash', label: 'Mistral 5 Flash', reasoningEfforts: mistralEfforts },
  ],
  hypercove: [
    { id: providers.hypercove.model, label: 'Hypercove Flash 3.5', privacy: 'Verifiably Private' },
    { id: 'hypercove-pro-3.5', label: 'Hypercove Pro 3.5', privacy: 'Verifiably Private' },
    { id: 'mistral-5-flash', label: 'Mistral 5 Flash', privacy: 'Verifiably Private', reasoningEfforts: mistralEfforts },
    { id: 'kimi-k3.2-flash', label: 'Kimi K3.2 Flash', privacy: 'Incognito', reasoningEfforts: kimiEfforts },
  ],
};

export const recommendedModel = (provider: Provider, id: string) =>
  provider === 'custom' ? undefined : recommendedModels[provider].find(model => model.id === id);

export const defaultParallelAnalysis = 4;
export const maxParallelAnalysis = 8;
export const validParallelAnalysis = (count: unknown): count is number =>
  typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= maxParallelAnalysis;
export const parallelAnalysisLimit = (model: Model) => validParallelAnalysis(model.parallelAnalysis) ? model.parallelAnalysis : defaultParallelAnalysis;

const completionPath = '/chat/completions';
type CustomAddress = { baseUrl: string; endpoint: string };
export type CustomConnection = { baseUrl: string; binding: string; key?: string };

export function normalizeCustomUrl(value: unknown): CustomAddress {
  const invalid = () => new Error('Enter an absolute HTTPS base URL without credentials, a query, a fragment or ambiguous path segments.');
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f\\]/u.test(value)) throw invalid();
  const input = value.trim();
  const parts = /^https:\/\/([^/]+)(\/.*)?$/i.exec(input);
  if (!parts || /[\s?#]/u.test(input) || /[@%]/.test(parts[1])) throw invalid();
  const path = parts[2] ?? '';
  if (/\/{2}|(?:^|\/)\.{1,2}(?:\/|$)|%(?![\da-f]{2})|%(?:2f|5c|2e|25|[01][\da-f]|7f)/i.test(path)) throw invalid();
  const url = URL.canParse(input) ? new URL(input) : undefined;
  if (!url || url.protocol !== 'https:' || url.username || url.password || !url.hostname) throw invalid();
  // The URL parser accepts legacy integer, octal and shorthand IPv4 forms.
  if (/^\d+(?:\.\d+){3}$/.test(url.hostname) && parts[1].split(':')[0] !== url.hostname) throw invalid();
  let basePath = url.pathname.replace(/%([0-9a-f]{2})/gi, (escape, hex: string) => {
    const character = String.fromCharCode(Number.parseInt(hex, 16));
    return /^[A-Za-z0-9_~-]$/.test(character) ? character : escape.toUpperCase();
  }).replace(/\/$/, '');
  if (basePath.endsWith(completionPath)) basePath = basePath.slice(0, -completionPath.length);
  if (/\/chat\/completions(?:\/|$)/i.test(basePath)) throw new Error('Use a base URL or one terminal /chat/completions suffix.');
  const baseUrl = url.origin + basePath;
  return { baseUrl, endpoint: baseUrl + completionPath };
}

export function customAddress(custom?: CustomConnection) {
  try { return normalizeCustomUrl(custom?.baseUrl); } catch { return undefined; }
}

export const validBinding = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

export const validModelId = (value: unknown, provider?: Provider): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\s\u0000-\u001f\u007f]/u.test(value) &&
  (provider !== 'hypercove' || !/[:=]/u.test(value));

export const validApiKey = (value: unknown): value is string =>
  typeof value === 'string' && /^[\x21-\x7e]+$/.test(value);

export function providerKey(settings: Settings, provider: Provider) {
  const key = provider === 'custom' ? settings.custom?.key : settings.keys?.[provider];
  return typeof key === 'string' ? key.trim() : '';
}

export function providerSecrets(settings: Settings) {
  return [...Object.values(settings.keys ?? {}), settings.custom?.key]
    .filter((value): value is string => typeof value === 'string' && Boolean(value));
}

const sampling = ['temperature', 'top_p', 'top_k', 'min_p', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'seed'] as const;
const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
const hypercoveEfforts = ['none', 'low', 'medium', 'high'];
const hypercoveSamplingRanges: Partial<Record<typeof sampling[number], readonly [number, number]>> = {
  temperature: [0, 2], top_p: [0, 1], frequency_penalty: [-2, 2], presence_penalty: [-2, 2],
};
type Effort = typeof efforts[number];
type Reasoning = { enabled?: boolean; effort?: Effort };
export type GenerationParameters = Partial<Record<typeof sampling[number], number>> & {
  reasoning_effort?: Effort; reasoning?: Reasoning; thinking?: { type: 'enabled' | 'disabled' };
};
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && [null, Object.prototype].includes(Object.getPrototypeOf(value));
const bytes = (value: string) => new TextEncoder().encode(value).length;

function effort(value: unknown, field: string): Effort {
  if (!efforts.includes(value as Effort)) throw new Error(`${field} must be one of ${efforts.join(', ')}.`);
  return value as Effort;
}

export function validateParameters(value: unknown, provider: Provider, modelId?: string): GenerationParameters {
  if (value === undefined) return {};
  if (!object(value)) throw new Error('Advanced model parameters must be a JSON object.');
  const result: GenerationParameters = {};
  for (const [field, option] of Object.entries(value)) {
    if (field === 'reasoning_effort') result.reasoning_effort = effort(option, field);
    else if (field === 'reasoning') {
      if (!object(option) || !Object.keys(option).length) throw new Error('reasoning must contain enabled or effort.');
      const reasoning: Reasoning = {};
      for (const [leaf, setting] of Object.entries(option)) {
        if (leaf === 'effort') reasoning.effort = effort(setting, 'reasoning.effort');
        else if (leaf === 'enabled') {
          if (typeof setting !== 'boolean') throw new Error('reasoning.enabled must be true or false.');
          reasoning.enabled = setting;
        } else throw new Error(`Unsupported parameter “reasoning.${leaf.slice(0, 60)}”.`);
      }
      result.reasoning = reasoning;
    } else if (field === 'thinking') {
      if (!object(option) || Object.keys(option).length !== 1 || !Object.hasOwn(option, 'type') ||
          (option.type !== 'enabled' && option.type !== 'disabled')) throw new Error('thinking accepts only type, set to "enabled" or "disabled".');
      result.thinking = { type: option.type };
    } else if (sampling.includes(field as typeof sampling[number])) {
      if (typeof option !== 'number' || !Number.isFinite(option)) throw new Error(`${field} must be a finite number.`);
      if (provider === 'hypercove' && field !== 'seed') {
        const range = hypercoveSamplingRanges[field as keyof typeof hypercoveSamplingRanges];
        if (!range) throw new Error(`Hypercove does not support ${field}.`);
        if (option < range[0] || option > range[1]) throw new Error(`${field} must be between ${range[0]} and ${range[1]} for Hypercove.`);
      }
      if (['min_p', 'top_p'].includes(field) && (option < 0 || option > 1)) throw new Error(`${field} must be between 0 and 1.`);
      if (field === 'temperature' && option < 0) throw new Error('temperature must be nonnegative.');
      if (['seed', 'top_k'].includes(field) && !Number.isSafeInteger(option)) throw new Error(`${field} must be an integer.`);
      result[field as typeof sampling[number]] = option;
    } else throw new Error(`Unsupported parameter “${field.slice(0, 60)}”.`);
  }

  const { thinking, reasoning, reasoning_effort: topLevel } = result;
  if (Number(!!thinking) + Number(!!reasoning) + Number(!!topLevel) > 1) throw new Error('Use only one of reasoning, reasoning_effort or thinking.');
  if (reasoning?.enabled !== undefined && reasoning.effort !== undefined && reasoning.enabled === (reasoning.effort === 'none')) {
    throw new Error('reasoning.enabled and reasoning.effort disagree.');
  }
  if (provider === 'venice' && thinking) throw new Error('For Venice use reasoning.enabled, reasoning.effort or reasoning_effort.');
  if (provider === 'openrouter' && (thinking || topLevel)) throw new Error('For OpenRouter use reasoning.enabled or reasoning.effort.');
  if (provider === 'nanogpt' && (thinking || reasoning?.enabled !== undefined)) throw new Error('For NanoGPT use reasoning_effort or reasoning.effort.');
  const requiredEfforts = modelId === undefined ? undefined : recommendedModel(provider, modelId)?.reasoningEfforts;
  if (provider === 'hypercove') {
    if (!requiredEfforts && (thinking || reasoning || (topLevel && !hypercoveEfforts.includes(topLevel)))) {
      throw new Error('For Hypercove use reasoning_effort set to none, low, medium or high.');
    }
    if (result.temperature !== undefined && result.top_p !== undefined) throw new Error('For Hypercove use temperature or top_p.');
  }
  if (requiredEfforts) {
    const requestedEffort = topLevel ?? reasoning?.effort;
    const field = provider === 'openrouter' ? 'reasoning.effort' : 'reasoning_effort';
    const useEffort = `Use ${field} set to ${requiredEfforts.join(', ')} or leave reasoning options empty for Low.`;
    if (requestedEffort === 'none' || reasoning?.enabled === false || thinking?.type === 'disabled') {
      throw new Error(`This model always reasons. ${useEffort}`);
    }
    if ((requestedEffort && !requiredEfforts.includes(requestedEffort)) || thinking ||
        (provider === 'hypercove' && reasoning) ||
        (provider === 'huggingface' && reasoning?.enabled && !requestedEffort)) {
      throw new Error(useEffort);
    }
  }
  return result;
}

export function parseParameters(text: string, provider: Provider, modelId?: string) {
  if (text.length > 4096 || bytes(text) > 4096) throw new Error('Advanced model parameters are limited to 4 KiB.');
  if (!text.trim()) return {};
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Enter valid JSON for advanced model parameters.'); }
  return validateParameters(value, provider, modelId);
}

export function aiSelection(settings: Settings) {
  return { model: settings.model, systemPromptVersion: settings.systemPromptVersion,
    followWritingPromptRecommendation: settings.followWritingPromptRecommendation };
}

// The active model and its complete prompt are one choice. An active Custom
// selection also needs its endpoint and credential binding.
export function mergeAISelection(
  base: Settings | undefined, a: Settings, b: Settings,
  pick: <T>(label: string, before: T, a: T, b: T) => T,
): ReturnType<typeof aiSelection> & Pick<Settings, 'custom'> {
  if ([base, a, b].some(settings => settings?.model?.provider === 'custom')) {
    const selection = (settings: Settings) => ({ ...aiSelection(settings), custom: settings.custom });
    return pick('Custom AI connection, model and writing prompt', base && selection(base), selection(a), selection(b))!;
  }
  return {
    ...pick('AI model, parameters and writing prompt', base && aiSelection(base), aiSelection(a), aiSelection(b))!,
    custom: pick('Custom AI connection', base?.custom, a.custom, b.custom),
  };
}

export const reasoningRecommendation = 'For creative writing, try Low reasoning or turn reasoning off where the model allows it. Higher effort can increase latency and use more output tokens. Writing results vary by model and provider.';

export const customAuthorizationStorageKey = (database: string, vault: string) => `${database}/custom-ai/${vault}`;

export function validatedModel(model: Model): Model {
  if (!isProvider(model?.provider) || !validModelId(model.id, model.provider)) throw new Error('Choose a provider and enter a valid model ID in Settings.');
  const parameters = validateParameters(model.parameters, model.provider, model.id);
  return { provider: model.provider, id: model.id, ...(Object.keys(parameters).length && { parameters }),
    ...(validParallelAnalysis(model.parallelAnalysis) && { parallelAnalysis: model.parallelAnalysis }),
    ...((model.narrativeGuidance === 'selective' || model.narrativeGuidance === 'guided') && { narrativeGuidance: model.narrativeGuidance }) };
}
