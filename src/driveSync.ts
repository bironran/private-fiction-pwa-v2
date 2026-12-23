import { environment } from './environment';
import { mergeAISelection, providerIds } from './providerConfig';
import type { Envelope } from './crypto';
import { compatibleBatches, foundationFields, retainedConversation, same, type Activity, type Derived, type Globals, type Settings, type Source } from './domain';
import { DriveFiles, validFile, type Locator } from './driveFiles';
import { decodeRecord, encodeRecord, type WireEnvelope } from './recordWire';
import { DriveApplyChanged, LocalDatabase, Repository, SupersededSave, activityKey, derivedKey, globalsKey, packAddress, sourceKey } from './repository';
import { appendPublication, summarizePublication, type PackRef, type Publication, type Snapshot, type Stream, type SyncState } from './syncState';
import { SyncDiagnostics, syncFailure, type SyncContext } from './syncDiagnostics';

type Payload = {
  parents: string[];
  head: WireEnvelope | Activity;
  refs: PackRef[];
  files: Record<string, string>;
  inline: WireEnvelope[];
};
type Remote = { snapshot: Snapshot; parents: string[]; files: Record<string, string>; inline: Map<string, Envelope> };
export type DriveConflict = { stream: Stream; file: string; settings?: string[]; alternates?: number };
export type Refresh = { changed?: true; conflict?: DriveConflict; deferred?: 'local' | 'upload' };
const disposable = (stream: Stream) => stream === activityKey || stream.startsWith('2.2/');

function mergeGlobals(base: Globals | undefined, local: Globals, remote: Globals, prefer?: 'local' | 'remote') {
  const conflicts: string[] = [];
  function pick<T>(name: string, before: T, a: T, b: T) {
    if (same(a, b) || same(b, before)) return a;
    if (same(a, before)) return b;
    conflicts.push(name);
    return prefer === 'remote' ? b : a;
  }
  const a = local.settings;
  const b = remote.settings;
  const prior = base?.settings;
  const keys: Settings['keys'] = {};
  for (const provider of providerIds) {
    if (provider === 'custom') continue;
    const selected = pick(`${provider} API key`, prior?.keys?.[provider], a.keys?.[provider], b.keys?.[provider]);
    if (selected) keys[provider] = selected;
  }
  const settings = {
    ...mergeAISelection(prior, a, b, pick),
    theme: pick('theme', prior?.theme, a.theme, b.theme)!,
    idleMinutes: pick('idle lock', prior?.idleMinutes, a.idleMinutes, b.idleMinutes)!,
    newStorySetupDismissedRevision: pick('new story setup', prior?.newStorySetupDismissedRevision,
      a.newStorySetupDismissedRevision, b.newStorySetupDismissedRevision),
    personality: pick('partnership defaults', prior?.personality, a.personality, b.personality)!,
    participation: pick('automatic Coauthor participation', prior?.participation, a.participation, b.participation),
    systemPromptVersion: pick('system prompt version', prior?.systemPromptVersion, a.systemPromptVersion, b.systemPromptVersion),
    keys,
  };
  const entries = new Map(local.entries.map(entry => [entry.id, entry]));
  const previous = new Map(base?.entries.map(entry => [entry.id, entry]));
  for (const incoming of remote.entries) {
    const current = entries.get(incoming.id);
    if (!current) entries.set(incoming.id, incoming);
    else {
      const drivePurge = current.drivePurge === 'complete' || incoming.drivePurge === 'complete' ?
        'complete' : current.drivePurge ?? incoming.drivePurge;
      entries.set(incoming.id, {
        ...current,
        title: pick(`Title of “${current.title}”`, previous.get(current.id)?.title, current.title, incoming.title)!,
        updated: Math.max(current.updated, incoming.updated),
        createdAt: current.createdAt ?? incoming.createdAt,
        ...(Number(incoming.lastWrittenAt ?? 0) > Number(current.lastWrittenAt ?? 0) && {
          lastWrittenAt: incoming.lastWrittenAt, counts: incoming.counts,
        }),
        folder: pick(`Folder for “${current.title}”`, previous.get(current.id)?.folder, current.folder, incoming.folder),
        favorite: pick(`Favorite “${current.title}”`, previous.get(current.id)?.favorite, current.favorite, incoming.favorite),
        archived: pick(`Archive “${current.title}”`, previous.get(current.id)?.archived, current.archived, incoming.archived),
        ...(current.deleted || incoming.deleted || drivePurge ? { deleted: true } : {}),
        ...(drivePurge && { drivePurge }),
      });
    }
  }
  return { value: { settings, entries: [...entries.values()] }, conflicts };
}

