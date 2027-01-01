import { usageTotals } from './usageSummary';
import { IdeaEditor } from './IdeaEditor';
import { PlannedSceneEditor, SceneDiscussion, SceneEditor, SceneLinkEditor } from './SceneEditor';
import { environment } from './environment';
import { acceptedBriefSourceStatus, briefTokens, sourceTokens } from './background';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { characterNameKey, conversationModes, coveredMemory, defaultParticipation, eligibleVersions, memoryParts, foundationFields, id, partnershipVoiceProblem, ideaModes, same, samples, storyVoices, uniqueTitle, viewpoints, type Entry, type Participation, type Settings, type Source, type Workspace } from './domain';
import { formatDiagnosticRequest, type Trace } from './diagnostics';
import type { CreationIntent, NewSourceDraft, Panel } from './Panes';
import { MaterialEditorDialog } from './MaterialEditor';
import { RememberedDetails, RewriteDirections } from './PlanningReview';
import { actionFor, replaceDocument } from './planning';
import type { MaterialField } from './domain';
import type { Session } from './session';
import { AIConnection, useAIConnection } from './AIConnection';
import { CharacterCardDialog } from './CharacterCardDialog';
import { DriveConnection } from './DriveConnection';
import { Guide } from './Guide';
import { RedditLink } from './RedditLink';
import { ShowcaseDialog } from './Showcase';
import { FocalCharacterFields, NarrationFields } from './PartnershipFields';
import { importanceLabels, importanceRank, type Importance } from './participation';
import { showStorySetup, storySetupRevision } from './preparationState';
import { sourceKey } from './repository';
import type { Transfer } from './transfer';
import { Dialog, download, shortcuts } from './ui';
import { SyncDiagnosticsPanel } from './SyncDiagnosticsPanel';
import { WritingInstructionsDialog } from './WritingInstructionsDialog';
import { NarrativeStyleDialog } from './NarrativeStyleDialog';
import { narrativeStyleLabel } from './narrativeStyle';
import { savedWritingInstructions } from './writingPrompts';

type Props = { panel: Panel; open: (panel: Panel) => void; drill: (panel: Panel, creationParent?: Extract<Panel, { kind: 'new' }>) => void;
  close: () => void; backToOpening: () => void; materialSaved: (field: MaterialField) => void; session: Session; title?: string;
  currentWorkspace?: Workspace; previewWorkspace?: Workspace; lock: () => Promise<void>; switchWorkspace: (workspace: Workspace) => void; onCreated: (scope: string, after?: Panel, intent?: CreationIntent) => void };
const button = (label: string, disabled = false) => <button type="submit" className="primary" disabled={disabled}>{label}</button>;
const field = (data: FormData, name: string) => data.get(name)?.toString() ?? '';



function DriveControls({ session }: { session: Session }) {
  const [purge, confirmPurge] = useState<{ entries: Entry[]; all: boolean }>();
  const [purgeComplete, setPurgeComplete] = useState(false);
  const purgeResult = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (purgeComplete) purgeResult.current?.focus();
  }, [purgeComplete]);
  const { driveConflicts, globals, source } = session.snapshot;
  const settingsConflict = driveConflicts['1'];
  const entry = globals.entries.find(entry => entry.id === source?.id);
  const storyConflict = entry && driveConflicts[sourceKey(entry.id)];
  const removed = globals.entries.filter(entry => entry.deleted && entry.drivePurge !== 'complete');
  function requestPurge(entries: Entry[], all = false) {
    setPurgeComplete(false);
    confirmPurge({ entries, all });
  }
  return <>
    <DriveConnection session={session} />
    {settingsConflict?.settings && <div className="card">
      <p>Two devices changed {settingsConflict.settings.join(', ')}. Choose which values to use where they differ.</p>
      <div className="actions">
        <button type="button" onClick={() => void session.chooseDriveSettings('local')}>Keep this device’s values</button>
        <button type="button" onClick={() => void session.chooseDriveSettings('remote')}>Use the other device’s values</button>
      </div>
    </div>}
    {storyConflict && entry && <div className="card">
      <p>Two versions were saved for {entry.title}.</p>
      <button type="button" onClick={() => void session.keepDriveVersion(entry, storyConflict.file)}>Open and keep a copy of the other version</button>
    </div>}
    {session.driveConnected && removed.length > 0 && <details><summary>Recover removed stories</summary>
      <div className="actions">
        <button type="button" className="outline warning" disabled={session.readOnly} onClick={() => requestPurge(removed, true)}>Purge all</button>
      </div>
      {removed.map(entry => <div className="card" key={entry.id}>
        <p>{entry.title}{entry.drivePurge === 'pending' && <small className="muted"> · Drive purge pending</small>}</p>
        <div className="actions">
          <button type="button" disabled={session.readOnly} onClick={() => void session.keepDriveVersion(entry)}>
            {entry.drivePurge ? 'Recover device copy' : 'Recover as a copy'}
          </button>
          <button type="button" className="outline warning" disabled={session.readOnly} onClick={() => requestPurge([entry])}>
            {entry.drivePurge ? 'Retry Drive purge' : 'Purge from Drive'}
          </button>
        </div>
      </div>)}
    </details>}
    {purgeComplete && <p className="muted" role="status" ref={purgeResult} tabIndex={-1}>Drive purge complete.</p>}
    {purge && <ConfirmLibraryAction title={purge.all ? 'Purge all removed items from Google Drive?' : 'Purge from Google Drive?'}
      action={purge.all ? 'Purge all from Drive' : 'Purge from Drive'} pending="Purging…" warning
      close={() => confirmPurge(undefined)} onConfirm={() => session.purgeFromDrive(purge.entries.map(entry => entry.id))} done={() => {
        confirmPurge(undefined);
        setPurgeComplete(true);
      }}>
      <p>{purge.all
        ? `This permanently deletes all Drive versions and automatic memory for ${purge.entries.length} removed ${purge.entries.length === 1 ? 'item' : 'items'}.`
        : `This permanently deletes all Drive versions and automatic memory for “${purge.entries[0].title}”.`}
        {' '}Copies saved on devices and exported backups remain.</p>
    </ConfirmLibraryAction>}
  </>;
}

function ConfirmLibraryAction({ title, action, pending, children, close, onConfirm, done = close, warning, disabled }: {
  title: string; action: string; pending: string; children: ReactNode; close: () => void; onConfirm: () => Promise<void>;
  done?: () => void; warning?: boolean; disabled?: boolean;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => { cancel.current?.focus(); }, []);
  async function confirm() {
    setWorking(true);
    setError('');
    try { await onConfirm(); done(); }
    catch (error) {
      setWorking(false);
      setError(error instanceof Error ? error.message : 'The action could not be completed.');
    }
  }
  return <Dialog title={title} close={() => { if (!working) close(); }}>
    {children}
    {error && <p className="warning" role="alert">{error}</p>}
    <div className="actions">
      <button type="button" ref={cancel} disabled={working} onClick={close}>Cancel</button>
      <button type="button" className={warning ? 'outline warning' : 'primary'} disabled={working || disabled}
        onClick={() => void confirm()}>{working ? pending : action}</button>
    </div>
  </Dialog>;
}

function RemoveSourceDialog({ session, entry, close, onRemoved }: {
  session: Session; entry: Entry; close: () => void; onRemoved?: () => void;
}) {
  return <ConfirmLibraryAction title="Remove from library?" action="Remove" pending="Removing…" disabled={session.readOnly}
    close={close} done={onRemoved} onConfirm={async () => {
      if (!await session.remove(entry)) throw new Error('The removal could not be saved.');
    }}>
    <p>Remove “{entry.title}” from your library? The saved content stays in storage. If you use Drive sync, the removal also applies to your other devices.</p>
  </ConfirmLibraryAction>;
}

