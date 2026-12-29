import { discussionSpan } from '../src/planning';
import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { id, newSource, remapSourceIds, type Activity, type Globals, type Source, type Turn } from '../src/domain';
import { DriveFiles } from '../src/driveFiles';
import { DriveSync } from '../src/driveSync';
import { draftKey, LocalDatabase, Repository, sourceKey, derivedKey, packAddress } from '../src/repository';
import { DriveFixture } from './driveFixture';
import { Session } from '../src/session';
import type { Publication } from '../src/syncState';
import { ideaTimingStatus } from '../src/ideaTiming';

const password = 'v2 disposable test vault';
const passage = (prose: string): Turn => ({ id: id(), version: id(), input: '', prose, mode: 'write', pov: '' });
function gate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function paired() {
  const server = new DriveFixture();
  const local = await LocalDatabase.open(id());
  const a = await Repository.create(local, password);
  const add = async (title: string) => {
    const globals = await a.globals();
    const story = newSource(title, 'story', globals.settings);
    story.turns = [passage('Retained opening')];
    await a.createSource(story, { ...globals, entries: [...globals.entries, { id: story.id, title, kind: story.kind, updated: 1 }] });
    return story;
  };
  const selected = await add('Rooftop');
  const closed = await add('Unrelated');
  await a.update('1', [{ apply: (value) => {
    const globals = value as Globals;
    return { ...globals, settings: { ...globals.settings, keys: { venice: 'fixture-synthetic-only-api-key' } } };
  } }]);
  const filesA = new DriveFiles(() => 'fixture-a', server.fetch);
  const left = await DriveSync.open(a, filesA, true);
  expect(await left.flush()).toEqual([]);
  const phone = await LocalDatabase.open(id());
  const filesB = new DriveFiles(() => 'fixture-b', server.fetch);
  const [header] = await filesB.list('header');
  server.events.length = 0;
  const restored = await DriveSync.restore(phone, password, filesB, header);
  expect(server.events.map(({ method, slot }) => [method, slot])).toEqual([['media', 'header'], ['list', '1'], ['media', '1']]);
  expect((await restored.repo.globals()).settings.keys.venice).toBe('fixture-synthetic-only-api-key');
  expect(await restored.repo.local.get(sourceKey(closed.id))).toBeUndefined();
  const stream = sourceKey(selected.id);
  await restored.sync.refresh(stream);
  return { a, left, b: restored.repo, right: restored.sync, server, selected, closed, stream };
}

test('a compatible waiting-idea assessment syncs independently and an older assessment cannot undo an author decision', async () => {
  const { a, b, left, right, selected, stream } = await paired();
  const memory = derivedKey(selected.id);
  const author = new Session(a, await a.globals(), await a.read<Activity>('3'), async ({ task, messages }) => {
    if (task === 'narrative') return 'The courier arrived at the gate.';
    if (task === 'post') return '{"reply":""}';
    if (task !== 'situation-marker') return '{"notes":[]}';
    const data = JSON.parse(messages[1].content);
    expect(data.waitingIdeas).toEqual([{ idea: 'W1', text: 'The courier recognizes the seal.', start: 'upcoming',
      activateWhen: 'When the courier arrives.' }]);
    return '{"sceneCuts":[],"timingChecks":[{"idea":"W1","status":"open","turn":2,"field":"prose","quote":"The courier arrived at the gate.","reason":"The courier is at the gate."}]}';
  });
  try {
    await author.open((await a.globals()).entries.find(entry => entry.id === selected.id));
    expect(await author.updateIdea({ id: 'seal', state: 'later', text: 'The courier recognizes the seal.', updated: 1 }, false,
      { kind: 'upcoming', description: 'When the courier arrives.', conditionAuto: true })).toBe(true);
    await author.sendNarrative();
    await vi.waitFor(async () => expect((await a.derived(selected.id)).value.ideaOpportunities?.[0].status).toBe('open'), { timeout: 5000 });
    expect(await left.flush()).toEqual([]);
    expect((await right.refresh(memory)).changed).toBe(true);
    const observation = (await b.derived(selected.id)).value;
    expect((await b.source(selected.id)).ideas).toEqual([]);
    expect((await right.refresh(stream)).changed).toBe(true);
    const observed = await b.source(selected.id);
    expect(ideaTimingStatus(observed.ideas[0], observed, observation).state).toBe('eligible');
    expect(await author.decideOpportunity(selected.id, author.snapshot.source!.ideas[0], 'defer', observation.ideaOpportunities![0])).toBeUndefined();
    expect(await left.flush()).toEqual([]);
    expect((await right.refresh(stream)).changed).toBe(true);
    const deferred = await b.source(selected.id);
    expect(ideaTimingStatus(deferred.ideas[0], deferred, observation).state).toBe('deferred');
  } finally {
    await author.lock();
    left.close();
    right.close();
    b.clear();
    a.local.db.close();
    b.local.db.close();
  }
});

test('a remote turn waits for an in-progress narrative and both resulting versions are preserved', async () => {
  const { a, b, left, right, selected, stream, server } = await paired();
  const running = gate<void>();
  const finish = gate<string>();
  const session = new Session(b, await b.globals(), await b.read<Activity>('3'), async ({ task, onText }) => {
    if (task !== 'narrative') return '{"reply":""}';
    onText?.('The writer turns toward the window.');
    running.resolve();
    return finish.promise;
  }, false, right);
  try {
    await session.open({ id: selected.id, title: selected.title, kind: selected.kind, updated: 1 });
    await session.flush();
    await session.syncNow();
    session.draft('story', 'Continue from the open window.');
    const narrative = session.sendNarrative();
    await running.promise;
    session.draft('story', 'Keep this draft for the next turn.');
    const remote = 'The other device keeps the door closed.';
    await a.update(stream, [{ apply: value => ({ ...value as Source, turns: [...(value as Source).turns, passage(remote)] }) }]);
    await left.flush();
    await session.syncNow();
    expect(session.snapshot.driveStatus).toBe('Pending remote refresh');
    expect(session.syncDiagnostics.stream(stream).status).toBe('Pending remote refresh');
    expect(session.snapshot.source?.turns).toHaveLength(1);
    expect(session.snapshot.stream?.text).toContain('turns toward the window');
    const lists = () => server.events.filter(event => event.method === 'list' && event.slot === stream).length;
    const before = lists();
    await session.syncNow();
    expect(lists()).toBe(before);
    finish.resolve('The writer turns toward the window.');
    await narrative;
    await vi.waitFor(() => expect(session.snapshot.driveStatus).toBe('Review saved versions'), { timeout: 5000 });
    expect(session.snapshot.source?.turns.map(turn => turn.prose)).toEqual(['Retained opening', 'The writer turns toward the window.']);
    const conflict = session.snapshot.driveConflicts[stream]!;
    expect((await right.alternate(stream, conflict.file)).turns.at(-1)?.prose).toBe(remote);
    expect(session.snapshot.drafts.story).toBe('Keep this draft for the next turn.');
  } finally {
    finish.resolve('The writer turns toward the window.');
    await session.lock(); left.close(); a.local.db.close(); b.local.db.close();
  }
});

