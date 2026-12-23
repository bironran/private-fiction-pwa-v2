import { catalogForStorage } from './library';
import { continuityKey } from './continuity';
import { environment } from './environment';
import { customAuthorizationStorageKey } from './providerConfig';
import { appendPublication, publicationKey, summarizePublication, syncKey, syncStream, type Publication, type PublicationWrites, type Snapshot, type SyncState, type PackRef, type Stream } from './syncState';
import { makeVault, unlockVault, VaultCipher, type Envelope, type Header } from './crypto';
import { emptyDerived, emptyDrafts, initialGlobals, retainedConversation, same, usesDiscussionAuthority, usesPlanningAuthority, usesSceneAuthority, type Activity, type Derived, type Drafts, type Globals, type Source } from './domain';
import { SyncDiagnostics, syncFailure, type PendingStream, type SyncContext } from './syncDiagnostics';
import { decodeRecord, encodeRecord } from './recordWire';
import { corpusRecordKeys, restoreAdaptationOptions, type CorpusManifest, type CorpusRecord, type CorpusSnapshot } from './sourceAdaptation';

export const databaseName = environment.database;
const databaseVersion = 2;
const headerKey = '!header';
export const globalsKey = '1';
export const activityKey = '3';
export const activityRebuildLimit = 36;
export const sourceKey = (id: string) => `2.1/${id}` as const;
export const derivedKey = (id: string) => `2.2/${id}` as const;
export const draftKey = (id: string) => `device/${id}`;
const corpusKey = (id: string) => `source-preparation/${id}`;
const driveAuthorizationPrefix = (name: string) => `${name}/drive/`;
export type DriveAuthorization = { accessToken: string; expiresAt: number };
export const driveTokenUsable = (authorization: DriveAuthorization) => Date.now() < authorization.expiresAt;