function SettingsPanel({ session, close, lock, open, panel, currentWorkspace }: Props) {
  useEffect(() => {
    if (panel.kind === 'settings' && panel.driveData) document.getElementById('settings-data')?.scrollIntoView({ block: 'start' });
  }, [panel]);
  const recovery = panel.kind === 'settings' && panel.aiConnection;
  const connection = useAIConnection(session);
  const { baseline } = connection;
  const recoveryForm = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    if (!recovery) return;
    const form = recoveryForm.current;
    const field = connection.provider === 'custom' && connection.urlError
      ? form?.querySelector<HTMLElement>('[name="provider-base-url"]')
      : form?.querySelector<HTMLElement>('[name="provider-api-key"]') ??
        form?.querySelector<HTMLElement>('.custom-endpoint button') ??
        form?.querySelector<HTMLElement>('.configured-key button');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }, [recovery]);
  const [settings, setSettings] = useState<Settings>(() => structuredClone(baseline));
  const [editingInstructions, setEditingInstructions] = useState<string>();
  const [editingStyle, setEditingStyle] = useState<string>();
  const [removal, confirmRemoval] = useState<Entry>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const savedBackup = panel.kind === 'settings' && panel.savedBackup;
  const [backup, setBackup] = useState(Boolean(savedBackup));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const canSave = recovery ? connection.valid && (connection.provider !== 'custom' || connection.authorized || connection.draftApproved)
    : connection.validConfig || connection.draft.remove || !same(settings, baseline);
  const savingRef = useRef(false);
  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || session.readOnly || session.lockSignal.aborted || !canSave) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const saved = await connection.save(settings, setSaveError);
      if (saved && (!recovery || session.hasProvider())) close();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  const entries = session.snapshot.globals.entries.filter(item => !item.deleted);
  async function exportLibrary(one?: string) {
    setExporting(true); setExportError('');
    try {
      const stories = await session.exportStories(one);
      const secrets = session.providerSecrets;
      const { encodeLibrary, encodeTransfer } = await import('./transfer');
      if (one) download('private-fiction-v2-story.json', encodeTransfer(stories[0], secrets));
      else download('private-fiction-v2-library.json', encodeLibrary(stories, secrets));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'The export could not be saved.');
    } finally { setExporting(false); }
  }
  async function exportBackup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = field(form, 'backup-passphrase');
    setExportError('');
    if (password !== field(form, 'backup-confirmation')) { setExportError('Enter the same backup passphrase twice.'); return; }
    setExporting(true);
    try {
      const stories = await session.exportStories(form.has('backup-selection') ? session.snapshot.source?.id : undefined, form.has('backup-device-only'));
      if (!stories.length) throw new Error('There are no saved stories or generators to back up from this device.');
      const { encodeBackup } = await import('./transfer');
      const result = await encodeBackup(stories, password, session.providerSecrets);
      download('private-fiction-v2-backup.pfbackup', result);
      setBackup(false);
    } catch (error) { setExportError(error instanceof Error ? error.message : 'Unable to create the encrypted backup'); }
    finally { setExporting(false); }
  }
  const source = session.snapshot.source;
  const entry = session.snapshot.globals.entries.find(item => item.id === source?.id);
  const sections = [['AI connection', 'connection'], ['Writing partnership', 'partnership'], ['Privacy & lock', 'privacy'], ['Drive & data', 'data']] as const;
  if (recovery) return <Dialog title="Connect AI" className="connection-recovery" close={() => { if (!savingRef.current) close(); }}>
    <form ref={recoveryForm} onSubmit={saveSettings}>
      <div className="connection-fields">
        <AIConnection connection={connection} compact showHelp disabled={session.readOnly || saving} />
      </div>
      <div className="actions connection-footer">
        {saveError && <p className="warning" role="alert">{saveError}</p>}
        <button type="button" disabled={saving} onClick={close}>Cancel</button>
        {button(saving ? 'Saving…' : 'Save connection', session.readOnly || saving || !canSave)}
      </div>
    </form>
  </Dialog>;
  return <><Dialog title="Settings" heading="Writing, with a partner" className="workspace-dialog" close={close} headerAction={<RedditLink />}>
    <div className="settings-layout"><nav className="settings-nav" aria-label="Settings sections">
      {sections.map(([label, name]) => <button key={name} type="button" onClick={() => document.getElementById(`settings-${name}`)?.scrollIntoView({ block: 'start' })}>{label}</button>)}
      <hr />
      <button type="button" onClick={() => open({ kind: 'diagnostics' })}>Diagnostics</button>
      <button type="button" onClick={() => open({ kind: 'sync-diagnostics' })}>Sync diagnostics</button>
    </nav>
    <div className="settings-content">
    <form className="settings-form" onSubmit={saveSettings}>
      <section className="settings-section" id="settings-connection"><h3>AI connection</h3>
        {session.readOnly && <p className="muted">Open the editable tab to change or test the connection.</p>}
        <AIConnection connection={connection} disabled={session.readOnly || saving} allowRemoval />
      </section>
      <fieldset className="settings-section" disabled={session.readOnly || saving}><h3>Appearance</h3>
        <label className="settings-row"><span><strong>Theme</strong><small>Light, Dark or follow the device.</small></span><select name="theme" aria-label="Theme" value={settings.theme} onChange={event => setSettings({ ...settings, theme: event.target.value as Settings['theme'] })}>
          <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
        </select></label>
      </fieldset>
      <fieldset className="settings-section" disabled={session.readOnly || saving}><h3>Getting started</h3>
        <label className="settings-row check"><input type="checkbox" name="show-story-setup" checked={showStorySetup(settings)} onChange={event =>
          setSettings({ ...settings, newStorySetupDismissedRevision: event.target.checked ? undefined : storySetupRevision })} /> Show setup for new stories</label>
        <button type="button" className="outline" onClick={() => open({ kind: 'guide', entry: 'contents' })}>Open Guide</button>
      </fieldset>
      <fieldset className="settings-section" disabled={!session.continuity.available}><h3>This device</h3>
        <label className="settings-row check"><input name="resume-device" type="checkbox" checked={Boolean(session.continuity.value.resume)} onChange={event =>
          void session.setDeviceContinuity(event.target.checked, undefined, currentWorkspace)} />
          Resume the last open item after unlock</label>
        <label className="settings-row check"><input name="recover-unsent" type="checkbox" checked={Boolean(session.continuity.value.recovery)} onChange={event =>
          void session.setDeviceContinuity(undefined, event.target.checked)} /> Recover unsent drafts on this device</label>
        <p className="muted">Drafts are encrypted and stored only on this device. Recovery keeps drafts for up to 20 items. Turning it off clears those copies and keeps submitted retries.</p>
      </fieldset>
      {!source && <section className="settings-section" id="settings-partnership"><h3>Writing partnership</h3>
        <div className="settings-row"><span><strong>Coauthor personality</strong><small>Default for new stories and projects.</small></span>
          <button type="button" className="outline" onClick={() => open({ kind: 'personality' })}>Edit Coauthor personality</button></div>
      </section>}
      {source && <section className="settings-section" id="settings-partnership"><h3>{source.kind === 'story' ? 'This story’s partnership' : 'This generator’s partnership'}</h3>
        <div className="settings-row"><span><strong>POV &amp; character control</strong><small>Voice, tense and who writes each character.</small></span>
          <button type="button" className="outline" onClick={() => open({ kind: 'partnership' })}>Viewpoint &amp; agency · Review</button></div>
        <div className="settings-row"><span><strong>Coauthor personality</strong><small>{source.partnership.personality.definitions[source.partnership.personality.active]?.description}</small></span>
          <button type="button" className="outline" onClick={() => open({ kind: 'personality' })}>Edit Coauthor personality</button></div>
        <div className="settings-row"><span><strong>Story foundation</strong><small>Premise, characters, world rules and lasting direction.</small></span>
          <button type="button" className="outline" onClick={() => open({ kind: 'foundation' })}>Edit foundation</button></div>
        <div className="settings-row"><span><strong>Narrative style</strong><small>{narrativeStyleLabel(source.narrativeStyle)}</small></span>
          <button type="button" className="outline" aria-label={session.readOnly ? 'View narrative style' : 'Edit narrative style'} disabled={saving}
            onClick={() => setEditingStyle(source.id)}>{session.readOnly ? 'View' : 'Edit'}</button></div>
        {source.kind === 'story' && <div className="settings-row"><span><strong>Custom writing instructions</strong><small>{savedWritingInstructions(source.writingInstructions) ? 'Added' : 'None'}</small></span>
          <button type="button" className="outline" aria-label={session.readOnly ? 'View custom writing instructions' : 'Edit custom writing instructions'} disabled={saving}
            onClick={() => setEditingInstructions(source.id)}>{session.readOnly ? 'View' : 'Edit'}</button></div>}
      </section>}
      <fieldset className="settings-section" id="settings-privacy" disabled={session.readOnly || saving}><h3>Privacy &amp; lock</h3>
        <label className="settings-row">Lock after inactivity<select name="idle-minutes" value={settings.idleMinutes} onChange={event => setSettings({ ...settings, idleMinutes: Number(event.target.value) })}>
          {[1, 5, 15, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
        </select></label>
        <button type="button" className="outline" onClick={() => void lock()}>Lock vault</button>
        {environment.beta && <button type="button" className="outline" onClick={() => void lock()}>Lock and open Beta vault management</button>}
      </fieldset>
      {saveError && <p className="warning" role="alert">{saveError}</p>}
      <div className="actions settings-save">{button(saving ? 'Saving…' : connection.validConfig || !canSave ? 'Save settings' : 'Save other settings', session.readOnly || saving || !canSave)}</div>
    </form>
    <section className="settings-section settings-data" id="settings-data"><h3>Drive &amp; data</h3>
      <DriveControls session={session} />
      <small>Exports and backups include accepted distilled Background. Local source collections, analysis and unaccepted candidates stay on this device.</small>
      <div className="actions">
        <button type="button" className="outline" onClick={() => open({ kind: 'sync-diagnostics',
          ...(session.snapshot.driveError && session.syncDiagnostics.latestAttention()) })}>Sync diagnostics</button>
        <button type="button" className="outline" disabled={session.readOnly} onClick={() => open({ kind: 'import' })}>Import</button>
        {source && <button type="button" className="outline" disabled={exporting} onClick={() => void exportLibrary(source.id)}>Export story</button>}
        <button type="button" className="outline" disabled={!entries.length || exporting} onClick={() => void exportLibrary()}>{exporting ? 'Exporting…' : 'Export library'}</button>
        <button type="button" className="outline" disabled={!entries.length || exporting} onClick={() => setBackup(!backup)}>Export encrypted backup…</button>
      </div>
      {backup && <form className="card" onSubmit={event => void exportBackup(event)}>
        <p>Use this passphrase to open the backup on any device. The file includes saved writing, author decisions, and automatic Memory.</p>
        <label>Backup passphrase<input name="backup-passphrase" type="password" autoComplete="new-password" required /></label>
        <label>Confirm backup passphrase<input name="backup-confirmation" type="password" autoComplete="new-password" required /></label>
        {source && <label className="check"><input type="checkbox" name="backup-selection" /> Back up only this story or generator</label>}
        <label className="check"><input type="checkbox" name="backup-device-only" defaultChecked={savedBackup} /> Back up only data saved on this device</label>
        {savedBackup && <p className="muted">Includes readable saved data. You can copy unsaved edits separately.</p>}
        <small>This option excludes unsaved edits and stories available only on Drive.</small>
        {button(exporting ? 'Saving backup…' : 'Download encrypted backup', exporting)}
      </form>}
      {exportError && <p className="warning" role="alert">{exportError}</p>}
      {entry && !entry.deleted && <button type="button" disabled={session.readOnly} onClick={() => confirmRemoval(entry)}>Remove from library…</button>}
    </section>
    </div></div>
  </Dialog>
    {source && editingInstructions === source.id && <WritingInstructionsDialog key={source.id} session={session} source={source}
      close={() => setEditingInstructions(undefined)} />}
    {source && editingStyle === source.id && <NarrativeStyleDialog key={source.id} session={session} source={source}
      close={() => setEditingStyle(undefined)} settings={() => {
        setEditingStyle(undefined);
        requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('select[name="system-prompt-version"]')?.focus());
      }} />}
    {removal && <RemoveSourceDialog session={session} entry={removal} close={() => confirmRemoval(undefined)} onRemoved={close} />}
  </>;
}

