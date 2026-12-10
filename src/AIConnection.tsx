import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { defaultProviderModels, type Provider, type Settings } from './domain';
import { Icon } from './Icon';
import { testAIConnection } from './provider';
import type { Session } from './session';

const providers = {
  venice: {
    label: 'Venice', link: 'Create a Venice API key', url: 'https://venice.ai/settings/api',
    steps: [
      <>Sign in and choose <strong>Generate New API Key</strong>.</>,
      <>Name it Private Fiction and choose <strong>Inference Only</strong>.</>,
      <>Generate and copy the key. You can set an expiration or consumption limit.</>,
    ],
  },
  openrouter: {
    label: 'OpenRouter', link: 'Create an OpenRouter API key', url: 'https://openrouter.ai/settings/keys',
    steps: [
      <>Sign in and open API keys in your workspace.</>,
      <>Create a regular inference API key named Private Fiction. Leave management access disabled.</>,
      <>Create and copy the key. You can set a key limit or expiration.</>,
    ],
  },
  huggingface: {
    label: 'Hugging Face', link: 'Create a Hugging Face token', url: 'https://huggingface.co/settings/tokens',
    steps: [
      <>Sign in and create a <strong>Fine-grained</strong> token named Private Fiction.</>,
      <>Under Inference, enable <strong>Make calls to Inference Providers</strong>.</>,
      <>Create and copy the token. Leave repository write and administration permissions off.</>,
    ],
  },
} satisfies Record<Provider, { label: string; link: string; url: string; steps: ReactNode[] }>;

type ProviderDraft = { model: string; replacement?: string; remove?: boolean };

export function useAIConnection(session: Session) {
  const current = session.snapshot.globals.settings;
  const [baseline, setBaseline] = useState(current);
  const [provider, setProvider] = useState(baseline.model.provider);
  const [drafts, setDrafts] = useState<Partial<Record<Provider, ProviderDraft>>>({});
  const [result, setResult] = useState('');
  const [testing, setTesting] = useState(false);
  const pending = useRef<AbortController | undefined>(undefined);
  const abort = useCallback(() => {
    pending.current?.abort();
    pending.current = undefined;
  }, []);
  const stopTest = useCallback((message = '') => {
    abort();
    setTesting(false);
    setResult(message);
  }, [abort]);
  useLayoutEffect(() => abort, [abort]);

  const draft = drafts[provider] ?? { model: provider === baseline.model.provider ? baseline.model.id : defaultProviderModels[provider] };
  const model = { provider, id: draft.model.trim() };
  const configuredKey = current.keys[provider]?.trim();
  const replacement = draft.replacement?.trim();
  const key = draft.remove ? '' : replacement || configuredKey || '';
  useLayoutEffect(() => {
    stopTest();
  }, [configuredKey, stopTest]);

  function update(next: Partial<ProviderDraft>) {
    stopTest();
    setDrafts({ ...drafts, [provider]: { ...draft, ...next } });
  }
  function reset() {
    stopTest();
    const saved = session.snapshot.globals.settings;
    setBaseline(saved);
    setProvider(saved.model.provider);
    setDrafts({});
  }
  function apply(settings = baseline): Settings {
    const keys = { ...settings.keys };
    if (draft.remove) delete keys[provider];
    else if (replacement) keys[provider] = replacement;
    return { ...settings, model, keys };
  }
  async function test() {
    if (pending.current || !model.id || !key || session.readOnly || session.lockSignal.aborted) return;
    const controller = pending.current = new AbortController();
    setTesting(true);
    setResult('Testing…');
    const message = await testAIConnection(model, key, AbortSignal.any([controller.signal, session.lockSignal]));
    if (pending.current !== controller || session.lockSignal.aborted) return;
    pending.current = undefined;
    setTesting(false);
    setResult(message);
  }
  return {
    baseline, provider, draft, configured: Boolean(configuredKey), valid: Boolean(model.id && key), testing, result,
    select: (next: Provider) => { stopTest(); setProvider(next); },
    update, apply, reset, stopTest, test, abort,
  };
}

export function AIConnection({ connection, disabled, showHelp = false, allowRemoval = false }: {
  connection: ReturnType<typeof useAIConnection>; disabled?: boolean; showHelp?: boolean; allowRemoval?: boolean;
}) {
  const { provider, draft, configured, valid, testing, result, select, update, test, stopTest } = connection;
  const help = providers[provider];
  const helpId = useId();
  return <fieldset className="ai-connection" disabled={disabled} aria-label="Provider configuration">
    <label>Provider<select name="provider" aria-label="Provider" value={provider} onChange={event => select(event.target.value as Provider)}>
      {Object.entries(providers).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <details className="card provider-help" open={showHelp || undefined}>
      <summary><Icon name="chevron" />Get a key from {help.label}</summary>
      <a href={help.url} target="_blank" rel="noopener noreferrer">{help.link}<span aria-hidden="true"> ↗</span></a>
      <ol>{help.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
    </details>
    <label>Model ID<input name="model-id" aria-describedby={helpId} autoComplete="off" spellCheck={false} autoCapitalize="none"
      value={draft.model} onChange={event => update({ model: event.target.value })} /></label>
    <small id={helpId} className="muted">You can use the suggested model or enter another model ID.</small>
    {configured && draft.replacement === undefined && !draft.remove ? <div className="configured-key">
      <strong>API key</strong>
      <button type="button" className="outline" onClick={() => update({ replacement: '' })}>Configured · Replace</button>
    </div> : <>
      <label>API key<input name="provider-api-key" type="password" autoComplete="off" spellCheck={false} autoCapitalize="none"
        placeholder={configured && !draft.remove ? 'Leave blank to keep saved key' : undefined}
        value={draft.replacement ?? ''} onChange={event => update({ replacement: event.target.value, remove: false })} /></label>
      {allowRemoval && configured && (draft.remove
        ? <button type="button" className="guide-link" onClick={() => update({ remove: false, replacement: undefined })}>Keep saved key</button>
        : <button type="button" className="guide-link" onClick={() => update({ remove: true, replacement: undefined })}>Remove key on save</button>)}
      {draft.remove && <small className="muted">The saved key will be removed when you save settings.</small>}
    </>}
    <div className="ai-test">
      <div className="actions">
        <button type="button" className="outline" disabled={!valid || testing} onClick={() => void test()}>{testing ? 'Testing…' : 'Test'}</button>
        {testing && <button type="button" onClick={() => stopTest('Test cancelled.')}>Cancel test</button>}
      </div>
      <small className="muted">Sends one short AI request. No story text is sent.</small>
      <div role="status" aria-label="AI connection test result">{result}</div>
    </div>
    <small className="muted">Your API key is stored in your encrypted vault. When you use AI features, relevant story content is sent to your selected AI provider. AI usage may incur charges.</small>
  </fieldset>;
}
