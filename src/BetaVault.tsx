import { useRef, useState, type FormEvent } from 'react';
import { Dialog, download } from './ui';
import { copyDestinationIdentity, copyVault, type CopyPreview } from './betaCopy';
import type { LocalDatabase } from './repository';

const labels = { 'to-beta': 'Copy main vault to beta', 'to-main': 'Copy beta vault to main', clear: 'Clear local beta vault' };
type Action = keyof typeof labels;

export default function BetaVault({ local, vault, changed }: {
  local: LocalDatabase; vault: string | null; changed: () => void;
}) {
  const [action, setAction] = useState<Action>();
  const [destination, setDestination] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<CopyPreview>();
  const [saved, setSaved] = useState(false);
  const [offered, setOffered] = useState(false);
  const answer = useRef<(confirmed: boolean) => void>(undefined);
  const available = Boolean(navigator.locks);
  const close = () => {
    if (preview) answer.current?.(false);
    else if (!busy) setAction(undefined);
  };
  async function start(next: Action) {
    setBusy(true);
    setError('');
    try {
      setDestination(next === 'clear' ? vault ?? undefined : await copyDestinationIdentity(next));
      setAction(next);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || busy) return;
    const form = new FormData(event.currentTarget);
    const sourcePassword = String(form.get('source') ?? '');
    const targetPassword = String(form.get('target') ?? '');
    if (action !== 'clear' && !destination && targetPassword !== form.get('confirm')) {
      setError('Enter the same destination passphrase twice.');
      return;
    }
    event.currentTarget.reset();
    setError('');
    setBusy(true);
    try {
      if (action === 'clear') {
        await navigator.locks.request(local.db.name + '/writer', { ifAvailable: true }, async lock => {
          if (!lock) throw new Error('Lock or close the beta vault in the other tab and try again.');
          const header = await local.header();
          if (!destination || header?.vault !== destination) throw new Error('The beta vault changed. Reopen the dialog.');
          if (!await local.deleteVault(destination)) throw new Error('The beta vault changed.');
        });
        changed();
      } else {
        const copied = await copyVault(action, sourcePassword, targetPassword, destination, details => new Promise(resolve => {
          answer.current = confirmed => {
            answer.current = undefined;
            setPreview(undefined);
            resolve(confirmed);
          };
          setOffered(false);
          setSaved(false);
          setPreview(details);
        }));
        if (copied) changed();
      }
      setAction(undefined);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const from = action === 'to-main' ? 'beta' : 'main';
  const to = action === 'to-main' ? 'main' : 'beta';
  return <>
    <section className="gate-card beta-management" aria-labelledby="beta-management-heading">
      <h2 id="beta-management-heading">Beta vault management</h2>
      {!available && <p>This browser does not support writer locks. Use encrypted export and import to move writing.</p>}
      {(Object.entries(labels) as [Action, string][]).map(([key, label]) =>
        <button key={key} type="button" disabled={!available || busy || (key === 'clear' && !vault)} onClick={() => void start(key)}>{label}…</button>)}
      <a href="/">Open main</a>
      {!action && error && <p role="alert">{error}</p>}
    </section>
    {action && <Dialog title={labels[action]} close={close}>
      {action === 'clear' ? <p>This permanently clears this device’s beta vault and drafts. You can still restore an existing beta vault from Google Drive.</p> :
        <p>{destination ? `This replaces the saved local ${to} library.` : `This creates a local ${to} vault.`} The snapshot gets a new vault identity and starts disconnected. Both Drive vaults and other devices stay as they are. Check other devices for unsynced writing before continuing.</p>}
      {preview ? <>
        <p>Copy {preview.sourceCount} saved stories and generators. Replace {preview.destinationCount} in {to}.</p>
        {preview.skippedTitles.length > 0 && <div className="warning" role="status">
          <p>The copy will skip {preview.skippedTitles.length} {preview.skippedTitles.length === 1 ? 'item' : 'items'} because saved data is unavailable on this device.</p>
          <p>{preview.skippedTitles.map(title => `“${title}”`).join(', ')}</p>
        </div>}
        <p>The copy includes accepted distilled Background. Described conditions ask before activating in the copy. Generator source collections, analysis and candidates stay in the originating vault.{destination && ' Replacing the destination vault clears any local source preparation saved there.'}</p>
        <p>{action === 'to-beta' ? 'Saved main API keys are included in the encrypted beta vault. Custom endpoints require approval in beta.'
          : destination ? 'The main vault keeps its current settings and API keys.' : 'The new main vault starts with default settings and no API keys.'}</p>
        {preview.backup && <>
          <p>The recovery backup contains saved writing and compatible Memory. It uses the destination passphrase and excludes AI keys and sync history.</p>
          <button type="button" onClick={() => {
            download('destination-recovery.pfbackup', preview.backup!);
            setOffered(true);
          }}>Download destination recovery backup</button>
          <label className="check"><input type="checkbox" disabled={!offered} checked={saved} onChange={e => setSaved(e.target.checked)} /> I saved the encrypted recovery backup</label>
        </>}
        <div className="actions">
          <button type="button" onClick={close}>Cancel</button>
          <button type="button" className="outline warning" disabled={Boolean(preview.backup && !saved)} onClick={() => answer.current?.(true)}>
            {destination ? 'Replace' : 'Create'} local {to} vault
          </button>
        </div>
      </> : <form onSubmit={submit}>
        {action !== 'clear' && <>
          <label>{from === 'main' ? 'Main' : 'Beta'} vault passphrase
            <input name="source" type="password" autoComplete="current-password" required disabled={busy} />
          </label>
          <label>{destination ? 'Destination passphrase' : 'New destination passphrase'}
            <input name="target" type="password" autoComplete={destination ? 'current-password' : 'new-password'} required disabled={busy} />
          </label>
          {!destination && <label>Confirm new destination passphrase<input name="confirm" type="password" autoComplete="new-password" required disabled={busy} /></label>}
        </>}
        <button type="submit" disabled={busy} className={action === 'clear' ? 'outline warning' : 'primary'}>
          {busy ? 'Working…' : action === 'clear' ? labels.clear : 'Review copy'}
        </button>
      </form>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
  </>;
}