function mergeSource(base: Source, local: Source, remote: Source) {
  const retirements = retainedConversation(local, remote.discussionRetirements).discussionRetirements;
  // Keep linked history and proposal receipts together. Independently edited
  // standalone author fields can merge without rewriting either chronology.
  const standalone = ['title', 'foundation', 'partnership', 'opening', 'legacy', 'writingInstructions', 'narrativeStyle'] as const;
  const story = (value: Source) => {
    const { discussionRetirements: _retired, ...rest } = retainedConversation(value, retirements);
    for (const key of standalone) Reflect.deleteProperty(rest, key);
    return rest;
  };
  const choose = <T>(before: T, a: T, b: T) => same(a, b) || same(before, b) ? a : same(before, a) ? b : undefined;
  const body = choose(story(base), story(local), story(remote));
  if (!body) return;
  const next = { ...body, ...(retirements && { discussionRetirements: retirements }) };
  for (const key of standalone) {
    if (same(local[key], remote[key]) || same(base[key], remote[key])) Object.assign(next, { [key]: local[key] });
    else if (same(base[key], local[key])) Object.assign(next, { [key]: remote[key] });
    else return;
  }
  return next;
}

export class DriveSync {
  private stopping = false;
  private publishing?: Promise<Stream[]>;
  private loading = new Map<string, Promise<Remote>>();
  private flushed = new Set<Stream>();
  readonly errors = new Map<Stream, string>();
  constructor(private readonly repo: Repository, private readonly drive: DriveFiles, private readonly vault: string) {}

  close() {
    this.stopping = true;
    this.drive.close();
    this.loading.clear();
  }

  get statistics() { return this.drive.statistics; }
  get needsAuthorization() { return this.drive.needsAuthorization; }
  private get diagnostics() { return this.repo.syncDiagnostics; }
  private active = () => !this.stopping;
  private check() { if (this.stopping) throw new DOMException('Drive disconnected', 'AbortError'); }

  static async open(repo: Repository, drive: DriveFiles, seed: boolean, context = repo.syncDiagnostics.begin('connect')) {
    const diagnostics = drive.diagnostics = repo.syncDiagnostics;
    repo.observeSync();
    try {
      diagnostics.record(context, { phase: 'connection', outcome: 'started' });
      const header = await repo.local.header();
      if (!header) throw new Error('The local vault is missing');
      const sync = new DriveSync(repo, drive, header.vault);
      const state = await repo.local.syncState();
      if (state?.ready) {
        if (!await drive.exists(state.header, context)) throw new Error('This Google account cannot access the saved Drive vault');
        if (seed && state.autoConnectDisabled) await repo.local.editSync(current => {
          if (!current || current.header !== state.header) throw new Error('The Drive connection changed');
          delete current.autoConnectDisabled;
          return current;
        });
      } else if (!seed) {
        throw new Error('Connect Google Drive to finish setting up this vault');
      } else if (state) {
        await drive.publishHeader(header, state.header, true, context);
        await sync.saveReceipt(context, () => repo.local.editSync(current => {
          if (!current || current.header !== state.header) throw new Error('The Drive connection changed');
          return { ...current, ready: true };
        }));
      } else {
        const existing = await drive.list('header', header.vault, context);
        if (existing.length) throw new Error('This vault already exists in Drive. Open it on a device with its Drive connection or restore it in a new browser profile.');
        const file = await drive.fileId(context);
        // Called during explicit setup, before the header is advertised to a
        // second device. State is installed before the first remote mutation.
        const globals = await repo.globals();
        const streams = globals.entries.filter(entry => !entry.deleted)
          .flatMap(entry => [`2.1/${entry.id}`, `2.2/${entry.id}`] as Stream[]);
        const catalog = await repo.snapshot(globalsKey);
        const activity = await repo.snapshot(activityKey);
        const snapshots = (await Promise.all(streams.map(stream => repo.snapshot(stream)))).filter(snapshot => snapshot !== undefined);
        if (!catalog || !('revision' in catalog.head) || !same(await repo.globals(), globals)) throw new Error('The library changed while connecting. Try again.');
        await sync.saveReceipt(context, () => repo.local.commit([], [...snapshots, catalog].map(snapshot => [snapshot.stream, (snapshot.head as Envelope).revision]),
          repo.unlocked, [], (current, writes) => {
            if (current) throw new Error('This device already started connecting');
            const next: SyncState = { header: file, pending: [], bases: {} };
            for (const snapshot of [...snapshots, catalog, activity]) if (snapshot) appendPublication(next, writes, snapshot);
            return next;
          }, context), 'queued');
        await drive.publishHeader(header, file, false, context);
        await sync.saveReceipt(context, () => repo.local.editSync(current => {
          if (!current || current.header !== file) throw new Error('The Drive connection changed');
          return { ...current, ready: true };
        }));
      }
      diagnostics.connectionState('connected');
      diagnostics.record(context, { phase: 'connection', outcome: 'observed' });
      return sync;
    } catch (error) {
      const failure = syncFailure(error, 'transport');
      diagnostics.connectionState(failure.reason === 'authorization' ? 'authorization' : 'unavailable');
      diagnostics.record(context, { phase: 'connection', ...failure });
      throw error;
    }
  }