function PersonalityPanel({ session, close }: Props) {
  const source = session.snapshot.source;
  const current = source?.partnership.personality ?? session.snapshot.globals.settings.personality;
  const currentParticipation = source ? source.partnership.participation : session.snapshot.globals.settings.participation;
  const [description, setDescription] = useState(current.definitions[current.active]?.description ?? '');
  const [preferences, setPreferences] = useState(currentParticipation ?? defaultParticipation);
  return <Dialog title="Coauthor personality" close={close}><form onSubmit={event => {
    event.preventDefault();
    const personality = { ...current, definitions: { ...current.definitions, [current.active]: { name: current.definitions[current.active]?.name ?? 'Coauthor', description } } };
    const participation = !currentParticipation && same(preferences, defaultParticipation) ? undefined : preferences;
    const save = source ? session.changeSource(value => ({ ...value, partnership: { ...value.partnership, personality, participation } }), true, `Coauthor description\n${description}`)
      : session.settings({ ...session.snapshot.globals.settings, personality, participation });
    void save.then(saved => { if (saved) close(); });
  }}>
    <label>Active description<textarea name="personality-description" value={description} maxLength={4000} readOnly={session.readOnly} onChange={event => setDescription(event.target.value)} /></label>
    <details><summary>Use sample</summary><div className="actions">{Object.entries(samples).map(([label, sample]) =>
      <button type="button" key={label} disabled={session.readOnly} onClick={() => setDescription(sample)}>{label}</button>)}</div></details>
    <label>Automatic conversation<select name="automatic-conversation" value={preferences.conversation} disabled={session.readOnly}
      onChange={event => setPreferences({ ...preferences, conversation: event.target.value as Participation['conversation'] })}>
      {conversationModes.map(mode => <option key={mode} value={mode}>{mode[0].toUpperCase() + mode.slice(1)}</option>)}
    </select></label>
    <label>Automatic ideas<select name="automatic-ideas" value={preferences.ideas} disabled={session.readOnly}
      onChange={event => setPreferences({ ...preferences, ideas: event.target.value as Participation['ideas'] })}>
      {ideaModes.map(mode => <option key={mode} value={mode}>{mode[0].toUpperCase() + mode.slice(1)}</option>)}
    </select></label>
    <p className="muted">Direct discussion and Brainstorm are unaffected. A quiet Coauthor can still help shape the next narrative.</p>
    {button('Save personality', session.readOnly)}
  </form></Dialog>;
}

function PartnershipPanel({ session, close, source }: Props & { source: Source }) {
  const [value, setValue] = useState(structuredClone(source.partnership));
  const [formError, setFormError] = useState('');
  const hasBackground = !!source.background?.length;
  useEffect(() => { session.requestBackgroundCharacterNames(source.id); }, [session, source.id, source.background, source.backgroundBrief?.revision]);
  const fields = foundationFields(source, session.snapshot.derived);
  const suggestions = (source.kind === 'project' ? session.characterSuggestions(source) :
    fields?.characters.map(name => ({ name, label: fields.background ? 'Foundation or Background' : 'Foundation' })) ?? [])
    .filter(({ name }) => !value.characters.some(character => characterNameKey(character.name) === characterNameKey(name)));
  return <Dialog title="POV & agency" close={close}><form onSubmit={event => {
    event.preventDefault();
    const names = new Set<string>();
    const characters = value.characters.map(item => ({ ...item, name: item.name.trim() })).filter(item => {
      const key = characterNameKey(item.name);
      if (!key || names.has(key)) return false;
      names.add(key); return true;
    });
    const fixedViewpoint = value.voice === 'alternating-fixed' && characters.some(item => item.owner === 'coauthor' && item.name === value.fixedViewpoint) ? value.fixedViewpoint : undefined;
    const authorViewpoint = characters.find(item => item.owner === 'author' && item.name === value.authorViewpoint)?.name;
    const problem = partnershipVoiceProblem({ ...value, characters });
    if (problem) {
      setFormError(problem);
      return;
    }
    void session.changeSource(current => ({ ...current, partnership: { ...value, characters, fixedViewpoint,
      participation: current.partnership.participation,
      selectedViewpoint: current.partnership.selectedViewpoint && !characters.some(item => item.owner === 'author' && item.name === current.partnership.selectedViewpoint)
        ? '' : current.partnership.selectedViewpoint,
      authorViewpoint: authorViewpoint ?? (value.voice === 'alternating-first-second' || value.voice === 'shared-first' ? characters.find(item => item.owner === 'author')?.name : undefined) } }),
    true, characters.length ? `Characters\n${characters.map(item => item.name).join('\n')}` : undefined).then(saved => { if (saved) close(); });
  }}>
    <NarrationFields value={value} setValue={setValue} disabled={session.readOnly} />
    <fieldset disabled={session.readOnly}><legend>Character ownership</legend>
      {value.characters.map((character, index) => <div className="character" key={index}>
        <input name={`character-name-${index}`} aria-label="Character name" value={character.name} maxLength={120} onChange={event => setValue({ ...value, characters: value.characters.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} />
        <select name={`character-owner-${index}`} aria-label="Character owner" value={character.owner} onChange={event => setValue({ ...value, characters: value.characters.map((item, i) => i === index ? { ...item, owner: event.target.value as typeof item.owner } : item) })}>
          <option value="author">You</option><option value="coauthor">Coauthor</option>
        </select>
        <button type="button" aria-label="Remove character" onClick={() => setValue({ ...value, characters: value.characters.filter((_, i) => i !== index) })}>×</button>
      </div>)}
      <button type="button" className="outline" onClick={() => setValue({ ...value, characters: [...value.characters, { name: '', owner: 'author' }] })}>Add character</button>
      {hasBackground && !fields?.background && session.busy('foundation') && <p className="muted" role="status">Looking for character names…</p>}
      {suggestions.length > 0 && <div><p>Character suggestions</p>
        <div className="actions">{suggestions.map(({ name, label }) => <button type="button" className="outline" key={name} title={label}
          onClick={() => setValue({ ...value, characters: [...value.characters, { name, owner: 'author' }] })}>{name}</button>)}</div>
      </div>}
      <FocalCharacterFields value={value} setValue={setValue} disabled={session.readOnly} />
    </fieldset>
    {formError && <p className="warning" role="alert">{formError}</p>}
    {button('Save partnership', session.readOnly)}
  </form></Dialog>;
}

const traceNames: Record<Trace['task'], string> = {
  narrative: 'Write', post: 'Coauthor reaction', 'situation-marker': 'Situation marker', discuss: 'Discuss', brainstorm: 'Brainstorm',
  summary: 'Brainstorm summary', memory: 'Automatic memory', foundation: 'Foundation extraction', 'background-analysis': 'Background analysis',
  'instruction-analysis': 'Analyze instructions', 'connection-test': 'Connection test', 'idea-opportunity': 'Idea opportunity',
};
const rankedImportance = (importance: Importance) => `${importance} (${importanceRank(importance)}/${importanceLabels.length - 1})`;
const formatUsd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 12 });