function request<T>(operation: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

type RecordValue = Header | Envelope | Activity | SyncState | Publication;
type SyncEdit = (current: SyncState | undefined, writes: PublicationWrites) => SyncState | undefined;
export class SupersededSave extends Error {}
export class DriveApplyChanged extends Error {}
export class MissingSavedRecord extends Error {}

type Cached = { revision: number; value: unknown; packs?: PackRef[] };
type Patch = { values: Record<string, unknown>; arrays: Record<string, { put: Identified[]; remove: string[] }>; released?: { add: string[]; remove: string[] } };
export const packAddress = (stream: string, pack: PackRef) => `${stream}/pack/${pack.id}`;
type SourceHead = { packs: PackRef[] };
type SourcePack = { full: Source } | { patch: Patch };
type Identified = { id: string };

function authorValue(key: string, value: unknown) {
  if (key.startsWith('2.1/')) return retainedConversation(value as Source);
  if (key.startsWith('device/')) {
    const { alternate, removed } = value as Drafts;
    const superseded = removed?.writing.removed.filter(message => message.post && message.post !== removed.turn.version);
    if (alternate !== undefined || superseded?.length) {
      const { alternate: _discarded, ...drafts } = value as Drafts;
      if (removed && superseded?.length) {
        const retired = new Set(superseded.map(message => message.id));
        drafts.removed = { ...removed, writing: { ...removed.writing, removed: removed.writing.removed.filter(message => !retired.has(message.id)) } };
      }
      return drafts;
    }
  }
  return value;
}

function changeSet(before: Source, after: Source): Patch {
  const values: Patch['values'] = {};
  const arrays: Patch['arrays'] = {};
  let released: Patch['released'];
  for (const field of Object.keys(after) as (keyof Source)[]) {
    const previous = before[field];
    const next = after[field];
    if (previous === next || same(previous, next)) continue;
    if (field === 'released') {
      const previousSet = new Set(before.released);
      const nextSet = new Set(after.released);
      released = { add: after.released.filter(value => !previousSet.has(value)), remove: before.released.filter(value => !nextSet.has(value)) };
      continue;
    }
    if (Array.isArray(previous) && Array.isArray(next) && [...previous, ...next].every(item => item && typeof item === 'object' && 'id' in item)) {
      const oldMap = new Map((previous as Identified[]).map(item => [item.id!, item]));
      const nextMap = new Map((next as Identified[]).map(item => [item.id!, item]));
      const remove = [...oldMap.keys()].filter(key => !nextMap.has(key));
      const order = [...oldMap.keys()].filter(key => nextMap.has(key)).concat([...nextMap.keys()].filter(key => !oldMap.has(key)));
      if (same(order, [...nextMap.keys()])) {
        arrays[field] = { put: [...nextMap.values()].filter(item => !same(item, oldMap.get(item.id!))), remove };
        continue;
      }
    }
    values[field] = next;
  }
  // A defined value survives JSON encoding and overwrites the prior text even in older pack readers.
  if (before.writingInstructions !== undefined && after.writingInstructions === undefined) values.writingInstructions = null;
  if (before.narrativeStyle !== undefined && after.narrativeStyle === undefined) values.narrativeStyle = null;
  return { values, arrays, released };
}

function applyPatch(before: Source, patch: Patch): Source {
  const next = { ...before, ...patch.values } as Source;
  if (patch.released) {
    const deleted = new Set(patch.released.remove);
    next.released = [...before.released.filter(version => !deleted.has(version)), ...patch.released.add];
  }
  for (const [field, changes] of Object.entries(patch.arrays)) {
    const previous = next[field as keyof Source] as unknown as Identified[];
    const byId = new Map(previous.map(item => [item.id!, item]));
    changes.remove.forEach(key => byId.delete(key));
    changes.put.forEach(item => byId.set(item.id, item));
    Object.assign(next, { [field]: [...byId.values()] });
  }
  return next;
}

export class LocalDatabase {
  private observer?: SyncDiagnostics;
  private pendingPacks = new Map<string, string[]>();
  private protectedPacks = new Map<string, number>();
  private packSizes = new Map<string, number | undefined>();
  private observedSync?: SyncState;
  constructor(readonly db: IDBDatabase) {}

  static async open(name = databaseName) {
    const connection = indexedDB.open(name, databaseVersion);
    connection.onupgradeneeded = event => {
      if (!event.oldVersion) { connection.result.createObjectStore('records'); return; }
      const store = connection.transaction!.objectStore('records');
      const read = store.get(syncKey);
      read.onsuccess = () => {
        const old = read.result as (Omit<SyncState, 'pending'> & { pending: Publication[] }) | undefined;
        if (!old) return;
        for (const entry of old.pending) store.put(entry, publicationKey(entry.operation));
        store.put({ ...old, pending: old.pending.map(summarizePublication) }, syncKey);
      };
    };
    const db = await request(connection);
    db.onversionchange = () => db.close();
    return new LocalDatabase(db);
  }

  static async openForCopy(name: string, create = false) {
    // Inspect an existing database without requesting a version change.
    const connection = create ? indexedDB.open(name, databaseVersion) : indexedDB.open(name);
    let absent = false;
    let blocked = false;
    const db = await new Promise<IDBDatabase | undefined>((resolve, reject) => {
      connection.onupgradeneeded = event => {
        absent = event.oldVersion === 0;
        if (absent && create && !blocked) connection.result.createObjectStore('records');
        else connection.transaction!.abort();
      };
      connection.onblocked = () => {
        blocked = true;
        reject(new Error('Close the other vault tab before trying again.'));
      };
      connection.onsuccess = () => {
        if (blocked) connection.result.close();
        else resolve(connection.result);
      };
      connection.onerror = () => {
        const error = connection.error;
        if (absent && !create && error?.name === 'AbortError') resolve(undefined);
        else if (error?.name === 'VersionError' || error?.name === 'AbortError') {
          reject(new Error('This vault uses an incompatible local storage version.'));
        } else reject(error);
      };
    });
    if (!db) return undefined;
    if (db.version !== databaseVersion || db.objectStoreNames.length !== 1 || !db.objectStoreNames.contains('records')) {
      db.close();
      throw new Error('This vault uses an incompatible local storage version.');
    }
    db.onversionchange = () => db.close();
    return new LocalDatabase(db);
  }

  async get<T extends RecordValue>(key: string) {
    const observer = this.observer;
    const result = await request(this.db.transaction('records').objectStore('records').get(key)) as T | undefined;
    if (observer && observer === this.observer && syncStream(key)) this.observeLocal(observer, key, result);
    return result;
  }

  observe(observer: SyncDiagnostics) {
    this.observer = observer;
    this.pendingPacks.clear();
    this.protectedPacks.clear();
    this.packSizes.clear();
    this.observedSync = undefined;
    const store = this.db.transaction('records').objectStore('records');
    // Walk just the outbox once on unlock. Release encrypted bodies as we go.
    const state = store.get(syncKey);
    const entries = store.openCursor(IDBKeyRange.bound(publicationKey(''), publicationKey('\uffff')));
    entries.onsuccess = () => {
      if (this.observer !== observer) return;
      const entry = entries.result;
      if (!entry) { this.observeOutbox(observer, state.result); return; }
      const publication = entry.value as Publication;
      this.observePublication(publication.operation, publication);
      entry.continue();
    };
    return () => {
      if (this.observer !== observer) return;
      this.observer = this.observedSync = undefined;
      this.pendingPacks.clear();
      this.protectedPacks.clear();
      this.packSizes.clear();
    };
  }

  private observePublication(operation: string, entry?: Publication) {
    if (entry) {
      if (this.pendingPacks.has(operation)) return; // Recording a receipt leaves its pack references intact.
      const addresses = entry.packs.map(pack => packAddress(entry.stream, pack));
      this.pendingPacks.set(operation, addresses);
      for (const key of addresses) this.protectedPacks.set(key, (this.protectedPacks.get(key) ?? 0) + 1);
    } else {
      for (const key of this.pendingPacks.get(operation) ?? []) {
        const references = this.protectedPacks.get(key) ?? 0;
        if (references > 1) this.protectedPacks.set(key, references - 1);
        else this.protectedPacks.delete(key);
      }
      this.pendingPacks.delete(operation);
    }
  }

  private observeLocal(observer: SyncDiagnostics, key: Stream, value?: RecordValue, committed = false) {
    try {
      const record = value && 'data' in value ? value : undefined;
      observer.local(key, { present: Boolean(value), revision: record?.revision,
        bytes: key.startsWith('2.1/') ? undefined : record?.data.byteLength }, committed);
    } catch { /* Diagnostics are outside persistence authority. */ }
  }

  private observeOutbox(observer: SyncDiagnostics, state?: SyncState, before?: string[], previousLast?: Stream, operationContext?: SyncContext) {
    try {
      const old = before && new Set(before);
      const counts = new Map<Stream, PendingStream>();
      for (const publication of state?.pending ?? []) {
        const { stream, operation, revision, attempted } = publication;
        const count = counts.get(stream) ?? { queued: 0, uncertain: 0 };
        counts.set(stream, count);
        if (attempted) count.uncertain++;
        else count.queued++;
        count.latest = { alias: observer.operationAlias(operation), revision, uncertain: attempted };
        if (old && !old.has(operation)) {
          const context = observer.scope(operationContext ?? observer.begin('save'), stream, operation);
          const coalesced = state!.pending.length === before!.length && stream === previousLast;
          observer.record(context, { phase: 'queue', outcome: coalesced ? 'coalesced' : 'queued',
            merged: coalesced ? 2 : undefined, localRevision: revision });
        }
      }
      for (const key of old ? [] : Object.keys(state?.bases ?? {})) {
        if (syncStream(key) && state?.bases[key]) observer.savedBase(key, state.bases[key]!.file);
      }
      observer.outbox(counts, state && { ready: Boolean(state.ready) });
      this.observedSync = state;
      this.observeProtectedPacks(observer);
    } catch { /* A receipt and its projection have independent lifetimes. */ }
  }

  private observeProtectedPacks(observer: SyncDiagnostics) {
    const pending = this.observedSync?.pending ?? [];
    let oldestPending: number | undefined;
    let outboxBytes = pending.length ? new TextEncoder().encode(JSON.stringify(pending)).byteLength : 0;
    for (const item of pending) {
      outboxBytes += item.bytes;
      if (item.createdAt !== undefined) oldestPending = Math.min(oldestPending ?? item.createdAt, item.createdAt);
    }
    let measuredPackBytes = 0, measuredPacks = 0;
    const missing: string[] = [];
    for (const address of this.protectedPacks.keys()) {
      const bytes = this.packSizes.get(address);
      if (bytes !== undefined) { measuredPackBytes += bytes; measuredPacks++; }
      else if (!this.packSizes.has(address)) { this.packSizes.set(address, undefined); missing.push(address); }
    }
    observer.localStorage({ outboxBytes, protectedPacks: this.pendingPacks.size === pending.length ? this.protectedPacks.size : undefined, measuredPackBytes, measuredPacks,
      oldestPending: pending.some(item => item.createdAt === undefined) ? undefined : oldestPending });
    if (missing.length) void this.measurePacks(observer, missing);
  }

  private async measurePacks(observer: SyncDiagnostics, keys: string[]) {
    try {
      // This reads only referenced encrypted packs whose size hasn't been observed.
      for (let start = 0; start < keys.length && this.observer === observer; start += 8) {
        const batch = keys.slice(start, start + 8);
        const records = await this.many<Envelope>(batch);
        if (this.observer !== observer) return;
        records.forEach((record, index) => this.packSizes.set(batch[index], record?.data.byteLength));
      }
      if (this.observer === observer) this.observeProtectedPacks(observer);
    } catch { /* Unmeasured sizes stay unknown. */ }
  }

  async many<T extends RecordValue>(keys: string[]) {
    const store = this.db.transaction('records').objectStore('records');
    return Promise.all(keys.map(key => request(store.get(key)) as Promise<T | undefined>));
  }

  async commit(records: [string, RecordValue][], expected: [string, number | null][], guard?: () => boolean,
    remove: string[] = [], editSync?: SyncEdit, context?: SyncContext, vault?: string) {
    const transaction = this.db.transaction('records', 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore('records');
    const observer = this.observer;
    return new Promise<void>((resolve, reject) => {
      let reason: Error | undefined;
      let before: string[] | undefined;
      let previousLast: Stream | undefined;
      let nextState: SyncState | undefined;
      const writes: PublicationWrites = new Map();
      transaction.oncomplete = () => {
        if (observer && observer === this.observer) {
          for (const [key, value] of records) {
            if (syncStream(key)) this.observeLocal(observer, key, value, true);
            if (key.includes('/pack/') && 'data' in value) this.packSizes.set(key, value.data.byteLength);
          }
          for (const key of remove) this.packSizes.delete(key);
          for (const [operation, publication] of writes) this.observePublication(operation, publication);
          if (editSync) this.observeOutbox(observer, nextState, before, previousLast, context);
          observer.estimateStorage();
        }
        resolve();
      };
      transaction.onabort = () => {
        const error = reason ?? transaction.error ?? new Error('Local save failed');
        if (error.name === 'QuotaExceededError' && observer === this.observer) observer?.storageQuotaFailure();
        reject(error);
      };
      let pending = expected.length + (vault ? 1 : 0);
      const publish = (sync?: SyncState) => {
        if (guard && !guard()) {
          reason = new SupersededSave('Operation superseded');
          transaction.abort();
          return;
        }
        try {
          if (observer && editSync) {
            before = sync?.pending.map(item => item.operation) ?? [];
            previousLast = sync?.pending.at(-1)?.stream;
          }
          nextState = editSync?.(sync, writes);
          records.forEach(([key, value]) => store.put(value, key));
          for (const [operation, publication] of writes) {
            if (publication) store.put(publication, publicationKey(operation));
            else store.delete(publicationKey(operation));
          }
          if (nextState) store.put(nextState, syncKey);
          remove.forEach(key => store.delete(key));
        } catch (error) {
          reason = error instanceof Error ? error : new Error('Local save failed');
          transaction.abort();
        }
      };
      const ready = () => {
        if (!editSync) { publish(); return; }
        const read = store.get(syncKey);
        read.onsuccess = () => publish(read.result);
      };
      if (!pending) ready();
      if (vault) {
        const get = store.get(headerKey);
        get.onsuccess = () => {
          if ((get.result as Header | undefined)?.vault !== vault) {
            reason = new SupersededSave('The local vault changed');
            transaction.abort();
          } else if (--pending === 0) ready();
        };
      }
      for (const [key, revision] of expected) {
        const get = store.get(key);
        get.onsuccess = () => {
          const current = get.result as Envelope | undefined;
          if ((current ? (current.revision ?? 0) : null) !== revision) {
            reason = new Error('This device saved a newer version in another tab');
            transaction.abort();
          } else if (--pending === 0) ready();
        };
      }
    });
  }

  header() { return this.get<Header>(headerKey); }

  async deleteVault(vault: string) {
    const transaction = this.db.transaction('records', 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore('records');
    const deleted = await new Promise<boolean>((resolve, reject) => {
      let matched = false;
      transaction.oncomplete = () => resolve(matched);
      transaction.onabort = () => reject(transaction.error ?? new Error('The local vault could not be deleted.'));
      const read = store.get(headerKey);
      read.onsuccess = () => {
        matched = (read.result as Header | undefined)?.vault === vault;
        if (matched) store.clear();
      };
    });
    if (deleted) {
      this.clearVaultAuthorization(vault);
    }
    return deleted;
  }

  private clearVaultAuthorization(vault?: string) {
    if (vault) {
      try { localStorage.removeItem(customAuthorizationStorageKey(this.db.name, vault)); } catch { /* Storage can be disabled. */ }
    }
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(driveAuthorizationPrefix(this.db.name))) sessionStorage.removeItem(key);
      }
    } catch { /* Tab storage may be disabled. */ }
  }

  async replaceVault(expected: string | undefined, records: [string, RecordValue][]) {
    const transaction = this.db.transaction('records', 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore('records');
    await new Promise<void>((resolve, reject) => {
      let reason: unknown;
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(reason ?? transaction.error ?? new Error('The vault replacement was interrupted.'));
      const abort = (error: unknown) => {
        reason = error;
        transaction.abort();
      };
      const replace = () => {
        try {
          store.clear();
          for (const [key, value] of records) store.put(value, key);
        } catch (error) { abort(error); }
      };
      if (expected === undefined) {
        const count = store.count();
        count.onsuccess = () => {
          if (count.result) abort(new Error('The destination contains records without an authenticated vault. No records were replaced.'));
          else replace();
        };
      } else {
        const read = store.get(headerKey);
        read.onsuccess = () => {
          if ((read.result as Header | undefined)?.vault !== expected) abort(new Error('The destination vault changed.'));
          else replace();
        };
      }
    });
    this.clearVaultAuthorization(expected);
  }

  syncState() { return this.get<SyncState>(syncKey); }
  publication(operation: string) { return this.get<Publication>(publicationKey(operation)); }
  editSync(edit: SyncEdit) { return this.commit([], [], undefined, [], edit); }
}

export type Mutation = { apply: (value: unknown) => unknown; guard?: () => boolean; discarded?: () => void; failed?: (error: unknown) => void };

export class Repository {
  private cache = new Map<string, Cached>();
  private closed = false;
  onPublication?: (stream: Stream) => void;
  readonly statistics = { commits: 0, bytes: 0, packs: 0 };
  private stopObserving?: () => void;

  private constructor(readonly local: LocalDatabase, private readonly cipher: VaultCipher, readonly syncDiagnostics = new SyncDiagnostics()) {}

  get vaultId() { return this.cipher.vault; }

  static async create(local: LocalDatabase, password: string) {
    const { root, header } = await makeVault(password);
    const repository = new Repository(local, new VaultCipher(header.vault, root));
    const globals = initialGlobals();
    const entry = await repository.cipher.seal(globalsKey, 1, globals);
    await local.commit([[headerKey, header], [globalsKey, entry]], [[headerKey, null], [globalsKey, null]]);
    repository.cache.set(globalsKey, { revision: 1, value: globals });
    return repository;
  }

  static async replacementRecords(local: LocalDatabase, password: string, globals: Globals,
    stories: { source: Source; derived?: Derived }[]) {
    const { header, root } = await makeVault(password);
    const repository = new Repository(local, new VaultCipher(header.vault, root));
    const records: [string, RecordValue][] = [[headerKey, header]];
    const empty = { revision: 0, value: null };
    try {
      records.push(...(await repository.prepare(globalsKey, empty, globals)).records);
      for (const { source, derived } of stories) {
        records.push(...(await repository.prepare(sourceKey(source.id), empty, source)).records);
        if (derived) records.push(...(await repository.prepare(derivedKey(source.id), empty, derived)).records);
      }
      return records;
    } finally { repository.clear(); }
  }

  static async unlock(local: LocalDatabase, password: string) {
    const header = await local.header();
    if (!header) throw new Error('Vault is missing');
    const repository = await Repository.fromHeader(local, password, header);
    try {
      await repository.globals();
      return repository;
    } catch (error) {
      repository.clear();
      throw error;
    }
  }

  static async fromHeader(local: LocalDatabase, password: string, header: Header, diagnostics?: SyncDiagnostics) {
    return new Repository(local, new VaultCipher(header.vault, await unlockVault(password, header)), diagnostics);
  }
  observeSync() {
    if (this.stopObserving) return;
    this.stopObserving = this.local.observe(this.syncDiagnostics);
    for (const [key, cached] of this.cache) if (syncStream(key)) this.observeCached(key, cached);
  }
  clear(clearDiagnostics = true) {
    this.closed = true;
    this.stopObserving?.();
    if (clearDiagnostics) this.syncDiagnostics.clear();
    this.cache.clear();
    this.cipher.clear();
  }
  private observeCached(key: Stream, value: Cached) {
    this.syncDiagnostics.local(key, { present: value.revision > 0, revision: value.revision || undefined, packs: value.packs?.length });
  }
  readonly unlocked = () => !this.closed;

  async loadDriveAuthorization(clientId: string) {
    const key = `${driveAuthorizationPrefix(this.local.db.name)}1/${clientId}`;
    const usable = async (sealed: Envelope) => {
      const value = await this.cipher.open<DriveAuthorization>(sealed, key, 1);
      if (typeof value?.accessToken === 'string' && value.accessToken && Number.isSafeInteger(value.expiresAt) &&
          driveTokenUsable(value) && !this.closed) return value;
    };
    const saved = await this.local.get<Envelope>(key).catch(() => undefined);
    if (saved) {
      const value = await usable(saved).catch(() => undefined);
      if (value) return value;
      if (!this.closed) await this.clearDriveAuthorization(clientId);
      return;
    }
    try {
      const legacy = sessionStorage.getItem(key);
      if (!legacy) return;
      let value: DriveAuthorization | undefined;
      try { value = await usable(decodeRecord(JSON.parse(legacy))); } catch { /* Ignore an invalid legacy record. */ }
      if (value) await this.saveDriveAuthorization(clientId, value);
      else if (!this.closed) sessionStorage.removeItem(key);
      return value;
    } catch { /* An unavailable tab cache does not prevent Google sign-in. */ }
  }

  async saveDriveAuthorization(clientId: string, authorization: DriveAuthorization, current = this.unlocked) {
    if (!driveTokenUsable(authorization) || !current()) return;
    const key = `${driveAuthorizationPrefix(this.local.db.name)}1/${clientId}`;
    try {
      const sealed = await this.cipher.seal(key, 1, authorization);
      const active = () => current() && !this.closed;
      if (!active()) return;
      try { await this.local.commit([[key, sealed]], [], active); }
      catch {
        if (active()) sessionStorage.setItem(key, JSON.stringify(encodeRecord(sealed)));
        return;
      }
      sessionStorage.removeItem(key);
    } catch { /* Google sign-in remains usable for the current unlocked session. */ }
  }

  async clearDriveAuthorization(clientId: string, editSync?: SyncEdit) {
    const key = `${driveAuthorizationPrefix(this.local.db.name)}1/${clientId}`;
    try { sessionStorage.removeItem(key); } catch { /* Tab storage may be disabled. */ }
    const clear = this.local.commit([], [], this.unlocked, [key], editSync);
    if (editSync) await clear;
    else await clear.catch(() => {});
  }

  sealRemote(stream: string, file: string, value: unknown) { return this.cipher.seal(`drive/${stream}/${file}`, 1, value); }
  openRemote<T>(stream: string, file: string, value: Envelope) { return this.cipher.open<T>(value, `drive/${stream}/${file}`, 1); }
  async openCatalog(value: Envelope) { return catalogForStorage(await this.cipher.open<Globals>(value, globalsKey)); }

  async snapshot(stream: Stream): Promise<Snapshot | undefined> {
    if (stream === activityKey) return { stream, head: await this.read<Activity>(stream), packs: [] };
    const head = await this.local.get<Envelope>(stream);
    if (!head) return;
    const packs = stream.startsWith('2.1/') ? (await this.cipher.open<SourceHead>(head, stream)).packs : [];
    return { stream, head, packs };
  }

  async verifySnapshot(snapshot: Snapshot, fetchPack: (ref: PackRef) => Promise<Envelope>) {
    const { stream, head, packs } = snapshot;
    if (stream === activityKey) {
      if ('data' in head || !head.opened || typeof head.opened !== 'object' || JSON.stringify(head).length > 8192) throw new Error('Invalid Drive activity');
      return { value: head, records: [[stream, head]] as [string, RecordValue][], reused: 0 };
    }
    if (!('data' in head)) throw new Error('Invalid encrypted Drive snapshot');
    const value = stream === globalsKey ? await this.openCatalog(head) : await this.cipher.open(head, stream);
    const records: [string, RecordValue][] = [[stream, head]];
    if (!stream.startsWith('2.1/')) {
      if (packs.length) throw new Error('Unexpected Drive packs');
      return { value, records, reused: 0 };
    }
    if (!same((value as SourceHead).packs, packs) || !packs.length || packs.length > 8000 ||
      packs.some(pack => !/^[a-f0-9-]{36}$/.test(pack.id)) || new Set(packs.map(pack => pack.id)).size !== packs.length) {
      throw new Error('Invalid Drive source pack list');
    }
    const loadPack = async (ref: PackRef) => {
      const address = packAddress(stream, ref);
      const local = await this.local.get<Envelope>(address);
      if (local) {
        try { return await this.cipher.open<SourcePack>(local, address, ref.revision); }
        catch { /* Replace a damaged local pack with its authenticated remote copy. */ }
      }
      const record = await fetchPack(ref);
      const pack = await this.cipher.open<SourcePack>(record, address, ref.revision);
      records.push([address, record]);
      return pack;
    };
    const opened: SourcePack[] = [];
    for (let offset = 0; offset < packs.length; offset += 6) {
      opened.push(...await Promise.all(packs.slice(offset, offset + 6).map(loadPack)));
    }
    let source: Source | undefined;
    for (const pack of opened) {
      if ('full' in pack) source = pack.full;
      else if (source) source = applyPatch(source, pack.patch);
    }
    if (!source || sourceKey(source.id) !== stream) throw new Error('Invalid Drive story identity');
    if (source.writingInstructions === null) delete source.writingInstructions;
    if (source.narrativeStyle === null) delete source.narrativeStyle;
    return { value: retainedConversation(source), records, reused: packs.length - (records.length - 1) };
  }

  async installDrive(stream: Stream, records: [string, RecordValue][], base: NonNullable<SyncState['bases'][Stream]>,
    expected: string | undefined, bootstrap?: { header: Header; file: string }, guard = this.unlocked) {
    await this.local.commit(bootstrap ? [[headerKey, bootstrap.header], ...records] : records,
      bootstrap ? [[headerKey, null], [globalsKey, null]] : [], () => this.unlocked() && guard(), [], state => {
        const sync = state ?? (bootstrap && { header: bootstrap.file, ready: true as const, pending: [], bases: {} });
        if (!sync || sync.pending.some(item => item.stream === stream) || sync.bases[stream]?.file !== expected) {
          throw new DriveApplyChanged('Local changes arrived while Drive was loading');
        }
        sync.bases[stream] = base;
        return sync;
      });
    this.cache.delete(stream);
  }

  private log(snapshots: Snapshot[], parents?: string[]) {
    return (state: SyncState | undefined, writes: PublicationWrites) => {
      if (state) for (const snapshot of snapshots) appendPublication(state, writes, snapshot, parents);
      return state;
    };
  }

  private notify(snapshots: Snapshot[]) { for (const { stream } of snapshots) this.onPublication?.(stream); }

  async resolveDrive(stream: Stream, value: unknown, parents: string[], expected?: string, guard = this.unlocked, context?: SyncContext) {
    const before = await this.load(stream);
    const result = await this.prepare(stream, before, value, stream.startsWith('2.1/'));
    const snapshot = { stream, head: result.records.at(-1)![1], packs: result.next.packs ?? [] };
    await this.local.commit(result.records, [[stream, before.revision]], () => this.unlocked() && guard(), [], (state, writes) => {
      if (!state || state.bases[stream]?.file !== expected || state.pending.some(item => item.stream === stream)) {
        throw new DriveApplyChanged('Local changes arrived while Drive was merging');
      }
      return this.log([snapshot], parents)(state, writes);
    }, context);
    this.cache.set(stream, result.next);
    this.count(result.records);
    this.notify([snapshot]);
  }

  globals() { return this.read<Globals>(globalsKey); }
  source(id: string) { return this.read<Source>(sourceKey(id)); }
  async sourceRevision(id: string) {
    const { value, revision } = await this.load(sourceKey(id));
    return { source: retainedConversation(value as Source), revision };
  }
  drafts(id: string) { return this.read<Drafts>(draftKey(id)); }
  async sourceCollection(id: string): Promise<CorpusSnapshot | undefined> {
    const key = corpusKey(id);
    const record = await this.local.get<Envelope>(key);
    if (record) return { version: record.revision, manifest: restoreAdaptationOptions(await this.cipher.open<CorpusManifest>(record, key)) };
  }

  async sourcePreparationRecords<T>(id: string, suffixes: string[]): Promise<T[]> {
    const keys = suffixes.map(suffix => `${corpusKey(id)}/${suffix}`);
    const records = await this.local.many<Envelope>(keys);
    return Promise.all(records.map((record, index) => {
      if (!record) throw new Error('A saved source preparation record is missing. Reopen or replace the local collection.');
      return this.cipher.open<T>(record, keys[index], 1);
    }));
  }

  async saveSourceCollection(id: string, expected: number | undefined, manifest: CorpusManifest | undefined,
    added: CorpusRecord[], removed: string[], current: () => boolean): Promise<CorpusSnapshot | undefined> {
    const key = corpusKey(id);
    const guard = () => this.unlocked() && current();
    if (!guard()) throw new SupersededSave('Source preparation changed');
    const version = (expected ?? 0) + 1;
    const records: [string, RecordValue][] = [];
    if (manifest) records.push([key, await this.cipher.seal(key, version, manifest)]);
    // Seal in small batches so large local imports do not launch hundreds of simultaneous cipher operations.
    for (let start = 0; start < added.length; start += 8) {
      if (!guard()) throw new SupersededSave('Source preparation changed');
      records.push(...await Promise.all(added.slice(start, start + 8).map(async ([suffix, value]): Promise<[string, Envelope]> => {
        const address = `${key}/${suffix}`;
        return [address, await this.cipher.seal(address, 1, value)];
      })));
    }
    const remove = removed.filter(suffix => !added.some(([name]) => name === suffix)).map(suffix => `${key}/${suffix}`);
    if (!manifest) remove.push(key);
    await this.local.commit(records, [[key, expected ?? null]], guard, remove, undefined, undefined, this.vaultId);
    return manifest && { version, manifest };
  }

  async removeSourceCollection(id: string, current: () => boolean) {
    const saved = await this.sourceCollection(id);
    if (saved) await this.saveSourceCollection(id, saved.version, undefined, [], corpusRecordKeys(saved.manifest), current);
  }
  async savedDerived(id: string) {
    const key = derivedKey(id);
    const record = await this.local.get<Envelope>(key);
    return record && this.cipher.open<Derived>(record, key);
  }
  async derived(id: string) {
    try { return { value: await this.read<Derived>(derivedKey(id)), damaged: false }; }
    catch {
      const raw = await this.local.get<Envelope>(derivedKey(id));
      this.cache.set(derivedKey(id), { revision: raw?.revision ?? 0, value: emptyDerived() });
      return { value: emptyDerived(), damaged: true };
    }
  }

  async read<T>(key: string): Promise<T> {
    return authorValue(key, (await this.load(key)).value) as T;
  }

  private async load(key: string, compactRetry = true): Promise<Cached> {
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (key === activityKey) {
      const object = await this.local.get<Activity>(key);
      const opaqueId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
      const opened = Object.entries(object?.opened ?? {}).filter(([entry, stamp]) =>
        opaqueId.test(entry) && stamp && Number.isFinite(stamp.time) && typeof stamp.stamp === 'string' && opaqueId.test(stamp.stamp)).slice(0, 40);
      const rebuilds = Object.entries(object?.memoryRebuilds ?? {}).filter(([entry, rebuild]) =>
        opaqueId.test(entry) && typeof rebuild === 'string' && opaqueId.test(rebuild)).slice(0, activityRebuildLimit);
      return { revision: 0, value: { opened: Object.fromEntries(opened), ...(rebuilds.length > 0 && { memoryRebuilds: Object.fromEntries(rebuilds) }) } };
    }
    const envelope = await this.local.get<Envelope>(key);
    if (!envelope) {
      if (key.startsWith('2.2/')) return { revision: 0, value: emptyDerived() };
      if (key === continuityKey) return { revision: 0, value: {} };
      if (key.startsWith('device/')) return { revision: 0, value: emptyDrafts() };
      throw new MissingSavedRecord('Saved record is missing');
    }
    let value: unknown;
    let packs: PackRef[] | undefined;
    if (key.startsWith('2.1/')) {
      ({ packs } = await this.cipher.open<SourceHead>(envelope, key));
      if (!packs.length || packs.some(pack => !/^[a-f0-9-]{36}$/.test(pack.id))) throw new Error('Invalid source head');
      const records = await this.local.many<Envelope>(packs.map(pack => packAddress(key, pack)));
      if (records.some(record => !record) && compactRetry) {
        const latest = await this.local.get<Envelope>(key);
        if (latest?.revision !== envelope.revision) return this.load(key, false);
      }
      const opened = await Promise.all(packs.map((pack, index) => {
        if (!records[index]) throw new MissingSavedRecord('A saved source pack is missing');
        return this.cipher.open<SourcePack>(records[index]!, packAddress(key, pack), pack.revision);
      }));
      let source: Source | undefined;
      for (const pack of opened) {
        if ('full' in pack) source = pack.full;
        else if (source) source = applyPatch(source, pack.patch);
      }
      if (!source || sourceKey(source.id) !== key) throw new Error('Invalid story identity');
      if (source.writingInstructions === null) delete source.writingInstructions;
      if (source.narrativeStyle === null) delete source.narrativeStyle;
      value = source;
    } else {
      value = key === globalsKey ? await this.openCatalog(envelope) : await this.cipher.open(envelope, key);
    }
    const result = { revision: envelope.revision, value, packs };
    this.cache.set(key, result);
    if (syncStream(key)) this.observeCached(key, result);
    return result;
  }

  async update(key: string, operations: Mutation[]) {
    const current = await this.load(key);
    let active = operations;
    for (;;) {
      active = active.filter(op => {
        if (!op.guard || op.guard()) return true;
        op.discarded?.();
        return false;
      });
      if (!active.length) return false;
      let value = authorValue(key, current.value);
      active = active.filter(operation => {
        try { value = operation.apply(value); return true; }
        catch (error) {
          if (!operation.failed) throw error;
          operation.failed(error);
          return false;
        }
      });
      const guard = () => active.every(op => !op.guard || op.guard());
      if (!active.length) return false;
      value = authorValue(key, value);
      if (same(current.value, value)) return false;
      try {
        if (key === activityKey) {
          const pending: Snapshot[] = [{ stream: activityKey, head: value as Activity, packs: [] }];
          await this.local.commit([[key, value as Activity]], [], guard, [], this.log(pending));
          this.notify(pending);
        } else {
          const result = await this.prepare(key, current, value);
          const pending = syncStream(key) ? [{ stream: key, head: result.records.at(-1)![1], packs: result.next.packs ?? [] }] : [];
          await this.local.commit(result.records, [[key, current.revision || null]], guard, [], pending.length ? this.log(pending) : undefined);
          this.cache.set(key, result.next);
          if (syncStream(key)) this.observeCached(key, result.next);
          this.count(result.records);
          this.notify(pending);
        }
        return true;
      } catch (error) {
        if (!(error instanceof SupersededSave)) throw error;
        // Recompute from the same base so an unrelated edit in the group can survive.
      }
    }
  }

  private count(records: [string, Envelope][]) {
    this.statistics.commits++;
    this.statistics.bytes += records.reduce((sum, [, record]) => sum + record.data.byteLength, 0);
    this.statistics.packs += records.filter(([key]) => key.includes('/pack/')).length;
  }

  private async prepare(key: string, current: Cached, value: unknown, compact = false) {
    value = authorValue(key, value);
    const revision = current.revision + 1;
    const records: [string, Envelope][] = [];
    let packs: PackRef[] | undefined;
    if (key.startsWith('2.1/')) {
      const reference = { id: crypto.randomUUID(), revision };
      const packKey = packAddress(key, reference);
      const pack: SourcePack = current.packs?.length && !compact
        ? { patch: changeSet(current.value as Source, value as Source) }
        : { full: value as Source };
      packs = [...(compact ? [] : current.packs ?? []), reference];
      records.push([packKey, await this.cipher.seal(packKey, revision, pack)]);
    }
    if (key === globalsKey) value = catalogForStorage(value as Globals);
    const protectedCatalog = key === globalsKey && (value as Globals).entries.some(entry =>
      entry.folder !== undefined || entry.favorite !== undefined || entry.archived !== undefined);
    const protectedSource = Boolean(packs && (usesSceneAuthority(value as Source) || usesDiscussionAuthority(value as Source)));
    const planningSource = Boolean(packs && usesPlanningAuthority(value as Source));
    records.push([key, await this.cipher.seal(key, revision, packs ? { packs } : value,
      planningSource ? 3 : protectedCatalog || protectedSource ? 2 : undefined)]);
    return { records, next: { revision, value, packs } };
  }

  async createSource(source: Source, globals: Globals, guard?: () => boolean, kept?: { stream: Stream; file: string }, context?: SyncContext, memory?: Derived,
    reviewed?: { id: string; revision: number }) {
    const key = sourceKey(source.id);
    const current = await this.load(globalsKey);
    const next = await this.prepare(key, { revision: 0, value: null }, source);
    const catalog = await this.prepare(globalsKey, current, globals);
    const records = [...next.records, ...catalog.records];
    const pending: Snapshot[] = [
      { stream: sourceKey(source.id), head: next.records.at(-1)![1], packs: next.next.packs ?? [] },
      { stream: globalsKey, head: catalog.records.at(-1)![1], packs: [] },
    ];
    const keptSource = kept ? await this.snapshot(kept.stream) : undefined;
    const expected: [string, number | null][] = [[key, null], [globalsKey, current.revision]];
    if (reviewed) expected.push([sourceKey(reviewed.id), reviewed.revision]);
    const memoryKey = derivedKey(source.id);
    const derived = memory && await this.prepare(memoryKey, { revision: 0, value: null }, memory);
    if (derived) {
      records.push(...derived.records);
      expected.push([memoryKey, null]);
      pending.push({ stream: memoryKey, head: derived.records[0][1], packs: [] });
    }
    if (keptSource && 'revision' in keptSource.head) expected.push([keptSource.stream, keptSource.head.revision]);
    await this.local.commit(records, expected, guard, [], (state, writes) => {
      if (kept && keptSource) {
        const base = state?.bases[kept.stream];
        if (!state || !base || base.kept?.includes(kept.file)) throw new Error('This Drive version is already saved or the connection changed');
        base.kept = [...base.kept ?? [], kept.file];
        const after = pending.map(snapshot => appendPublication(state, writes, snapshot).operation);
        appendPublication(state, writes, keptSource, undefined, { alternate: kept.file, after });
        return state;
      }
      if (kept) throw new Error('The current story version is unavailable');
      return this.log(pending)(state, writes);
    }, context);
    this.cache.set(key, next.next);
    this.observeCached(key, next.next);
    this.cache.set(globalsKey, catalog.next);
    if (derived) {
      this.cache.set(memoryKey, derived.next);
      this.observeCached(memoryKey, derived.next);
    }
    this.count(records);
    this.notify(keptSource ? [...pending, keptSource] : pending);
  }

  async pruneSourcePacks(stream: Stream, context?: SyncContext) {
    const captured = await this.local.syncState();
    if (!captured?.retired?.[stream]?.length) return;
    const operations = captured.pending.filter(item => item.stream === stream).map(item => item.operation);
    const publications = await this.local.many<Publication>(operations.map(publicationKey));
    if (publications.some(item => !item)) return;
    const snapshot = await this.snapshot(stream);
    if (!snapshot || !('revision' in snapshot.head)) return;
    const remove: string[] = [];
    await this.local.commit([], [[stream, snapshot.head.revision]], this.unlocked, remove, state => {
      const retired = state?.retired?.[stream];
      if (!state?.retired || !retired || !same(operations, state.pending.filter(item => item.stream === stream).map(item => item.operation))) return;
      const keep = new Set([...snapshot.packs, ...publications.flatMap(item => item!.packs)]
        .map(ref => packAddress(stream, ref)));
      remove.push(...retired.filter(key => !keep.has(key)));
      const pending = retired.filter(key => keep.has(key));
      if (pending.length) state.retired[stream] = pending;
      else delete state.retired[stream];
      return state;
    });
    if (context) this.syncDiagnostics.record(context, { phase: 'reclaim', outcome: remove.length ? 'applied' : 'deferred',
      objects: remove.length, reason: remove.length ? undefined : 'protected-packs' });
  }

  async optimizeSource(id: string, guard: () => boolean, switching: () => void = () => {}, context = this.syncDiagnostics.begin('optimize', sourceKey(id))) {
    const diagnostics = this.syncDiagnostics;
    const key = sourceKey(id);
    diagnostics.record(context, { phase: 'compact', outcome: 'started' });
    try {
      const current = await this.load(key);
      if (!current.packs || current.packs.length < 64) {
        diagnostics.record(context, { phase: 'compact', outcome: 'skipped', reason: 'below-pack-threshold', objects: current.packs?.length });
        return false;
      }
      const result = await this.prepare(key, current, current.value, true);
      const [packKey, pack] = result.records[0];
      const verified = await this.cipher.open<SourcePack>(pack, packKey);
      if (!('full' in verified) || !same(verified.full, current.value)) throw new Error('Source compaction verification failed');
      diagnostics.record(context, { phase: 'compact', outcome: 'verified', objects: 1, localRevision: result.next.revision });
      const stream = sourceKey(id);
      const pending: Snapshot[] = [{ stream, head: result.records.at(-1)![1], packs: result.next.packs ?? [] }];
      const retired = current.packs.map(item => packAddress(key, item));
      const remove: string[] = [];
      await this.local.commit(result.records, [[key, current.revision]], () => {
        if (!guard()) return false;
        switching();
        return true;
      }, remove, (state, writes) => {
        if (state) {
          state.retired ??= {};
          state.retired[stream] = [...new Set([...state.retired[stream] ?? [], ...retired])];
        } else remove.push(...retired);
        return this.log(pending)(state, writes);
      }, context);
      this.cache.set(key, result.next);
      this.observeCached(key, result.next);
      this.count(result.records);
      this.notify(pending);
      diagnostics.record(context, { phase: 'compact', outcome: 'applied', localRevision: result.next.revision });
      diagnostics.record(context, { phase: 'reclaim', outcome: remove.length ? 'applied' : 'deferred',
        reason: remove.length ? undefined : 'protected-packs', objects: remove.length });
      return true;
    } catch (error) {
      diagnostics.record(context, { phase: 'compact', ...syncFailure(error, 'local-storage') });
      throw error;
    }
  }
}