  static async restore(local: LocalDatabase, password: string, drive: DriveFiles, locator: Locator, context?: SyncContext) {
    const diagnostics = drive.diagnostics ??= new SyncDiagnostics();
    const initial = context ?? diagnostics.begin('restore');
    diagnostics.record(initial, { phase: 'authenticate', outcome: 'started' });
    if (locator.namespace !== environment.driveNamespace || locator.slot !== 'header') throw new Error('Invalid Drive vault locator');
    const header = await drive.header(locator.file, initial);
    if (header.vault !== locator.vault) throw new Error('Drive vault identity does not match its locator');
    const repo = await Repository.fromHeader(local, password, header, diagnostics);
    repo.observeSync();
    const sync = new DriveSync(repo, drive, header.vault);
    const stream = diagnostics.scope(initial, globalsKey);
    try {
      diagnostics.record(initial, { phase: 'authenticate', outcome: 'verified' });
      const { tips } = await sync.graph(globalsKey, stream);
      if (!tips.length) throw new Error('The library has not been published to Drive yet');
      const next = await sync.verified(tips[0], stream);
      await sync.apply(stream, () => repo.installDrive(globalsKey, next.records,
        { file: tips[0].file, packs: next.remote.files }, undefined, { header, file: locator.file }));
      diagnostics.remote(globalsKey, tips[0].file, 'revision' in next.remote.snapshot.head ? next.remote.snapshot.head.revision : undefined, true);
      diagnostics.connectionState('connected');
      return { repo, sync };
    } catch (error) { repo.clear(false); throw error; }
  }

  private async graph(stream: Stream, context: SyncContext) {
    const rows = await this.drive.list(stream, this.vault, context);
    const graph = new Map(rows.map(row => [row.file, row]));
    if (!disposable(stream) && rows.some(row => row.parents.some(parent => !graph.has(parent)))) {
      throw new Error('Drive has an unavailable publication. Local work is safe.');
    }
    const parents = new Set(rows.flatMap(row => row.parents));
    const tips = rows.filter(row => !parents.has(row.file))
      .sort((a, b) => b.updated.localeCompare(a.updated) || a.file.localeCompare(b.file));
    if (rows.length && !tips.length) throw new Error('Drive has no readable publication tip');
    return { graph, tips };
  }

  private remote(stream: Stream, file: string, context: SyncContext) {
    const key = `${stream}/${file}`;
    let loading = this.loading.get(key);
    if (loading) {
      this.diagnostics.record(context, { phase: 'read', outcome: 'observed', reusedObjects: 1 });
      return loading;
    }
    loading = (async (): Promise<Remote> => {
      const wire = await this.drive.json<WireEnvelope>(file, undefined, context);
      try {
        const data = await this.repo.openRemote<Payload>(stream, file, decodeRecord(wire));
        const { parents, head, refs, files, inline } = data;
        if (!Array.isArray(parents) || parents.length > 2 || !parents.every(validFile) || !Array.isArray(refs) ||
          !files || typeof files !== 'object' || Object.values(files).some(value => !validFile(value)) || !Array.isArray(inline)) {
          throw new Error('Invalid authenticated Drive publication');
        }
        const records = new Map(inline.map(record => [record.key, decodeRecord(record)]));
        if (refs.length !== Object.keys(files).length || refs.some(ref => !Object.hasOwn(files, ref.id)) ||
          [...records.keys()].some(address => !refs.some(ref => files[ref.id] === file && packAddress(stream, ref) === address))) {
          throw new Error('Invalid Drive pack locators');
        }
        const snapshot = { stream, head: stream === activityKey ? head as Activity : decodeRecord(head as WireEnvelope), packs: refs };
        return { snapshot, files, inline: records, parents };
      } catch (error) {
        this.diagnostics.record(context, { phase: 'authenticate', ...syncFailure(error, 'authentication') });
        throw error;
      }
    })();
    // Cache only in-flight reads. No closed story plaintext or media history
    // is retained in RAM by the sync worker.
    this.loading.set(key, loading);
    const remove = () => { if (this.loading.get(key) === loading) this.loading.delete(key); };
    void loading.then(remove, remove);
    return loading;
  }