function DiagnosticsPanel({ panel, session, close, previewWorkspace }: Props & { panel: Extract<Panel, { kind: 'diagnostics' }> }) {
  const traces = session.diagnostics.list();
  const [selection, setSelection] = useState(panel.chain);
  const [view, setView] = useState<'sent' | 'preview'>('sent');
  const [selected, setSelected] = useState<Set<string>>();
  const [copyStatus, setCopyStatus] = useState('');
  const filterRevision = useRef(0);
  const [filter, setFilter] = useState<'all' | 'story' | 'test' | 'instructions'>('all');
  const groups = new Map<string, Trace[]>();
  for (const trace of traces) {
    if (filter === 'test' && trace.task !== 'connection-test' ||
        filter === 'instructions' && trace.task !== 'instruction-analysis' ||
        filter === 'story' && trace.task === 'connection-test') continue;
    const group = groups.get(trace.chain);
    if (group) group.unshift(trace);
    else groups.set(trace.chain, [trace]);
  }
  const chain = selection && (filter === 'all' || groups.has(selection)) ? selection : groups.keys().next().value ?? '';
  const records = groups.get(chain) ?? [];
  const copyChains = selected ? [...selected].filter(key => groups.has(key)) : records.length ? [chain] : [];
  const { source, derived, saving, drafts } = session.snapshot;
  const estimate = view === 'preview' ? session.requestEstimate(previewWorkspace) : undefined;
  const observed = session.diagnostics.usage();
  const { 'connection-test': connectionTests, ...storyActions } = observed;
  const totals = usageTotals(storyActions);
  const device = source ? usageTotals(session.diagnostics.available(source.id, drafts.usageStats)) : undefined;
  const covered = source ? coveredMemory(source, derived) : new Set<string>();
  const eligible = source ? new Set(eligibleVersions(source, session.rebuilding)) : new Set<string>();
  const memoryPending = source?.turns.filter(turn => eligible.has(turn.version) && memoryParts(turn).some(part => !covered.has(part.key))).length ?? 0;
  async function copy(content: boolean) {
    if (!copyChains.length) return;
    const revision = filterRevision.current;
    setCopyStatus('');
    try {
      await navigator.clipboard.writeText(session.diagnostics.copy(copyChains, content));
      if (filterRevision.current === revision) setCopyStatus('Copied');
    } catch {
      if (filterRevision.current === revision) setCopyStatus('Clipboard unavailable');
    }
  }
  return <Dialog title="Action diagnostics" heading="What happened" className="workspace-dialog" close={close}>
    <div className="diagnostic-toolbar"><p className="muted">Current session only. Copy with content includes private story text, prompts and provider replies, including unshown observations.</p>
      {view === 'sent' && (groups.size > 0 || selected) && <div className="actions">
        <button type="button" className="outline" onClick={() => { setSelected(selected ? undefined : new Set()); setCopyStatus(''); }}>{selected ? 'Cancel' : 'Select'}</button>
        <button type="button" className="outline" disabled={!copyChains.length} onClick={() => void copy(false)}>Copy redacted</button>
        <button type="button" className="outline" disabled={!copyChains.length} onClick={() => void copy(true)}>Copy with content</button>
        {selected && <span>{copyChains.length} selected</span>}
        {copyStatus && <span role="status">{copyStatus}</span>}</div>}
    </div>
    <div className="diagnostic-summary">
      <div className="card"><small>Captured requests</small><strong>{traces.filter(trace => trace.providerStarted !== undefined).length}</strong></div>
      <div className="card"><small>Local saves</small><strong>{saving ? 'Saving…' : 'On this device'}</strong></div>
      {source && <div className="card"><small>Automatic memory</small><strong>{memoryPending} released {memoryPending === 1 ? 'turn' : 'turns'} pending</strong></div>}
    </div>
    <div className="segmented" aria-label="Diagnostics view">
      <button type="button" aria-pressed={view === 'sent'} onClick={() => setView('sent')}>Sent request</button>
      <button type="button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Preview estimate</button>
    </div>
    {view === 'preview' ? <section className="diagnostic-preview" aria-label="Estimated request">
      {estimate ? <>
        <p><strong>{traceNames[estimate.task]}</strong> · about {estimate.estimatedTokens.toLocaleString()} input tokens</p>
        <dl>{estimate.rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.tokens ? `Included · about ${row.tokens.toLocaleString()} tokens` : 'Not included'}</dd></div>)}</dl>
        {estimate.task === 'narrative' && <p>After an eligible reply is saved, the Situation marker checks for a change and can assess waiting ideas.</p>}
        {estimate.omitted.length > 0 && <p>Omitted context · {estimate.omitted.join(', ')}</p>}
      </> : <p>Preview unavailable.</p>}
    </section> : <div className="diagnostic-layout">
      <nav aria-label="Actions" className="diagnostic-nav">
        <label>Action type<select value={filter} onChange={event => {
          filterRevision.current++;
          setFilter(event.target.value as typeof filter);
          setSelection(undefined);
          setSelected(previous => previous ? new Set() : undefined);
          setCopyStatus('');
        }}>
          <option value="all">All actions</option><option value="story">Story and generator</option>
          <option value="test">Connection tests</option><option value="instructions">Instruction reviews</option>
        </select></label>
        {[...groups].map(([key, group]) => {
          const first = group[0];
          const turn = first.task === 'narrative' ? (first.before?.turns ?? 0) + 1 : undefined;
          const last = group.at(-1)!;
          const toggle = () => {
            setSelection(key); setCopyStatus('');
            setSelected(previous => {
              if (!previous) return previous;
              const next = new Set(previous);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            });
          };
          return <button key={key} type="button" aria-pressed={selected ? selected.has(key) : key === chain} onClick={toggle}>
            <strong>{turn === undefined ? traceNames[first.task] : `Write turn ${turn}`}</strong>
            <small>{first !== last ? `${last.task === 'post' ? 'Coauthor' : traceNames[last.task]} · ` : ''}{last.outcome}</small>
          </button>;
        })}
      </nav>
      <div className="diagnostic-timeline" aria-label="Action timeline">
        {records.length ? records.map((record, index) => <section key={record.id} className="diagnostic-step">
          <h3>{record.stage ?? record.background?.stage ?? traceNames[record.task]}{record.attempt === 'format repair' ? ' · Format repair' : record.attempt === 'second chance' ? ' · Second chance' :
            record.providerStarted !== undefined && record.task !== 'background-analysis' &&
              records.slice(0, index).some(item => item.task === record.task && item.providerStarted !== undefined) ? ' · Retry' : ''}</h3>
          {record.background && <p><strong>Background coverage</strong> · {record.background.supplied}/{record.background.total} passages
            {record.background.estimatedInput !== undefined && ` · ~${record.background.estimatedInput.toLocaleString()} input tokens`}
            {record.background.omittedBriefSections ? ` · ${record.background.omittedBriefSections} brief sections over budget` : ''}
            {record.background.excludedBriefSections ? ` · ${record.background.excludedBriefSections} brief sections excluded after source changes` : ''}.</p>}
          {(record.usage?.input !== undefined || record.usage?.output !== undefined) &&
            <p><strong>Provider tokens</strong> · {record.usage.input?.toLocaleString() ?? '—'} input · {record.usage.output?.toLocaleString() ?? '—'} output.</p>}
          {record.usage?.cachedInput !== undefined && <p>Cached input · {record.usage.cachedInput.toLocaleString()} tokens (included above)</p>}
          {record.usage?.cost && <p>Provider cost · {record.usage.cost.amount} {record.usage.cost.currency}</p>}
          {record.estimatedInput !== undefined && <p>Estimated input · {record.estimatedInput.toLocaleString()} tokens · Completion allowance · {record.allowance?.toLocaleString()}</p>}
          {record.transport && <p>Transport · {record.transport}</p>}
          {record.usage?.costUsd !== undefined && <p><strong>Provider cost (USD)</strong> · {formatUsd.format(record.usage.costUsd)}</p>}
          {record.background?.omitted.length ? <details><summary>Omitted source ranges</summary><p>{record.background.omitted.join(', ')}</p></details> : null}
          {record.before && <p><strong>Source state</strong> · {record.before.turns} retained turns, {record.before.derivedBatches} compatible memory batches{record.before.founded ? ', foundation present' : ''}.</p>}
          {record.providerMs !== undefined && <p><strong>Provider elapsed</strong> · {Math.round(record.providerMs)} ms
            {record.first !== undefined && ` · First visible text from request start ${record.first} ms`}
            {record.usage?.output !== undefined && record.providerMs > 0 && ` · ${(record.usage.output * 1000 / record.providerMs).toLocaleString(undefined, { maximumFractionDigits: 1 })} reported output tokens per provider second`}.</p>}
          {record.actionMs !== undefined && <p><strong>Action to local outcome</strong> · {record.actionMs} ms.</p>}
          {record.request !== undefined && <details><summary>{record.model ? `Request · ${record.model.provider} / ${record.model.id}` : 'Request'}</summary>
            {record.omitted.length > 0 && <p>Omitted context · {record.omitted.join(', ')}</p>}<pre>{formatDiagnosticRequest(record.request)}</pre></details>}
          {record.model && <details><summary>Provider response</summary>
            <pre>{record.response || 'No response captured'}</pre></details>}
          <p><strong>Local result</strong> · {record.outcome}{record.after ? ` · ${record.after}` : ''}</p>
          {record.post && <details open>
            <summary>Coauthor participation</summary>
            <p>Visibility threshold · {rankedImportance(record.post.gate.threshold)}{record.post.gate.solicitation.conversation || record.post.gate.solicitation.ideas ? ' · bypassed for direct request' : ''}</p>
            {record.post.reply && <p>Importance · {rankedImportance(record.post.reply.importance)} · {record.post.reply.provenance} · {record.post.reply.route === 'quiet' ? 'Quiet — no visible contribution' : record.post.reply.route}</p>}
            {record.post.reply?.reason && <p>Discarded · {record.post.reply.reason}</p>}
            {record.post.observation && <p>Unshown observation — {record.post.observation}</p>}
            <p>Idea opportunities · Small {record.post.gate.opportunities.small}, Medium {record.post.gate.opportunities.medium}, Large {record.post.gate.opportunities.large}, overall {record.post.gate.opportunities.global}{record.post.gate.solicitation.ideas ? ' · bypassed for requested ideas' : ''}</p>
            {record.post.ideas?.length ? <p>Idea types · {record.post.ideas.map(idea => idea.type ? `${idea.type} → ${idea.scope}` : `unclassified (${idea.provenance} type)`).join(', ')}</p> : null}
            {!!record.post.directors && <p>Director proposals for review · {record.post.directors}</p>}
          </details>}
          {record.timing && <details open><summary>Waiting idea checks</summary>
            <p>{record.timing.sent} sent of {record.timing.eligible} eligible · {record.timing.budgetSkipped} skipped for budget
              {record.timing.timingOnly && ' · timing only'}
              {record.timing.earlierOmitted && ' · earlier story omitted'}
              {record.timing.save && ` · ${record.timing.save}`}</p>
            {!!record.timing.invalid && <p>Invalid timing data · {record.timing.invalid}</p>}
            {record.timing.checks.map((result, index) => <p key={index}>W{index + 1} · {result}</p>)}
          </details>}
          {record.proposalIssues?.map(({ path, index, code }, ordinal) => <p key={ordinal}>
            {path}{index === undefined ? '' : ` ${index + 1}`} · {code}</p>)}
          {record.guidance && <p>Idea opportunities · {record.guidance.action ??
            `${record.guidance.projected ?? 0} ready, ${record.guidance.sent ?? 0} sent, ${record.guidance.committed ?? 0} committed, ${record.guidance.withheld ?? 0} withheld`}
            {record.guidance.result && ` · ${record.guidance.result}`}</p>}
          {record.scenes?.map((assessment, index) => <div key={index}><p>
            {assessment.stage === 'review' ? 'Author review' : assessment.stage === 'marker' ? 'Situation marker' : 'Memory'} · {assessment.disposition ??
              (assessment.provisional ? `${assessment.provisional} awaiting review` : assessment.committed
                ? 'Situation change saved automatically'
                : assessment.outcome === 'continues' ? 'Situation continues' : assessment.outcome.replaceAll('-', ' '))}
            {assessment.skip && ` · ${assessment.skip}`}{assessment.turn && ` · Turn ${assessment.turn}`}
            {assessment.stage !== 'review' && ` · ${assessment.sent}/${assessment.candidates} positions sent · ${assessment.invalid} invalid`}
          </p>
            {assessment.evidence?.length ? <details><summary>Candidate evidence</summary><pre>{JSON.stringify(assessment.evidence, null, 2)}</pre></details> : null}
            {assessment.review && <details><summary>Review decision</summary><pre>{JSON.stringify(assessment.review, null, 2)}</pre></details>}
          </div>)}
          {record.timingNormalization?.map(item => <p key={item.index}>Idea {item.index + 1} · Timing {item.code}</p>)}
          {record.detail && <p className="warning">{record.detail}</p>}
        </section>) : <p>{panel.chain ? 'Nothing was captured in this session for this action.' : 'No requests have been captured this session.'}</p>}
      </div>
    </div>}
    <details className="card observed-usage">
      <summary>Observed AI attempts this session · {totals.attempts}</summary>
      <p>{totals.usd.samples ? formatUsd.format(totals.usd.sum) : 'No charge data'} reported across {totals.usd.samples} of {totals.attempts} requests.</p>
      <p>{totals.input.samples ? totals.input.sum.toLocaleString() : 'Unknown'} input tokens across {totals.input.samples} of {totals.attempts} reported · {totals.output.samples ? totals.output.sum.toLocaleString() : 'Unknown'} output tokens across {totals.output.samples} of {totals.attempts} reported.</p>
      <p>Story and generator requests include instruction reviews. Connection tests this session · {connectionTests?.attempts ?? 0}.</p>
      {device && <p><strong>{source?.kind === 'project' ? 'This generator' : 'This story'} on this device</strong> · {device.attempts} observed requests.
        {device.usd.samples ? ` ${formatUsd.format(device.usd.sum)} reported across ${device.usd.samples} of ${device.attempts} requests.` : ' No reported charges available.'}
        {' '}Pending observations are kept with the next ordinary recovery save.</p>}
    </details>
  </Dialog>;
}