test('a pending foundation save settles with the independent remote turn', async () => {
  const { a, b, left, right, selected, stream } = await paired();
  const session = new Session(b, await b.globals(), await b.read<Activity>('3'), async () => '{}', false, right);
  try {
    await session.open({ id: selected.id, title: selected.title, kind: selected.kind, updated: 1 });
    await session.flush();
    await session.syncNow();
    const remote = 'A boat reaches the pier.';
    await a.update(stream, [{ apply: value => ({ ...value as Source, turns: [...(value as Source).turns, passage(remote)] }) }]);
    await left.flush();
    const release = gate<void>();
    const before = session.snapshot.source!.foundation;
    const original = b.update.bind(b);
    const save = vi.spyOn(b, 'update').mockImplementation(async (key, operations) => {
      if (key === stream) await release.promise;
      return original(key, operations);
    });
    try {
      session.editMaterial('foundation', 'The house has been empty since spring.');
      void session.saveMaterial('foundation');
      await session.syncNow();
      expect(session.snapshot.driveStatus).toBe('Pending remote refresh');
      expect(session.materialInput('foundation')).toBe('The house has been empty since spring.');
      expect(session.snapshot.source?.foundation).not.toBe('The house has been empty since spring.');
      expect(session.snapshot.source?.turns).toHaveLength(1);
      session.editMaterial('foundation', before);
    } finally { release.resolve(); save.mockRestore(); }
    await vi.waitFor(() => expect(session.snapshot.source?.turns.at(-1)?.prose).toBe(remote), { timeout: 5000 });
    await vi.waitFor(() => expect(session.snapshot.driveStatus).toBe('Synced'), { timeout: 5000 });
    expect((await b.source(selected.id)).foundation).toBe('The house has been empty since spring.');
    expect(session.materialInput('foundation')).toBe(before);
    expect(session.snapshot.driveConflicts[stream]).toBeUndefined();
    expect(await left.refresh(stream)).toEqual({ changed: true });
    expect((await a.source(selected.id)).foundation).toBe('The house has been empty since spring.');
  } finally { await session.lock(); left.close(); a.local.db.close(); b.local.db.close(); }
});