  private async verified(locator: Locator, context: SyncContext, data?: Remote, observe = true) {
    const started = performance.now();
    const remote = data ?? await this.remote(locator.slot as Stream, locator.file, context);
    try {
      if (!same(remote.parents, locator.parents)) throw new Error('Drive locator does not match its encrypted publication');
      const result = await this.repo.verifySnapshot(remote.snapshot, async ref => {
        const file = remote.files[ref.id];
        const pack = (file === locator.file ? remote : await this.remote(remote.snapshot.stream, file, context)).inline.get(packAddress(remote.snapshot.stream, ref));
        if (!pack) throw new Error('Drive source pack is unavailable');
        return pack;
      });
      const revision = 'revision' in remote.snapshot.head ? remote.snapshot.head.revision : undefined;
      this.diagnostics.record(context, { phase: 'authenticate', outcome: 'verified', remoteRevision: revision,
        reusedObjects: result.reused, elapsedMs: performance.now() - started });
      if (observe) this.diagnostics.remote(remote.snapshot.stream, locator.file, revision);
      return { remote, ...result };
    } catch (error) {
      this.diagnostics.record(context, { phase: 'authenticate', ...syncFailure(error, 'authentication') });
      throw error;
    }
  }

  private async ancestors(tip: Locator, graph: Map<string, Locator>, bodies: Map<string, Remote>, context: SyncContext, stop?: string) {
    const ancestors = new Set<string>();
    const upcoming = [tip];
    while (upcoming.length) {
      const row = upcoming.pop()!;
      if (ancestors.has(row.file)) continue;
      ancestors.add(row.file);
      if (row.file === stop) break;
      const data = bodies.get(row.file) ?? await this.remote(row.slot as Stream, row.file, context);
      bodies.set(row.file, data);
      if (!same(data.parents, row.parents)) throw new Error('Drive ancestry does not match its encrypted publication');
      for (const parent of data.parents) {
        const previous = graph.get(parent);
        if (previous) upcoming.push(previous);
      }
    }
    return ancestors;
  }

  async refresh(stream: Stream, allowInstall: () => boolean = this.active, prefer?: 'local' | 'remote',
    context = this.diagnostics.begin(prefer ? 'resolve' : 'open', stream)): Promise<Refresh> {
    const check = this.diagnostics.scope(context, stream);
    this.diagnostics.doing(stream, true);
    const started = performance.now();
    try {
      const result = await this.refreshStream(stream, allowInstall, prefer, check);
      this.diagnostics.status(stream, result.deferred ? { deferred: true } :
        { deferred: false, refreshFailed: false, conflict: result.conflict?.alternates ?? Number(Boolean(result.conflict)) });
      if (result.conflict) this.diagnostics.record(check, { phase: 'conflict', outcome: 'preserved',
        reason: stream === globalsKey ? 'settings-conflict' : 'source-conflict', elapsedMs: performance.now() - started });
      return result;
    } catch (error) {
      if (error instanceof SupersededSave || error instanceof DriveApplyChanged) {
        this.check();
        const state = await this.repo.local.syncState();
        const pending = state?.pending.some(item => item.stream === stream);
        this.diagnostics.status(stream, { deferred: true });
        return this.deferApply(check, pending ? 'upload' : 'local');
      }
      const failure = syncFailure(error, 'invalid-locator');
      if (failure.outcome === 'failed') this.diagnostics.status(stream, { refreshFailed: true, deferred: false });
      this.diagnostics.record(check, { phase: 'run', ...failure, elapsedMs: performance.now() - started });
      throw error;
    } finally { this.diagnostics.doing(stream, false); }
  }

