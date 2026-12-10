import type { Stream } from './syncState';

export type SyncTrigger = 'unlock' | 'connect' | 'restore' | 'manual' | 'save' | 'open' | 'export' | 'resolve' | 'optimize' | 'purge';
export type SyncFamily = '1' | '3' | '2.1' | '2.2';
export type SyncConnection = 'local-only' | 'disconnected' | 'connecting' | 'connected' | 'authorization' | 'offline' | 'unavailable' | 'unknown';
type Phase = 'connection' | 'run' | 'queue' | 'discovery' | 'read' | 'authenticate' | 'verify' | 'apply' | 'publish' | 'receipt' | 'conflict' | 'compact' | 'reclaim';
type Outcome = 'started' | 'queued' | 'coalesced' | 'deferred' | 'skipped' | 'observed' | 'verified' | 'applied' | 'published' | 'preserved' | 'discarded' | 'uncertain' | 'failed' | 'cancelled';
type Reason = 'disconnected' | 'waiting-for-local-save' | 'waiting-for-copy' | 'pending-local-changes' | 'no-new-version' |
  'no-remote-version' | 'local-changed' | 'authorization' | 'offline' | 'transport' | 'timeout' | 'cancelled' |
  'cached-authorization' | 'google-popup-closed' | 'google-popup-blocked' |
  'http' | 'invalid-locator' | 'authentication' | 'incompatible-memory' | 'local-storage' | 'receipt-missing' |
  'receipt-mismatch' | 'exact-receipt' | 'expected-file' | 'already-saved' | 'below-pack-threshold' | 'protected-packs' |
  'obsolete-snapshot' | 'settings-conflict' | 'source-conflict' | 'source-copy' | 'merged-versions' | 'drive-purge';

export type SyncContext = Readonly<{ run: number; trigger: SyncTrigger; stream?: string; family?: SyncFamily; operation?: string }>;
type Numbers = {
  elapsedMs?: number; httpStatus?: number; uploadedBytes?: number; downloadedBytes?: number; plannedBytes?: number;
  uploadedObjects?: number; downloadedObjects?: number; reusedObjects?: number; objects?: number; requests?: number;
  metadataRequests?: number; merged?: number; localRevision?: number; remoteRevision?: number;
};
type Evidence = Numbers & { phase: Phase; outcome: Outcome; reason?: Reason; partial?: boolean };
export type SyncEvent = Readonly<SyncContext & Evidence & { sequence: number; at: number }>;
type Local = { present: boolean; revision?: number; packs?: number; bytes?: number };
type Remote = { alias: string; revision?: number; at?: number; matches?: boolean };
export type PendingStream = { queued: number; uncertain: number; latest?: { alias: string; revision?: number; uncertain: boolean } };
type Status = Local & { family?: SyncFamily; knownLocal?: boolean; remote?: Remote; queued?: number; uncertain?: number; latest?: PendingStream['latest'];
  conflict?: number; failed?: boolean; refreshFailed?: boolean; stale?: boolean; active?: number; deferred?: boolean };
export type SyncStreamStatus = {
  alias: string; family: SyncFamily; status: 'Saved locally' | 'Not cached' | 'Not checked' | 'Pending upload' | 'Pending remote refresh' | 'Syncing' |
    'Synced' | 'Uncertain' | 'Conflict preserved' | 'Attention needed' | 'Missing / stale';
  local?: Local; remote?: Remote; queued: number; uncertain: number; conflicts: number;
  latestPending?: PendingStream['latest'];
  deferred?: boolean;
};
type LocalStorage = { outboxBytes: number; protectedPacks?: number; measuredPacks: number; measuredPackBytes: number; oldestPending?: number };
type Persistence = 'granted' | 'not granted' | 'unsupported' | 'unknown';
let persistenceRequest: Promise<boolean | undefined> | undefined;
const MiB = 1024 ** 2;
const limits = { events: 256, number: Number.MAX_SAFE_INTEGER };
const numericFields: (keyof Numbers)[] = ['elapsedMs', 'httpStatus', 'uploadedBytes', 'downloadedBytes', 'plannedBytes',
  'uploadedObjects', 'downloadedObjects', 'reusedObjects', 'objects', 'requests', 'metadataRequests', 'merged',
  'localRevision', 'remoteRevision'];
const emptyTransfers = () => ({ uploadedBytes: 0, downloadedBytes: 0, uploadedObjects: 0, downloadedObjects: 0,
  uploadAttempts: 0, downloadAttempts: 0, requests: 0, metadataRequests: 0, partial: false });
const integer = (value?: number) => value !== undefined && Number.isFinite(value) && value >= 0 ?
  Math.min(limits.number, Math.round(value)) : undefined;