test('outbox quota failure rolls back the author save and keeps recoverable input and existing publications', async () => {
  const { a, b, left, right, selected, stream, server } = await paired();
  const session = new Session(a, await a.globals(), await a.read<Activity>('3'), async () => '{}');
  try {
    await session.open({ id: selected.id, title: selected.title, kind: selected.kind, updated: 1 });
    await session.flush();
    await session.appendPassage('Already durable on this device.');
    const before = await a.local.syncState();
    const put = IDBObjectStore.prototype.put;
    const quota = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (String(key).startsWith('!drive/')) throw new DOMException('Fixture quota failure', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    try {
      await session.appendPassage('Keep this unsaved passage for retry.');
      expect(session.snapshot.error).toContain('This change could not be saved');
      expect(session.editSaveFailed).toBe(true);
      expect(session.snapshot.quotaSaveFailed).toBe(true);
      expect(session.syncDiagnostics.storagePressure()).toBeUndefined();
      expect(await a.local.syncState()).toEqual(before);
      expect((await a.snapshot(stream))?.packs).toHaveLength(2);
      await expect(session.exportStories()).rejects.toThrow('Retry or discard the unsaved edit');
      const requests = server.events.length;
      const [{ source: saved }] = await session.exportStories(selected.id, true);
      expect(saved.turns.map(turn => turn.prose)).toEqual(['Retained opening', 'Already durable on this device.']);
      expect(session.unsavedInput).toBe('Passage\nKeep this unsaved passage for retry.');
      expect(server.events).toHaveLength(requests);
      expect(await a.local.syncState()).toEqual(before);
      expect(await left.flush(new Set([stream]))).toEqual([stream]);
      expect(server.events.slice(requests).some(event => event.method === 'POST')).toBe(false);
      expect(await a.local.syncState()).toEqual(before);
    } finally { quota.mockRestore(); }
    await session.retryEdit();
    expect(session.editSaveFailed).toBe(false);
    expect(session.snapshot.quotaSaveFailed).toBe(false);
    expect((await a.source(selected.id)).turns.map(turn => turn.prose)).toEqual([
      'Retained opening', 'Already durable on this device.', 'Keep this unsaved passage for retry.',
    ]);
    expect((await a.local.syncState())?.pending.length).toBe(before?.pending.length);
  } finally { await session.lock(); left.close(); right.close(); a.local.db.close(); b.local.db.close(); }
});

test('a failed stream refresh stays unresolved after another stream uploads and clears on recheck', async () => {
  const { a, b, left, right, closed, stream, server } = await paired();
  const missing = sourceKey(closed.id);
  const session = new Session(b, await b.globals(), await b.read<Activity>('3'), async () => '{}', false, right);
  const request = server.request.bind(server);
  let blocked = true;
  let checks = 0;
  const remote = vi.spyOn(server, 'request').mockImplementation(async (input, method, body) => {
    if (new URL(input).searchParams.get('q')?.includes(`value='${missing}'`)) {
      checks++;
      if (blocked) return { status: 503 };
    }
    return request(input, method, body);
  });
  try {
    await session.open({ id: closed.id, title: closed.title, kind: closed.kind, updated: 1 });
    expect(session.snapshot.driveStatus).toBe('Drive sync needs attention');
    expect(session.syncDiagnostics.stream(missing).status).toBe('Attention needed');
    expect(checks).toBe(1);
    expect((await session.exportStories(undefined, true)).map(({ source }) => source.title)).toEqual(['Rooftop']);
    expect(checks).toBe(1);

    await b.update(stream, [{ apply: value => ({ ...value as Source, foundation: 'An unrelated durable edit.' }) }]);
    await vi.waitFor(() => {
      expect(server.events.some(event => event.method === 'POST' && event.slot === stream)).toBe(true);
      expect(session.syncDiagnostics.stream(stream).status).toBe('Synced');
      expect(session.snapshot.driveStatus).toBe('Drive sync needs attention');
    }, { timeout: 5000 });
    expect(session.snapshot.driveError).toContain('503');
    expect(session.syncDiagnostics.stream(missing).status).toBe('Attention needed');
    expect(checks).toBe(1);
    expect(await b.local.get(missing)).toBeUndefined();

    blocked = false;
    await session.syncNow();
    expect(checks).toBe(2);
    expect(session.snapshot.driveStatus).toBe('Synced');
    expect(session.snapshot.driveError).toBeUndefined();
    expect(session.syncDiagnostics.stream(missing).status).toBe('Synced');
    expect((await b.source(closed.id)).turns[0].prose).toBe('Retained opening');
  } finally { remote.mockRestore(); await session.lock(); left.close(); a.local.db.close(); b.local.db.close(); }
});

test('a full backup retrieves uncached story memory while device-only recovery reads saved records', async () => {
  const { a, b, left, right, selected, closed, server } = await paired();
  const session = new Session(b, await b.globals(), await b.read<Activity>('3'), async () => '{}', false, right);
  try {
    const memory = derivedKey(closed.id);
    const automatic = { batches: [{ sources: [closed.turns[0].version], notes: ['The unopened story remembers the orchard.'] }] };
    await a.update(memory, [{ apply: () => automatic }]);
    expect(await left.flush()).toEqual([]);
    expect(await b.local.get(memory)).toBeUndefined();
    server.events.length = 0;
    expect((await session.exportStories(undefined, true)).map(story => story.source.title)).toEqual([selected.title]);
    expect(server.events).toEqual([]);

    const library = await session.exportStories();
    expect(library.find(story => story.source.id === closed.id)).toMatchObject({ source: { turns: closed.turns }, derived: automatic });
    expect(server.events.map(event => [event.method, event.slot])).toContainEqual(['media', memory]);
    server.events.length = 0;
    expect(await session.exportStories(undefined, true)).toEqual(library);
    expect(server.events).toEqual([]);
  } finally { await session.lock(); left.close(); right.close(); a.local.db.close(); b.local.db.close(); }
});

test('the older shared outbox upgrades atomically without changing attempted receipts or queue order', async () => {
  const { a, b, left, right, selected, stream, server } = await paired();
  await a.update(stream, [{ apply: value => ({ ...value as Source, foundation: 'Protected by an uncertain receipt' }) }]);
  server.lose = 'after';
  expect(await left.flush()).toEqual([stream]);
  await a.update('1', [{ apply: value => {
    const globals = value as Globals;
    return { ...globals, settings: { ...globals.settings, theme: 'dark' } };
  } }]);
  await a.update(stream, [{ apply: value => ({ ...value as Source, foundation: 'Newer offline edit' }) }]);
  const current = (await a.local.syncState())!;
  const pending = await Promise.all(current.pending.map(item => a.local.publication(item.operation)));
  const legacy = { ...current, pending: pending.map(entry => {
    const { createdAt: _timestamp, ...old } = entry!;
    return old;
  }) };
  const name = id();
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => { open.result.createObjectStore('records'); };
  const oldDb = await new Promise<IDBDatabase>((resolve, reject) => {
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const snapshot = (await a.snapshot(stream))!;
  const keys = ['!header', '1', stream, ...snapshot.packs.map(pack => packAddress(stream, pack))];
  const records = await a.local.many(keys);
  const transaction = oldDb.transaction('records', 'readwrite');
  const store = transaction.objectStore('records');
  keys.forEach((key, index) => store.put(records[index], key));
  store.put(legacy, '!drive');
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
  oldDb.close();
  const upgraded = await LocalDatabase.open(name);
  try {
    const index = (await upgraded.syncState())!.pending;
    expect(index.map(item => [item.stream, item.operation, item.attempted])).toEqual(current.pending.map(item => [item.stream, item.operation, item.attempted]));
    expect(index.every(item => item.createdAt === undefined)).toBe(true);
    expect(await Promise.all(index.map(item => upgraded.publication(item.operation)))).toEqual(legacy.pending as Publication[]);
    const reopened = await Repository.unlock(upgraded, password);
    const sync = await DriveSync.open(reopened, new DriveFiles(() => 'fixture-upgrade', server.fetch), false);
    expect(await sync.flush()).toEqual([]);
    expect(server.events.filter(event => event.method === 'POST' && event.file === pending[0]?.receipt?.file)).toHaveLength(1);
    expect((await upgraded.syncState())?.pending).toEqual([]);
    expect((await reopened.source(selected.id)).foundation).toBe('Newer offline edit');
    sync.close();
    reopened.clear();
  } finally { upgraded.db.close(); left.close(); right.close(); a.local.db.close(); b.local.db.close(); }
});

test('production routes selectively restore and retain competing stories through a lost upload receipt and restart', async () => {
  const { a, b, left, right, stream, selected, server } = await paired();
  const append = (repo: Repository, text: string) => repo.update(stream, [{ apply: value => {
    const source = value as typeof selected;
    return { ...source, turns: [...source.turns, passage(text)] };
  } }]);
  await a.update(draftKey(selected.id), [{ apply: value => ({ ...value as object, story: 'Local-only draft' }) }]);
  expect((await a.local.syncState())?.pending).toHaveLength(0);
  await append(a, 'A turns north');
  await append(a, 'A stops beside the steps');
  expect((await a.local.syncState())?.pending).toHaveLength(1);
  await append(b, 'B turns east');
  await b.update(derivedKey(selected.id), [{ apply: () => ({ batches: [{ sources: [selected.turns[0].version], notes: ['A copper latch'] }] }) }]);
  server.lose = 'after';
  expect(await left.flush()).toEqual([stream]);
  const pendingId = (await a.local.syncState())!.pending[0].operation;
  const receipt = (await a.local.publication(pendingId))?.receipt;
  expect(receipt?.file && server.files.has(receipt.file)).toBe(true);
  const diagnostics = a.syncDiagnostics;
  expect(diagnostics.stream(stream)).toMatchObject({ status: 'Uncertain', uncertain: 1, latestPending: { uncertain: true } });
  const uncertain = diagnostics.events().findLast(event => event.family === '2.1' && event.outcome === 'uncertain')!;
  expect(diagnostics.chain(uncertain).filter(event => event.operation === uncertain.operation).map(event => [event.phase, event.outcome]))
    .toEqual(expect.arrayContaining([['queue', 'coalesced'], ['receipt', 'queued'], ['publish', 'started'], ['publish', 'uncertain'], ['verify', 'started']]));
  expect(diagnostics.overview().transfer.partial).toBe(true);
  const reopened = await Repository.unlock(a.local, password);
  reopened.observeSync();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(reopened.syncDiagnostics.events()).toEqual([]);
  const restart = await DriveSync.open(reopened, new DriveFiles(() => 'fixture-a', server.fetch), false);
  await vi.waitFor(() => expect(reopened.syncDiagnostics.stream(stream)).toMatchObject({ status: 'Uncertain', uncertain: 1 }));
  expect(await restart.flush()).toEqual([]);
  expect(server.events.filter(item => item.method === 'POST' && item.file === receipt?.file)).toHaveLength(1);
  expect(reopened.syncDiagnostics.events()).toEqual(expect.arrayContaining([
    expect.objectContaining({ phase: 'verify', outcome: 'verified', reason: 'exact-receipt' }),
    expect.objectContaining({ phase: 'receipt', outcome: 'applied', family: '2.1' }),
  ]));
  expect(reopened.syncDiagnostics.overview().transfer).toMatchObject({ uploadedObjects: 0, uploadAttempts: 0, downloadedObjects: 1 });
  expect(reopened.syncDiagnostics.stream(stream)).toMatchObject({ uncertain: 0, remote: { revision: expect.any(Number) } });
  expect(await right.flush()).toEqual([]);
  const aState = await restart.refresh(stream);
  const bState = await right.refresh(stream);
  expect(aState.conflict?.stream).toBe(stream);
  expect(bState.conflict?.stream).toBe(stream);
  expect((await restart.alternate(stream, aState.conflict!.file)).turns.map(turn => turn.prose)).toEqual(['Retained opening', 'B turns east']);
  expect((await right.alternate(stream, bState.conflict!.file)).turns.map(turn => turn.prose)).toEqual(['Retained opening', 'A turns north', 'A stops beside the steps']);
  expect((await b.drafts(selected.id)).story).toBe('');
  const bodies = [...server.files.values()].map(file => file.body).join('\n');
  for (const text of ['fixture-synthetic-only-api-key', 'Retained opening', 'B turns east', 'Local-only draft', 'A copper latch']) expect(bodies).not.toContain(text);
  console.info('Drive selective collision', {
    media: server.events.filter(event => event.method === 'media').length,
    mediaBytes: server.events.filter(event => event.method === 'media').reduce((sum, event) => sum + (event.bytes ?? 0), 0),
    uploads: server.events.filter(event => event.method === 'POST').length,
    uploadBytes: server.events.filter(event => event.method === 'POST').reduce((sum, event) => sum + (event.bytes ?? 0), 0),
  });
  a.local.db.close(); b.local.db.close();
});

test('sync retention leaves ordinary diagnostics intact and rejects results arriving after lock', async () => {
  const server = new DriveFixture();
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, password);
  let enter!: () => void;
  let release!: () => void;
  let block = false;
  let failOnce = false;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  const files = new DriveFiles(() => 'fixture-token-canary', async (input, init) => {
    if (failOnce) { failOnce = false; throw new TypeError('private-error-canary https://www.googleapis.com/private'); }
    if (block) { enter(); await released; }
    return server.fetch(input, init);
  });
  const drive = await DriveSync.open(repo, files, true);
  await drive.flush();
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>('3'), undefined, false, drive);
  session.diagnostics.start({ id: 'ordinary', chain: 'narrative', task: 'narrative', started: 1, outcome: 'saved',
    omitted: [], request: {}, response: 'A separate narrative canary' }, []);
  const ordinary = session.diagnostics.copy('narrative', true);
  const diagnostics = session.syncDiagnostics;
  const active = diagnostics.begin('manual', '1');
  diagnostics.activeRun(active, true);
  const start = diagnostics.record(active, { phase: 'run', outcome: 'started' });
  const uncertain = diagnostics.record(diagnostics.begin('save', '1'), { phase: 'publish', outcome: 'uncertain' });
  for (let i = 0; i < 400; i++) diagnostics.record(diagnostics.begin('open', '3'), { phase: 'discovery', outcome: 'observed' });
  expect(diagnostics.events()).toHaveLength(256);
  expect(diagnostics.events().some(event => event.sequence === start)).toBe(true);
  expect(diagnostics.events().some(event => event.sequence === uncertain)).toBe(true);
  expect(diagnostics.overview()).toMatchObject({ evicted: expect.any(Number), results: { observed: expect.any(Number) } });
  expect(session.diagnostics.copy('narrative', true)).toBe(ordinary);
  failOnce = true;
  await session.syncNow();
  expect(diagnostics.events()).toEqual(expect.arrayContaining([expect.objectContaining({ outcome: 'failed', reason: 'transport' })]));
  const safe = JSON.stringify({ events: diagnostics.events(), overview: diagnostics.overview(), streams: [diagnostics.stream('1')] });
  expect(safe).not.toContain('A separate narrative canary');
  expect(safe).not.toContain('token-canary');
  expect(safe).not.toContain('private-error-canary');
  expect(safe).not.toContain('https://www.googleapis.com/private');
  const raw = (await local.syncState())!.header;
  expect(safe).not.toContain(raw);
  block = true;
  const sync = session.syncNow();
  await entered;
  await session.lock();
  release();
  await sync;
  expect(diagnostics.events()).toEqual([]);
  expect(diagnostics.overview()).toMatchObject({ captured: 0, evicted: 0, transfer: { requests: 0, downloadedBytes: 0 } });
  expect(session.diagnostics.list()).toEqual([]);
  local.db.close();
});

test('whole catalogs merge independent values, keep colliding settings and fence deletion with a stale source', async () => {
  const { a, b, left, right, server, selected, stream } = await paired();
  const change = (repo: Repository, edit: (value: Globals) => Globals) => repo.update('1', [{ apply: value => edit(value as Globals) }]);
  await change(a, value => ({ ...value, settings: { ...value.settings, theme: 'dark', idleMinutes: 9, systemPromptVersion: '2.2',
    participation: { conversation: 'quiet', ideas: 'selective' } },
    entries: value.entries.map(entry => entry.id === selected.id ? { ...entry, deleted: true } : entry) }));
  await change(b, value => ({ ...value, settings: { ...value.settings, theme: 'light', model: { provider: 'venice', id: 'test-model' } } }));
  await b.update(stream, [{ apply: value => ({ ...value as typeof selected, turns: [...selected.turns, passage('Offline alternate')] }) }]);
  await Promise.all([left.flush(), right.flush()]);
  const conflict = await left.refresh('1');
  expect(conflict.conflict?.settings).toEqual(['AI model, parameters and writing prompt', 'theme']);
  expect(await left.refresh('1', undefined, 'local')).toEqual({ changed: true });
  await left.flush();
  expect(await right.refresh('1')).toEqual({ changed: true });
  const merged = await b.globals();
  expect(merged.settings).toMatchObject({ theme: 'dark', idleMinutes: 9, model: { id: 'google-gemma-4-31b-it' }, systemPromptVersion: '2.2',
    participation: { conversation: 'quiet', ideas: 'selective' } });
  expect(merged.entries.find(entry => entry.id === selected.id)?.deleted).toBe(true);
  expect((await left.alternate(stream)).turns.at(-1)?.prose).toBe('Offline alternate');
  expect(server.events.some(event => event.method === 'DELETE' && event.slot === '1')).toBe(false);
  a.local.db.close(); b.local.db.close();
});

test.each(['local', 'remote'] as const)('choosing %s settings on two devices keeps the complete writing prompt together', async prefer => {
  const { a, b, left, right } = await paired();
  const local = { model: { provider: 'venice' as const, id: 'mistral-5-flash', narrativeGuidance: 'selective' as const },
    systemPromptVersion: '2.3' as const, followWritingPromptRecommendation: true as const };
  const remote = { model: { provider: 'hypercove' as const, id: 'mistral-5-flash' }, systemPromptVersion: '2.1' as const };
  const update = (repo: Repository, change: Partial<Globals['settings']>) => repo.update('1', [{ apply: value => {
    const globals = value as Globals;
    return { ...globals, settings: { ...globals.settings, ...change } };
  } }]);
  try {
    await update(a, { ...local, idleMinutes: 9 });
    await update(b, { ...remote, theme: 'dark', keys: { openrouter: 'synthetic-openrouter' } });
    await left.flush();
    await right.flush();
    expect((await left.refresh('1')).conflict?.settings).toEqual(['AI model, parameters and writing prompt']);
    expect(await left.refresh('1', undefined, prefer)).toEqual({ changed: true });
    await left.flush();
    await right.refresh('1');
    for (const repo of [a, b]) {
      const saved = (await repo.globals()).settings;
      expect(saved).toMatchObject({ ...(prefer === 'local' ? local : remote), theme: 'dark', idleMinutes: 9,
        keys: { openrouter: 'synthetic-openrouter' } });
      expect(saved.followWritingPromptRecommendation).toBe(prefer === 'local' ? true : undefined);
      expect(saved.model.narrativeGuidance).toBe(prefer === 'local' ? 'selective' : undefined);
    }
  } finally { left.close(); right.close(); a.local.db.close(); b.local.db.close(); }
});

test('an interrupted Drive purge is retryable and a stale upload keeps its writing locally', async () => {
  const { a, b, left, right, server, selected, closed, stream } = await paired();
  const session = new Session(a, await a.globals(), await a.read<Activity>('3'), async () => '{}', false, left);
  const memory = derivedKey(selected.id);
  const entry = (await a.globals()).entries.find(entry => entry.id === selected.id)!;
  const revise = (prose: string) => ({ apply: (source: unknown) => ({ ...source as Source, turns: [...(source as Source).turns, passage(prose)] }) });
  try {
    await expect(session.purgeFromDrive([entry.id])).rejects.toThrow('Remove each item');
    await a.update(stream, [revise('Another Drive version')]);
    await a.update(memory, [{ apply: () => ({ batches: [{ sources: [selected.turns[0].version], notes: ['An earlier note'] }] }) }]);
    await left.flush();
    await b.update(stream, [revise('Keep this offline edit')]);
    server.lose = 'before';
    expect(await right.flush()).toEqual([stream]);
    expect((await b.local.syncState())?.pending.some(item => item.stream === stream && item.attempted)).toBe(true);
    await b.update(memory, [{ apply: () => ({ batches: [{ sources: [selected.turns[0].version], notes: ['Offline note'] }] }) }]);
    const slot = (file: { metadata: { appProperties: Record<string, string> } }) => file.metadata.appProperties.pfSlot;
    const otherStory = [...server.files.values()].find(file => slot(file) === sourceKey(closed.id))!;
    const versions = [...server.files.values()].filter(file => slot(file) === stream);
    expect(versions).toHaveLength(2);
    const otherVault = { ...versions[0], metadata: { ...versions[0].metadata, id: 'fixture-other-vault',
      appProperties: { ...versions[0].metadata.appProperties, pfVault: id() } } };
    server.files.set(otherVault.metadata.id, otherVault);

    server.purgeSlots.add(stream);
    const request = server.request.bind(server);
    let loseDelete = true;
    server.request = async (url, method, body) => {
      const result = await request(url, method, body);
      if (method === 'DELETE' && result.status === 204 && loseDelete) {
        loseDelete = false;
        return { status: 503 };
      }
      return result;
    };
    expect(await session.remove(entry)).toBe(true);
    server.lose = 'before';
    await expect(session.purgeFromDrive([entry.id])).rejects.toThrow('The purge request has not synced');
    expect(server.events.filter(event => event.method === 'DELETE')).toEqual([]);
    await expect(session.purgeFromDrive([entry.id])).rejects.toThrow('HTTP 503');
    expect((await a.globals()).entries.find(item => item.id === selected.id)?.drivePurge).toBe('pending');
    const beforeStaleFlush = server.events.length;
    expect(await right.flush()).toEqual([]);
    expect(server.events.slice(beforeStaleFlush).filter(event => event.method === 'POST')).toEqual([]);
    expect((await b.source(selected.id)).turns.at(-1)?.prose).toBe('Keep this offline edit');
    expect((await b.derived(selected.id)).value.batches[0]?.notes).toEqual(['Offline note']);

    await session.purgeFromDrive([entry.id]);
    await session.syncNow();
    expect((await a.globals()).entries.find(item => item.id === selected.id)).toMatchObject({ deleted: true, drivePurge: 'complete' });
    expect([...server.files.values()].filter(file => (slot(file) === stream || slot(file) === memory) && file !== otherVault)).toEqual([]);
    expect(server.files.get(otherVault.metadata.id)).toEqual(otherVault);
    expect(server.files.get(otherStory.metadata.id)).toEqual(otherStory);
    expect((await a.source(selected.id)).turns.at(-1)?.prose).toBe('Another Drive version');
    await right.refresh('1');
    expect((await b.globals()).entries.find(item => item.id === selected.id)).toMatchObject({ deleted: true, drivePurge: 'complete' });
    expect(await right.refresh(stream)).toEqual({});
  } finally {
    await session.lock(); right.close(); a.local.db.close(); b.local.db.close();
  }
});

test('disposable snapshots consolidate independently and source checkpoint keeps old author publications recoverable', async () => {
  const { a, b, left, right, stream, selected, server } = await paired();
  const memory = derivedKey(selected.id);
  await a.update(memory, [{ apply: () => ({ batches: [{ sources: [selected.turns[0].version], notes: ['One'] }] }) }]);
  await left.flush();
  await a.update(memory, [{ apply: () => ({ batches: [{ sources: [selected.turns[0].version], notes: ['Two'] }] }) }]);
  await left.flush();
  expect([...server.files.values()].filter(file => file.metadata.appProperties.pfSlot === memory)).toHaveLength(1);
  await right.refresh(memory);
  expect((await b.derived(selected.id)).value.batches[0].notes).toEqual(['Two']);
  for (let i = 0; i < 63; i++) await a.update(stream, [{ apply: value => ({
    ...value as typeof selected, turns: [...(value as typeof selected).turns, passage(`Settled passage ${i}`)]
  }) }]);
  server.lose = 'after';
  expect(await left.flush()).toEqual([stream]);
  const oldPacks = (await a.snapshot(stream))!.packs.map(pack => packAddress(stream, pack));
  expect(await a.optimizeSource(selected.id, () => true)).toBe(true);
  await a.pruneSourcePacks(stream);
  expect((await a.local.many(oldPacks)).filter(Boolean)).toHaveLength(64);
  await left.flush();
  expect((await a.local.many(oldPacks)).filter(Boolean)).toHaveLength(0);
  expect((await a.snapshot(stream))?.packs).toHaveLength(1);
  server.events.length = 0;
  await right.refresh(stream);
  expect((await b.source(selected.id)).turns).toHaveLength(64);
  expect(server.events.filter(event => event.method === 'media' && event.slot === stream)).toHaveLength(2);
  a.local.db.close(); b.local.db.close();
});

test('tampered encrypted Drive bodies and posted-then-removed parents never become local authority', async () => {
  const { a, b, left, right, stream, selected, server } = await paired();
  await a.update(stream, [{ apply: value => ({ ...value as typeof selected, foundation: 'New author source' }) }]);
  await left.flush();
  const remote = (await a.local.syncState())!.bases[stream]!.file;
  const stored = server.files.get(remote)!;
  const original = stored.body;
  const object = JSON.parse(original);
  object.data = (object.data[0] === 'A' ? 'B' : 'A') + object.data.slice(1);
  stored.body = JSON.stringify(object);
  await expect(right.refresh(stream)).rejects.toThrow();
  expect((await b.source(selected.id)).foundation).toBe('');
  stored.body = original;
  expect(await right.refresh(stream)).toEqual({ changed: true });
  server.files.delete(remote);
  await b.update(stream, [{ apply: value => ({ ...value as typeof selected, foundation: 'Protected offline edit' }) }]);
  expect(await right.flush()).toEqual([stream]);
  expect((await b.source(selected.id)).foundation).toBe('Protected offline edit');
  expect((await b.local.syncState())?.pending).toHaveLength(1);
  a.local.db.close(); b.local.db.close();
});

test('remote coalescing preserves interleaving and a failed story upload leaves the derived stream independent', async () => {
  const { a, b, left, stream, selected, server } = await paired();
  const memory = derivedKey(selected.id);
  const edit = (foundation: string) => a.update(stream, [{ apply: value => ({ ...value as typeof selected, foundation }) }]);
  await edit('First wording.');
  await edit('Second wording.');
  await a.update(memory, [{ apply: () => ({ batches: [{ sources: [selected.turns[0].version], notes: ['Derived note'] }] }) }]);
  await edit('Third wording.');
  expect((await a.local.syncState())?.pending.map(item => item.stream)).toEqual([stream, memory, stream]);
  server.lose = 'before';
  expect(await left.flush()).toEqual([stream]);
  const pending = (await a.local.syncState())!.pending;
  expect(pending.map(item => item.stream)).toEqual([stream, stream]);
  const receipt = (await a.local.publication(pending[0].operation))?.receipt;
  expect((await a.source(selected.id)).foundation).toBe('Third wording.');
  expect(await left.flush()).toEqual([]);
  expect(server.events.filter(event => event.method === 'POST' && event.file === receipt?.file)).toHaveLength(2);
  a.local.db.close(); b.local.db.close();
});

test('an interrupted first generator upload holds its library entry until the source is readable', async () => {
  const { a, b, left, right, server } = await paired();
  const globals = await a.globals();
  const project = newSource('Island generator', 'project', globals.settings);
  project.opening = 'The ferry reached the island.';
  await a.createSource(project, { ...globals, entries: [...globals.entries, { id: project.id, title: project.title, kind: 'project', updated: 2 }] });
  const stream = sourceKey(project.id);
  server.events.length = 0;
  server.lose = 'before';
  expect(await left.flush()).toEqual([stream, '1']);
  await right.refresh('1');
  expect((await b.globals()).entries.some(entry => entry.id === project.id)).toBe(false);
  expect(server.events.filter(event => event.method === 'POST').map(event => event.slot)).toEqual([stream]);
  expect(await left.flush()).toEqual([]);
  await right.refresh('1');
  expect((await b.globals()).entries).toContainEqual(expect.objectContaining({ id: project.id, kind: 'project' }));
  expect(await b.local.get(stream)).toBeUndefined();
  await right.refresh(stream);
  expect((await b.source(project.id)).opening).toBe(project.opening);
  a.local.db.close(); b.local.db.close();
});

test('large encrypted publications use a resumable create with the same preassigned ID', async () => {
  const vault = id();
  let locationRequested = false;
  const files = new DriveFiles(() => 'fixture-large', async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://www.googleapis.com');
    expect(url.searchParams.get('uploadType')).toBe('resumable');
    if (init?.method === 'POST') {
      expect(JSON.parse(String(init.body))).toMatchObject({ id: 'fixture-large-file', parents: ['appDataFolder'] });
      locationRequested = true;
      return new Response(undefined, { headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=fixture' } });
    }
    expect(init?.method).toBe('PUT');
    expect(url.searchParams.get('upload_id')).toBe('fixture');
    expect((init?.body as Blob).size).toBeGreaterThan(5_000_000);
    return new Response('{"id":"fixture-large-file"}');
  });
  await files.create(vault, '1', 'fixture-large-file', [], { data: 'A'.repeat(5_000_000) }, false);
  expect(locationRequested).toBe(true);
  expect(files.statistics.uploads).toBe(1);
});

test('keeping both versions publishes the independent copy before resolving the shared story', async () => {
  const { a, b, left, right, selected, stream, server } = await paired();
  const edit = (repo: Repository, text: string) => repo.update(stream, [{ apply: value => ({
    ...value as typeof selected, turns: [...selected.turns, passage(text)]
  }) }]);
  await Promise.all([edit(a, 'The east branch'), edit(b, 'The north branch')]);
  await Promise.all([left.flush(), right.flush()]);
  const other = (await left.refresh(stream)).conflict!;
  const alternate = await left.alternate(stream, other.file);
  const globals = await a.globals();
  const copy = { ...remapSourceIds(alternate), id: id(), title: 'North branch' };
  await a.createSource(copy, { ...globals, entries: [...globals.entries, { id: copy.id, title: copy.title, kind: copy.kind, updated: 2 }] },
    undefined, { stream, file: other.file });
  server.lose = 'before';
  expect(await left.flush()).toContain(sourceKey(copy.id));
  // The losing branch is still a visible candidate while the copy is unavailable.
  expect((await right.refresh(stream)).conflict).toBeDefined();
  await left.flush();
  expect(await right.refresh('1')).toEqual({ changed: true });
  expect(await right.refresh(stream)).toEqual({ changed: true });
  expect((await b.source(selected.id)).turns.at(-1)?.prose).toBe('The east branch');
  expect((await b.globals()).entries.some(entry => entry.id === copy.id)).toBe(true);
  await right.refresh(sourceKey(copy.id));
  expect((await b.source(copy.id)).turns.at(-1)?.prose).toBe('The north branch');
  a.local.db.close(); b.local.db.close();
});

test('background and accepted brief travel in encrypted author packs and survive resetting derived Memory', async () => {
  const { a, b, left, right, selected, stream, server } = await paired();
  const { acceptedBriefSourceStatus, backgroundBasis, newBackgroundPart, readingMaterial, resolveBackgroundReference } = await import('../src/background');
  const session = new Session(a, await a.globals(), await a.read<Activity>('3'), async () => {
    throw new Error('This test should never use a provider.');
  });
  try {
    await session.open({ id: selected.id, title: selected.title, kind: selected.kind, updated: 1 });
    const two = newBackgroundPart('fixture-secret-part-2', 'Original two\r\n\r\nAn unshared letter.\n', 'file', 'chapter/part-2.txt');
    const eleven = newBackgroundPart('fixture-secret-part-11', 'Original eleven.', 'file', 'chapter/part-11.txt');
    expect(await session.addBackground(selected.id, [two, eleven])).toBe(true);
    const original = session.snapshot.source!;
    const anchor = readingMaterial(original).references.get('Source1:P2')!;
    await session.changeSource(source => ({ ...source, backgroundBrief: {
      revision: 'reviewed-brief', version: 1, basis: backgroundBasis(source), coverage: { complete: true, ranges: [
        { source: { id: two.id, revision: two.revision }, first: 1, last: 2 },
        { source: { id: eleven.id, revision: eleven.revision }, first: 1, last: 1 },
      ] },
      sections: [{ id: 'voices', title: 'Voices', description: '', text: 'Fixture interpretation of private speech.', references: [anchor] }],
      corrections: [{ target: 'voices', title: 'Voices', text: 'Fixture author correction.' }],
    } }));
    expect(await left.flush()).toEqual([]);
    await right.refresh(stream);
    const restored = await b.source(selected.id);
    expect(restored.background).toEqual([two, eleven]);
    expect(restored.backgroundBrief).toEqual(session.snapshot.source!.backgroundBrief);
    expect(resolveBackgroundReference(restored, anchor)?.text).toBe('An unshared letter.\n');
    await b.update(derivedKey(selected.id), [{ apply: () => ({ batches: [] }) }]);
    expect((await b.source(selected.id)).backgroundBrief!.corrections[0].text).toBe('Fixture author correction.');
    const media = [...server.files.values()].map(file => file.body).join('\n');
    expect(media).not.toMatch(/fixture-secret-part|An unshared letter|Fixture author correction/);
    await b.update(stream, [{ apply: source => ({ ...source as Source, background: [eleven, two], foundation: 'This story starts at the harbor.' }) }]);
    expect(await right.flush()).toEqual([]);
    await left.refresh(stream);
    const reordered = await a.source(selected.id);
    expect(reordered.background?.map(part => part.id)).toEqual([eleven.id, two.id]);
    expect(acceptedBriefSourceStatus(reordered)).toBe('current');
    expect(reordered.backgroundBrief).toEqual(restored.backgroundBrief);
    expect(reordered.foundation).toBe('This story starts at the harbor.');
    expect(resolveBackgroundReference(reordered, anchor)?.text).toBe('An unshared letter.\n');
  } finally {
    await session.lock();
    left.close();
    right.close();
    a.local.db.close();
    b.local.db.close();
  }
});

test('encrypted globals keep a Custom binding and its active selection together across competing device edits', async () => {
  const { a, b, left, right } = await paired();
  const grants = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => grants.get(key) ?? null,
    setItem: (key: string, value: string) => grants.set(key, value),
    removeItem: (key: string) => grants.delete(key),
  });
  const change = (repo: Repository, edit: (settings: Globals['settings']) => Globals['settings']) =>
    repo.update('1', [{ apply: value => ({ ...value as Globals, settings: edit((value as Globals).settings) }) }]);
  const custom = { baseUrl: 'https://fixture.invalid/First', binding: id(), key: 'first-synthetic-custom' };
  const second = { baseUrl: 'https://fixture.invalid/Second', binding: id(), key: 'second-synthetic-custom' };
  const model = { provider: 'custom' as const, id: 'first-model', parameters: { temperature: 0.8 } };
  let current: Session | undefined;
  let remote: Session | undefined;
  try {
    await change(a, settings => ({ ...settings, custom, model, keys: { ...settings.keys, nanogpt: 'synthetic-nano-key' } }));
    expect(await left.flush()).toEqual([]);
    expect(await right.refresh('1')).toMatchObject({ changed: true });
    expect((await b.globals()).settings).toMatchObject({ custom, model, keys: { nanogpt: 'synthetic-nano-key' } });
    const endpoint = custom.baseUrl + '/chat/completions';
    current = new Session(a, await a.globals(), await a.read<Activity>('3'), undefined, false, left);
    remote = new Session(b, await b.globals(), await b.read<Activity>('3'), undefined, false, right);
    expect(current.authorizeSavedCustom(endpoint)).toBe('');
    expect(current.hasProvider()).toBe(true);
    expect(remote.hasProvider()).toBe(false);
    expect(await current.settings({
      ...current.snapshot.globals.settings, custom: { ...custom, key: 'rotated-synthetic-custom' },
      model: { ...model, id: 'edited-first-model', narrativeGuidance: 'selective' }, systemPromptVersion: '2.3',
    })).toBe(true);
    await change(b, settings => ({ ...settings, custom: second, model: { ...model, id: 'second-model' },
      systemPromptVersion: '2.1', followWritingPromptRecommendation: true, idleMinutes: 5 }));
    expect(await left.flush()).toEqual([]);
    expect(await right.flush()).toEqual([]);
    await current.syncNow();
    expect(current.snapshot.driveConflicts['1']?.settings).toEqual(['Custom AI connection, model and writing prompt']);
    await current.chooseDriveSettings('remote');
    expect(current.snapshot.globals.settings).toMatchObject({ custom: second, model: { ...model, id: 'second-model' },
      systemPromptVersion: '2.1', followWritingPromptRecommendation: true, idleMinutes: 5 });
    expect(current.snapshot.globals.settings.model.narrativeGuidance).toBeUndefined();
    expect(current.customAuthorized(endpoint)).toBe(false);
    expect(current.hasProvider()).toBe(false);
    expect(grants.size).toBe(0);
    const encrypted = JSON.stringify(await a.local.get('1'));
    expect(encrypted).not.toMatch(/second-synthetic-custom|second-model|fixture.invalid/);
  } finally {
    await current?.lock();
    await remote?.lock();
    left.close();
    right.close();
    a.local.db.close();
    b.local.db.close();
    vi.unstubAllGlobals();
  }
});

