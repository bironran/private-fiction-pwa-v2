import type { Header } from './crypto';
import { environment } from './environment';

import { decodeHeader, encodeHeader, recordLimit } from './recordWire';
import { syncStream, type Stream } from './syncState';
import { syncFailure, type SyncContext, type SyncDiagnostics } from './syncDiagnostics';

const namespace = environment.driveNamespace;
const endpoint = 'https://www.googleapis.com';
export const driveScope = 'https://www.googleapis.com/auth/drive.appdata';
const wireLimit = Math.ceil(recordLimit / 3) * 4 + 1024;
export const validFile = (file: unknown): file is string => typeof file === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(file);
const validVault = (vault: unknown): vault is string => typeof vault === 'string' && /^[a-f0-9-]{36}$/.test(vault);
type Slot = Stream | 'header';
export type Locator = { namespace: string; file: string; vault: string; slot: Slot; parents: string[]; updated: string };
type DriveList = { nextPageToken?: string; incompleteSearch?: boolean; files?: { id: string; modifiedTime: string; appProperties: Record<string, string> }[] };

export class DriveHTTPError extends Error {
  constructor(readonly status: number, readonly observed = true, readonly authorization = status === 401) {
    super(authorization ? 'Reconnect Google Drive to continue syncing' : `Drive returned HTTP ${status}`);
  }
}

export class DriveFiles {
  private signal = new AbortController();
  private ids: string[] = [];
  private generating?: Promise<void>;
  private authorizationRejected = false;
  readonly statistics = { metadata: 0, downloads: 0, uploads: 0, readBytes: 0, writtenBytes: 0 };
  constructor(private readonly token: () => string, private readonly fetcher: typeof fetch = fetch.bind(globalThis), public diagnostics?: SyncDiagnostics) {}
  get needsAuthorization() { return this.authorizationRejected || !this.token(); }
  close() { this.signal.abort(); this.ids = []; }