  private async refreshStream(stream: Stream, allowInstall: () => boolean, prefer: 'local' | 'remote' | undefined, context: SyncContext): Promise<Refresh> {
    this.check();
    if (stream.startsWith('2.') && (await this.repo.globals()).entries.some(entry => entry.id === stream.slice(4) && entry.drivePurge)) {
      this.diagnostics.record(context, { phase: 'apply', outcome: 'skipped', reason: 'drive-purge' });
      return {};
    }
    const state = await this.repo.local.syncState();
    if (!state?.ready || state.pending.some(item => item.stream === stream)) {
      return this.deferApply(context, 'upload');
    }
    const base = state.bases[stream];
    const { graph, tips } = await this.graph(stream, context);
    if (base && !disposable(stream) && !graph.has(base.file)) throw new Error('The saved Drive version is unavailable. Local work is safe.');
    const candidates = tips.filter(tip => tip.file !== base?.file && !base?.kept?.includes(tip.file));
    const target = candidates[0];
    if (!target) {
      this.diagnostics.record(context, { phase: 'apply', outcome: 'skipped', reason: tips.length ? 'no-new-version' : 'no-remote-version' });
      return {};
    }
    if (!allowInstall()) return this.deferApply(context);
    const bodies = new Map<string, Remote>();
    const ancestry = base && !disposable(stream) ? await this.ancestors(target, graph, bodies, context, base.file) : undefined;
    if (!base || disposable(stream) || ancestry?.has(base.file)) {
      if (!allowInstall()) return this.deferApply(context);
      const next = await this.verified(target, context, bodies.get(target.file));
      if (stream.startsWith('2.2/')) {
        const source = await this.repo.source(stream.slice(4));
        const local = (await this.repo.derived(source.id)).value;
        const remote = next.value as Derived;
        const score = (value: Derived) => compatibleBatches(source, value).length + Number(Boolean(foundationFields(source, value)));
        if (score(remote) < score(local)) {
          this.diagnostics.record(context, { phase: 'apply', outcome: 'discarded', reason: 'incompatible-memory' });
          return {};
        }
      }
      if (!allowInstall() || !this.active()) return this.deferApply(context);
      if (base && stream.startsWith('2.1/')) {
        const local = await this.repo.source(stream.slice(4));
        const remote = next.value as Source;
        const retained = retainedConversation(remote, local.discussionRetirements);
        if (!same(retained, remote)) {
          await this.apply(context, () => this.repo.resolveDrive(stream, retained, [target.file], base.file, allowInstall, context));
          return { changed: true };
        }
      }
      await this.apply(context, () => this.repo.installDrive(stream, next.records,
        { file: target.file, packs: next.remote.files, kept: base?.kept }, base?.file, undefined, allowInstall));
      this.diagnostics.remote(stream, target.file, 'revision' in next.remote.snapshot.head ? next.remote.snapshot.head.revision : undefined, true);
      const other = candidates[1];
      return { changed: true, ...(!disposable(stream) && other && { conflict: { stream, file: other.file, alternates: candidates.length - 1 } }) };
    }
    const other = { stream, file: target.file, alternates: candidates.length };
    if (!allowInstall()) return this.deferApply(context);
    const localTip = graph.get(base.file)!;
    const prior = await this.ancestors(localTip, graph, bodies, context);
    const common = [...ancestry!].find(file => prior.has(file));
    const incoming = await this.verified(target, context, bodies.get(target.file));
    const ancestor = common ? (await this.verified(graph.get(common)!, context, bodies.get(common), false)).value : undefined;
    let merged: unknown;
    if (stream === globalsKey) {
      const selection = mergeGlobals(ancestor as Globals | undefined, await this.repo.globals(), incoming.value as Globals, prefer);
      if (selection.conflicts.length && !prefer) return { conflict: { ...other, settings: selection.conflicts } };
      merged = selection.value;
    } else if (common) {
      merged = mergeSource(ancestor as Source, await this.repo.source(stream.slice(4)), incoming.value as Source);
    }
    if (!merged) return { conflict: other };
    if (!allowInstall() || !this.active()) return this.deferApply(context);
    await this.apply(context, () => this.repo.resolveDrive(stream, merged, [base.file, target.file], base.file, allowInstall, context));
    this.diagnostics.record(context, { phase: 'conflict', outcome: 'applied', reason: 'merged-versions' });
    return { changed: true };
  }

  private deferApply(context: SyncContext, deferred: NonNullable<Refresh['deferred']> = 'local'): Refresh {
    this.diagnostics.record(context, { phase: 'apply', outcome: 'deferred', reason: deferred === 'upload' ? 'pending-local-changes' : 'local-changed' });
    return { deferred };
  }

