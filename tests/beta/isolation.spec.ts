import 'fake-indexeddb/auto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { id, newSource, type Derived, type Settings } from '../../src/domain';
import { DriveFiles } from '../../src/driveFiles';
import { DriveSync } from '../../src/driveSync';
import { draftKey, LocalDatabase, Repository } from '../../src/repository';
import { decodeTransfer } from '../../src/transfer';
import { readFile } from 'node:fs/promises';
import { DriveFixture } from '../driveFixture';
import { cardChunk, elara, png } from '../fixtures/characterCards';

const main = 'private-fiction-v2-local';
const beta = 'private-fiction-v2-beta-local';
const stableNamespace = 'private-fiction-v2/1';
const betaNamespace = 'private-fiction-v2-beta/1';
const mainPassword = 'synthetic main password';
const betaPassword = 'synthetic beta password';
const stableConsent = main + '/custom-ai/';
const betaConsent = beta + '/custom-ai/';
const stableToken = main + '/drive/1/synthetic-client.invalid';

type RecordList = [string, unknown][];
type VaultDump = { version: number; records: RecordList };
const arrays = (_key: string, value: unknown) =>
  value instanceof Uint8Array ? { fixtureBytes: [...value] }
    : value instanceof ArrayBuffer ? { fixtureBuffer: [...new Uint8Array(value)] } : value;
const restore = (_key: string, value: { fixtureBytes?: number[]; fixtureBuffer?: number[] } | undefined) =>
  value?.fixtureBytes ? Uint8Array.from(value.fixtureBytes)
    : value?.fixtureBuffer ? Uint8Array.from(value.fixtureBuffer).buffer : value;

async function fixture(name: string, password: string, title: string, drive?: DriveFixture, uncachedTitle?: string, selection?: Partial<Settings>) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, password);
  const globals = await repo.globals();
  globals.settings = { ...globals.settings, theme: name === main ? 'dark' : 'light', keys: { venice: title + '-key' },
    ...(name === main && { custom: { baseUrl: 'https://custom-provider.invalid/v1', binding: id(), key: 'synthetic-custom-main-key' } }), ...selection };
  const story = newSource(title, 'story', globals.settings);
  story.foundation = 'The ferry rings at sunrise.';
  const part = { id: id(), revision: id(), title: 'Harbor notes', text: 'The ferry runs at dawn.', origin: 'paste' as const };
  story.background = [part];
  story.backgroundBrief = {
    revision: id(), version: 1, basis: { parts: [{ id: part.id, revision: part.revision }], foundation: story.foundation },
    sections: [{ id: id(), title: 'Ferry', description: '', text: 'The ferry leaves at dawn.', references: [] }],
    corrections: [], coverage: { complete: true, ranges: [] },
  };
  const post = id(), version = id(), turnId = id(), fact = id();
  story.turns = [{ id: turnId, version, input: 'Ring', prose: title + ' passage', pov: '', mode: 'write', discussion: post }];
  story.writing = [{ id: post, kind: 'author', text: 'What is ringing?', at: 2, turnId }];
  story.facts = [{ id: fact, text: 'The bell is brass.' }];
  story.ideas = [{ id: id(), text: 'A second bell', state: 'later', updated: 2, source: post, startsAfter: version }];
  const derived: Derived = { batches: [{ sources: [version], notes: ['The tide is turning.'] }],
    fields: { foundation: story.foundation, characters: ['The ferryman'] } };
  const entry = { id: story.id, kind: story.kind, title, updated: 10 };
  globals.entries = [entry];
  if (uncachedTitle) globals.entries.unshift({ id: id(), kind: 'project', title: uncachedTitle, updated: 20 });
  await repo.createSource(story, globals, undefined, undefined, undefined, derived);
  await repo.update(draftKey(story.id), [{ apply: previous => ({ ...previous as object, story: 'device draft' }) }]);
  if (drive) {
    const sync = await DriveSync.open(repo, new DriveFiles(() => 'fixture-node', drive.fetch), true);
    expect(await sync.flush()).toEqual([]);
    await repo.update('1', [{ apply: previous => ({ ...globals, settings: { ...globals.settings, idleMinutes: 30 } }) }]);
    expect((await local.syncState())?.pending).toHaveLength(1);
    await repo.saveDriveAuthorization('synthetic-client.invalid', { accessToken: 'fixture-saved', expiresAt: Date.now() + 3600000 });
  }
  const [keys, records] = await new Promise<[IDBValidKey[], unknown[]]>(resolve => {
    const store = local.db.transaction('records').objectStore('records');
    const keys = store.getAllKeys(), values = store.getAll();
    values.onsuccess = () => resolve([keys.result, values.result]);
  });
  const json = JSON.stringify(keys.map((key, index) => [key, records[index]]), arrays);
  const vault = repo.vaultId;
  repo.clear();
  local.db.close();
  return { name, json, vault, story, derived };
}