test.each([
  { field: 'writingInstructions', first: 'Keep the humor dry.\n\nLet a quiet beat stand.', second: 'Let Mara’s humor be warmer.' },
  { field: 'narrativeStyle', first: { profiles: ['drama'] }, second: { profiles: ['dialogue'] } },
] as const)('Drive merges $field with a separate story edit and retains competing edits to the same field', async ({ field, first, second }) => {
  const { a, b, left, right, selected, stream } = await paired();
  const change = (repo: Repository, edit: (source: Source) => Source) => repo.update(stream, [{ apply: value => edit(value as Source) }]);
  try {
    await change(a, source => ({ ...source, [field]: first }));
    await change(b, source => ({ ...source, foundation: 'Mara runs a hotel desk.' }));
    await Promise.all([left.flush(), right.flush()]);
    expect(await left.refresh(stream)).toEqual({ changed: true });
    await left.flush();
    expect(await right.refresh(stream)).toEqual({ changed: true });
    for (const repo of [a, b]) expect(await repo.source(selected.id)).toMatchObject({
      foundation: 'Mara runs a hotel desk.', [field]: first,
    });
    await change(a, source => ({ ...source, [field]: undefined }));
    await change(b, source => ({ ...source, [field]: second }));
    await Promise.all([left.flush(), right.flush()]);
    const { conflict } = await left.refresh(stream);
    expect(conflict).toBeDefined();
    expect((await a.source(selected.id))[field]).toBeUndefined();
    expect((await left.alternate(stream, conflict!.file))[field]).toEqual(second);
  } finally {
    left.close();
    right.close();
    a.local.db.close();
    b.local.db.close();
  }
});