  private async apply(context: SyncContext, commit: () => Promise<void>) {
    const started = performance.now();
    try {
      await commit();
      this.diagnostics.record(context, { phase: 'apply', outcome: 'applied', elapsedMs: performance.now() - started });
    } catch (error) {
      if (!(error instanceof SupersededSave || error instanceof DriveApplyChanged)) {
        this.diagnostics.record(context, { phase: 'apply', ...syncFailure(error, 'local-storage') });
      }
      throw error;
    }
  }

  private async saveReceipt(context: SyncContext, commit: () => Promise<void>, outcome: 'queued' | 'applied' = 'applied', captured?: () => boolean) {
    try {
      await commit();
      this.diagnostics.record(context, captured && !captured() ? { phase: 'receipt', outcome: 'deferred', reason: 'local-changed' } :
        { phase: 'receipt', outcome });
    } catch (error) {
      this.diagnostics.record(context, { phase: 'receipt', ...syncFailure(error, 'local-storage') });
      throw error;
    }
  }

  async alternate(stream: Stream, file?: string, context = this.diagnostics.begin('resolve', stream)) {
    const { tips, graph } = await this.graph(stream, context);
    const locator = file ? graph.get(file) : tips[0];
    if (!locator) throw new Error('The Drive version is unavailable');
    const source = (await this.verified(locator, context)).value as Source;
    const local = await this.repo.source(source.id).catch(() => undefined);
    return retainedConversation(source, local?.discussionRetirements);
  }

  private async drivePurges(context: SyncContext, knownCatalog?: string) {
    const purges = new Set<string>();
    const catalog = this.diagnostics.scope(context, globalsKey);
    const { tips } = await this.graph(globalsKey, catalog);
    for (const tip of tips) {
      if (tip.file === knownCatalog) continue;
      const { value } = await this.verified(tip, catalog, undefined, false);
      for (const entry of (value as Globals).entries) if (entry.deleted && entry.drivePurge) purges.add(entry.id);
    }
    return purges;
  }

  async *purgeRemoved(ids: ReadonlySet<string>, context: SyncContext) {
    const entries = (await this.repo.globals()).entries.filter(item => ids.has(item.id));
    if (entries.length !== ids.size || entries.some(item => !item.deleted || !item.drivePurge)) {
      throw new Error('Remove each item from the library before purging it.');
    }
    const pending = entries.filter(item => item.drivePurge === 'pending');
    if (!pending.length) return;
    const state = await this.repo.local.syncState();
    if (!state?.ready) throw new Error('Connect Google Drive to purge this item.');
    const purges = await this.drivePurges(context);
    if (pending.some(item => !purges.has(item.id))) throw new Error('The purge request has not synced. Try again.');
    await this.publishing;
    for (const { id } of pending) {
      const itemContext = this.diagnostics.scope(context, sourceKey(id));
      try { await this.purgeStreams(id, state.header, itemContext); }
      catch (error) {
        this.diagnostics.record(itemContext, { phase: 'reclaim', ...syncFailure(error, 'transport') });
        throw error;
      }
      yield id;
    }
  }

  private async purgeStreams(id: string, header: string, context: SyncContext) {
    const streams = [sourceKey(id), derivedKey(id)];
    const files = await Promise.all(streams.map(stream => this.drive.list(stream, this.vault, this.diagnostics.scope(context, stream))));
    for (const [index, stream] of streams.entries()) {
      const scoped = this.diagnostics.scope(context, stream);
      this.diagnostics.record(scoped, { phase: 'reclaim', outcome: 'started', reason: 'drive-purge', objects: files[index].length });
      for (const { file } of files[index]) {
        this.check();
        const removed = await this.drive.deleteFile(file, scoped);
        this.diagnostics.record(scoped, { phase: 'reclaim', outcome: removed ? 'applied' : 'skipped', reason: 'drive-purge',
          objects: Number(removed), requests: 1, metadataRequests: 1 });
      }
    }
    const remaining = await Promise.all(streams.map(stream => this.drive.list(stream, this.vault, this.diagnostics.scope(context, stream))));
    if (remaining.some(rows => rows.length)) throw new Error('Drive still lists files for this item. Try the purge again.');
    await this.clearPurgedSyncState(id, header, context);
    for (const stream of streams) {
      this.diagnostics.record(this.diagnostics.scope(context, stream), { phase: 'reclaim', outcome: 'verified', reason: 'drive-purge' });
    }
  }