function ImportPanel({ session, close, switchWorkspace, panel }: Props) {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [discussion, setDiscussion] = useState(true);
  const [backup, setBackup] = useState<File>();
  async function inspect(file: File, password?: string) {
    setError(''); setTransfers([]); setBusy(true);
    let archive: typeof import('./transfer') | undefined;
    try {
      archive = await import('./transfer');
      setTransfers(await archive.decodeTransfer(file, password));
      setBackup(undefined);
    } catch (error) {
      if (archive && error instanceof archive.BackupPassphraseRequired) setBackup(file);
      else setError(error instanceof Error ? error.message : 'Unable to read this archive');
    } finally { setBusy(false); }
  }
  return <Dialog title={panel.kind === 'import' && panel.archive ? 'Import PF archive' : 'Import story'} close={close}>
    <p>Choose an encrypted v2 backup, a v2 story export or a plaintext archive from v1 (a previous experimental version, private). Import creates independent local copies. Described conditions start with Ask me first in the copy.</p>
    <input name="story-archive" type="file" accept=".json,.zip,.pfbackup" aria-label="Story archive" disabled={busy} onChange={event => {
      const file = event.target.files?.[0];
      setBackup(undefined);
      if (file) void inspect(file);
    }} />
    {backup && <form onSubmit={event => {
      event.preventDefault();
      void inspect(backup, field(new FormData(event.currentTarget), 'backup-passphrase'));
    }}><label>Backup passphrase<input name="backup-passphrase" type="password" autoComplete="current-password" required /></label>
      {button('Open encrypted backup', busy)}</form>}
    {error && <p className="warning" role="alert">{error}</p>}
    {!!transfers.length && <><ul>{transfers.map((transfer, index) => <li key={index}>{transfer.title} · {transfer.turns.length} passages · {transfer.ideas.length} ideas · {transfer.writing.length} discussion entries · {transfer.facts.length} facts</li>)}</ul>
      <label className="check"><input name="include-v1-discussion" type="checkbox" checked={discussion} onChange={event => setDiscussion(event.target.checked)} /> Include readable v1 discussion</label>
      <button type="button" className="primary" disabled={busy || session.readOnly} onClick={async () => {
        setBusy(true);
        for (const [index, { derived, ...transfer }] of transfers.entries()) {
          const saved = await session.create(transfer.title, transfer.kind, fresh => ({
            ...transfer, id: fresh.id, title: fresh.title, writing: discussion ? transfer.writing : transfer.writing.filter(message => message.kind !== 'imported'),
          }), { derived });
          if (!saved) { setTransfers(transfers.slice(index)); setBusy(false); return; }
        }
        switchWorkspace(transfers.at(-1)?.kind === 'project' ? 'brainstorm' : 'writing');
        close();
      }}>Import {transfers.length === 1 ? 'story' : `${transfers.length} stories`}</button>
    </>}
  </Dialog>;
}

function CopyTextPanel({ title, value, close }: { title: string; value: string; close: () => void }) {
  const text = useRef<HTMLTextAreaElement>(null);
  const [copyStatus, setCopyStatus] = useState('');
  return <Dialog title={title} close={close}>
    <label>Recovery text<textarea name="recovery-text" ref={text} className="foundation" readOnly value={value} /></label>
    <button type="button" className="outline" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopyStatus('Copied.'); }
      catch { text.current?.focus(); text.current?.select(); setCopyStatus('Text selected. Use your device’s Copy command.'); }
    }}>Copy text</button>
    <p role="status">{copyStatus}</p>
  </Dialog>;
}

