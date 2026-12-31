import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { id, type Model, type Provider, type Settings } from './domain';
import { customAddress, defaultParallelAnalysis, hypercovePrivacyCatalog, hypercovePrivacyGroups, isProvider, maxParallelAnalysis, normalizeCustomUrl,
  parseParameters, providerIds, providerKey, providers, reasoningRecommendation, recommendedModel, recommendedModels,
  validApiKey, validBinding, validModelId, validParallelAnalysis } from './providerConfig';
import { modelGuidance } from './modelGuidance';
import { catalogDate } from './modelGuidanceCatalog';
import { effectiveWritingPrompt, previousWritingPromptLabel, writingPromptFields, writingPromptLabels,
  type WritingPromptChoice } from './writingPrompts';
import { Icon } from './Icon';
import { Dialog } from './ui';
import type { Session } from './session';

const providerHelp = {
  venice: {
    link: 'Create a Venice API key', url: 'https://venice.ai/settings/api',
    steps: [
      <>Sign in and choose <strong>Generate New API Key</strong>.</>,
      <>Name it Private Fiction and choose <strong>Inference Only</strong>.</>,
      <>Generate and copy the key. You can set an expiration or consumption limit.</>,
    ],
  },
  openrouter: {
    link: 'Create an OpenRouter API key', url: 'https://openrouter.ai/settings/keys',
    steps: [
      <>Sign in and open API keys in your workspace.</>,
      <>Create a regular inference API key named Private Fiction. Leave management access disabled.</>,
      <>Create and copy the key. You can set a key limit or expiration.</>,
    ],
  },
  huggingface: {
    link: 'Create a Hugging Face token', url: 'https://huggingface.co/settings/tokens',
    steps: [
      <>Sign in and create a <strong>Fine-grained</strong> token named Private Fiction.</>,
      <>Under Inference, enable <strong>Make calls to Inference Providers</strong>.</>,
      <>Create and copy the token. Leave repository write and administration permissions off.</>,
    ],
  },
  nanogpt: {
    link: 'Create a NanoGPT API key', url: 'https://nano-gpt.com/api',
    steps: [
      <>Sign in and create a key for Private Fiction.</>,
      <>Use an inference-only, scoped or spending-limited key where available.</>,
      <>If you use a subscription, choose a subscription-only key where offered. Check model coverage before use.</>,
    ],
  },
  hypercove: {
    link: 'Open the Hypercove API dashboard', url: 'https://deepshi.ai/api-integration',
    steps: [
      <>Sign in and open the API dashboard.</>,
      <>Create an API key for Private Fiction and copy it.</>,
      <>Check your available API credits before using the connection.</>,
    ],
  },
} satisfies Record<Exclude<Provider, 'custom'>, { link: string; url: string; steps: ReactNode[] }>;


type ProviderDraft = { model: string; parameters: string; parallelAnalysis: string; baseUrl?: string; replacement?: string; remove?: boolean };
type Consent = { endpoint: string; model: Model; key: string; test: boolean; activity: AbortSignal };

function initialProvider(settings: Settings) {
  return isProvider(settings.model?.provider) ? settings.model.provider : 'venice';
}

