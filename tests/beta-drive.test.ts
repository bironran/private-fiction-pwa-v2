import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import { DriveFixture } from './driveFixture';

test('beta connects, retries, restores and cleans up within its own Drive namespace', async () => {
  const server = new DriveFixture(['private-fiction-v2/1', 'private-fiction-v2-beta/1']);
  const stableVault = {
    version: 1 as const, vault: crypto.randomUUID(), salt: new Uint8Array(16),
    iv: new Uint8Array(12), wrapped: new ArrayBuffer(48),
  };
  const stable = await import('../src/driveFiles');
  const stableFiles = new stable.DriveFiles(() => 'fixture-stable', server.fetch);
  const stableId = await stableFiles.fileId();
  await stableFiles.publishHeader(stableVault, stableId, false);
  const [stableLocator] = await stableFiles.list('header');
  const original = structuredClone([...server.files]);
  vi.resetModules();
  vi.stubGlobal('__BETA_BUILD__', true);
  try {
    const { DriveFiles } = await import('../src/driveFiles');
    const { DriveSync } = await import('../src/driveSync');
    const { LocalDatabase, Repository, activityKey, globalsKey } = await import('../src/repository');
    const password = 'synthetic beta storage';
    const db = await LocalDatabase.open();
    expect(db.db.name).toBe('private-fiction-v2-beta-local');
    const repo = await Repository.create(db, password);
    const files = new DriveFiles(() => 'fixture-beta', server.fetch);
    expect(await files.list('header')).toEqual([]);
    const destination = await LocalDatabase.open('beta-fixture-restore');
    const reads = server.events.length;
    await expect(DriveSync.restore(destination, password, files, stableLocator)).rejects.toThrow('Invalid Drive vault locator');
    expect(server.events).toHaveLength(reads);
    const sync = await DriveSync.open(repo, files, true);
    server.lose = 'after';
    expect(await sync.flush()).not.toEqual([]);
    expect(await sync.flush()).toEqual([]);
    const [locator] = await files.list('header');
    expect(locator).toMatchObject({ vault: repo.vaultId, namespace: 'private-fiction-v2-beta/1' });
    const restored = await DriveSync.restore(destination, password, files, locator);
    expect(restored.repo.vaultId).toBe(repo.vaultId);
    const local = await repo.globals(), remote = await restored.repo.globals();
    await repo.update(globalsKey, [{ apply: () => ({ ...local, settings: { ...local.settings, theme: 'dark' } }) }]);
    await restored.repo.update(globalsKey, [{ apply: () => ({ ...remote, settings: { ...remote.settings, theme: 'light' } }) }]);
    expect(await sync.flush()).toEqual([]);
    expect(await restored.sync.flush()).toEqual([]);
    const conflict = (await sync.refresh(globalsKey)).conflict;
    expect(conflict?.settings).toContain('theme');
    expect(server.files.get(conflict!.file)?.metadata.appProperties.pfNamespace).toBe('private-fiction-v2-beta/1');
    const before = await db.syncState();
    await repo.update(activityKey, [{ apply: () => ({ opened: { [crypto.randomUUID()]: { time: 100, stamp: crypto.randomUUID() } } }) }]);
    expect(await sync.flush()).toEqual([]);
    expect(server.events).toContainEqual(expect.objectContaining({ method: 'DELETE', file: before?.bases[activityKey]?.file }));
    expect([...server.files].filter(([, file]) => file.metadata.appProperties.pfNamespace === 'private-fiction-v2/1')).toEqual(original);
    expect([...server.files.values()].filter(file => file.metadata.appProperties.pfNamespace === 'private-fiction-v2-beta/1')
      .map(file => file.metadata.appProperties.pfVault)).toEqual(expect.arrayContaining([repo.vaultId]));
    repo.clear();
    restored.repo.clear();
    db.db.close();
    destination.db.close();
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