async function seed(page: Page, sample: Awaited<ReturnType<typeof fixture>>) {
  await page.evaluate(({ name, json }) => new Promise<void>((resolve, reject) => {
    const db = indexedDB.open(name, 2);
    db.onupgradeneeded = () => db.result.createObjectStore('records');
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const tx = db.result.transaction('records', 'readwrite'), store = tx.objectStore('records');
      tx.oncomplete = () => { db.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
      store.clear();
      for (const [key, value] of JSON.parse(json, (_key, item) =>
        item?.fixtureBytes ? Uint8Array.from(item.fixtureBytes)
          : item?.fixtureBuffer ? Uint8Array.from(item.fixtureBuffer).buffer : item)) store.put(value, key);
    };
  }), sample);
}

async function records(page: Page, name: string) {
  return page.evaluate(name => new Promise<VaultDump>((resolve, reject) => {
    const db = indexedDB.open(name);
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const store = db.result.transaction('records').objectStore('records');
      const keys = store.getAllKeys(), values = store.getAll();
      values.onsuccess = () => {
        const ordered = keys.result.map((key, index) => [key, values.result[index]]);
        const encoded = JSON.stringify(ordered, (_key, value) =>
          value instanceof Uint8Array ? { fixtureBytes: [...value] }
            : value instanceof ArrayBuffer ? { fixtureBuffer: [...new Uint8Array(value)] } : value);
        resolve({ version: db.result.version, records: JSON.parse(encoded) });
        db.result.close();
      };
    };
  }), name);
}

async function readVault(dump: VaultDump, password: string) {
  const local = await LocalDatabase.open(id());
  await new Promise<void>((resolve, reject) => {
    const tx = local.db.transaction('records', 'readwrite'), store = tx.objectStore('records');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    for (const [key, value] of JSON.parse(JSON.stringify(dump.records), restore)) store.put(value, key);
  });
  const repo = await Repository.unlock(local, password);
  const globals = await repo.globals();
  const story = await repo.source(globals.entries[0].id);
  const memory = await repo.savedDerived(story.id);
  const result = { globals, story, memory, vault: repo.vaultId, sync: await local.syncState(),
    token: await repo.loadDriveAuthorization('synthetic-client.invalid') };
  repo.clear();
  local.db.close();
  return result;
}