function ProposalReview({ source, session, proposal, close }: {
  source: Source; session: Session; proposal: Exclude<import('./domain').Proposal, { kind: 'idea' }>; close: () => void;
}) {
  const documentField = proposal.kind === 'foundation' || proposal.kind === 'opening' ? proposal.kind : undefined;
  const [base, setBase] = useState(() => documentField ? source[documentField] : undefined);
  const [wording, setWording] = useState(proposal.text);
  const [guard, setGuard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const document = documentField ? source[documentField] : undefined;
  const manual = documentField && session.materialDraft(documentField);
  const producer = source.brainstorm.find(row => row.proposals?.some(item => item.id === proposal.id));
  const setup = actionFor(source, source.brainstorm.find(row => row.id === producer?.replyTo))?.kind === 'setup';
  const reviewed = producer?.planning?.kind === 'setup' && Boolean(producer.planning.reviewAuthority);
  const exact = proposal.kind === 'opening' || proposal.kind === 'foundation' && (proposal.whole || setup);
  const changed = document !== base;
  const staleTarget = document !== undefined && (proposal.kind === 'foundation' || proposal.kind === 'opening') &&
    (!exact || reviewed) && replaceDocument(document, proposal) === undefined;
  const disabled = session.readOnly || saving || Boolean(changed || manual || staleTarget || reviewed && producer && !session.revisedProposalCurrent(source, producer) || session.snapshot.driveConflicts[`2.1/${source.id}`]);
  const dismiss = () => { if (!submitting.current) wording === proposal.text ? close() : setGuard(true); };
  const keep = () => { setGuard(false); requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true })); };
  const save = async () => {
    if (disabled || submitting.current || !wording.trim()) return;
    submitting.current = true;
    setSaving(true);
    try {
      const compared = !reviewed && exact && base !== undefined ? { ...proposal, before: base } : proposal;
      if (await session.decide(compared, 'accepted', undefined, wording, undefined, undefined, undefined, undefined, !reviewed && exact ? base : undefined)) close();
      else { setGuard(false); setError(session.snapshot.error || 'The local save failed. Your wording is still available.'); }
    } finally { submitting.current = false; setSaving(false); }
  };
  return <>
    <Dialog title="Review proposal" close={dismiss}><form onSubmit={event => { event.preventDefault(); void save(); }}>
      {'before' in proposal && <div className="card"><small>Current wording</small><p>{exact ? document || 'Empty' : proposal.before || 'Empty'}</p></div>}
      {changed && <div className="card"><p>The saved wording changed. Compare it with your proposal before replacing it.</p>
        {exact && <button type="button" onClick={() => setBase(document)}>Review against this saved version</button>}</div>}
      {staleTarget && <p role="status">The original passage has changed. Use the Foundation editor to review the current document.</p>}
      {manual && <p role="status">Save or discard the manual edit before accepting this proposal.</p>}
      <label>Proposed wording<textarea ref={textarea} autoFocus name="wording" value={wording} maxLength={32_000}
        readOnly={session.readOnly || saving} onChange={event => setWording(event.target.value)} onKeyDown={shortcuts} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={dismiss}>Cancel</button>
        <button type="button" onClick={() => void navigator.clipboard.writeText(wording)}>Copy text</button>
        {button(saving ? 'Saving…' : 'Accept wording', disabled || !wording.trim())}
      </div>
    </form></Dialog>
    {guard && <Dialog title="Save this proposed wording?" close={keep}>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={keep}>Keep editing</button>
        <button type="button" disabled={saving} onClick={close}>Discard changes</button>
        <button type="button" className="primary" disabled={disabled} onClick={() => void save()}>Accept wording</button>
      </div>
    </Dialog>}
  </>;
}

