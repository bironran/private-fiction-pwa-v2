import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { derivedKey, sourceKey } from './repository';
import type { Session } from './session';
import type { Stream } from './syncState';
import type { SyncEvent, SyncStreamStatus } from './syncDiagnostics';
import { Dialog, download } from './ui';

type Scope = 'current' | 'all' | 'globals';
type Results = 'all' | 'attention' | 'success' | 'queued';
type Target = { stream?: string; sequence?: number };
const labels = { '1': 'Settings & library', '3': 'Activity overrides', '2.1': 'Story & author decisions', '2.2': 'Automatic memory' };
const connections = {
  'local-only': 'Local only', disconnected: 'Drive disconnected', connecting: 'Connecting to Drive', connected: 'Drive connected',
  authorization: 'Authorization required', offline: 'Offline', unavailable: 'Drive unavailable', unknown: 'Unknown',
};
const phases: Record<SyncEvent['phase'], string> = {
  connection: 'Drive connection', run: 'Sync run', queue: 'Outbox', discovery: 'Drive discovery', read: 'Media read',
  authenticate: 'Authentication', verify: 'Receipt verification', apply: 'Local application', publish: 'Drive publication',
  receipt: 'Local publication receipt', conflict: 'Conflict reconciliation', compact: 'Source optimization', reclaim: 'Storage reclamation',
};
const outcomes: Record<SyncEvent['outcome'], string> = {
  started: 'Started', queued: 'Queued', coalesced: 'Coalesced', deferred: 'Deferred', skipped: 'Skipped', observed: 'Observed',
  verified: 'Verified', applied: 'Applied', published: 'Published', preserved: 'Preserved', discarded: 'Discarded',
  uncertain: 'Uncertain', failed: 'Failed', cancelled: 'Cancelled',
};
const reasons: Record<NonNullable<SyncEvent['reason']>, string> = {
  disconnected: 'Disconnected this device',
  'waiting-for-local-save': 'Waiting for a local save',
  'waiting-for-copy': 'Waiting for the alternate copy to publish',
  'pending-local-changes': 'Local publications are still pending',
  'no-new-version': 'No new remote version was found',
  'no-remote-version': 'No remote version was found',
  'local-changed': 'Local changes deferred application',
  authorization: 'Google authorization is required',
  'cached-authorization': 'Reused this browser’s Drive authorization',
  'google-popup-closed': 'Google sign-in closed before granting access',
  'google-popup-blocked': 'Google sign-in window could not open',
  offline: 'This device is offline',
  transport: 'Drive transport did not complete',
  timeout: 'Transport deadline expired',
  cancelled: 'Operation cancelled',
  http: 'Drive returned an HTTP error',
  'invalid-locator': 'Drive version discovery or application failed',
  authentication: 'Encrypted records could not be authenticated',
  'incompatible-memory': 'The remote memory was less compatible with the current source',
  'local-storage': 'Local persistence did not complete',
  'receipt-missing': 'The specific publication was not found',
  'receipt-mismatch': 'The remote body differed from the sealed outbox body',
  'exact-receipt': 'Remote body matched the saved outbox body',
  'expected-file': 'Drive acknowledged the preassigned file ID',
  'already-saved': 'This version was already saved',
  'below-pack-threshold': 'The story has too few packs to optimize',
  'protected-packs': 'Referenced packs remain protected',
  'obsolete-snapshot': 'A previous disposable snapshot was removed',
  'drive-purge': 'Author-confirmed Drive purge',
  'settings-conflict': 'Both settings versions were preserved',
  'source-conflict': 'Both author versions were preserved',
  'source-copy': 'The alternate was saved locally as an independent copy',
  'merged-versions': 'Merged versions were committed locally',
};
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const number = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const bytes = (value: number) => value < 1024 ? value + ' B' : value < 1024 ** 2 ?
  (value / 1024).toFixed(value < 10 * 1024 ? 1 : 0) + ' KiB' :
  value < 1024 ** 3 ? (value / 1024 ** 2).toFixed(1) + ' MiB' : (value / 1024 ** 3).toFixed(1) + ' GiB';
const formatRevision = (revision?: number) => revision === undefined ? 'Unknown' : 'r' + revision;
const tone = (value: string) => ['Uncertain', 'Failed', 'Preserved', 'Conflict preserved', 'Attention needed'].includes(value) ? 'attention' :
  ['Synced', 'Published', 'Verified', 'Applied'].includes(value) ? 'good' : 'neutral';