test('Filing and scene authority travel independently across two encrypted profiles', async () => {
  const { a, b, left, right, selected, stream, server } = await paired();
  const session = new Session(a, await a.globals(), await a.read<Activity>('3'), async () => { throw new Error('Keep this offline'); });
  try {
    const catalog = await a.globals();
    const entry = catalog.entries.find(item => item.id === selected.id)!;
    const folder = 'Drafts';
    await session.fileLibrary({ action: 'item', item: entry.id, move: folder, create: true, archived: true }, () => {});
    await session.fileLibrary({ action: 'item', item: entry.id, archived: false }, () => {});
    server.events.length = 0;
    expect(await left.flush()).toEqual([]);
    await right.refresh('1');
    expect((await b.globals()).entries.find(item => item.id === entry.id)).toMatchObject({ folder, archived: false });
    expect(server.events.filter(event => event.slot === stream)).toEqual([]);
    const head = (await a.snapshot('1'))!.head;
    expect('format' in head && head.format).toBe(2);
    if ('data' in head) {
      const { format: _oldReaderIgnores, ...old } = head;
      await expect(a.openCatalog(old)).rejects.toBeInstanceOf(DOMException);
    }
    await session.open(entry);
    const turn = session.snapshot.source!.turns[0];
    await session.editTurn(turn.version, '', 'An earlier pause.\n\nA later ferry.');
    const retained = session.snapshot.source!.turns[0];
    await session.saveScene({ turnId: retained.id, version: retained.version, field: 'prose', at: retained.prose.indexOf('A later') }, 'Ferry');
    await left.flush();
    await right.refresh(stream);
    const copied = await b.source(entry.id);
    expect(copied.sceneMarks?.[0]).toMatchObject({ title: 'Ferry', position: { version: retained.version, at: retained.prose.indexOf('A later') } });
    const { fileLibrary } = await import('../src/library');
    await b.update('1', [{ apply: value => fileLibrary(value as Globals, { action: 'remove', folder }) }]);
    await right.flush();
    await left.refresh('1');
    expect((await a.globals()).entries.find(item => item.id === entry.id)).toMatchObject({ archived: false });
    expect((await a.globals()).entries.find(item => item.id === entry.id)?.folder).toBeUndefined();
  } finally {
    await session.lock(); left.close(); right.close(); a.local.db.close(); b.local.db.close();
  }
});

