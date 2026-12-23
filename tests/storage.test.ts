import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { emptyDrafts, id, newSource, type Source, type Turn } from '../src/domain';
import { unlockVault, VaultCipher, type Envelope } from '../src/crypto';
import { draftKey, LocalDatabase, packAddress, Repository, sourceKey } from '../src/repository';
import { SaveQueue } from '../src/saveQueue';

test('queue coalesces exact contiguous keys and fences the in-flight batch', async () => {
  const writes: [string, number[]][] = [];
  let release: () => void = () => {};
  const paused = new Promise<void>(resolve => { release = resolve; });
  const queue = new SaveQueue<number>(async (key, values) => {
    writes.push([key, values]);
    if (key === 'hold') await paused;
  });
  for (const [sequence, expected] of [
    [['1', 'a', 'a', 'a', '3'], [['1', [0]], ['a', [1, 2, 3]], ['3', [4]]]],
    [['1', 'a', 'a', '3', 'a'], [['1', [0]], ['a', [1, 2]], ['3', [3]], ['a', [4]]]],
    [['2.1/A', '2.1/B', '2.2/A', '2.1/A'], [['2.1/A', [0]], ['2.1/B', [1]], ['2.2/A', [2]], ['2.1/A', [3]]]],
  ] as const) {
    writes.length = 0;
    const promises = sequence.map((key, index) => queue.add(key, index));
    await queue.flush();
    await Promise.all(promises);
    expect(writes).toEqual(expected);
  }
  writes.length = 0;
  const first = queue.add('hold', 0);
  const draining = queue.flush();
  await Promise.resolve();
  const second = queue.add('hold', 1);
  const third = queue.add('hold', -1);
  release();
  await Promise.all([first, draining]);
  expect(writes).toEqual([['hold', [0]]]);
  await queue.flush();
  await Promise.all([second, third]);
  expect(writes).toEqual([['hold', [0]], ['hold', [1, -1]]]);
});

