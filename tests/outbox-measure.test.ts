import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { id, newSource, type Activity, type Globals, type Source } from '../src/domain';
import { DriveFiles } from '../src/driveFiles';
import { DriveSync } from '../src/driveSync';
import { LocalDatabase, Repository, packAddress, sourceKey } from '../src/repository';
import type { Publication } from '../src/syncState';
import { DriveFixture } from './driveFixture';

test.runIf(process.env.MEASURE_OUTBOX === '1')('measure outbox under offline writing and interrupted publication', async () => {
  const server = new DriveFixture();
  let metadataRequests = 0, metadataBytes = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await server.fetch(input, init);
    const url = new URL(String(input));
    if (!url.pathname.startsWith('/upload') && url.searchParams.get('alt') !== 'media') {
      metadataRequests++;
      metadataBytes += (await response.clone().arrayBuffer()).byteLength;
    }
    return response;
  };
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'synthetic benchmark');
  const stories: string[] = [];
  for (let index = 0; index < 5; index++) {
    const globals = await repo.globals();
    const source = newSource('Fixture ' + index, 'story', globals.settings);
    stories.push(source.id);
    await repo.createSource(source, { ...globals, entries: [...globals.entries, { id: source.id, title: source.title, kind: 'story', updated: 1 }] });
  }
  const drive = await DriveSync.open(repo, new DriveFiles(() => 'fixture-measurement', fetch), true);
  await drive.flush();
  const seeded = new Set(server.files.keys());
  metadataRequests = metadataBytes = 0;
  let bytes = 0, writes = 0;
  const logical = (value: unknown) => {
    let binary = 0;
    const json = JSON.stringify(value, (_key, item) => {
      if (item instanceof ArrayBuffer || ArrayBuffer.isView(item)) { binary += item.byteLength; return ''; }
      return item;
    });
    return Buffer.byteLength(json) + binary;
  };
  const put = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (String(key).startsWith('!drive')) { writes++; bytes += logical(value); }
    return put.call(this, value, key);
  });
  const [active, ...closed] = stories;
  const stream = sourceKey(active);
  const append = (story: string, i: number, chars: number) => repo.update(sourceKey(story), [{
    apply: old => {
      const source = old as Source;
      return { ...source, turns: [...source.turns, { id: id(), version: id(), input: '', mode: 'write', pov: '',
        prose: ('The window was open. The last train had passed. ' + i + ' ').repeat(chars).slice(0, chars) }] };
    },
  }]);
  const begin = () => { bytes = writes = 0; return performance.now(); };
  const report = async (stage: string, start: number) => {
    const ms = +(performance.now() - start).toFixed(2);
    const state = await local.syncState();
    const tx = local.db.transaction('records');
    const store = tx.objectStore('records');
    const read = store.openCursor();
    let syncRecords = 0, outboxBytes = 0;
    const packSizes = new Map<string, number>();
    const protectedPacks = new Set<string>();
    const collectPacks = (entry: Publication) => {
      for (const pack of entry.packs ?? []) protectedPacks.add(packAddress(entry.stream, pack));
    };
    await new Promise<void>((resolve, reject) => {
      read.onerror = () => reject(read.error);
      read.onsuccess = () => {
        const cursor = read.result;
        if (!cursor) { resolve(); return; }
        const key = String(cursor.key);
        if (key === '!drive') {
          syncRecords += logical(cursor.value);
          if (cursor.value.pending.length) outboxBytes += logical(cursor.value.pending);
          for (const item of cursor.value.pending) collectPacks(item);
        } else if (key.startsWith('!drive/')) {
          const size = logical(cursor.value);
          syncRecords += size;
          outboxBytes += size;
          collectPacks(cursor.value);
        }
        if (key.includes('/pack/')) packSizes.set(key, cursor.value.data.byteLength);
        cursor.continue();
      };
    });
    const protectedBytes = [...protectedPacks].reduce((sum, key) => sum + packSizes.get(key)!, 0);
    console.info(JSON.stringify({ stage, bytes, writes, ms, syncRecords, outboxBytes, pending: state?.pending.length,
      protectedPacks: protectedPacks.size, protectedBytes, metadataRequests, metadataBytes }));
  };
  try {
    let start = begin();
    for (let i = 0; i < 72; i++) await append(active, i, 6_000);
    await report('active story 72 passages', start);
    start = begin();
    for (const story of closed) await append(story, 0, 12_000);
    for (let i = 0; i < 24; i++) {
      await append(active, i, 3_000);
      await repo.update('3', [{ apply: () => ({ opened: { [active]: { time: i, stamp: id() } } }) }]);
    }
    await report('four closed stories and 24 interleaved changes', start);
    start = begin();
    server.lose = 'after';
    expect(await drive.flush(new Set([stream]))).toEqual([stream]);
    await report('lost upload response', start);
    start = begin();
    for (let i = 0; i < 20; i++) {
      await repo.update('3', [{ apply: (old) => ({ ...(old as Activity), opened: { [active]: { time: i, stamp: id() } } }) }]);
      await repo.update('1', [{ apply: old => {
        const globals = old as Globals;
        return { ...globals, settings: { ...globals.settings, idleMinutes: i + 1 } };
      } }]);
    }
    await append(active, 100, 4_000);
    await report('40 small writes and new passage with uncertain source', start);
    start = begin();
    expect(await drive.flush()).toEqual([]);
    await drive.refresh('1');
    await drive.refresh(stream);
    await report('reconciled and drained', start);
    const growth = [...server.files.values()].filter(file => !seeded.has(file.metadata.id)).reduce((groups, f) => {
      const slot = f.metadata.appProperties.pfSlot.replace(/^2\.1\/.+/, '2.1');
      const group = groups[slot] ??= { files: 0, bytes: 0 };
      group.files++;
      group.bytes += f.body.length;
      return groups;
    }, {} as Record<string, { files: number; bytes: number }>);
    console.info(JSON.stringify(growth));
  } finally { spy.mockRestore(); local.db.close(); }
}, 45_000);