for (const mode of ['retained', 'recovered', 'revised'] as const) test(`discussion deletion wins over a stale synced replacement with a ${mode} passage`, async () => {
  const { a, b, left, right, selected, stream } = await paired();
  const author = new Session(a, await a.globals(), await a.read<Activity>('3'), async ({ task }) =>
    task === 'narrative' ? 'A longer pause on the stairs.' : '{"reply":"A reaction to the revised passage.","importance":"critical"}');
  const keep = { id: id(), kind: 'partner' as const, at: 1, text: 'This reply stays.' };
  const removed = { id: id(), kind: 'author' as const, at: 2, text: 'Combined request to retire.' };
  const prefix = selected.turns[0];
  const turn = { ...prefix, id: id(), version: id(), discussion: removed.id, generated: true as const };
  const turns = mode === 'recovered' ? [prefix, turn] : [turn];
  const reaction = { id: id(), kind: 'partner' as const, at: 3, text: 'Retire this reaction.', post: turn.version };
  try {
    await author.open((await a.globals()).entries.find(entry => entry.id === selected.id));
    await author.changeSource(source => ({ ...source, turns, writing: [keep, removed, reaction],
      facts: [{ id: id(), text: 'A durable correction.' }] }));
    expect(await left.flush()).toEqual([]);
    expect((await right.refresh(stream)).changed).toBe(true);
    // The other device replaces the reaction from the common version before
    // it sees the author's deletion, and also changes an independent field.
    await b.update(stream, [{ apply: value => ({ ...value as Source, title: 'Page at low tide',
      writing: [keep, removed, { ...reaction, text: 'An obsolete replacement.' }] }) }]);
    if (mode === 'recovered') await author.rollback(prefix.version);
    const preview = author.discussionRollback(selected.id, 'writing', keep)!;
    expect(await author.rollbackDiscussion(preview)).toBe(true);
    if (mode === 'recovered') await author.restore();
    if (mode === 'revised') {
      await author.sendRevision('retry');
      await vi.waitFor(() => expect(author.snapshot.source!.writing.at(-1)?.text).toBe('A reaction to the revised passage.'));
    }
    const expected = author.snapshot.source!;
    expect(await left.flush()).toEqual([]);
    expect(await right.flush()).toEqual([]);
    expect((await right.refresh(stream)).conflict).toBeUndefined();
    expect(await right.flush()).toEqual([]);
    expect((await left.refresh(stream)).changed).toBe(true);
    for (const repo of [a, b]) {
      const source = await repo.source(selected.id);
      expect(source.writing).toEqual(expected.writing);
      expect(source.turns).toEqual(expected.turns);
      expect(source.writing.flatMap(row => [row.id, row.text])).not.toContain(removed.id);
      expect(source.writing.map(row => row.text)).not.toContain('An obsolete replacement.');
      expect(source.writing).toHaveLength(mode === 'revised' ? 2 : 1);
      if (mode === 'revised') expect(source.turns.at(-1)?.discussion).toBeUndefined();
      expect(source.facts[0].text).toBe('A durable correction.');
      expect(source.title).toBe('Page at low tide');
      expect(source.discussionRetirements?.posts).toEqual([turn.version]);
    }
  } finally {
    await author.lock();
    left.close(); right.close(); b.clear(); a.local.db.close(); b.local.db.close();
  }
});