export function useAIConnection(session: Session, newVault = false) {
  const current = session.snapshot.globals.settings;
  const [baseline, setBaseline] = useState(current);
  const [provider, setProvider] = useState(initialProvider(current));
  const [promptOverride, setPromptOverride] = useState<WritingPromptChoice | undefined>(newVault ? 'recommended' : undefined);
  const [drafts, setDrafts] = useState<Partial<Record<Provider, ProviderDraft>>>({});
  const [result, setResult] = useState('');
  const [testing, setTesting] = useState(false);
  const [consent, setConsent] = useState<Consent>();
  const [draftApproved, setDraftApproved] = useState('');
  const transient = useRef<{ endpoint: string; controller: AbortController } | undefined>(undefined);
  const pending = useRef<AbortController | undefined>(undefined);
  const saving = useRef(false);

  const abort = useCallback(() => {
    pending.current?.abort();
    pending.current = undefined;
  }, []);
  const discardApproval = useCallback(() => {
    transient.current?.controller.abort();
    transient.current = undefined;
  }, []);
  const stopTest = useCallback((message = '') => {
    abort();
    setConsent(undefined);
    setTesting(false);
    setResult(message);
  }, [abort]);
  const leave = useCallback(() => {
    stopTest();
    discardApproval();
    setDraftApproved('');
  }, [stopTest, discardApproval]);
  useLayoutEffect(() => () => { abort(); discardApproval(); }, [abort, discardApproval]);

  const active = provider === baseline.model?.provider;
  const draft = drafts[provider] ?? {
    model: active && typeof baseline.model.id === 'string' ? baseline.model.id : providers[provider].model,
    parameters: active && baseline.model.parameters !== undefined ? JSON.stringify(baseline.model.parameters, null, 2) : '',
    parallelAnalysis: active && validParallelAnalysis(baseline.model.parallelAnalysis) ? String(baseline.model.parallelAnalysis) : '',
    baseUrl: provider === 'custom' && typeof baseline.custom?.baseUrl === 'string' ? baseline.custom.baseUrl : undefined,
  };
  const custom = provider === 'custom';
  let address: ReturnType<typeof normalizeCustomUrl> | undefined;
  let urlError = '';
  if (custom) {
    try { address = normalizeCustomUrl(draft.baseUrl); } catch (error) { urlError = (error as Error).message; }
  }
  const endpoint = address?.endpoint;
  const savedEndpoint = customAddress(current.custom)?.endpoint;
  const savedBinding = validBinding(current.custom?.binding);
  const matchesSaved = Boolean(endpoint && endpoint === savedEndpoint && savedBinding);
  const savedAuthorized = Boolean(savedEndpoint && session.customAuthorized(savedEndpoint));
  const authorized = Boolean(matchesSaved && savedAuthorized);
  const canUseSavedKey = !custom || matchesSaved;
  const configuredKey = canUseSavedKey ? providerKey(current, provider) : '';
  const replacement = draft.replacement?.trim();
  const key = draft.remove ? '' : replacement || configuredKey;
  const modelId = draft.model.trim();
  const advice = modelGuidance(provider, modelId);
  const savedPrompt = effectiveWritingPrompt(baseline);
  const promptChoice = promptOverride ?? (baseline.followWritingPromptRecommendation === true && savedPrompt !== 'previous' ? 'recommended' : savedPrompt);
  // A saved Recommended selection keeps its effective prompt until the author changes the route or accepts an update.
  const prompt = promptOverride === 'recommended' ? advice.recommended : promptOverride ?? savedPrompt;
  const updateSuggestion = promptChoice === 'recommended' && !promptOverride && savedPrompt !== advice.recommended;
  const fields = promptOverride ? writingPromptFields(promptOverride === 'recommended' ? advice.recommended : promptOverride) : {
    systemPromptVersion: baseline.systemPromptVersion, narrativeGuidance: baseline.model?.narrativeGuidance,
  };
  const modelError = validModelId(modelId, provider) ? '' : provider === 'hypercove'
    ? 'Enter the bare Hypercove model ID, without spaces or option suffixes.' : 'Enter the exact model ID, without spaces.';
  let parameters: Model['parameters'];
  let parameterError = '';
  try { parameters = parseParameters(draft.parameters, provider, modelId); }
  catch (error) { parameterError = session.diagnostics.redact((error as Error).message, [...session.providerSecrets, key]); }
  const parallelAnalysis = draft.parallelAnalysis.trim() ? Number(draft.parallelAnalysis) : undefined;
  if (parallelAnalysis !== undefined && !validParallelAnalysis(parallelAnalysis)) {
    parameterError ||= `Enter a whole number from 1 to ${maxParallelAnalysis} for parallel analysis requests.`;
  }
  const model: Model = { provider, id: modelId, ...(parameters && Object.keys(parameters).length > 0 && { parameters }),
    ...(parallelAnalysis !== undefined && { parallelAnalysis }),
    ...(fields.narrativeGuidance !== undefined && { narrativeGuidance: fields.narrativeGuidance }) };
  const keyError = key && !validApiKey(key) ? 'Enter a valid API key without internal spaces or control characters.'
    : custom && address && !key && !draft.remove && !matchesSaved ? 'Enter a new API key for this endpoint.' : '';
  const validConfig = !urlError && !modelError && !parameterError && !keyError;
  const valid = validConfig && validApiKey(key);
  const customSignal = session.customConnectionSignal;
  useLayoutEffect(() => {
    if (!saving.current) leave();
    else stopTest();
  }, [customSignal, leave, stopTest]);
  useLayoutEffect(() => { stopTest(); }, [configuredKey, stopTest]);

  function update(next: Partial<ProviderDraft>) {
    stopTest();
    if (custom && Object.hasOwn(next, 'baseUrl')) {
      const nextAddress = customAddress({ baseUrl: next.baseUrl ?? '', binding: '' });
      if (nextAddress?.endpoint !== endpoint || !nextAddress) {
        discardApproval();
        setDraftApproved('');
        next = { ...next, replacement: undefined, remove: false };
      }
    }
    if (promptChoice === 'recommended' && next.model !== undefined && next.model.trim() !== modelId) setPromptOverride('recommended');
    setDrafts({ ...drafts, [provider]: { ...draft, ...next } });
  }

  function select(next: Provider) {
    if (next === provider) return;
    leave();
    if (promptChoice === 'recommended') setPromptOverride('recommended');
    setProvider(next);
  }

  function reset() {
    leave();
    const saved = session.snapshot.globals.settings;
    setBaseline(saved);
    setPromptOverride(newVault && !session.hasProvider() ? 'recommended' : undefined);
    setProvider(initialProvider(saved));
    setDrafts({});
  }

  function apply(settings: Settings): Settings {
    const applySelection = validConfig && !draft.remove;
    const next: Settings = { ...settings,
      model: applySelection ? model : baseline.model,
      systemPromptVersion: applySelection ? fields.systemPromptVersion : baseline.systemPromptVersion,
      followWritingPromptRecommendation: applySelection && promptOverride ? (promptChoice === 'recommended' ? true : undefined)
        : baseline.followWritingPromptRecommendation,
      keys: { ...baseline.keys }, custom: baseline.custom };
    if (custom) {
      if (validConfig && address) {
        const original = customAddress(baseline.custom)?.endpoint === address.endpoint ? baseline.custom : undefined;
        const binding = !draft.remove && validBinding(original?.binding) ? original.binding : id();
        const selectedKey = draft.remove ? undefined : replacement || original?.key;
        next.custom = { baseUrl: address.baseUrl, binding, ...(selectedKey && { key: selectedKey }) };
      } else if (draft.remove) {
        const previous = customAddress(baseline.custom);
        next.custom = previous && { baseUrl: previous.baseUrl, binding: id() };
      }
    } else if (draft.remove) {
      delete next.keys[provider];
    } else if (validConfig && replacement) {
      next.keys[provider] = replacement;
    }
    return next;
  }

  async function save(settings: Settings, showFailure: (message: string) => void) {
    const approval = custom && endpoint && endpoint === transient.current?.endpoint ? transient.current : undefined;
    const proposed = apply(settings);
    saving.current = true;
    stopTest();
    try {
      const saved = await session.settings(proposed, baseline, showFailure);
      if (saved && approval && !approval.controller.signal.aborted && !session.lockSignal.aborted && proposed.custom?.key) {
        const failure = session.authorizeSavedCustom(approval.endpoint, proposed.custom.key);
        if (failure) {
          reset();
          showFailure(failure);
          return false;
        }
      }
      return saved;
    } finally { saving.current = false; }
  }

  async function runTest(selected: { model: Model; key: string; endpoint?: string }) {
    if (pending.current || session.readOnly || session.lockSignal.aborted) return;
    const controller = pending.current = new AbortController();
    setTesting(true);
    setResult('Testing…');
    const draft = transient.current;
    const approval = draft && { endpoint: draft.endpoint, signal: draft.controller.signal };
    const message = await session.testConnection(selected.model, selected.key, controller.signal, selected.endpoint, approval);
    if (pending.current !== controller || session.lockSignal.aborted) return;
    pending.current = undefined;
    setTesting(false);
    setResult(message);
  }

  function requestConsent(test: boolean) {
    if (!valid || !endpoint || session.readOnly || session.lockSignal.aborted) return;
    stopTest();
    setConsent({ model, key, endpoint, test, activity: customSignal });
  }

  function confirmConsent() {
    if (!consent || consent.activity.aborted || session.readOnly || session.lockSignal.aborted) return;
    setConsent(undefined);
    if (consent.endpoint === savedEndpoint && savedBinding && validApiKey(current.custom?.key)) {
      const failure = session.authorizeSavedCustom(consent.endpoint);
      if (failure) { setResult(failure); return; }
    } else {
      discardApproval();
      const controller = new AbortController();
      transient.current = { endpoint: consent.endpoint, controller };
      setDraftApproved(consent.endpoint);
    }
    if (consent.test) void runTest(consent);
  }

  function test() {
    if (!valid || pending.current) return;
    if (endpoint && !authorized && endpoint !== transient.current?.endpoint) requestConsent(true);
    else void runTest({ model, key, endpoint });
  }

  function revoke() {
    leave();
    if (endpoint && matchesSaved) session.revokeCustom(endpoint);
  }

  const revokeSaved = custom && savedEndpoint && !matchesSaved && (savedAuthorized || session.customAuthorizationError)
    ? () => session.revokeCustom(savedEndpoint) : undefined;

  return {
    baseline, provider, draft, configured: Boolean(configuredKey), valid, validConfig, testing, result, urlError, modelError, parameterError, keyError,
    endpoint, authorized, draftApproved: Boolean(endpoint && endpoint === draftApproved), consent,
    canRemove: Boolean(configuredKey || (custom && current.custom?.key && draft.baseUrl === current.custom.baseUrl)),
    authorizationError: custom ? session.customAuthorizationError : '',
    select, promptChoice, prompt, setPromptOverride, advice, updateSuggestion,
    update, save, reset, stopTest, test, leave, requestConsent, confirmConsent, revoke, revokeSaved,
  };
}