export const syncFamily = (stream: Stream): SyncFamily => stream === '1' || stream === '3' ? stream : stream.startsWith('2.1/') ? '2.1' : '2.2';
export function syncFailure(error: unknown, fallback: Reason): { outcome: 'failed' | 'cancelled'; reason: Reason; httpStatus?: number } {
  const status = error instanceof Error && 'status' in error && typeof error.status === 'number' ? integer(error.status) : undefined;
  if (error instanceof DOMException && error.name === 'AbortError') return { outcome: 'cancelled', reason: 'cancelled' };
  if (error instanceof DOMException && error.name === 'TimeoutError') return { outcome: 'failed', reason: 'timeout' };
  if (status === 401 || (error instanceof Error && 'authorization' in error && error.authorization === true)) return { outcome: 'failed', reason: 'authorization',
    httpStatus: error instanceof Error && 'observed' in error && error.observed === false ? undefined : status };
  if (status !== undefined) return { outcome: 'failed', reason: 'http', httpStatus: status };
  return { outcome: 'failed', reason: fallback };
}

export class SyncDiagnostics {
  private alive = true;
  private readonly seed = crypto.getRandomValues(new Uint32Array(2));
  private sequence = 0;
  private run = 0;
  private version = 0;
  private evicted = 0;
  private entries: SyncEvent[] = [];
  private readonly active = new Set<number>();
  private readonly listeners = new Set<() => void>();
  private readonly streams = new Map<string, Status>();
  private readonly pending = new Set<string>();
  private transfer = emptyTransfers();
  private results: Partial<Record<Outcome, number>> = {};
  private changed?: ReturnType<typeof setTimeout>;
  private lastContact?: number;
  private attention?: { stream?: string; sequence: number; run: number };
  private connection: SyncConnection = 'unknown';
  private online = true;
  private outboxKnown = false;
  private queued = 0;
  private uncertain = 0;
  private header?: { ready: boolean };
  private localSyncStorage?: LocalStorage;
  private usage?: number;
  private quota?: number;
  private persistence: Persistence = 'unknown';
  private estimatedAt?: number;
  private estimatePending = false;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getVersion = () => this.version;
  private update() {
    if (!this.alive || this.changed !== undefined) return;
    this.changed = setTimeout(() => {
      this.changed = undefined;
      this.version++;
      for (const listen of this.listeners) { try { listen(); } catch { /* Observation cannot interrupt the session. */ } }
    }, 40);
  }

  // Salted, session-only aliases avoid retaining a second map of raw IDs.
  private alias(value: string) {
    let a = this.seed[0], b = this.seed[1];
    for (let i = 0; i < value.length; i++) {
      a = Math.imul(a ^ value.charCodeAt(i), 16777619);
      b = Math.imul(b ^ value.charCodeAt(i), 2246822519);
    }
    return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
  }
  streamAlias(stream: Stream) { return stream === '1' || stream === '3' ? stream : this.alias(stream); }
  operationAlias(operation: string) { return this.alias('operation/' + operation); }
  begin(trigger: SyncTrigger, stream?: Stream) {
    return this.scope({ run: this.alive ? ++this.run : 0, trigger }, stream);
  }
  scope(ctx: SyncContext, stream?: Stream, operation?: string): SyncContext {
    return { run: ctx.run, trigger: ctx.trigger,
      ...(stream ? { stream: this.streamAlias(stream), family: syncFamily(stream) } : ctx.stream ? { stream: ctx.stream, family: ctx.family } : {}),
      ...(operation ? { operation: this.operationAlias(operation) } : ctx.operation ? { operation: ctx.operation } : {}) };
  }
  activeRun(context: SyncContext, running: boolean) {
    if (!this.alive) return;
    if (running) this.active.add(context.run);
    else this.active.delete(context.run);
  }

  record(ctx: SyncContext, evidence: Evidence) {
    if (!this.alive) return;
    const { phase, outcome, reason, partial } = evidence;
    const { run, trigger, stream, family, operation } = ctx;
    const event: SyncEvent = { run, trigger, stream, family, operation, phase, outcome, ...(reason && { reason }),
      ...(partial && { partial }), sequence: ++this.sequence, at: Date.now() };
    for (const field of numericFields) {
      const value = integer(evidence[field]);
      if (value !== undefined) Object.assign(event, { [field]: value });
    }
    this.results[outcome] = (this.results[outcome] ?? 0) + 1;
    if (this.entries.length === limits.events) {
      const protectedEvent = this.attention && this.entries.find(entry => entry.sequence === this.attention!.sequence);
      const evictAt = this.entries.findIndex(entry => !this.active.has(entry.run) && (!protectedEvent ||
        (entry.run !== protectedEvent.run && (!entry.operation || entry.operation !== protectedEvent.operation))));
      this.entries.splice(Math.max(0, evictAt), 1);
      this.evicted++;
    }
    this.entries.push(event);
    if (outcome === 'failed' || outcome === 'uncertain' || outcome === 'preserved') {
      if (stream || !this.attention?.stream || this.attention.run !== run) this.attention = { stream, sequence: event.sequence, run };
    }
    this.update();
    return event.sequence;
  }