  flush(only?: Set<Stream>, context = this.diagnostics.begin(only ? 'save' : 'manual')): Promise<Stream[]> {
    if (this.publishing) return this.publishing;
    this.publishing = this.drain(context, only).finally(() => { this.publishing = undefined; });
    return this.publishing;
  }

  private async drain(context: SyncContext, only?: Set<Stream>) {
    const failures = new Set<Stream>();
    const state = await this.repo.local.syncState();
    if (!state?.ready) return [];
    if (!state.pending.some(item => !only || only.has(item.stream))) return [];
    if (!await this.drive.exists(state.header, context)) throw new Error('The saved Drive vault is unavailable. Local work is safe.');
    let remotePurges: Promise<Set<string>> | undefined;
    for (const captured of state.pending) {
      if (!this.active()) break;
      if (failures.has(captured.stream) || (only && !only.has(captured.stream))) continue;
      const operation = this.diagnostics.scope(context, captured.stream, captured.operation);
      this.diagnostics.doing(captured.stream, true);
      try {
        const latest = (await this.repo.local.syncState())!;
        if (!latest.pending.some(item => item.operation === captured.operation)) continue;
        const item = await this.repo.local.publication(captured.operation);
        if (!item) {
          if ((await this.repo.local.syncState())?.pending.some(entry => entry.operation === captured.operation)) {
            throw new Error('A pending Drive publication is missing. Local work is safe.');
          }
          continue;
        }
        if (item.stream.startsWith('2.')) {
          const id = item.stream.slice(4);
          const entry = (await this.repo.globals()).entries.find(entry => entry.id === id);
          // Refresh the purge fence once per writing batch, including a retry
          // whose sealed source upload predates the other device's purge.
          if (entry?.drivePurge || (await (remotePurges ??= this.drivePurges(context, latest.bases[globalsKey]?.file))).has(id)) {
            await this.clearPurgedSyncState(id, latest.header, context);
            continue;
          }
        }
        if (item?.resolution?.after.some(operation => latest.pending.some(entry => entry.operation === operation))) {
          failures.add(captured.stream);
          this.diagnostics.record(operation, { phase: 'conflict', outcome: 'deferred', reason: 'waiting-for-copy' });
          continue;
        }
        if (item.stream === globalsKey && !item.receipt) {
          // A new library entry becomes usable on a second device once its first source is available.
          const earlier = latest.pending.slice(0, latest.pending.findIndex(entry => entry.operation === item.operation));
          const unpublished = new Set(earlier.filter(({ stream }) => stream.startsWith('2.1/') && !latest.bases[stream]).map(({ stream }) => stream));
          if (unpublished.size && 'revision' in item.head) {
            const catalog = await this.repo.openCatalog(item.head);
            if (catalog.entries.some(entry => !entry.deleted && unpublished.has(sourceKey(entry.id)))) {
              failures.add(captured.stream);
              this.diagnostics.record(operation, { phase: 'apply', outcome: 'deferred', reason: 'pending-local-changes' });
              continue;
            }
          }
        }
        await this.publish(item, latest, operation);
        this.errors.delete(captured.stream);
      } catch (error) {
        failures.add(captured.stream);
        this.errors.set(captured.stream, error instanceof Error && error.name === 'QuotaExceededError' ?
          'Local storage is full. Drive could not save the upload receipt. Pending uploads are kept. Free space and sync again.' :
          error instanceof Error ? error.message : 'Drive publication failed');
        const failure = syncFailure(error, 'transport');
        if (this.active() && failure.outcome !== 'cancelled') this.diagnostics.status(captured.stream, { failed: true });
        this.diagnostics.record(operation, { phase: 'run', ...failure });
      } finally { this.diagnostics.doing(captured.stream, false); }
    }
    return [...failures];
  }

  takePublished() {
    const streams = [...this.flushed];
    this.flushed.clear();
    return streams;
  }