const attention = (event: SyncEvent) => ['failed', 'uncertain', 'preserved'].includes(event.outcome);
function passes(event: SyncEvent, filter: Results) {
  if (filter === 'all') return true;
  if (filter === 'attention') return attention(event);
  if (filter === 'success') return ['applied', 'published', 'verified'].includes(event.outcome);
  return ['queued', 'coalesced', 'deferred'].includes(event.outcome);
}
function eventSummary(event: SyncEvent) {
  return [
    event.reason && reasons[event.reason],
    event.httpStatus !== undefined && ('HTTP ' + event.httpStatus),
    event.elapsedMs !== undefined && (number.format(event.elapsedMs) + ' ms'),
    event.objects !== undefined && (number.format(event.objects) + ' objects'),
    event.reusedObjects !== undefined && event.reusedObjects > 0 && (number.format(event.reusedObjects) + ' reused'),
    event.requests !== undefined && (number.format(event.requests) + ' requests'),
    event.merged !== undefined && (number.format(event.merged) + ' pending saves merged'),
    event.localRevision !== undefined && ('Local ' + formatRevision(event.localRevision)),
    event.remoteRevision !== undefined && ('Remote ' + formatRevision(event.remoteRevision)),
    event.plannedBytes !== undefined && (bytes(event.plannedBytes) + ' scheduled'),
    event.uploadedBytes !== undefined && (bytes(event.uploadedBytes) + ' acknowledged'),
    event.downloadedBytes !== undefined && (bytes(event.downloadedBytes) + ' read'),
    event.partial && 'Transfer measurement incomplete',
  ].filter(Boolean).join(' · ');
}