  contact(status: number, authorization = status === 401) {
    if (!this.alive) return;
    if (status >= 200 && status < 300) {
      this.lastContact = Date.now();
      if (this.connection === 'unavailable') this.connection = 'connected';
    }
    if (authorization) this.connection = 'authorization';
    this.update();
  }
  connectionState(state: SyncConnection) {
    if (!this.alive) return;
    this.connection = state;
    this.update();
  }
  network(online: boolean) {
    if (!this.alive) return;
    this.online = online;
    this.update();
  }

  async observeStorage(writable: boolean) {
    this.estimateStorage();
    const storage = globalThis.navigator?.storage;
    if (!storage?.persisted && !storage?.persist) this.persistence = 'unsupported';
    else {
      try {
        let granted: boolean | undefined = await storage.persisted?.();
        if (this.alive && writable && !granted && storage.persist) {
          persistenceRequest ??= storage.persist().catch(() => undefined);
          granted = await persistenceRequest;
        }
        if (!this.alive) return;
        this.persistence = granted === undefined ? 'unknown' : granted ? 'granted' : 'not granted';
      } catch { /* Storage permission can be unavailable. */ }
    }
    this.update();
  }

  estimateStorage(force = false) {
    const storage = globalThis.navigator?.storage;
    if (!this.alive || !storage?.estimate || this.estimatePending ||
        (!force && this.estimatedAt !== undefined && Date.now() - this.estimatedAt < 30_000)) return;
    this.estimatedAt = Date.now();
    this.estimatePending = true;
    void storage.estimate().then(({ usage, quota }) => {
      if (!this.alive) return;
      this.usage = integer(usage);
      this.quota = integer(quota);
      this.update();
    }).catch(() => {}).finally(() => { this.estimatePending = false; });
  }

  localStorage(measurement: LocalStorage) {
    if (!this.alive) return;
    this.localSyncStorage = measurement;
    this.update();
  }

  storageQuotaFailure() {
    this.estimateStorage(true);
    // Recheck at the next successful transaction even if the estimate is recent.
    this.estimatedAt = undefined;
  }

  storagePressure = () => {
    const { quota, usage } = this;
    if (quota && usage !== undefined && quota - usage <= Math.min(32 * MiB, quota * .2)) return 'full';
    const outbox = this.localSyncStorage?.outboxBytes ?? 0;
    if (this.queued + this.uncertain >= 128 || outbox >= Math.min(50 * MiB, quota ? quota * .1 : Infinity)) return 'growing';
  };
  transferRequest(kind: 'metadata' | 'upload' | 'download') {
    if (!this.alive) return;
    this.transfer.requests++;
    if (kind === 'metadata') this.transfer.metadataRequests++;
    if (kind === 'upload') this.transfer.uploadAttempts++;
    if (kind === 'download') this.transfer.downloadAttempts++;
    this.update();
  }
  transferred(kind: 'upload' | 'download', bytes: number, complete: boolean, partial: boolean) {
    if (!this.alive) return;
    if (kind === 'upload') { this.transfer.uploadedBytes += bytes; this.transfer.uploadedObjects += Number(complete); }
    else { this.transfer.downloadedBytes += bytes; this.transfer.downloadedObjects += Number(complete); }
    this.transfer.partial ||= partial;
    this.update();
  }

  private row(alias: string) {
    let status = this.streams.get(alias);
    if (!status) { status = { present: false }; this.streams.set(alias, status); }
    return status;
  }
  private track(stream: Stream) {
    const row = this.row(this.streamAlias(stream));
    row.family ??= syncFamily(stream);
    return row;
  }
  local(stream: Stream, next: Local, committed = false) {
    if (!this.alive) return;
    const row = this.track(stream);
    if (row.remote && (committed || row.revision !== next.revision || row.present !== next.present)) row.remote.matches = false;
    if (row.revision !== next.revision || row.present !== next.present) { delete row.packs; delete row.bytes; }
    Object.assign(row, { knownLocal: true }, next);
    this.update();
  }

  outbox(entries: ReadonlyMap<Stream, PendingStream>, header?: { ready: boolean }) {
    if (!this.alive) return;
    this.outboxKnown = true;
    this.header = header;
    for (const alias of this.pending) Object.assign(this.row(alias), { queued: 0, uncertain: 0, latest: undefined });
    this.pending.clear();
    this.queued = this.uncertain = 0;
    for (const [stream, entry] of entries) {
      const alias = this.streamAlias(stream);
      this.pending.add(alias);
      const row = this.track(stream);
      if (!row.knownLocal && entry.latest) Object.assign(row, { knownLocal: true, present: true, revision: entry.latest.revision });
      Object.assign(row, entry);
      this.queued += entry.queued;
      this.uncertain += entry.uncertain;
    }
    this.update();
  }