async function routeDrive(context: BrowserContext, server: DriveFixture) {
  await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = {accounts:{oauth2:{initTokenClient: o => ({requestAccessToken: () =>
      o.callback({access_token:'fixture-browser',expires_in:3600,scope:o.scope})})}}};`,
  }));
  await context.route('https://www.googleapis.com/**', async route => {
    const request = route.request();
    await route.fulfill(await server.request(request.url(), request.method(), request.postData() ?? ''));
  });
  await context.route('https://**/*', route => {
    const host = new URL(route.request().url()).hostname;
    return ['accounts.google.com', 'www.googleapis.com'].includes(host) ? route.fallback() : route.abort();
  });
}

async function unlock(page: Page, password: string) {
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
}

async function settings(page: Page) {
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  return page.getByRole('dialog', { name: 'Settings' });
}

async function lock(page: Page) {
  const dialog = await settings(page);
  await dialog.getByRole('button', { name: 'Privacy & lock' }).click();
  await dialog.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
}

async function review(page: Page, direction: string, source: string, target: string) {
  await page.getByRole('button', { name: direction + '…' }).click();
  const dialog = page.getByRole('dialog', { name: direction });
  await dialog.locator('[name=source]').fill(source);
  await dialog.locator('[name=target]').fill(target);
  await dialog.getByRole('button', { name: 'Review copy' }).click();
  return dialog;
}

async function backup(page: Page, password: string, title: string) {
  const receiving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download destination recovery backup' }).click();
  const path = await (await receiving).path();
  expect(path).toBeTruthy();
  const archive = await decodeTransfer(new Blob([new Uint8Array(await readFile(path!))]), password);
  expect(archive[0].title).toBe(title);
  await page.getByRole('checkbox', { name: 'I saved the encrypted recovery backup' }).check();
}

async function expectImportedFoundation(page: Page) {
  const memory = page.getByRole('region', { name: 'Memory', exact: true });
  const inline = memory.getByRole('textbox', { name: 'Foundation', exact: true });
  const edit = memory.getByRole('button', { name: 'Edit foundation', exact: true });
  await expect(inline.or(edit)).toBeVisible();
  if (await inline.isVisible()) {
    await expect(inline).toHaveValue(/Elara Voss distrusts strangers/);
    return;
  }
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Edit foundation', exact: true });
  await expect(dialog.getByRole('textbox', { name: 'Foundation', exact: true })).toHaveValue(/Elara Voss distrusts strangers/);
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
}

test('retained root and beta run independently, respect copy compatibility, and reopen offline', async ({ context, page }) => {
  const drive = new DriveFixture([stableNamespace, betaNamespace]);
  await routeDrive(context, drive);
  const stableFixture = await fixture(main, mainPassword, 'Original main', drive, undefined, { systemPromptVersion: '2.2' });
  const betaSelection = { model: { provider: 'venice', id: 'mistral-5-flash', narrativeGuidance: 'selective' },
    systemPromptVersion: '2.3', followWritingPromptRecommendation: true } as const;
  const betaFixture = await fixture(beta, betaPassword, 'Original beta', undefined, undefined, betaSelection);
  const beforeDrive = structuredClone([...drive.files]);
  const identityResponse = await page.goto('/build-identity.json');
  const legacyRoot = !(await identityResponse!.json()).channel;
  const advertised = await (await context.request.get('/beta/release-info.json')).json();
  const betaIdentity = await (await context.request.get('/beta/build-identity.json')).json();
  const compatible = betaIdentity.storageContract === advertised.storageContract;
  await page.evaluate(() => caches.open('private-fiction-v2-beta-shell-retained-fixture').then(() => undefined));
  await seed(page, stableFixture);
  await seed(page, betaFixture);
  await page.evaluate(({ key, betaKey, stableToken }) => {
    localStorage.setItem(key, 'stable consent fixture');
    localStorage.setItem(betaKey, 'beta consent fixture');
    sessionStorage.setItem(stableToken, 'stable fallback fixture');
  }, { key: stableConsent + stableFixture.vault, betaKey: betaConsent + betaFixture.vault, stableToken });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Private Fiction', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(reg => new URL(reg.scope).pathname));
  await page.reload();
  await expect.poll(() => page.evaluate(() => new URL(navigator.serviceWorker.controller!.scriptURL).pathname)).toBe('/sw.js');
  expect(await page.evaluate(() => caches.keys())).toContain('private-fiction-v2-beta-shell-retained-fixture');
  if (legacyRoot) {
    await context.setOffline(true);
    await page.goto('/beta/');
    await expect(page.getByRole('heading', { name: 'Private Fiction', exact: true })).toBeVisible();
    await context.setOffline(false);
  }
  const stableBefore = await records(page, main);
  expect(stableBefore.version).toBe(2);
  await page.evaluate(() => caches.open('private-fiction-v2-shell-retained-fixture').then(() => undefined));
  await page.addInitScript(() => {
    const open = indexedDB.open;
    const opens: string[] = [];
    indexedDB.open = function (name, version) { opens.push(name); return open.call(this, name, version); };
    Object.assign(window, { fixtureOpens: opens });
  });
  await page.goto('/beta');
  await expect(page).toHaveURL(/\/beta\/$/);
  await expect(page.getByRole('heading', { name: 'Private Fiction Beta', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(reg => new URL(reg.scope).pathname));
  await page.reload();
  await expect.poll(() => page.evaluate(() => new URL(navigator.serviceWorker.controller!.scriptURL).pathname)).toBe('/beta/sw.js');
  const identities = await page.evaluate(async () => Promise.all(['/manifest.webmanifest', '/beta/manifest.webmanifest'].map(async path => {
    const { id, scope, start_url, icons } = await (await fetch(path)).json();
    return { id, scope, start_url, icon: icons[0].src };
  })));
  expect(identities).toEqual([
    expect.objectContaining({ id: '/', start_url: '/', icon: '/icon-192.png' }),
    { id: '/beta/', scope: '/beta/', start_url: '/beta/', icon: '/beta/icon-192.png' },
  ]);
  expect(await page.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')).toBe('/beta/privacy');
  expect(await page.evaluate(() => caches.keys())).toEqual(expect.arrayContaining([
    'private-fiction-v2-shell-retained-fixture', expect.stringMatching(/^private-fiction-v2-beta-shell-/),
  ]));
  await context.setOffline(true);
  await page.reload();
  await unlock(page, betaPassword);
  await page.getByRole('button', { name: 'Original beta', exact: true }).click();
  await expect(page.getByText('Original beta passage', { exact: true })).toBeVisible();
  await lock(page);
  expect(await page.evaluate(() => (window as unknown as { fixtureOpens: string[] }).fixtureOpens)).toEqual([beta]);
  expect(await records(page, main)).toEqual(stableBefore);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Private Fiction', exact: true })).toBeVisible();
  await context.setOffline(false);
  await page.goto('/beta/');

  const betaBefore = await records(page, beta);
  let dialog = await review(page, 'Copy main vault to beta', 'wrong', betaPassword);
  await expect(dialog.getByRole('alert')).toHaveText('Unable to unlock this vault');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  expect(await records(page, beta)).toEqual(betaBefore);
  const other = await context.newPage();
  await other.goto('/build-identity.json');
  await other.evaluate(main => new Promise<void>(ready => {
    void navigator.locks.request(main + '/writer', () => new Promise<void>(() => ready()));
  }), main);
  dialog = await review(page, 'Copy main vault to beta', mainPassword, betaPassword);
  await expect(dialog.getByRole('alert')).toContainText('Lock or close the main vault');
  await other.close();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  dialog = await review(page, 'Copy main vault to beta', mainPassword, betaPassword);
  await expect(dialog.getByText('Copy 1 saved stories and generators. Replace 1 in beta.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Replace local beta vault' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await records(page, beta)).toEqual(betaBefore);

  dialog = await review(page, 'Copy main vault to beta', mainPassword, betaPassword);
  await backup(page, betaPassword, 'Original beta');
  await dialog.getByRole('button', { name: 'Replace local beta vault' }).click();
  await expect(dialog).toBeHidden();
  expect(await records(page, main)).toEqual(stableBefore);
  const copied = await readVault(await records(page, beta), betaPassword);
  expect(copied.vault).not.toBe(betaFixture.vault);
  expect(copied.vault).not.toBe(stableFixture.vault);
  expect(copied.globals.settings).toMatchObject({ ...betaSelection, theme: 'dark', keys: { venice: 'Original main-key' } });
  const stableSettings = (await readVault(stableBefore, mainPassword)).globals.settings;
  expect(copied.globals.settings.custom).toEqual(stableSettings.custom);
  expect(copied.sync).toBeUndefined();
  expect(copied.token).toBeUndefined();
  expect(copied.story.background?.[0].id).not.toBe(stableFixture.story.background?.[0].id);
  expect(copied.story.backgroundBrief?.basis.parts[0].id).toBe(copied.story.background?.[0].id);
  expect(copied.story.turns[0].discussion).toBe(copied.story.writing[0].id);
  expect(copied.story.ideas[0].startsAfter).toBe(copied.story.turns[0].version);
  expect(copied.story.facts[0].text).toBe('The bell is brass.');
  expect(copied.memory?.batches[0].sources).toEqual([copied.story.turns[0].version]);
  expect(copied.memory?.batches[0].additions?.[0].text).toBe('The tide is turning.');
  expect((await records(page, beta)).records.some(([key]) => key.startsWith('device/'))).toBeFalsy();
  expect(await page.evaluate(({ stable, beta, token }) => [localStorage.getItem(stable), localStorage.getItem(beta), sessionStorage.getItem(token)],
    { stable: stableConsent + stableFixture.vault, beta: betaConsent + betaFixture.vault, token: stableToken }))
    .toEqual(['stable consent fixture', null, 'stable fallback fixture']);
  await unlock(page, betaPassword);
  await page.getByRole('button', { name: 'Original main', exact: true }).click();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  const memory = page.getByRole('region', { name: 'Memory', exact: true });
  await memory.getByRole('button', { name: 'Import character card…' }).click();
  const importing = page.getByRole('dialog', { name: 'Import character cards' });
  await importing.getByLabel('Choose PNG or JSON cards').setInputFiles({
    name: 'elara.png', mimeType: 'image/png', buffer: png(cardChunk('chara', elara)),
  });
  await importing.getByLabel("Who does the card's player character ({{user}}) refer to?", { exact: true }).fill('Marcus Vale');
  await importing.getByRole('button', { name: 'Review import' }).click();
  await importing.getByRole('button', { name: 'Save import' }).click();
  await expect(importing).toBeHidden();
  await expectImportedFoundation(page);
  expect(await records(page, main)).toEqual(stableBefore);
  await page.getByRole('button', { name: 'Ideas', exact: true }).filter({ visible: true }).click();
  await page.getByRole('region', { name: 'Ideas', exact: true }).getByRole('article').filter({ hasText: 'A second bell' })
    .getByRole('button', { name: 'Edit', exact: true }).click();
  const ideaEditor = page.getByRole('dialog', { name: 'Edit idea' });
  const condition = 'When the signal bell rings.';
  await ideaEditor.getByLabel('Activate', { exact: true }).selectOption('upcoming');
  await ideaEditor.getByRole('textbox', { name: 'When should Coauthor suggest this?' }).fill(condition);
  await ideaEditor.getByLabel('Activate automatically when this condition is met').check();
  await ideaEditor.getByRole('button', { name: 'Save idea', exact: true }).click();
  await expect(ideaEditor).toBeHidden();
  expect((await readVault(await records(page, beta), betaPassword)).story.ideas[0].conditionDecision).toMatchObject({ mode: 'auto' });
  const driveSettings = await settings(page);
  await expect(driveSettings.getByRole('combobox', { name: 'Writing prompt' })).toHaveAccessibleDescription('Using Selective for this model.');
  await driveSettings.getByRole('button', { name: 'Edit narrative style' }).click();
  const style = page.getByRole('dialog', { name: 'Narrative style' });
  await style.getByRole('checkbox', { name: /^Drama/ }).check();
  await style.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(style).toBeHidden();
  await driveSettings.getByRole('button', { name: 'Drive & data' }).click();
  await driveSettings.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(driveSettings.getByRole('status', { name: 'Drive status' })).toHaveText('Synced');
  expect([...drive.files].filter(([, file]) => file.metadata.appProperties.pfNamespace === stableNamespace)).toEqual(beforeDrive);
  expect([...drive.files.values()].filter(file => file.metadata.appProperties.pfNamespace === betaNamespace)
    .every(file => file.metadata.appProperties.pfVault === copied.vault)).toBe(true);
  expect([...drive.files.values()].filter(file => file.metadata.appProperties.pfNamespace === betaNamespace).length).toBeGreaterThan(1);
  const setup = driveSettings.getByLabel('Show setup for new stories');
  await setup.uncheck();
  await driveSettings.getByLabel('Theme').selectOption('light');
  await driveSettings.getByRole('button', { name: /^Save (other )?settings$/ }).click();
  await expect(driveSettings).toBeHidden();
  await lock(page);

  const betaConnected = await records(page, beta);
  dialog = await review(page, 'Copy beta vault to main', betaPassword, mainPassword);
  if (compatible) {
    await backup(page, mainPassword, 'Original main');
    await dialog.getByRole('button', { name: 'Replace local main vault' }).click();
    await expect(dialog).toBeHidden();
    const back = await readVault(await records(page, main), mainPassword);
    expect(back.story.narrativeStyle).toEqual({ profiles: ['drama'] });
    expect(back.vault).not.toBe(stableFixture.vault);
    expect(back.vault).not.toBe(copied.vault);
    expect(back.sync).toBeUndefined();
    expect(back.token).toBeUndefined();
    expect(back.globals.settings).toEqual(stableSettings);
    expect(back.story.foundation).toContain('Elara Voss distrusts strangers');
    expect(back.story.partnership.characters).toContainEqual({ name: 'Elara Voss', owner: 'coauthor' });
    expect(back.story.ideas[0].timing).toEqual({ kind: 'upcoming', description: condition });
    expect(back.story.ideas[0].conditionDecision).toBeUndefined();
    expect(back.memory?.batches[0].additions?.[0].text).toBe('The tide is turning.');
  } else {
    await expect(dialog.getByRole('alert')).toContainText('main storage contract could not be verified');
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    expect(await records(page, main)).toEqual(stableBefore);
  }
  expect(await records(page, beta)).toEqual(betaConnected);
  await page.goto('/');
  await unlock(page, mainPassword);
  await page.getByRole('button', { name: 'Original main', exact: true }).click();
  await expect(page.getByText('Original main passage', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.goto('/beta/');
  const mainAfterCopy = await records(page, main);
  const allDrive = structuredClone([...drive.files]);
  await page.getByRole('button', { name: 'Clear local beta vault…' }).click();
  dialog = page.getByRole('dialog', { name: 'Clear local beta vault' });
  await expect(dialog.locator('input[type=password]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Clear local beta vault', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect((await records(page, beta)).records).toEqual([]);
  expect(await records(page, main)).toEqual(mainAfterCopy);
  expect([...drive.files]).toEqual(allDrive);
  await page.getByRole('button', { name: 'Open an existing Google Drive vault…' }).click();
  await page.getByRole('button', { name: 'Choose Google account' }).click();
  await expect(page.getByRole('combobox', { name: 'Vault', exact: true }).locator('option')).toHaveCount(1);
  await expect(page.getByRole('combobox', { name: 'Vault', exact: true }).locator('option')).toContainText(copied.vault.slice(0, 8));
  await page.getByLabel('Vault passphrase').fill(betaPassword);
  await page.getByRole('button', { name: 'Unlock Drive vault' }).click();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Original main', exact: true }).click();
  await expect(page.getByText('Original main passage', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expectImportedFoundation(page);
});

test('main-to-beta copy warns about uncached items and copies the available library', async ({ page, context }) => {
  await routeDrive(context, new DriveFixture());
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const source = await fixture(main, mainPassword, 'Available main story', undefined, 'Uncached main generator');
  const target = await fixture(beta, betaPassword, 'Keep beta');
  await page.goto('/build-identity.json');
  await seed(page, source);
  await seed(page, target);
  await page.goto('/beta/');
  const stable = await records(page, main);
  const dialog = await review(page, 'Copy main vault to beta', mainPassword, betaPassword);
  await expect(dialog.getByText('Copy 1 saved stories and generators. Replace 1 in beta.')).toBeVisible();
  await expect(dialog.getByRole('status')).toContainText('The copy will skip 1 item because saved data is unavailable on this device.');
  await expect(dialog.getByRole('status')).toContainText('“Uncached main generator”');
  const replace = dialog.getByRole('button', { name: 'Replace local beta vault' });
  await expect(replace).toBeDisabled();
  await backup(page, betaPassword, 'Keep beta');
  await replace.click();
  await expect(dialog).toBeHidden();
  const copied = await readVault(await records(page, beta), betaPassword);
  expect(copied.globals.entries).toEqual([{ id: copied.story.id, kind: 'story', title: 'Available main story', updated: 10 }]);
  expect(copied.memory?.batches[0].additions?.[0].text).toBe('The tide is turning.');
  expect(await records(page, main)).toEqual(stable);
  await unlock(page, betaPassword);
  await page.getByRole('button', { name: 'Available main story', exact: true }).click();
  await expect(page.getByText('Available main story passage', { exact: true })).toBeVisible();
});

test('copy refuses unknown profile, a changed destination and failed transactions', async ({ page, context }) => {
  await routeDrive(context, new DriveFixture());
  await page.setViewportSize({ width: 390, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const source = await fixture(main, mainPassword, 'Complete main');
  const target = await fixture(beta, betaPassword, 'Keep beta');
  await page.goto('/build-identity.json');
  await seed(page, source);
  await seed(page, target);
  await page.goto('/beta/');
  await page.route('**/beta/release-info.json', route => route.fulfill({ json: { storageContract: 'unknown' } }));
  let dialog = await review(page, 'Copy beta vault to main', betaPassword, mainPassword);
  await expect(dialog.getByRole('alert')).toContainText('main storage contract could not be verified');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.unroute('**/beta/release-info.json');

  const stable = await records(page, main);
  await page.getByRole('button', { name: 'Copy main vault to beta…' }).click();
  dialog = page.getByRole('dialog', { name: 'Copy main vault to beta' });
  const intervening = await fixture(beta, betaPassword, 'Intervening beta');
  await seed(page, intervening);
  const changed = await records(page, beta);
  await dialog.locator('[name=source]').fill(mainPassword);
  await dialog.locator('[name=target]').fill(betaPassword);
  await dialog.getByRole('button', { name: 'Review copy' }).click();
  await expect(dialog.getByRole('alert')).toContainText('destination vault changed');
  expect(await records(page, beta)).toEqual(changed);
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await seed(page, target);
  const previous = await records(page, beta);
  dialog = await review(page, 'Copy main vault to beta', mainPassword, betaPassword);
  await backup(page, betaPassword, 'Keep beta');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === '!header') throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await dialog.getByRole('button', { name: 'Replace local beta vault' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Synthetic quota failure');
  expect(await records(page, beta)).toEqual(previous);
  expect(await records(page, main)).toEqual(stable);
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await unlock(page, betaPassword);
  await expect(page.getByRole('button', { name: 'Keep beta', exact: true })).toBeVisible();
});