test('planning review authority survives encrypted incremental publication and removal of its pending group', async () => {
  const { a, b, left, right, selected, stream } = await paired();
  const author: import('../src/domain').Message = { id: id(), kind: 'author', at: 1, text: 'Only the usher knows the bell is cracked.' };
  const partner: import('../src/domain').Message = { id: id(), kind: 'partner', at: 2, text: 'One remembered detail is ready.',
    replyTo: author.id, detailReview: { basis: '', rows: [{ id: id(), text: author.text, from: [discussionSpan(author)] }] } };
  const snapshot: import('../src/domain').Message = { id: id(), kind: 'summary', at: 3, text: 'The usher has private knowledge.',
    coverage: { direct: [discussionSpan(author)], via: [], missing: 1 } };
  const groupRow = partner.detailReview!.rows[0];
  const fact = { id: id(), text: 'Only the projectionist knows the bell is cracked.' };
  const receipt = { id: groupRow.id, proposal: { id: groupRow.id, kind: 'fact' as const, text: groupRow.text },
    selection: 'accepted' as const, object: fact.id, text: fact.text, source: partner.id, reviewFrom: groupRow.from };
  try {
    await a.update(stream, [{ apply: value => ({ ...value as Source, brainstorm: [author, partner, snapshot], writing: [snapshot] }) }]);
    expect(await left.flush()).toEqual([]);
    expect(await right.refresh(stream)).toMatchObject({ changed: true });
    expect(await b.local.get(stream)).toMatchObject({ format: 3 });
    expect(await b.source(selected.id)).toMatchObject({ brainstorm: [author, partner, snapshot], writing: [snapshot], facts: [] });

    await a.update(stream, [{ apply: value => ({
      ...value as Source, brainstorm: (value as Source).brainstorm.filter(row => row.id !== partner.id),
      facts: [fact], receipts: [receipt],
    }) }]);
    expect(await left.flush()).toEqual([]);
    expect(await right.refresh(stream)).toMatchObject({ changed: true });
    expect(await b.source(selected.id)).toMatchObject({ brainstorm: [author, snapshot], writing: [snapshot], facts: [fact], receipts: [receipt] });
  } finally { left.close(); right.close(); a.clear(); b.clear(); a.local.db.close(); b.local.db.close(); }
});

