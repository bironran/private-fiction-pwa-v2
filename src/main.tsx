import { environment } from './environment';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { App } from './App';
import { LocalDatabase, Repository, activityKey, databaseName } from './repository';
import { Session } from './session';
import { authorizeDrive, driveAccessToken, driveClientId, driveConfigured, loadDriveOAuth } from './driveOAuth';
import { DriveFiles, type Locator } from './driveFiles';
import { SyncDiagnostics, syncFailure, type SyncContext } from './syncDiagnostics';
import { Dialog } from './ui';
import { Showcase, ShowcaseDialog } from './Showcase';
import { PreviewGuide } from './Guide';
import type { Activity } from './domain';
import type { DriveAuthorization } from './repository';
import './style.css';

declare const __APP_BUILT_AT__: string | null;

function formatBuildTime(instant: string, timeZone?: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', timeZoneName: 'short', timeZone,
  }).formatToParts(new Date(instant));
  const { hour, minute, month, day, year, timeZoneName } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${hour}:${minute} ${month}/${day}/${year} ${timeZoneName}`;
}

const BetaVault = environment.beta ? lazy(() => import('./BetaVault')) : undefined;
const betaPath = location.pathname === '/beta' || location.pathname.startsWith('/beta/');
const correctPath = betaPath === environment.beta;

const builtAt = __APP_BUILT_AT__;
const buildTimes = builtAt && { instant: builtAt, local: formatBuildTime(builtAt), utc: formatBuildTime(builtAt, 'UTC') };

async function writerLease(): Promise<{ readOnly: boolean; release: () => void }> {
  if (!navigator.locks) return { readOnly: false, release: () => {} };
  return new Promise((resolve, reject) => {
    navigator.locks.request(databaseName + '/writer', { ifAvailable: true }, lock => {
      if (!lock) { resolve({ readOnly: true, release: () => {} }); return; }
      return new Promise<void>(release => resolve({ readOnly: false, release }));
    }).catch(reject);
  });
}

function VaultGate() {
  const [local, setLocal] = useState<LocalDatabase>();
  const [vaultId, setVaultId] = useState<string | null>();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string>();
  const [deleted, setDeleted] = useState(false);
  const [restore, setRestore] = useState(false);
  const [driveReady, setDriveReady] = useState(false);
  const [cloud, setCloud] = useState<{ files: DriveFiles; authorization: DriveAuthorization; vaults: Locator[]; selected: string; context: SyncContext }>();
  const [active, setActive] = useState<{ session: Session; release: () => void; newVault?: boolean }>();
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const passphrase = useRef<HTMLInputElement>(null);
  const existing = Boolean(vaultId);
  const discovering = vaultId === null && !restore;
  useEffect(() => {
    void LocalDatabase.open().then(async db => { setVaultId((await db.header())?.vault ?? null); setLocal(db); })
      .catch(() => setError('This browser could not open encrypted local storage.'));
  }, []);

  async function unlock(event: FormEvent) {
    event.preventDefault();
    if (!local || working) return;
    setError('');
    setDeleted(false);
    if (!existing && password !== confirmation) {
      setError('Enter the same passphrase twice.');
      return;
    }
    setWorking(true);
    let release: (() => void) | undefined;
    try {
      const lease = await writerLease();
      release = lease.release;
      const current = (await local.header())?.vault ?? null;
      if (current !== vaultId) {
        setVaultId(current);
        setPassword(''); setConfirmation('');
        setError('The local vault changed in another tab. Check the current vault before trying again.');
        return;
      }
      if (!existing && lease.readOnly) throw new Error('Another tab is opening this vault. Try again when it finishes.');
      const repository = existing ? await Repository.unlock(local, password) : await Repository.create(local, password);
      if (!existing) setVaultId((await local.header())?.vault ?? null);
      repository.observeSync();
      const session = new Session(repository, await repository.globals(), await repository.read<Activity>(activityKey), undefined, lease.readOnly, undefined, Boolean(navigator.locks));
      setPassword(''); setConfirmation('');
      setActive({ session, release, newVault: !existing });
      release = undefined;
      if (existing) void session.reconnectDriveOnOpen();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The vault could not be opened.');
    } finally { release?.(); setWorking(false); }
  }

  async function deleteVault() {
    if (!local || !deleteTarget || working) return;
    setWorking(true);
    setError('');
    let release: (() => void) | undefined;
    try {
      const lease = await writerLease();
      release = lease.release;
      if (lease.readOnly) throw new Error('Another tab is using this vault. Lock it there or close that tab, then try again.');
      if (await local.deleteVault(deleteTarget)) {
        setVaultId(null);
        setDeleted(true);
      } else {
        setVaultId((await local.header())?.vault ?? null);
        setError('The local vault changed in another tab. Check the current vault before trying again.');
      }
      setPassword(''); setConfirmation('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The local vault could not be deleted.');
    } finally {
      release?.();
      setDeleteTarget(undefined);
      setWorking(false);
    }
  }

  async function connectForRestore() {
    setWorking(true);
    setError('');
    let files: DriveFiles | undefined;
    const diagnostics = new SyncDiagnostics();
    const context = diagnostics.begin('restore');
    diagnostics.record(context, { phase: 'connection', outcome: 'started' });
    try {
      const authorization = await authorizeDrive();
      files = new DriveFiles(driveAccessToken(authorization), undefined, diagnostics);
      diagnostics.record(context, { phase: 'connection', outcome: 'observed' });
      const vaults = await files.list('header', undefined, context);
      if (!vaults.length) throw new Error('No v2 vault was found in this Google account');
      setCloud({ files, authorization, vaults, selected: vaults[0].file, context });
    } catch (error) {
      files?.close();
      diagnostics.clear();
      setError(error instanceof Error ? error.message : 'Google Drive is unavailable');
    } finally { setWorking(false); }
  }

  async function restoreVault(event: FormEvent) {
    event.preventDefault();
    const target = cloud?.vaults.find(vault => vault.file === cloud.selected);
    if (!local || !cloud || !target || working) return;
    setWorking(true);
    setError('');
    let release: (() => void) | undefined;
    try {
      const lease = await writerLease();
      release = lease.release;
      if (lease.readOnly || await local.header()) throw new Error('A vault is already open or saved in this browser');
      const { DriveSync } = await import('./driveSync');
      const { repo, sync } = await DriveSync.restore(local, password, cloud.files, target, cloud.context);
      const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), undefined, false, sync);
      if (driveClientId) await repo.saveDriveAuthorization(driveClientId, cloud.authorization);
      setVaultId(target.vault);
      setRestore(false);
      setCloud(undefined);
      setPassword('');
      setActive({ session, release });
      release = undefined;
      void session.syncNow(cloud.context);
    } catch (error) {
      cloud.files.diagnostics?.record(cloud.context, { phase: 'authenticate', ...syncFailure(error, 'authentication') });
      setError(error instanceof Error ? error.message : 'The Drive vault could not be restored');
    } finally { release?.(); setWorking(false); }
  }

  async function lock() {
    if (!active || working) return;
    setWorking(true);
    const unsaved = await active.session.lock();
    active.release();
    setActive(undefined);
    setWorking(false);
    setError(unsaved ? 'Check your most recent drafts and edits. A local operation needed attention when the vault locked.' : '');
  }

  if (active) return <App session={active.session} lock={lock} newVault={active.newVault} />;
  const gateForm = restore && vaultId === null
    ? <form className="gate-card" onSubmit={restoreVault}>
      <h1>{environment.beta ? 'Open your Beta Drive vault' : 'Open your Drive vault'}</h1>
      {cloud ? <>
        <label>Vault<select name="drive-vault" value={cloud.selected} onChange={event => setCloud({ ...cloud, selected: event.target.value })}>
          {cloud.vaults.map(vault => <option key={vault.file} value={vault.file}>Vault {vault.vault.slice(0, 8)} · {vault.updated.slice(0, 10)}</option>)}
        </select></label>
        <label>Vault passphrase<input name="vault-passphrase" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
        <button className="primary" disabled={working || !local}>Unlock Drive vault</button>
      </> : <button type="button" className="primary" disabled={!driveReady || working} onClick={() => void connectForRestore()}>Choose Google account</button>}
      {error && <p role="alert" className="warning">{error}</p>}
      <button type="button" disabled={working} onClick={() => {
        cloud?.files.close(); cloud?.files.diagnostics?.clear(); setCloud(undefined); setRestore(false); setPassword(''); setError('');
      }}>Back</button>
    </form>
    : <form className="gate-card" onSubmit={unlock}>
      <div className="wordmark" aria-hidden="true">pf.</div>
      {discovering ? <h2>{environment.name}</h2> : <h1>{environment.name}</h1>}
      {buildTimes && <small className="build-time">Built <time dateTime={buildTimes.instant}>
        <span>{buildTimes.local}</span>{' '}<span>({buildTimes.utc})</span>
      </time></small>}
      <p>{vaultId === undefined ? 'Opening local storage…' : existing ? 'Unlock your writing vault.' : 'Create an encrypted vault on this device.'}</p>
      <label>Vault passphrase<input ref={passphrase} name="vault-passphrase" type="password" autoComplete={existing ? 'current-password' : 'new-password'} value={password} onChange={event => setPassword(event.target.value)} required /></label>
      {vaultId === null && <label>Confirm passphrase<input name="vault-confirmation" type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} required /></label>}
      <button className="primary" disabled={!local || working}>{working && !deleteTarget ? 'Opening…' : existing ? 'Unlock' : 'Create vault'}</button>
      {!environment.beta && vaultId && <button type="button" className="warning" disabled={working} onClick={() => setDeleteTarget(vaultId)}>Delete vault</button>}
      {driveConfigured && vaultId === null && <button type="button" disabled={working} onClick={() => {
        setError(''); setDeleted(false); setPassword(''); setRestore(true);
        void loadDriveOAuth().then(() => setDriveReady(true), error => setError(error.message));
      }}>Open an existing Google Drive vault…</button>}
      {error && <p role="alert" className="warning">{error}</p>}
      {deleted && <p role="status">The local vault was deleted.</p>}
    </form>;

  return <div className="gate">
    <main className={discovering ? 'gate-main gate-main-discovery' : 'gate-main'}>
      {discovering && <Showcase startLabel="Start using Private Fiction" start={() => passphrase.current?.focus()} />}
      <div className="gate-entry">
        {gateForm}
        {BetaVault && local && !restore && vaultId !== undefined && <Suspense fallback={null}>
          <BetaVault local={local} vault={vaultId} changed={() => {
            void local.header().then(header => setVaultId(header?.vault ?? null));
            setPassword(''); setConfirmation(''); setError('');
          }} />
        </Suspense>}
        {!discovering && !restore && <button type="button" className="guide-link" aria-haspopup="dialog"
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            setShowcaseOpen(true);
          }}>Discover Private Fiction</button>}
        {!restore && <button type="button" className="guide-link" aria-haspopup="dialog"
          onClick={() => setGuideOpen(true)}>Guide</button>}
      </div>
    </main>
    <footer className="gate-footer">
      <nav aria-label="Private Fiction information">
        <a href={environment.base + 'info/about.html'}>About</a>
        <a href={environment.base + 'info/privacy.html'}>Privacy Policy</a>
        <a href={environment.base + 'info/terms.html'}>Terms of Usage</a>
      </nav>
    </footer>
    {showcaseOpen && <ShowcaseDialog close={() => setShowcaseOpen(false)}
      startLabel={existing ? 'Unlock your vault' : 'Start using Private Fiction'} start={() => {
        setShowcaseOpen(false);
        requestAnimationFrame(() => passphrase.current?.focus());
      }} />}
    {guideOpen && <PreviewGuide close={() => setGuideOpen(false)} />}
    {deleteTarget && <Dialog title="Delete vault from this browser?" className="vault-delete" close={() => { if (!working) setDeleteTarget(undefined); }}>
      <p>This permanently removes your local vault, including drafts and any writing that hasn’t synced. Any Google Drive copy and exported backups are kept.</p>
      <div className="actions">
        <button type="button" disabled={working} onClick={() => setDeleteTarget(undefined)}>Cancel</button>
        <button type="button" className="outline warning" disabled={working} onClick={() => void deleteVault()}>{working ? 'Deleting…' : 'Delete vault'}</button>
      </div>
    </Dialog>}
  </div>;
}

createRoot(document.getElementById('root')!).render(correctPath ? <VaultGate /> : <p role="alert">This app was served at the wrong path. Open its installed address online.</p>);
if (correctPath && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register(environment.base + 'sw.js', { scope: environment.base }).catch(() => {}); });
}