function AuthorizeCustom({ consent, close, confirm }: { consent: Consent; close: () => void; confirm: () => void }) {
  const [trusted, setTrusted] = useState(false);
  const address = new URL(consent.endpoint);
  return <Dialog title="Authorize custom provider" className="custom-authorization" close={close}>
    <div className="dialog-body">
      <p><strong>{address.host}</strong><br /><code>{consent.endpoint}</code></p>
      <p>You are connecting Private Fiction to a provider outside its built-in options. When you use AI features, this endpoint receives your API key and relevant unencrypted story content. The connection test sends a short synthetic prompt.</p>
      <p>Private Fiction has not verified this endpoint’s privacy practices or model compatibility. Only authorize an endpoint you trust. AI usage may incur charges, including when pending automatic maintenance resumes.</p>
      <label className="custom-trust"><input type="checkbox" name="trust-custom-endpoint" checked={trusted} onChange={event => setTrusted(event.target.checked)} />I trust this endpoint and authorize connections to it.</label>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={close}>Cancel</button>
        <button type="button" className="primary" disabled={!trusted} onClick={confirm}>{consent.test ? 'Authorize & test' : 'Authorize'}</button>
      </div>
    </div>
  </Dialog>;
}

export function AIConnection({ connection, disabled, showHelp = false, allowRemoval = false, compact = false }: {
  connection: ReturnType<typeof useAIConnection>; disabled?: boolean; showHelp?: boolean; allowRemoval?: boolean; compact?: boolean;
}) {
  const { provider, draft, configured, valid, testing, result, select, update, test, stopTest } = connection;
  const custom = provider === 'custom';
  const help = !custom && providerHelp[provider];
  const helpId = useId();
  const { promptChoice, prompt, advice, updateSuggestion } = connection;
  const suggestion = writingPromptLabels[advice.recommended];
  const models = custom ? [] : recommendedModels[provider];
  const selected = recommendedModel(provider, draft.model);
  const modelOption = (model: typeof models[number]) => <option key={model.id} value={model.id}>{model.label}</option>;
  const baseUrl = <><label>API base URL<input name="provider-base-url" inputMode="url" spellCheck={false} autoCapitalize="none" autoComplete="off"
      readOnly={!custom} value={custom ? draft.baseUrl ?? '' : providers[provider].baseUrl}
      placeholder={custom ? 'https://api.example.com/v1' : undefined}
      aria-invalid={Boolean(connection.urlError)} aria-describedby={connection.urlError ? `${helpId}-url` : undefined}
      onChange={custom ? event => update({ baseUrl: event.target.value }) : undefined} /></label>
    {connection.urlError && <small id={`${helpId}-url`} className="warning">{connection.urlError}</small>}
  </>;
  const modelId = <><label>Model ID<input name="model-id" aria-describedby={helpId} autoComplete="off" spellCheck={false} autoCapitalize="none"
      aria-invalid={Boolean(connection.modelError)} value={draft.model} onChange={event => update({ model: event.target.value })} /></label>
    <small id={helpId} className={connection.modelError ? 'warning' : 'muted'}>{connection.modelError ||
      'Use the suggested model or enter another model ID. A newly selected provider starts with its suggested ID and empty options. Changing the ID within a provider keeps the visible options.'}</small>
  </>;
  return <fieldset className="ai-connection" disabled={disabled} aria-label="Provider configuration">
    <label>Provider<select name="provider" aria-label="Provider" value={provider} onChange={event => select(event.target.value as Provider)}>
      {providerIds.map(value => <option key={value} value={value}>{providers[value].label}</option>)}
    </select></label>
    {custom && <>{baseUrl}<small className="muted">Use a trusted HTTPS endpoint that accepts browser requests. Authorize it on each device before using AI.</small></>}
    <details className="card provider-help" open={showHelp || undefined}>
      <summary><Icon name="chevron" />{custom ? 'Get a key for your endpoint' : `Get a key from ${providers[provider].label}`}</summary>
      {help ? <>
        <a href={help.url} target="_blank" rel="noopener noreferrer">{help.link}<span aria-hidden="true"> ↗</span></a>
        <ol>{help.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
      </> : <p>Get a key from the provider you selected and enter its documented Chat Completions base URL. The endpoint must allow browser requests with Authorization and Content-Type headers.</p>}
    </details>
    {configured && draft.replacement === undefined && !draft.remove ? <div className="configured-key">
      <strong>API key</strong>
      <button type="button" className="outline" onClick={() => update({ replacement: '' })}>Configured · Replace</button>
    </div> : <label>API key<input name="provider-api-key" type="password" autoComplete="off" spellCheck={false} autoCapitalize="none"
        placeholder={configured && !draft.remove ? 'Leave blank to keep saved key' : undefined}
        aria-invalid={Boolean(connection.keyError)} aria-describedby={connection.keyError ? `${helpId}-key` : undefined}
        value={draft.replacement ?? ''} onChange={event => update({ replacement: event.target.value, remove: false })} /></label>}
    {allowRemoval && connection.canRemove && (draft.remove
      ? <button type="button" className="guide-link" onClick={() => update({ remove: false, replacement: undefined })}>Keep saved key</button>
      : <button type="button" className="guide-link" onClick={() => update({ remove: true, replacement: undefined })}>Remove key on save</button>)}
    {draft.remove && <small className="muted">The saved key will be removed when you save settings.</small>}
    {connection.keyError && <small id={`${helpId}-key`} className="warning">{connection.keyError}</small>}
    <small className="muted">AI replies may cost money. When you use AI, relevant story text goes to your selected provider. Your key is stored in your encrypted vault.</small>
    {!custom && <label><span id={`${helpId}-recommended`}>{providers[provider].label} recommended models</span>
      <select name="recommended-model" aria-labelledby={`${helpId}-recommended`}
      value={selected?.id ?? ''} aria-describedby={selected?.privacy ? `${helpId}-privacy` : undefined}
      onChange={event => update({ model: event.target.value })}>
      <option value="" disabled>Other model ID</option>
      {provider === 'hypercove' ? <>
        {hypercovePrivacyGroups.map(group => <optgroup key={group} label={group}>
          {models.filter(model => model.privacy === group).map(modelOption)}
        </optgroup>)}
        {models.filter(model => !model.privacy).map(modelOption)}
      </> : models.map(modelOption)}
    </select></label>}
    {compact && !custom ? <details className="card provider-help">
      <summary><Icon name="chevron" />Endpoint and model ID</summary>
      {baseUrl}{modelId}
    </details> : <>{!custom && baseUrl}{modelId}</>}
    <label>Writing prompt
      <select name="writing-prompt" aria-describedby={`${helpId}-prompt`} value={promptChoice}
        onChange={event => connection.setPromptOverride(event.target.value as WritingPromptChoice)}>
        {promptChoice === 'previous' && <option value="previous" disabled>{previousWritingPromptLabel}</option>}
        {Object.entries(writingPromptLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <small className="muted" id={`${helpId}-prompt`} role="status">
      {prompt === 'previous' ? `Using your previous prompt until you choose a replacement. ${suggestion} is suggested for this model.` :
        prompt === advice.recommended ? `Using ${suggestion} for this model.` : `Using ${writingPromptLabels[prompt]}. ${suggestion} is suggested for this model.`}
    </small>
    {updateSuggestion && <button type="button" className="guide-link" onClick={() => connection.setPromptOverride('recommended')}>Use updated suggestion</button>}
    <small className="muted">{advice.note}</small>
    {advice.warning && <small role="status" className="warning">{advice.warning} Catalog checked {catalogDate}.</small>}
    <details className="card writing-prompt-help">
      <summary>What does each prompt optimize for?</summary>
      <ul>
        <li><strong>Standard</strong> focuses on clear scene progression, continuity and keeping your character’s decisions in your hands. Start here for a familiar, consistent approach.</li>
        <li><strong>Guided</strong> gives more direction on prose, pacing and character voice. Try it when replies feel thin or characters sound alike.</li>
        <li><strong>Selective</strong> focuses on how characters listen, choose and respond to consequences. It leaves more room for the model to set the length and rhythm of each reply.</li>
        <li><strong>Recommended for this model</strong> picks a starting point when you change provider or model. Some suggestions are estimates. You can choose any prompt yourself.</li>
      </ul>
      <p>This setting applies across your stories and generators. Guided and Selective support Narrative style. Switching to Standard keeps your saved styles for later.</p>
    </details>
    {selected?.privacy && <small id={`${helpId}-privacy`} className="muted">
      Hypercove lists {selected.label} as {selected.privacy}.{' '}
      <a href={hypercovePrivacyCatalog.url} target="_blank" rel="noopener noreferrer">Provider catalog</a>
      {' '}checked {hypercovePrivacyCatalog.date}.
    </small>}
    <details className="card provider-help advanced-parameters">
      <summary><Icon name="chevron" />Advanced model parameters (optional)</summary>
      <label>Generation parameters (JSON)<textarea name="generation-parameters" rows={4} spellCheck={false} autoCapitalize="none" autoComplete="off"
        placeholder="{}" aria-invalid={Boolean(connection.parameterError)} aria-describedby={`${helpId}-parameters`}
        value={draft.parameters} onChange={event => update({ parameters: event.target.value })} /></label>
      <small id={`${helpId}-parameters`} className="muted">Leave empty for defaults. Your provider and model determine which parameters work. {reasoningRecommendation}</small>
      {selected?.reasoningEfforts ? <small className="muted">This model always reasons. With no reasoning options, requests use Low.</small>
        : provider === 'hypercove' && <small className="muted">For Flash 3.5 and Pro 3.5, the app defaults to reasoning off. Pro uses its highest effort whenever reasoning is on.</small>}
      <label>Maximum parallel analysis requests<input name="parallel-analysis" type="number" min={1} max={maxParallelAnalysis} step={1}
        placeholder={String(defaultParallelAnalysis)} value={draft.parallelAnalysis} aria-describedby={`${helpId}-parallel`}
        onChange={event => update({ parallelAnalysis: event.target.value })} /></label>
      <small id={`${helpId}-parallel`} className="muted">Defaults to {defaultParallelAnalysis}. Use 1 to send Background, Source Preparation and Organize notes requests one at a time.</small>
    </details>
    {connection.parameterError && <small className="warning" role="status">{connection.parameterError}</small>}
    {custom && connection.endpoint && <div className="custom-endpoint">
      <small>POST to <code>{connection.endpoint}</code></small>
      <small role="status">{connection.authorized ? 'Authorized on this device' : connection.draftApproved
        ? 'Authorized for this draft. Save to keep authorization on this device.' : 'Authorization required on this device'}</small>
      {connection.authorized || connection.draftApproved || (connection.authorizationError && !connection.revokeSaved)
        ? <button type="button" className="outline" onClick={connection.revoke}>Revoke authorization</button>
        : null}
      {!connection.authorized && !connection.draftApproved &&
        <button type="button" className="outline" disabled={!valid || testing} onClick={() => connection.requestConsent(false)}>Authorize endpoint</button>}
    </div>}
    {connection.revokeSaved && <button type="button" className="outline" onClick={connection.revokeSaved}>Revoke saved endpoint authorization</button>}
    {connection.authorizationError && <small className="warning" role="alert">{connection.authorizationError}</small>}
    <div className="ai-test">
      <div className="actions">
        <button type="button" className="outline" disabled={!valid || testing} onClick={test}>{testing ? 'Testing…' : 'Test'}</button>
        {testing && <button type="button" onClick={() => stopTest('Test cancelled.')}>Cancel test</button>}
      </div>
      <small className="muted">Sends one short nonstreaming request and checks the JSON reply. No story text is sent.</small>
      <div role="status" aria-label="AI connection test result">{result}</div>
    </div>
    <small className="muted">An eligible saved reply can send one additional Situation marker request containing adjacent retained prose.</small>
    {connection.consent && !disabled && <AuthorizeCustom consent={connection.consent} close={() => stopTest()} confirm={connection.confirmConsent} />}
  </fieldset>;
}