  savedBase(stream: Stream, file: string) {
    if (!this.alive) return;
    const row = this.track(stream);
    row.remote ??= { alias: this.alias('remote/' + file) };
    this.update();
  }
  remote(stream: Stream, file: string, revision?: number, matches = false) {
    if (!this.alive) return;
    const row = this.track(stream);
    row.remote = { alias: this.alias('remote/' + file), revision: integer(revision), at: Date.now(),
      matches: matches && !row.queued && !row.uncertain && (revision === undefined || row.revision === revision) };
    this.update();
  }
  status(stream: Stream, patch: Pick<Status, 'failed' | 'refreshFailed' | 'conflict' | 'stale' | 'deferred' | 'remote'>) {
    if (!this.alive) return;
    Object.assign(this.track(stream), patch);
    this.update();
  }
  doing(stream: Stream, begin: boolean) {
    if (!this.alive) return;
    const row = this.track(stream);
    row.active = Math.max(0, (row.active ?? 0) + (begin ? 1 : -1));
    this.update();
  }

  stream(stream: Stream): SyncStreamStatus {
    return this.project(this.streamAlias(stream), syncFamily(stream));
  }
  otherStreams(listed: ReadonlySet<string>) {
    const rows: SyncStreamStatus[] = [];
    for (const [alias, row] of this.streams) if (row.family && !listed.has(alias)) rows.push(this.project(alias, row.family));
    return rows;
  }
  private project(alias: string, family: SyncFamily): SyncStreamStatus {
    const row = this.streams.get(alias);
    const queued = row?.queued ?? 0, uncertain = row?.uncertain ?? 0, conflicts = row?.conflict ?? 0;
    const local = row?.knownLocal ? { present: row.present, revision: row.revision, packs: row.packs, bytes: row.bytes } :
      row?.latest ? { present: true, revision: row.latest.revision } : undefined;
    const status = row?.active ? 'Syncing' : conflicts ? 'Conflict preserved' : uncertain ? 'Uncertain' :
      row?.failed || row?.refreshFailed ? 'Attention needed' : queued ? 'Pending upload' : row?.deferred ? 'Pending remote refresh' :
        family === '2.2' && (row?.stale || local?.present === false) ? 'Missing / stale' :
        local?.present === false ? 'Not cached' : row?.remote?.matches && this.connection === 'connected' && this.online ? 'Synced' :
          local?.present && !row?.remote ? 'Saved locally' : 'Not checked';
    return { alias, family, status, local, remote: row?.remote && { ...row.remote }, queued, uncertain, conflicts,
      latestPending: row?.latest && { ...row.latest }, deferred: row?.deferred };
  }
  overview() {
    let attention = 0, deferred = 0;
    for (const row of this.streams.values()) {
      if (row.failed || row.refreshFailed || row.uncertain || row.conflict) attention++;
      if (row.deferred) deferred++;
    }
    return { connection: this.online || this.connection === 'local-only' ? this.connection : 'offline' as const,
      lastContact: this.lastContact, outboxKnown: this.outboxKnown, queued: this.queued, uncertain: this.uncertain,
      headerPendingVerification: this.header?.ready === false, attention, deferred, transfer: { ...this.transfer },
      localSyncStorage: { ...this.localSyncStorage, usage: this.usage, quota: this.quota, persistence: this.persistence,
        available: this.usage !== undefined && this.quota !== undefined ? Math.max(0, this.quota - this.usage) : undefined },
      captured: this.sequence, evicted: this.evicted, results: { ...this.results } };
  }
  events() { return this.entries.slice(); }
  latestAttention() { return this.attention && { stream: this.attention.stream, sequence: this.attention.sequence }; }
  chain(event: SyncEvent) {
    return this.entries.filter(entry => entry === event || (event.operation ?
      entry.operation === event.operation || (entry.run === event.run && !entry.operation && !entry.stream) :
      entry.run === event.run && (!event.stream || !entry.stream || entry.stream === event.stream)));
  }
  clear() {
    this.alive = false;
    clearTimeout(this.changed);
    this.listeners.clear();
    this.entries = [];
    this.active.clear();
    this.streams.clear();
    this.pending.clear();
    this.seed.fill(0);
    this.transfer = emptyTransfers();
    this.results = {};
    this.sequence = this.evicted = this.run = this.queued = this.uncertain = 0;
    this.attention = this.lastContact = this.header = undefined;
    this.connection = 'unknown';
    this.outboxKnown = false;
    this.localSyncStorage = this.usage = this.quota = undefined;
    this.persistence = 'unknown';
  }
}