export function Panels(props: Props) {
  const { panel, session, open, drill, close, switchWorkspace, onCreated } = props;
  const source = session.snapshot.source;

  if (panel.kind === 'settings') return <SettingsPanel {...props} />;
  if (panel.kind === 'guide') return <Guide key={panel.entry} entry={panel.entry} session={session} close={close} />;
  if (panel.kind === 'showcase') return <ShowcaseDialog close={close} startLabel="Return to your workspace" start={close} />;
  if (panel.kind === 'remove-source') return <RemoveSourceDialog session={session} entry={panel.entry} close={close} />;
  if (panel.kind === 'unsaved-input') return <CopyTextPanel title="Unsaved input" value={session.unsavedInput} close={close} />;
  if (panel.kind === 'removed-text') return <CopyTextPanel title="Removed turn recovery" value={panel.text} close={close} />;
  if (panel.kind === 'rebuild-memory' && source) return <Dialog title="Rebuild automatic memory?" close={close}>
    <p>This clears automatically extracted details and rebuilds them from retained story passages and the foundation. They may be incomplete while the rebuild runs. Your story, foundation, and corrections are kept.</p>
    <div className="actions">
      <button type="button" autoFocus onClick={close}>Cancel</button>
      <button type="button" className="primary" disabled={session.readOnly || session.rebuilding} onClick={() => { close(); void session.rebuild(); }}>Rebuild automatic memory</button>
    </div>
  </Dialog>;
  if (panel.kind === 'personality') return <PersonalityPanel {...props} />;
  if (panel.kind === 'diagnostics') return <DiagnosticsPanel {...props} panel={panel} />;
  if (panel.kind === 'sync-diagnostics') return <SyncDiagnosticsPanel session={session} target={panel} close={close}
    settings={() => open({ kind: 'settings', driveData: true })} />;
  if (panel.kind === 'import') return <ImportPanel {...props} />;
  if (panel.kind === 'new') return <NewStoryPanel {...props} panel={panel} />;
  if (panel.kind === 'character-cards') {
    const destination = panel.from === 'new'
      ? { creation: panel.creation, back: () => open({ kind: 'new', ...panel.creation, returnFocus: 'character-card' }) }
      : source ? { source } : undefined;
    return destination ? <CharacterCardDialog key={panel.from} session={session} {...destination}
      close={close} created={onCreated} analyze={(scope, providerUnchanged) => {
        const saved = session.snapshot.source;
        if (saved?.id !== scope || session.lockSignal.aborted || session.readOnly) { close(); return; }
        const ready = !saved.backgroundBrief && providerUnchanged && session.hasProvider();
        const next: Panel = { kind: 'background', panel: { view: saved.backgroundBrief ? 'regenerate' : ready ? 'progress' : 'analyze',
          scope, previousCandidate: session.snapshot.backgroundCandidate?.id } };
        if (panel.from === 'new') onCreated(scope, next);
        else open(next);
        if (ready) void session.analyzeBackground('', scope);
      }} /> : null;
  }
  if (!source) return null;
  if (panel.kind === 'extracted-foundation') {
    const fields = foundationFields(source, session.snapshot.derived);
    return <Dialog title="Extracted foundation information" close={close}>
      <h3>Character names</h3>
      {fields?.characters.length ? <ul>{fields.characters.map(name => <li key={name}>{name}</li>)}</ul> :
        <p role="status">{fields ? 'No character names were found.' : session.busy('foundation') ? 'Extracting character names…' :
          source.background?.length ? 'Open POV & agency to look for names in Background.' :
          source.foundation.trim() ? 'No extraction is available for the current foundation.' : 'Add a foundation to extract character names.'}</p>}
    </Dialog>;
  }
  if (panel.kind === 'foundation') return <MaterialEditorDialog source={source} session={session} field="foundation" close={close}
    saved={() => props.materialSaved('foundation')} extracted={() => drill({ kind: 'extracted-foundation' })}
    importCard={() => drill({ kind: 'character-cards', from: 'foundation' })} />;
  if ((panel.kind === 'opening-editor' || panel.kind === 'project-text') && source.kind === 'project') {
    return <MaterialEditorDialog source={source} session={session} field="opening" close={close}
      saved={() => props.materialSaved('opening')} existing={panel.kind === 'project-text'}
      paste={panel.kind === 'opening-editor' ? () => drill({ kind: 'project-text' }) : undefined} />;
  }
  if (panel.kind === 'rewrite-directions') return <RewriteDirections source={source} session={session} origin={panel.origin} close={close} />;
  if (panel.kind === 'remembered-review') {
    const groups = source.brainstorm.filter(message => message.detailReview);
    const candidate = session.snapshot.derived.summary;
    return <Dialog title="Remembered details" close={close}>
      <p>{source.facts.length} saved</p>
      {candidate?.detailReview && !groups.some(group => group.id === candidate.id) &&
        <RememberedDetails source={source} session={session} owner={candidate.id} review={candidate.detailReview} />}
      {groups.map(group => <RememberedDetails key={group.id} source={source} session={session} owner={group.id} review={group.detailReview!} />)}
      {source.facts.map(fact => <p key={fact.id}>{fact.text}</p>)}
    </Dialog>;
  }
  if (panel.kind === 'partnership') return <PartnershipPanel {...props} source={source} />;
  if (panel.kind === 'viewpoints') return <Dialog title="Viewpoints" close={close}>
    <div className="viewpoint-list">{['', ...viewpoints(source)].map(name => <button key={name} type="button" className="outline"
      disabled={session.readOnly} aria-pressed={session.currentViewpoint === name} onClick={() => { void session.pov(name); close(); }}>{name || 'Narrator / No POV'}</button>)}</div>
    <button type="button" onClick={() => open({ kind: 'partnership' })}>Edit POV &amp; agency…</button>
  </Dialog>;
  if (panel.kind === 'copy') {
    const project = source.kind === 'project';
    const duplicate = project && panel.target === 'project';
    const heading = duplicate ? 'Duplicate story generator' : panel.target === 'project' ? 'Create story generator' : 'Fork / Save as';
    const count = panel.through ? source.turns.findIndex(turn => turn.version === panel.through) + 1 : source.turns.length;
    const retained = new Set(source.turns.slice(0, count).map(turn => turn.version));
    const laterSources = [
      ...source.receipts.filter(item => item.selection === 'accepted').map(item => ({ source: item.source, text: item.text ?? item.proposal.text })),
      ...source.ideas.map(item => ({ source: item.source, text: item.text })),
      ...source.writing.filter(item => item.kind === 'summary').map(item => ({ source: item.anchor?.version, text: item.text })),
    ];
    const later = [...new Set(laterSources.filter(item => item.source && !retained.has(item.source)).map(item => item.text))];
    const defaultTitle = uniqueTitle(props.title ?? source.title, session.snapshot.globals.entries, panel.target);
    return <Dialog title={heading} close={close}><form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void session.copy(field(data, 'title'), panel.target, panel.through, { opening: data.has('opening'), ideas: data.has('ideas'), summaries: false, background: data.has('background') })
        .then(saved => {
          if (!saved) return;
          const current = session.snapshot.source;
          if (panel.target === 'project' && !duplicate && current?.kind === 'project' && current.id !== source.id) onCreated(current.id);
          else { switchWorkspace(panel.target === 'project' ? 'brainstorm' : 'writing'); close(); }
        });
    }}>
      <label>Title<input autoFocus name="title" defaultValue={defaultTitle} maxLength={180} required /></label>
      {source.ideas.some(idea => idea.conditionDecision?.mode === 'auto' && idea.conditionDecision.revision === idea.revision) &&
        <p>Described conditions will ask before activating in the copy.</p>}
      {duplicate ? <p>The new generator includes the saved foundation, opening, ideas, and Brainstorm discussion.</p> : <>
        {panel.target === 'story' && !project && <p>Retain {count} of {source.turns.length} turns. Accepted decisions are copied and can be revised in the new story.</p>}
        {panel.through && later.length > 0 && <details className="card"><summary>Decisions linked to excluded or replaced turns</summary>
          <ul>{later.map(text => <li key={text}>{text}</li>)}</ul></details>}
        <details className="card" open><summary>Foundation, facts and partnership</summary><p>{source.foundation || 'Empty foundation'}</p>
          <p>{storyVoices[source.partnership.voice as keyof typeof storyVoices] ?? source.partnership.voice} · {source.partnership.agency} agency</p>
          <p>{source.partnership.personality.definitions[source.partnership.personality.active]?.description}</p>
          {source.facts.map(fact => <p key={fact.id}>{fact.text}</p>)}
        </details>
        <label className="check"><input type="checkbox" name="ideas" defaultChecked /> Include {source.ideas.length} saved ideas</label>
        {!!source.ideas.length && <details><summary>Review saved ideas</summary><ul>{source.ideas.map(idea => <li key={idea.id}>{idea.state} · {idea.text}</li>)}</ul></details>}
      </>}
      {(source.background?.length || source.backgroundBrief) && <div className="card">
        <label className="check"><input type="checkbox" name="background" defaultChecked /> Include background and its accepted brief</label>
        <p>{source.background?.length ?? 0} parts · ~{sourceTokens(source.background ?? []).toLocaleString()} source tokens.
          {source.backgroundBrief ? ` Brief ~${briefTokens(source.backgroundBrief.sections, source.backgroundBrief.corrections).toLocaleString()} tokens.` : ' No accepted brief.'}</p>
        {source.backgroundBrief && <small>
          {{ current: source.backgroundBrief.coverage.complete ? 'Accepted for current background.' : 'Accepted from a partial reading.',
            added: 'New background material has not been analyzed.', changed: 'Some source material changed or was removed.',
            removed: 'Earlier brief available for review.' }[acceptedBriefSourceStatus(source)!]}
        </small>}
      </div>}
      {project && session.snapshot.sourceCollection && <small>Original source collection and analysis stay on this device with the generator.</small>}
      {button(duplicate ? 'Duplicate generator' : panel.target === 'project' ? 'Create story generator' : 'Create independent story', session.readOnly)}
    </form></Dialog>;
  }
  if (panel.kind === 'idea') return <IdeaEditor session={session} source={source} idea={panel.idea} role={panel.role} reactivate={panel.reactivate}
    opportunity={panel.opportunity} close={close} />;
  if (panel.kind === 'proposal') {
    const proposal = panel.proposal;
    if (proposal.kind === 'idea') return <IdeaEditor session={session} source={source} proposal={proposal} close={close} />;
    return <ProposalReview key={proposal.id} source={source} session={session} proposal={proposal} close={close} />;
  }
  if (panel.kind === 'revision-draft') {
    const review = (reuse: boolean) => {
      session.reviewRevision(panel.story, panel.turn, panel.draft.stamp, reuse);
      close();
    };
    return <Dialog title="Use these instructions on this version?" close={close}>
      <p>You wrote these instructions for an earlier reply. Review them before applying them to the current reply.</p>
      <p className="card">{panel.draft.text}</p>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={close}>Cancel</button>
        <button type="button" disabled={session.readOnly} onClick={() => review(false)}>Discard instructions</button>
        <button type="button" className="primary" disabled={session.readOnly} onClick={() => review(true)}>Use these instructions</button>
      </div>
    </Dialog>;
  }
  if (panel.kind === 'scene' && source) return <SceneEditor session={session} source={source} mark={panel.mark} remove={panel.remove} rename={panel.rename} close={close} />;
  if (panel.kind === 'scene-plan' && source) return <PlannedSceneEditor session={session} plan={panel.plan} close={close} />;
  if (panel.kind === 'scene-link' && source) return <SceneLinkEditor session={session} reference={panel.reference} close={close} />;
  if (panel.kind === 'scene-discussion' && source) return <SceneDiscussion session={session} reference={panel.reference} close={close} />;
  if (panel.kind === 'remove-turn') {
    const { removal, replacesRecovery } = panel.preview;
    const messages = removal.writing.removed.length;
    const directions = removal.directions.removed.length;
    return <Dialog title={`Remove Turn ${removal.prefix.length + 1}?`} close={close}>
      <p>This removes the latest turn, including your contribution{messages ? ` and ${messages} related Coauthor ${messages === 1 ? 'message' : 'messages'}` : ''}.
        {' '}Saved ideas and Memory changes stay. You can recover the removed material on this device.</p>
      {!removal.prefix.length && <p>The story will be empty.</p>}
      {directions > 0 && <p>Also removes {directions} unused next-reply {directions === 1 ? 'direction' : 'directions'} from this discussion.</p>}
      {replacesRecovery && <p>This replaces the previous recovery saved on this device.</p>}
      {removal.turn.input && <div className="card"><small>{removal.turn.mode === 'instruct' ? 'Instruction' : 'Author contribution'}</small><p>{removal.turn.input}</p></div>}
      <p className="card prose">{removal.turn.prose}</p>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={close}>Cancel</button>
        <button type="button" className="outline warning" disabled={session.readOnly}
          onClick={() => void session.removeLatestTurn(panel.preview).then(close)}>Remove turn</button>
      </div>
    </Dialog>;
  }
  if (panel.kind === 'discussion-rollback') {
    const { preview } = panel;
    const name = preview.workspace === 'writing' ? 'Writing Coauthor' : source.kind === 'project' ? 'Story Builder discussion' : 'Brainstorm';
    const count = preview.removed.length;
    return <Dialog title="Rollback to here" close={close}>
      <p>Remove {count} later {count === 1 ? 'message' : 'messages'} from {name}. This reply, saved changes and story passages will remain.</p>
      <div className="actions">
        <button type="button" data-dialog-focus onClick={close}>Cancel</button>
        <button type="button" className="outline warning" disabled={session.readOnly}
          onClick={() => void session.rollbackDiscussion(preview).then(close)}>Remove {count === 1 ? 'message' : 'messages'}</button>
      </div>
    </Dialog>;
  }
  if (panel.kind === 'rollback') {
    const sequence = source.turns.findIndex(turn => turn.version === panel.turn.version);
    return <Dialog title="Roll back story" close={close}>
      <p>Keep through Turn {sequence + 1}. You can recover the following passages until you lock or reload. Accepted ideas and memory changes stay saved.</p>
      {(session.removedTurnRecovery || session.rolledBackPassages?.length) ? <p>This replaces the previous recovery.</p> : null}
      {source.turns.slice(sequence + 1).map(turn => <p className="card prose" key={turn.id}>{turn.prose}</p>)}
      <button type="button" className="primary" disabled={session.readOnly} onClick={() => void session.rollback(panel.turn.version).then(close)}>Roll back here</button>
    </Dialog>;
  }
  if (panel.kind === 'passage') return <AddPassage session={session} close={close} />;
  if (panel.kind !== 'edit' && panel.kind !== 'rename') return null;
  const title = panel.kind === 'edit' ? 'Edit turn' : 'Rename';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (panel.kind === 'edit') void session.editTurn(panel.turn.version, field(data, 'input'), field(data, 'prose')).then(close);
    if (panel.kind === 'rename') void session.rename(field(data, 'title')).then(close);
  };
  return <Dialog title={title} close={close}><form onSubmit={submit}>
    {panel.kind === 'rename' ? <label>Title<input autoFocus name="title" defaultValue={props.title ?? source.title} maxLength={180} required /></label> : <>
      {panel.kind === 'edit' && <label>{panel.turn.mode === 'instruct' ? 'Instruction' : 'Author contribution'}<textarea name="input" defaultValue={panel.turn.input} maxLength={32_000} /></label>}
      <label>Passage<textarea autoFocus name="prose" defaultValue={panel.kind === 'edit' ? panel.turn.prose : ''} maxLength={100_000} required /></label>
    </>}
    {button(panel.kind === 'rename' ? 'Save title' : 'Save passage', session.readOnly)}
  </form></Dialog>;
}