test('typing debounces until a pause and checkpoints during sustained input', async () => {
  vi.useFakeTimers();
  try {
    const write = vi.fn(async (_key: string, _values: number[]) => {});
    const queue = new SaveQueue(write);
    for (let edit = 1; edit <= 4; edit++) {
      void queue.add('draft', edit);
      await vi.advanceTimersByTimeAsync(350);
    }
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(650);
    expect(write.mock.calls).toEqual([['draft', [1, 2, 3, 4]]]);

    for (let edit = 1; edit <= 10; edit++) {
      void queue.add('draft', edit);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(write.mock.calls).toEqual([['draft', [1, 2, 3, 4]], ['draft', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]]);
  } finally {
    vi.useRealTimers();
  }
});

test('authenticated packs stay byte-stable across edits and reopen verifies source', async () => {
  const local = await LocalDatabase.open(id());
  const repository = await Repository.create(local, 'synthetic passphrase');
  const globals = await repository.globals();
  const story = newSource('Wind book', 'story', globals.settings);
  const entry = { id: story.id, title: story.title, kind: story.kind, updated: 1 };
  await repository.createSource(story, { ...globals, entries: [entry] });
  const head = sourceKey(story.id);
  const originalKeys = await new Promise<IDBValidKey[]>(resolve => {
    const request = local.db.transaction('records').objectStore('records').getAllKeys();
    request.onsuccess = () => resolve(request.result);
  });
  const pack = originalKeys.find(key => String(key).startsWith(head + '/pack/')) as string;
  const get = () => new Promise<unknown>(resolve => {
    const request = local.db.transaction('records').objectStore('records').get(pack);
    request.onsuccess = () => resolve(request.result);
  });
  const original = await get();
  const turn = { id: id(), version: id(), input: '', prose: 'Clouds passed between towers.', pov: '', mode: 'write' as const };
  const idea = { id: id(), text: 'One light returns.', state: 'later' as const, updated: 0 };
  await repository.update(head, [
    { apply: value => ({ ...(value as typeof story), turns: [turn], ideas: [idea] }) },
    { apply: value => ({ ...(value as typeof story), foundation: 'The towers are abandoned.' }) },
  ]);
  await repository.update(head, [
    { apply: value => ({ ...(value as typeof story), ideas: [] }) },
    { apply: value => ({ ...(value as typeof story), turns: [{ ...turn, prose: 'Fog passes.' }] }) },
  ]);
  expect(await get()).toEqual(original);
  expect(repository.statistics.packs).toBe(3);
  const reopened = await Repository.unlock(local, 'synthetic passphrase');
  expect(await reopened.source(story.id)).toMatchObject({ turns: [{ prose: 'Fog passes.' }], ideas: [], foundation: 'The towers are abandoned.' });
  const damaged = structuredClone(original) as { data: ArrayBuffer };
  new Uint8Array(damaged.data)[0] ^= 1;
  await new Promise<void>(resolve => {
    const tx = local.db.transaction('records', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.objectStore('records').put(damaged, pack);
  });
  const broken = await Repository.unlock(local, 'synthetic passphrase');
  await expect(broken.source(story.id)).rejects.toThrow();
  await expect(Repository.unlock(local, 'wrong passphrase')).rejects.toThrow('Unable to unlock');
  local.db.close();
});

test('older source packs stay sealed during steady edits and a verified optimization', async () => {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, 'throughput sample');
  const globals = await repo.globals();
  for (const length of [12, 96]) {
    const story = newSource(`Synthetic ${length}-turn story`, 'story', globals.settings);
    const entry = { id: story.id, title: story.title, kind: story.kind, updated: 0 };
    const current = await repo.globals();
    const initial = { ...repo.statistics };
    await repo.createSource(story, { ...current, entries: [...current.entries, entry] });
    const key = sourceKey(story.id);
    const started = performance.now();
    let sourceBytes = 0;
    for (let index = 0; index < length; index++) {
      const turn = { id: id(), version: id(), input: 'I brought a lamp.', mode: 'write' as const, pov: '',
        prose: `At door ${index + 1} the ferry lantern struck the iron railing.\n\n`.repeat(24) };
      sourceBytes += new TextEncoder().encode(turn.prose).length;
      await repo.update(key, [{ apply: value => {
        const before = value as typeof story;
        const previous = before.turns.at(-1);
        return { ...before, turns: [...before.turns, turn], released: previous ? [...before.released, previous.version] : [] };
      } }]);
    }
    const elapsed = Math.round(performance.now() - started);
    const stats = { commits: repo.statistics.commits - initial.commits, bytes: repo.statistics.bytes - initial.bytes };
    expect(stats.commits).toBe(length + 1);
    expect(repo.statistics.packs - initial.packs).toBe(length + 1);
    expect(stats.bytes).toBeLessThan(sourceBytes + (length * (length + 1) / 2 * 200) + 30_000);
    let switched = false;
    const compacted = await repo.optimizeSource(story.id, () => true, () => { switched = true; });
    expect(compacted).toBe(length > 64);
    expect(switched).toBe(compacted);
    const fresh = await Repository.unlock(local, 'throughput sample');
    const loading = performance.now();
    expect((await fresh.source(story.id)).turns).toHaveLength(length);
    console.info(JSON.stringify({ turns: length, proseBytes: sourceBytes, commits: stats.commits, encryptedBytes: stats.bytes,
      captureMs: elapsed, reopenStoryMs: Math.round(performance.now() - loading), compacted }));
  }
  local.db.close();
});

test('vault copy preserves orphaned records and never upgrades an incompatible database', async () => {
  const name = id();
  expect(await LocalDatabase.openForCopy(name)).toBeUndefined();
  expect((await indexedDB.databases()).some(db => db.name === name)).toBe(false);

  const legacyName = id();
  const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(legacyName, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('records');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  let upgradeRequested = false;
  legacy.onversionchange = () => { upgradeRequested = true; };
  await expect(LocalDatabase.openForCopy(legacyName)).rejects.toThrow('incompatible local storage version');
  expect(legacy.version).toBe(1);
  expect(upgradeRequested).toBe(false);
  legacy.close();

  const destination = (await LocalDatabase.openForCopy(name, true))!;
  const orphaned = { opened: { [id()]: { time: 10, stamp: id() } } };
  await destination.commit([['3', orphaned]], []);
  await expect(destination.replaceVault(undefined, [])).rejects.toThrow('without an authenticated vault');
  expect(await destination.get('3')).toEqual(orphaned);
  expect(await destination.header()).toBeUndefined();
  destination.db.close();
});

test('old encrypted rollback checkpoints and superseded reactions are dropped on read and removed on ordinary save', async () => {
  const password = 'synthetic legacy recovery test';
  const local = await LocalDatabase.open(id());
  const original = await Repository.create(local, password);
  const globals = await original.globals();
  const source = newSource('Legacy recovery story', 'story', globals.settings);
  const kept: Turn = { id: id(), version: id(), input: '', prose: 'The retained passage.', mode: 'write', pov: '' };
  const obsolete: Turn = { ...kept, id: id(), version: id(), prose: 'The old rollback contents.' };
  const author = { id: id(), kind: 'author' as const, text: 'Keep the independent request.', at: 1 };
  const reaction = { id: id(), kind: 'partner' as const, text: 'Obsolete full reaction.', at: 2, post: obsolete.version };
  Object.assign(source, { turns: [kept], writing: [author, reaction] });
  const head = sourceKey(source.id);
  const draft = draftKey(source.id);
  const reference = { id: id(), revision: 1 };
  const file = packAddress(head, reference);
  const header = (await local.header())!;
  const cipher = new VaultCipher(header.vault, await unlockVault(password, header));
  const recovery = { ...emptyDrafts(), writing: 'Unsent draft.', partial: 'Partial generation.', alternate: [obsolete] };
  await local.commit([[head, await cipher.seal(head, 1, { packs: [reference] })],
    [file, await cipher.seal(file, 1, { full: source })], [draft, await cipher.seal(draft, 1, recovery)]], []);
  original.clear();
  const repo = await Repository.unlock(local, password);
  try {
    expect((await repo.source(source.id)).writing).toEqual([author]);
    expect(await repo.drafts(source.id)).toMatchObject({ writing: 'Unsent draft.', partial: 'Partial generation.' });
    expect((await repo.drafts(source.id)).alternate).toBeUndefined();
    await repo.update(head, [{ apply: value => ({ ...value as Source, title: 'Ordinary title edit' }) }]);
    await repo.update(draft, [{ apply: value => value }]);
    const snapshot = (await repo.snapshot(head))!;
    const latest = snapshot.packs.at(-1)!;
    const address = packAddress(head, latest);
    const pack = await cipher.open(await local.get<Envelope>(address) as Envelope, address);
    expect(pack).toMatchObject({ patch: { arrays: { writing: { remove: [reaction.id], put: [] } } } });
    const checkpoint = await cipher.open(await local.get<Envelope>(draft) as Envelope, draft);
    expect(checkpoint).not.toHaveProperty('alternate');
    expect(checkpoint).toMatchObject({ writing: 'Unsent draft.', partial: 'Partial generation.' });
    expect(await local.get(file)).toBeDefined();
  } finally { cipher.clear(); repo.clear(); local.db.close(); }
});