export function SyncDiagnosticsPanel({ session, target, close, settings }: { session: Session; target: Target; close: () => void; settings: () => void }) {
  const diagnostics = session.syncDiagnostics;
  useSyncExternalStore(diagnostics.subscribe, diagnostics.getVersion);
  const current = session.snapshot.source?.id;
  const events = diagnostics.events();
  const overview = diagnostics.overview();
  const storage = overview.localSyncStorage;
  const currentAliases = new Set(current ? [diagnostics.streamAlias(sourceKey(current)), diagnostics.streamAlias(derivedKey(current))] : []);
  const [scope, setScope] = useState<Scope>(target.stream && !['1', '3'].includes(target.stream) && !currentAliases.has(target.stream) ?
    'all' : current ? 'current' : 'globals');
  const [filter, setFilter] = useState<Results>('all');
  const [stream, setStream] = useState(target.stream);
  const [selected, setSelected] = useState(target.sequence);
  const [tab, setTab] = useState<'streams' | 'events'>(target.stream || target.sequence ? 'events' : 'streams');
  const [detail, setDetail] = useState(Boolean(target.sequence));
  const [feedback, setFeedback] = useState('');
  const eventButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const eventHeading = useRef<HTMLHeadingElement>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(feedbackTimer.current), []);
  const groups = [{ key: 'vault', title: 'Vault', project: false, streams: ['1', '3'] as Stream[] }];
  for (const entry of session.snapshot.globals.entries) {
    if (scope === 'all' || (scope === 'current' && entry.id === current)) groups.push({
      key: entry.id, title: entry.title + (entry.deleted ? ' · Removed' : entry.id === current ? ' · Open' : entry.kind === 'project' ? ' · Project' : ' · Closed'),
      project: entry.kind === 'project', streams: [sourceKey(entry.id), derivedKey(entry.id)],
    });
  }
  const rows = groups.map(group => ({ ...group, streams: group.streams.map(key => diagnostics.stream(key)) }));
  if (scope === 'all') {
    const others = diagnostics.otherStreams(new Set(rows.flatMap(group => group.streams.map(row => row.alias))));
    if (others.length) rows.push({ key: 'uncatalogued', title: 'Other known streams', project: false, streams: others });
  }
  const rowMap = new Map(rows.flatMap(group => group.streams.map(row => [row.alias, row])));
  const matches = (event: SyncEvent) => (stream ? event.stream === stream : !event.stream || rowMap.has(event.stream)) && passes(event, filter);
  const visible = events.filter(matches).reverse();
  const chosen = visible.find(event => event.sequence === selected);
  const missing = selected !== undefined && !events.some(event => event.sequence === selected);
  const chain = chosen ? diagnostics.chain(chosen) : [];
  const showDetail = detail && Boolean(chosen || missing);

  function reset() { setStream(undefined); setSelected(undefined); setDetail(false); }
  function back() {
    setDetail(false);
    requestAnimationFrame(() => (eventButton.current ?? eventHeading.current)?.focus());
  }
  function announce(text: string) {
    clearTimeout(feedbackTimer.current);
    setFeedback(text);
    feedbackTimer.current = setTimeout(() => setFeedback(''), 2300);
  }
  function report() {
    return JSON.stringify({
      schemaVersion: 1, scope, resultFilter: filter, selectedStream: stream, selectedEvent: selected,
      filtered: scope !== 'all' || filter !== 'all' || stream !== undefined, overview,
      streams: rows.flatMap(group => group.streams).filter(row => !stream || row.alias === stream),
      events: visible.slice().reverse(), selectedChain: chain,
      earlierSessionEventsEvicted: overview.evicted > 0, selectedEventUnavailable: missing,
    }, null, 2);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(report()); announce('Report copied'); }
    catch { announce('Clipboard unavailable. Use Download JSON.'); }
  }
  function rowButton(row: SyncStreamStatus, project: boolean) {
    const name = row.family === '2.1' && project ? 'Project & author decisions' : labels[row.family];
    return <button key={row.alias} type="button" className="sync-stream" aria-pressed={stream === row.alias} onClick={() => {
      setStream(row.alias); setSelected(undefined); setTab('events'); setDetail(false);
      if (matchMedia('(max-width: 760px)').matches) requestAnimationFrame(() => eventHeading.current?.focus());
    }}>
      <strong><code>{row.family}</code> {name}</strong><span className="sync-state" data-tone={tone(row.status)}>{row.status}</span>
      <small>{row.family === '2.2' ? 'Derived · rebuildable' : row.family === '2.1' ?
        (row.local?.packs === undefined ? 'Stable source packs' : number.format(row.local.packs) + ' cached packs') :
        row.family === '3' ? 'Whole object · disposable' : 'Whole object · encrypted'}
      </small>
      <small>{row.family !== '3' && <>Local <b>{formatRevision(row.local?.revision)}</b> · </>}
        {row.family === '3' ? 'Last acknowledgment' : 'Last verified remote'} <b>{row.remote ?
          <span title={'Session branch ' + row.remote.alias}>{row.remote.revision === undefined ? row.remote.alias : formatRevision(row.remote.revision)}</span> : 'Unknown'}</b>
        {row.remote?.at && ' · ' + time.format(row.remote.at)}
      </small>
      {(row.local?.bytes !== undefined || row.queued > 0 || row.uncertain > 0 || row.conflicts > 0 || row.deferred) &&
        <small>{[row.local?.bytes !== undefined && bytes(row.local.bytes) + ' cached ciphertext', row.queued > 0 && row.queued + ' queued',
          row.uncertain > 0 && row.uncertain + ' uncertain', row.conflicts > 0 && row.conflicts + ' preserved alternate',
          row.deferred && row.status !== 'Pending remote refresh' && 'Remote refresh pending'].filter(Boolean).join(' · ')}</small>}
    </button>;
  }

  return <Dialog title="Sync diagnostics" className="workspace-dialog sync-dialog" subtitle="Drive replication · Current unlocked session"
    close={() => { if (showDetail && matchMedia('(max-width: 760px)').matches) back(); else close(); }} closeButton={close}>
    <section className="sync-overview" aria-label="Sync overview">
      <div><span className="eyebrow">Connection</span><strong>{connections[overview.connection]}</strong>
        <small>{overview.lastContact ? 'Last contact ' + time.format(overview.lastContact) : 'No contact this session'}</small></div>
      <div><span className="eyebrow">Waiting to sync</span><strong>{overview.outboxKnown ? number.format(overview.queued + overview.uncertain) +
        (overview.queued + overview.uncertain === 1 ? ' publication' : ' publications') : 'Unknown'}</strong>
        <small>{overview.headerPendingVerification ? 'Vault setup needs verification' :
          overview.outboxKnown ? overview.queued + ' queued · ' + overview.uncertain + ' uncertain' : 'Outbox has not been read'}</small></div>
      <div><span className="eyebrow">Transfer · this session</span><strong aria-label={'Uploaded ' + bytes(overview.transfer.uploadedBytes) + ', downloaded ' + bytes(overview.transfer.downloadedBytes)}>
        ↑ {bytes(overview.transfer.uploadedBytes)} · ↓ {bytes(overview.transfer.downloadedBytes)}</strong>
        <small title={overview.transfer.requests + ' requests · ' + overview.transfer.metadataRequests + ' metadata · ' +
          overview.transfer.uploadAttempts + ' upload / ' + overview.transfer.downloadAttempts + ' download attempts'}>
          {overview.transfer.requests} requests · {overview.transfer.partial ? 'Partial measurement' : overview.transfer.metadataRequests + ' metadata'}
        </small></div>
      <div><span className="eyebrow">Needs attention</span><strong data-tone={overview.attention ? 'attention' : 'neutral'}>{overview.attention} {overview.attention === 1 ? 'stream' : 'streams'}</strong>
        <small>{overview.attention ? 'Review observed stream outcomes' : 'No affected streams observed'}</small></div>
    </section>
    <div className="sync-toolbar">
      <label><span>Scope</span><select name="sync-scope" aria-label="Stream scope" value={scope} onChange={event => { setScope(event.target.value as Scope); reset(); }}>
        {current && <option value="current">Current story + globals</option>}<option value="all">All known streams</option><option value="globals">Globals only</option>
      </select></label>
      <label><span>Results</span><select name="sync-results" aria-label="Filter results" value={filter} onChange={event => { setFilter(event.target.value as Results); setSelected(undefined); setDetail(false); }}>
        <option value="all">All results</option><option value="attention">Attention only</option>
        <option value="success">Successful</option><option value="queued">Queued / deferred</option>
      </select></label>
      <button type="button" className="outline" onClick={() => void copy()}>Copy report</button>
      <button type="button" className="outline" onClick={() => { download('private-fiction-sync-diagnostics.json', report()); announce('Download started'); }}>Download JSON</button>
    </div>
    <nav className="sync-tabs" aria-label="Sync diagnostics views">
      <button type="button" aria-pressed={tab === 'streams'} onClick={() => { setTab('streams'); setDetail(false); }}>Streams</button>
      <button type="button" aria-pressed={tab === 'events'} onClick={() => { setTab('events'); setDetail(false); }}>Event log</button>
    </nav>
    <div className="sync-body" data-tab={tab} data-detail={showDetail}>
      <section className="sync-streams" aria-label="Streams">
        <header><h3>Streams</h3><button type="button" className="outline" onClick={reset}>All in scope</button></header>
        <div className="sync-scroll" role="region" aria-label="Streams in scope" tabIndex={0}>
          <section className="sync-storage" aria-labelledby="sync-storage-heading">
            <h4 id="sync-storage-heading">Local sync storage</h4>
            <dl>
              <div><dt>Outbox size</dt><dd>{storage.outboxBytes === undefined ? 'Unknown' : bytes(storage.outboxBytes) + ' logical'}</dd></div>
              <div><dt>Pending publications</dt><dd>{overview.outboxKnown ?
                `${number.format(overview.queued + overview.uncertain)} · ${overview.queued} queued · ${overview.uncertain} uncertain` : 'Unknown'}</dd></div>
              <div><dt>Protected packs</dt><dd>{storage.protectedPacks === undefined ? 'Unknown' :
                `${number.format(storage.protectedPacks)} · ${storage.measuredPacks === storage.protectedPacks ? bytes(storage.measuredPackBytes!) :
                  storage.measuredPacks ? bytes(storage.measuredPackBytes!) + ' measured (partial)' : 'size unknown'}`}</dd></div>
              <div><dt>Oldest pending change</dt><dd>{storage.oldestPending !== undefined ? date.format(storage.oldestPending) :
                overview.outboxKnown && !overview.queued && !overview.uncertain ? 'None' : 'Unknown'}</dd></div>
              <div><dt>Browser storage usage</dt><dd>{storage.usage === undefined && storage.quota === undefined ? 'Unknown' :
                [storage.usage, storage.quota].map(value => value === undefined ? 'Unknown' : bytes(value)).join(' / ') + ' estimated'}</dd></div>
              <div><dt>Available storage</dt><dd>{storage.available === undefined ? 'Unknown' : bytes(storage.available) + ' estimated'}</dd></div>
              <div><dt>Storage persistence</dt><dd>{storage.persistence}</dd></div>
            </dl>
            <small>Browser estimates cover this origin. Protected packs are counted in author storage.</small>
          </section>
          {rows.map(group => <div className="sync-group" key={group.key}><h4 className="truncate">{group.title}</h4>{group.streams.map(row => rowButton(row, group.project))}</div>)}
        </div>
        <small className="sync-excluded">Session diagnostics, device drafts and recovery stay on this device.</small>
      </section>
      <section className="sync-events" aria-label="Sync event log">
        <header><h3 ref={eventHeading} tabIndex={-1} className="truncate">Event log{stream && rowMap.has(stream) ? ' · ' + labels[rowMap.get(stream)!.family] : ''}</h3>
          <small>{visible.length} of {events.length} events</small></header>
        <div className="sync-scroll sync-event-list" role="region" aria-label="Events in scope" tabIndex={0}>
          {visible.length === 0 && <p className="sync-empty">No events in this view.</p>}
          {visible.map(event => <button key={event.sequence} type="button" ref={chosen === event ? eventButton : undefined}
            className="sync-event" aria-pressed={chosen === event} onClick={() => {
              setSelected(event.sequence); setDetail(true);
              if (matchMedia('(max-width: 760px)').matches) requestAnimationFrame(() => backButton.current?.focus());
            }}>
            <time>{time.format(event.at)}</time>
            <span className="truncate"><strong>{phases[event.phase]}</strong><small className="truncate">
              {event.family ? event.family + ' · ' : ''}{event.reason ? reasons[event.reason] : event.trigger}
            </small></span>
            <span className="sync-state" data-tone={tone(outcomes[event.outcome])}>{outcomes[event.outcome]}</span>
          </button>)}
        </div>
        <section className="sync-detail" aria-label="Selected event details">
          <header><h4 className="truncate">{chosen ? 'Run ' + chosen.run + ' · ' + phases[chosen.phase] : missing ? 'Event unavailable' : 'Select an event'}</h4>
            <button type="button" ref={backButton} className="outline sync-back" onClick={back}>Back to log</button></header>
          <div className="sync-scroll sync-detail-scroll" role="region" aria-label="Causal evidence" tabIndex={0}>
            {chosen && <>
              <dl><div><dt>Stream</dt><dd>{chosen.family ? chosen.family + ' · ' + labels[chosen.family] : 'Vault'}</dd></div>
                <div><dt>Outcome</dt><dd data-tone={tone(outcomes[chosen.outcome])}>{outcomes[chosen.outcome]}</dd></div>
                <div><dt>Elapsed</dt><dd>{chosen.elapsedMs === undefined ? 'Unknown' : number.format(chosen.elapsedMs) + ' ms'}</dd></div>
                <div><dt>Acknowledged upload</dt><dd>{chosen.uploadedBytes === undefined ? 'Unknown' : bytes(chosen.uploadedBytes)}</dd></div>
                <div><dt>Measured download</dt><dd>{chosen.downloadedBytes === undefined ? 'Unknown' : bytes(chosen.downloadedBytes)}</dd></div>
                <div><dt>Captured</dt><dd>{time.format(chosen.at)}</dd></div></dl>
              <ol>{chain.map(step => <li key={step.sequence}><time>{time.format(step.at)}</time>
                <span><strong>{phases[step.phase]} · {outcomes[step.outcome]}</strong>{eventSummary(step) && <small>{eventSummary(step)}</small>}</span>
              </li>)}</ol>
              {overview.evicted > 0 && <p className="muted">Earlier session events were evicted. This chain may be incomplete.</p>}
            </>}
            {missing && <p className="muted">This event is no longer in session history. The stream’s current observations are still available.</p>}
          </div>
        </section>
      </section>
    </div>
    <footer className="sync-footer"><span>{overview.evicted ? overview.evicted + ' earlier events evicted' : 'Local observations · Current session'}</span>
      <button type="button" onClick={settings}>Drive &amp; data settings</button></footer>
    {feedback && <div className="sync-feedback" role="status">{feedback}</div>}
  </Dialog>;
}