function AddPassage({ session, close }: { session: Session; close: () => void }) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  function cancel() {
    if (pending.current) return;
    if (!editor.current?.value.trim() || retry) close();
    else setConfirmClose(true);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || session.readOnly) return;
    const prose = field(new FormData(event.currentTarget), 'prose');
    if (!prose.trim()) { setError('Enter a passage.'); return; }
    pending.current = true;
    setSaving(true);
    setError('');
    const alreadyFailed = session.editSaveFailed;
    try {
      const saved = retry ? await session.retryEdit() : await session.appendPassage(prose);
      if (saved) close();
      else {
        setRetry((retry || !alreadyFailed) && session.editSaveFailed);
        setError(session.snapshot.error || 'The passage could not be saved. Try again.');
      }
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return <Dialog title="Add passage" className="passage-dialog" close={cancel}>
    <form onSubmit={save}>
      <p id="passage-help">This saves your words without asking AI. Choose Continue when you want the next part.</p>
      <label>Passage<textarea name="prose" data-dialog-focus maxLength={100_000} required readOnly={retry || saving || session.readOnly}
        aria-describedby="passage-help" ref={editor} /></label>
      {error && <p className="warning" role="alert">{error}</p>}
      {confirmClose ? <div className="actions"><p role="status">Discard this unsaved passage?</p>
        <button type="button" onClick={() => setConfirmClose(false)}>Keep editing</button>
        <button type="button" onClick={close}>Discard passage</button>
      </div> : <div className="actions">
        <button type="button" disabled={saving} onClick={cancel}>Cancel</button>
        {button(saving ? 'Saving…' : retry ? 'Retry save' : 'Save passage', session.readOnly || saving)}
      </div>}
    </form>
  </Dialog>;
}

function NewStoryPanel({ session, open, drill, close, backToOpening, onCreated, panel }: Props & { panel: Extract<Panel, { kind: 'new' }> }) {
  const { target, title, opening, returnFocus, intent } = panel;
  const generator = target === 'project';
  const play = intent === 'play';
  const [player, setPlayer] = useState('');
  const [partner, setPartner] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const playerName = player.trim();
  const partnerName = partner.trim();
  const validName = (name: string) => Boolean(name && name.length <= 120 && !/\p{Cc}/u.test(name));
  const action = play ? validName(playerName) ? `Create & write as ${playerName}` : 'Create & write'
    : intent === 'idea' ? 'Start brainstorming' : intent === 'passage' ? 'Create & add passage' : generator ? 'Create generator' : 'Create story';
  const heading = play ? 'Play a character' : intent === 'idea' ? 'Develop an idea'
    : intent === 'passage' ? 'Continue my writing' : generator ? 'New story generator' : 'New story';
  const subtitle = play ? 'Choose who plays each character.'
    : intent === 'passage' ? 'Give your story a title. You’ll paste your passage in the next step.'
      : generator ? 'Develop a reusable starting point with Coauthor in Story Builder.' : 'Start writing with Coauthor.';
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || session.readOnly || session.lockSignal.aborted) return;
    const data = new FormData(event.currentTarget);
    const title = field(data, 'title').trim();
    const narrator = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'narrator';
    if (!title) { setError('Enter a title.'); return; }
    if (play && (!validName(playerName) || !validName(partnerName))) { setError('Enter a name for each character.'); return; }
    if (play && characterNameKey(playerName) === characterNameKey(partnerName)) {
      setError('Choose two different character names.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError('');
    let scope: string | undefined;
    try {
      const saved = await session.create(title, target, source => {
        scope = source.id;
        if (!play) return { ...source, opening: intent === 'idea' ? opening ?? '' : field(data, 'opening') };
        return { ...source, partnership: { ...source.partnership, selectedViewpoint: narrator ? '' : playerName,
          characters: [{ name: playerName, owner: 'author' }, { name: partnerName, owner: 'coauthor' }] } };
      });
      if (session.lockSignal.aborted || session.readOnly) return;
      if (saved && scope && session.snapshot.source?.id === scope) onCreated(scope, undefined, intent);
      else setError(session.snapshot.error || 'Creation failed. Try again.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  function capture(form: HTMLFormElement): NewSourceDraft {
    const data = new FormData(form);
    return { target, title: field(data, 'title'), opening: field(data, 'opening') };
  }
  function shortcut(next: CreationIntent, form: HTMLFormElement) {
    if (pending.current) return;
    const draft = capture(form);
    drill({ kind: 'new', ...draft, intent: next }, { kind: 'new', ...draft, returnFocus: next });
  }
  return <Dialog title={heading} subtitle={subtitle} className="new-source-dialog"
    close={() => { if (!pending.current) close(); }}>
    <form onSubmit={create}>
      <label>Title<input name="title" defaultValue={title} maxLength={180} data-dialog-focus={!returnFocus || undefined} required /></label>
      {play && <>
        <label>Who do you play?<input value={player} maxLength={120} required onChange={event => setPlayer(event.target.value)} /></label>
        <label>Who should Coauthor play?<input value={partner} maxLength={120} required onChange={event => setPartner(event.target.value)} /></label>
        {playerName && partnerName && <p className="character-assignment">You play <strong>{playerName}</strong>. Coauthor plays <strong>{partnerName}</strong>.</p>}
        <p className="muted">Choose a viewpoint for the next turn. You can change it in Writing.</p>
      </>}
      {generator && !intent && <>
        <label>Opening prose (optional)<textarea name="opening" defaultValue={opening} maxLength={32_000} data-dialog-focus={returnFocus === 'opening' || undefined}
          aria-describedby="opening-prose-help" placeholder="Paste prose to use as the generator opening." /></label>
        <small id="opening-prose-help" className="muted">Bring your ideas and questions to the discussion after creating the generator.</small>
      </>}
      {intent === 'idea' && opening?.trim() && <div className="carried-opening">
        <p>Your opening prose will be saved with this generator.</p>
        <button type="button" className="outline" disabled={saving} onClick={() => { if (!pending.current) backToOpening(); }}>Back to edit opening</button>
      </div>}
      {error && <p className="warning" role="alert">{error}</p>}
      <div className="actions">
        {button(saving ? 'Creating…' : action, session.readOnly || saving)}
        {play && <button type="submit" value="narrator" className="outline" disabled={session.readOnly || saving}>Create as narrator</button>}
        {intent ? <button type="button" disabled={saving} onClick={close}>Cancel</button>
          : <button type="button" className="outline" data-dialog-focus={returnFocus === 'character-card' || undefined} disabled={session.readOnly || saving} onClick={event => {
            open({ kind: 'character-cards', from: 'new', creation: capture(event.currentTarget.form!) });
          }}>From character card…</button>}
      </div>
      {!intent && <div className="actions creation-shortcuts">
        {generator
          ? <button type="button" data-dialog-focus={returnFocus === 'idea' || undefined} disabled={session.readOnly || saving} onClick={event => shortcut('idea', event.currentTarget.form!)}>Develop an idea</button>
          : <>
            <button type="button" data-dialog-focus={returnFocus === 'play' || undefined} disabled={session.readOnly || saving} onClick={event => shortcut('play', event.currentTarget.form!)}>Play a character</button>
            <button type="button" data-dialog-focus={returnFocus === 'passage' || undefined} disabled={session.readOnly || saving} onClick={event => shortcut('passage', event.currentTarget.form!)}>Continue my writing</button>
          </>}
      </div>}
    </form>
  </Dialog>;
}