  private async clearPurgedSyncState(id: string, header: string, context: SyncContext) {
    const streams: Stream[] = [sourceKey(id), derivedKey(id)];
    const skipped = new Map<Stream, number>();
    // The source, derived data, drafts, and packs stay available locally.
    await this.repo.local.editSync((current, writes) => {
      this.check();
      if (!current || current.header !== header) throw new Error('Drive connection changed');
      current.pending = current.pending.filter(item => {
        if (!streams.includes(item.stream)) return true;
        writes.set(item.operation, undefined);
        skipped.set(item.stream, (skipped.get(item.stream) ?? 0) + 1);
        return false;
      });
      for (const stream of streams) delete current.bases[stream];
      return current;
    });
    for (const stream of streams) {
      this.errors.delete(stream);
      this.diagnostics.status(stream, { remote: undefined, conflict: 0, refreshFailed: false, failed: false, deferred: false });
      if (skipped.has(stream)) this.diagnostics.record(this.diagnostics.scope(context, stream), {
        phase: 'publish', outcome: 'skipped', reason: 'drive-purge', objects: skipped.get(stream),
      });
    }
  }

  private async publish(item: Publication, state: SyncState, context: SyncContext) {
    let receipt = item.receipt;
    const { stream } = item;
    const base = state.bases[stream];
    const attempted = Boolean(receipt);
    if (!receipt) {
      const origin = item.parents ?? [...new Set([...(base ? [base.file] : []), ...(item.resolution ? [item.resolution.alternate] : [])])];
      if (!disposable(stream)) for (const parent of origin) {
        if (!await this.drive.exists(parent, context)) throw new Error('The preceding Drive version is unavailable');
      }
      const file = await this.drive.fileId(context);
      const files: Record<string, string> = {};
      const inline: WireEnvelope[] = [];
      for (const ref of item.packs) {
        const remoteFile = base?.packs[ref.id];
        files[ref.id] = remoteFile ?? file;
        if (!remoteFile) {
          const pack = await this.repo.local.get<Envelope>(packAddress(stream, ref));
          if (!pack) throw new Error('An unpublished source pack is missing from this device');
          inline.push(encodeRecord(pack));
        }
      }
      const value: Payload = { parents: origin, head: 'data' in item.head ? encodeRecord(item.head) : item.head,
        refs: item.packs, files, inline };
      receipt = { file, parents: origin, files, body: encodeRecord(await this.repo.sealRemote(stream, file, value)) };
      let captured = false;
      await this.saveReceipt(context, () => this.repo.local.editSync((current, writes) => {
        this.check();
        if (!current || current.header !== state.header) throw new Error('Drive connection changed');
        const index = current.pending.findIndex(entry => entry.operation === item.operation);
        if (index < 0 || current.pending[index].attempted) return;
        const sealed = { ...item, receipt };
        current.pending[index] = summarizePublication(sealed);
        writes.set(item.operation, sealed);
        captured = true;
        return current;
      }), 'queued', () => captured);
      if (!captured) return;
    } else {
      this.diagnostics.record(context, { phase: 'receipt', outcome: 'observed' });
    }
    const publication = receipt;
    await this.drive.create(this.vault, stream, publication.file, publication.parents, publication.body, attempted, context);
    await this.saveReceipt(context, () => this.repo.local.editSync((current, writes) => {
      this.check();
      if (!current || current.header !== state.header) throw new Error('Drive connection changed');
      const index = current.pending.findIndex(entry => entry.operation === item.operation);
      if (index < 0) return;
      current.pending.splice(index, 1);
      writes.set(item.operation, undefined);
      current.bases[stream] = { file: publication.file, packs: publication.files, kept: current.bases[stream]?.kept };
      return current;
    }));
    this.diagnostics.remote(stream, publication.file, 'revision' in item.head ? item.head.revision : undefined, true);
    this.diagnostics.status(stream, { failed: false, ...(item.resolution && { conflict: 0 }) });
    this.flushed.add(stream);
    if (stream.startsWith('2.1/')) await this.repo.pruneSourcePacks(stream, context).catch(error => {
      this.diagnostics.record(context, { phase: 'reclaim', ...syncFailure(error, 'local-storage') });
    });
    // These whole snapshots carry no author authority and no other record
    // references their body. The local base records a previously verified
    // immutable file for exactly this stream.
    if (disposable(stream) && base && publication.parents.includes(base.file)) {
      try {
        const removed = await this.drive.deleteFile(base.file, context);
        this.diagnostics.record(context, { phase: 'reclaim', outcome: removed ? 'applied' : 'skipped',
          reason: removed ? 'obsolete-snapshot' : 'no-remote-version', objects: Number(removed), metadataRequests: 1, requests: 1 });
      } catch (error) {
        this.diagnostics.record(context, { phase: 'reclaim', ...syncFailure(error, 'transport') });
      }
    }
  }
}