  private async request(path: string, query: Record<string, string>, init: RequestInit = {}, context?: SyncContext,
    kind: 'metadata' | 'download' | 'upload' = 'metadata', dispatched?: () => void) {
    const url = new URL(endpoint + path);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const signal = AbortSignal.any([this.signal.signal, AbortSignal.timeout(init.method === 'PUT' ? 90_000 : 30_000)]);
    signal.throwIfAborted();
    const token = this.token();
    if (!token) { this.diagnostics?.connectionState('authorization'); throw new DriveHTTPError(401, false); }
    this.diagnostics?.transferRequest(kind);
    dispatched?.();
    const started = performance.now();
    try {
      const response = await this.fetcher(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers }, signal,
        cache: 'no-store', redirect: 'error' });
      signal.throwIfAborted();
      const authorization = response.status === 401 || (response.status === 403 &&
        /error="insufficient_scope"/i.test(response.headers.get('WWW-Authenticate') ?? ''));
      if (authorization) this.authorizationRejected = true;
      this.diagnostics?.contact(response.status, authorization);
      if (!response.ok) throw new DriveHTTPError(response.status, true, authorization);
      return response;
    } catch (error) {
      if (error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')) this.diagnostics?.connectionState('unavailable');
      if (context && kind === 'metadata' && !(error instanceof DriveHTTPError && error.status === 404)) {
        this.diagnostics?.record(context, { phase: 'discovery', ...syncFailure(error, 'transport'),
          metadataRequests: 1, requests: 1, elapsedMs: performance.now() - started });
      }
      throw error;
    }
  }

  async list(slot: Slot, vault?: string, context?: SyncContext): Promise<Locator[]> {
    if (!(slot === 'header' || syncStream(slot)) || (vault && !validVault(vault))) throw new Error('Invalid Drive namespace');
    const fields = [['pfNamespace', namespace], ['pfSlot', slot], ...(vault ? [['pfVault', vault]] : [])];
    const filters = fields.map(([key, value]) => `appProperties has { key='${key}' and value='${value}' }`);
    const results: Locator[] = [];
    const started = performance.now();
    let pages = 0;
    let pageToken: string | undefined;
    do {
      this.statistics.metadata++;
      pages++;
      const response = await this.request('/drive/v3/files', {
        spaces: 'appDataFolder', q: ['trashed=false', ...filters].join(' and '), pageSize: '1000',
        fields: 'nextPageToken,incompleteSearch,files(id,modifiedTime,appProperties)', ...(pageToken && { pageToken }),
      }, {}, context);
      const page: DriveList = await response.json();
      if (page.incompleteSearch) throw new Error('Drive returned an incomplete file list');
      for (const item of page.files ?? []) {
        const props = item.appProperties;
        const parents = [props?.pfParent, props?.pfOther].filter(Boolean);
        if (!validFile(item.id) || !props || props.pfNamespace !== namespace || props.pfSlot !== slot ||
          !validVault(props.pfVault) || (vault && props.pfVault !== vault) || !parents.every(validFile) ||
          parents.includes(item.id) || new Set(parents).size !== parents.length) throw new Error('Invalid Drive file locator');
        results.push({ namespace, file: item.id, vault: props.pfVault, slot, parents, updated: item.modifiedTime });
      }
      if (page.nextPageToken && page.nextPageToken === pageToken) throw new Error('Drive repeated a file-list page');
      pageToken = page.nextPageToken;
    } while (pageToken);
    if (context) this.diagnostics?.record(context, { phase: 'discovery', outcome: 'observed', objects: results.length,
      requests: pages, metadataRequests: pages, elapsedMs: performance.now() - started });
    return results;
  }

  async fileId(context?: SyncContext): Promise<string> {
    if (!this.ids.length) {
      this.generating ??= (async () => {
        this.statistics.metadata++;
        const response = await this.request('/drive/v3/files/generateIds', { count: '12', space: 'appDataFolder', type: 'files' }, {}, context);
        const { ids } = await response.json() as { ids?: unknown[] };
        if (!Array.isArray(ids) || !ids.length || !ids.every(validFile) || new Set(ids).size !== ids.length) throw new Error('Drive did not provide a file ID');
        this.ids.push(...ids);
      })().finally(() => { this.generating = undefined; });
      await this.generating;
    }
    const file = this.ids.pop();
    if (!file) return this.fileId(context);
    return file;
  }

  private async read(file: string, limit = wireLimit, context?: SyncContext, verifyReceipt = false) {
    if (!validFile(file)) throw new Error('Invalid Drive file locator');
    this.statistics.downloads++;
    const started = performance.now();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let status: number | undefined;
    let dispatched = false;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    const blocks: string[] = [];
    try {
      const response = await this.request(`/drive/v3/files/${file}`, { alt: 'media' }, {}, context, 'download', () => { dispatched = true; });
      status = response.status;
      if (Number(response.headers.get('Content-Length')) > limit || !response.body) throw new Error('Drive file exceeds the supported size');
      reader = response.body.getReader();
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > limit) throw new Error('Drive file exceeds the supported size');
        blocks.push(decoder.decode(part.value, { stream: true }));
      }
      blocks.push(decoder.decode());
      this.statistics.readBytes += bytes;
      this.diagnostics?.transferred('download', bytes, true, false);
      if (context) this.diagnostics?.record(context, { phase: 'read', outcome: 'observed', requests: 1, httpStatus: status,
        downloadedBytes: bytes, downloadedObjects: 1, elapsedMs: performance.now() - started });
      return blocks.join('');
    } catch (error) {
      const failure = syncFailure(error, 'transport');
      const partial = dispatched && (status !== undefined || failure.httpStatus === undefined);
      this.diagnostics?.transferred('download', bytes, false, partial);
      if (context) this.diagnostics?.record(context, { phase: 'read', ...failure,
        ...(verifyReceipt && failure.httpStatus === 404 && { outcome: 'observed', reason: 'receipt-missing' }), partial,
        downloadedBytes: bytes || undefined, httpStatus: failure.httpStatus ?? status, elapsedMs: performance.now() - started });
      throw error;
    } finally {
      await reader?.cancel().catch(() => {});
    }
  }

  async json<T>(file: string, limit?: number, context?: SyncContext): Promise<T> { return JSON.parse(await this.read(file, limit, context)); }

  async exists(file: string, context?: SyncContext) {
    if (!validFile(file)) throw new Error('Invalid Drive file locator');
    this.statistics.metadata++;
    try {
      const response = await this.request(`/drive/v3/files/${file}`, { fields: 'id,trashed' }, {}, context);
      const value = await response.json();
      const found = value.id === file && !value.trashed;
      if (context) this.diagnostics?.record(context, { phase: 'discovery', outcome: 'observed', objects: Number(found),
        httpStatus: response.status, metadataRequests: 1, requests: 1 });
      return found;
    } catch (error) {
      if (error instanceof DriveHTTPError && error.status === 404) {
        if (context) this.diagnostics?.record(context, { phase: 'discovery', outcome: 'observed', reason: 'no-remote-version',
          objects: 0, httpStatus: 404, metadataRequests: 1, requests: 1 });
        return false;
      }
      throw error;
    }
  }

  async create(vault: string, slot: Slot, file: string, parents: string[], value: object, attempted: boolean, context?: SyncContext) {
    if (!validVault(vault) || !(slot === 'header' || syncStream(slot)) || !validFile(file) ||
      parents.length > 2 || !parents.every(validFile)) throw new Error('Invalid Drive publication');
    const text = JSON.stringify(value);
    const size = new TextEncoder().encode(text).byteLength;
    if (size > wireLimit) throw new Error('Drive publication exceeds the supported size');
    const verify = async () => {
      if (context) this.diagnostics?.record(context, { phase: 'verify', outcome: 'started' });
      try {
        if (await this.read(file, wireLimit, context, true) !== text) {
          if (context) this.diagnostics?.record(context, { phase: 'verify', outcome: 'failed', reason: 'receipt-mismatch' });
          throw new Error('Drive publication differs from the saved upload');
        }
        if (context) this.diagnostics?.record(context, { phase: 'verify', outcome: 'verified', reason: 'exact-receipt' });
        return true;
      } catch (error) {
        if (error instanceof DriveHTTPError && error.status === 404) {
          if (context) this.diagnostics?.record(context, { phase: 'verify', outcome: 'deferred', reason: 'receipt-missing', httpStatus: 404 });
          return false;
        }
        throw error;
      }
    };
    if (attempted && await verify()) return;
    const metadata = { id: file, name: environment.driveFilename + file, mimeType: 'application/octet-stream', parents: ['appDataFolder'],
      appProperties: { pfNamespace: namespace, pfSlot: slot, pfVault: vault,
        ...(parents[0] && { pfParent: parents[0] }), ...(parents[1] && { pfOther: parents[1] }) } };
    const uploadBody = async (path: string, query: Record<string, string>, init: RequestInit) => {
      const started = performance.now();
      let dispatched = false;
      try {
        const response = await this.request(path, query, init, context, 'upload', () => {
          dispatched = true;
          if (context) this.diagnostics?.record(context, { phase: 'publish', outcome: 'started', plannedBytes: size });
        });
        if ((await response.json()).id !== file) throw new Error('Drive returned a different upload ID');
        this.diagnostics?.transferred('upload', size, true, false);
        if (context) this.diagnostics?.record(context, { phase: 'publish', outcome: 'published', reason: 'expected-file',
          uploadedBytes: size, uploadedObjects: 1, requests: 1, httpStatus: response.status, elapsedMs: performance.now() - started });
      } catch (error) {
        this.diagnostics?.transferred('upload', 0, false, dispatched);
        const failure = syncFailure(error, 'transport');
        if (context) this.diagnostics?.record(context, { phase: 'publish', ...failure,
          outcome: !dispatched || (failure.httpStatus && failure.httpStatus < 500 && ![408, 409, 429].includes(failure.httpStatus)) ? failure.outcome : 'uncertain',
          partial: dispatched, elapsedMs: performance.now() - started });
        throw error;
      }
    };
    try {
      if (size > 5_000_000) {
        const upload = await this.request('/upload/drive/v3/files', { uploadType: 'resumable', fields: 'id' }, {
          method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(size) }, body: JSON.stringify(metadata),
        }, context);
        const location = new URL(upload.headers.get('Location') ?? '', endpoint);
        if (location.origin !== endpoint || location.pathname !== '/upload/drive/v3/files' || !location.searchParams.get('upload_id')) {
          throw new Error('Drive did not provide a valid resumable upload location');
        }
        this.statistics.uploads++;
        this.statistics.writtenBytes += size;
        await uploadBody(location.pathname, Object.fromEntries(location.searchParams), {
          method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: new Blob([text]),
        });
      } else {
        const boundary = `pf_${crypto.randomUUID()}`;
        const body = new Blob([
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
          `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`, text, `\r\n--${boundary}--\r\n`,
        ]);
        this.statistics.uploads++;
        this.statistics.writtenBytes += size;
        await uploadBody('/upload/drive/v3/files', { uploadType: 'multipart', fields: 'id' },
          { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
      }
    } catch (error) {
      if (error instanceof DriveHTTPError && error.status < 500 && error.status !== 409 && error.status !== 408 && error.status !== 429) throw error;
      if (!await verify()) throw error;
    }
  }

  async header(file: string, context?: SyncContext) { return decodeHeader(await this.json(file, 1000, context)); }
  publishHeader(header: Header, file: string, attempted: boolean, context?: SyncContext) {
    return this.create(header.vault, 'header', file, [], encodeHeader(header), attempted, context);
  }

  async deleteFile(file: string, context?: SyncContext) {
    if (!validFile(file)) throw new Error('Invalid Drive file locator');
    this.statistics.metadata++;
    try {
      await this.request(`/drive/v3/files/${file}`, {}, { method: 'DELETE' }, context);
      return true;
    } catch (error) {
      if (error instanceof DriveHTTPError && error.status === 404) return false;
      throw error;
    }
  }
}