test('a reviewed story passage and its receipt sync with the source and its Undo retires only that passage', async () => {
  const { a, b, left, right, selected, stream } = await paired();
  const writer = new Session(a, await a.globals(), await a.read<Activity>('3'), async ({ task }) => {
    expect(task).toBe('brainstorm');
    return '{"reply":"The fan covers quiet speech. It has always run all night."}';
  });
  const wording = 'At full speed, the fan covers quiet speech.';
  try {
    await writer.open((await a.globals()).entries.find(entry => entry.id === selected.id));
    expect(await writer.discuss('brainstorm', undefined, undefined, 'What does the room sound like?')).toBe(true);
    const reply = writer.snapshot.source!.brainstorm.at(-1)!;
    expect(await writer.saveSketch(selected.id, reply, 'Fan at full speed', wording)).toBe(true);
    expect(await left.flush()).toEqual([]);
    expect((await right.refresh(stream)).changed).toBe(true);
    const restored = await b.source(selected.id);
    const [part] = restored.background!;
    expect(part).toMatchObject({ title: 'Fan at full speed', text: wording, origin: 'supplement' });
    expect(restored.receipts.at(-1)).toMatchObject({ source: reply.id, object: part.id, text: wording,
      reviewFrom: [{ message: reply.id }], backgroundUndo: { revision: part.revision } });
    expect(restored.facts).toEqual([]);
    expect(await writer.undo(writer.snapshot.source!.receipts.at(-1)!)).toBe(true);
    expect(await left.flush()).toEqual([]);
    expect((await right.refresh(stream)).changed).toBe(true);
    const after = await b.source(selected.id);
    expect(after.background ?? []).toEqual([]);
    expect(after.receipts).toEqual([]);
    expect(after.brainstorm).toEqual(restored.brainstorm);
  } finally {
    await writer.lock();
    left.close();
    right.close();
    b.clear();
    a.local.db.close();
    b.local.db.close();
  }
});
