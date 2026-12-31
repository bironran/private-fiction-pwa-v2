import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { DriveFixture } from '../driveFixture';
import { decodeTransfer } from '../../src/transfer';

const password = 'synthetic desktop and phone vault';
const backupPassword = 'b';
async function routes(page: Page, server: DriveFixture) {
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = {accounts:{oauth2:{initTokenClient: o => ({requestAccessToken: () =>
      o.callback({access_token:'fixture-browser',expires_in:3600,scope:o.scope})})}}};`,
  }));
  await page.route('https://www.googleapis.com/**', async route => {
    const request = route.request();
    const response = await server.request(request.url(), request.method(), request.postData() ?? '');
    await route.fulfill(response);
  });
}
async function settings(page: Page) {
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('button', { name: 'Drive & data' }).click();
  return dialog;
}
async function writingInstructions(page: Page, panel: ReturnType<Page['getByRole']>) {
  await panel.getByRole('button', { name: 'Edit custom writing instructions' }).click();
  return page.getByRole('dialog', { name: 'Custom writing instructions', exact: true });
}
async function addPassage(page: Page, prose: string) {
  await page.getByRole('button', { name: 'Add passage', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add passage' });
  await dialog.locator('textarea').fill(prose);
  await dialog.getByRole('button', { name: 'Save passage' }).click();
  await expect(page.getByText(prose, { exact: true })).toBeVisible();
}
async function removeStory(page: Page) {
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Remove from library', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Remove from library?' });
  await confirmation.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
}

test('opening and typing stay read-only on Drive until Foundation is explicitly saved', async ({ page }) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  const fixture = new DriveFixture();
  await routes(page, fixture);
  type Writes = { draft: number; source: number; globals: number; activity: number };
  await page.addInitScript(() => {
    const writes: Writes = { draft: 0, source: 0, globals: 0, activity: 0 };
    Object.assign(window, { typingWrites: writes });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (typeof key === 'string') {
        const field = key.startsWith('device/') ? 'draft' : /^2\.1\/[^/]+$/.test(key) ? 'source' :
          key === '1' ? 'globals' : key === '3' ? 'activity' : undefined;
        if (field) this.transaction.addEventListener('complete', () => writes[field]++, { once: true });
      }
      return request;
    };
  });
  const writes = () => page.evaluate(() => (window as unknown as { typingWrites: Writes }).typingWrites);
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('The harbor key');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await addPassage(page, 'The water was still.');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'POV & agency' }).click();
  await page.getByRole('button', { name: 'Add character' }).click();
  await page.getByRole('textbox', { name: 'Character name' }).fill('Nila');
  await page.getByRole('button', { name: 'Save partnership' }).click();
  await page.getByRole('button', { name: 'Open library' }).click();
  await page.getByRole('button', { name: 'New story generator', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('The harbor generator');
  await page.getByRole('button', { name: 'Create generator', exact: true }).click();
  await page.getByRole('button', { name: 'Open library' }).click();
  await page.getByRole('button', { name: 'The harbor key', exact: true }).click();
  const connected = await settings(page);
  await connected.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(connected.getByRole('status', { name: 'Drive status' })).toHaveText('Synced');
  await connected.getByRole('button', { name: 'Close dialog' }).click();
  const initial = await writes();
  const driveMutations = () => fixture.events.filter(event => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(event.method)).length;
  const initialMutations = driveMutations();
  const story = page.getByTestId('story-pane');
  await story.locator('.mode').getByRole('button', { name: 'Instruction' }).click();
  await story.locator('.mode').getByRole('button', { name: 'Revise' }).click();
  await story.getByRole('textbox', { name: 'Revision instructions' }).fill('Move the last line.');
  await story.locator('.mode').getByRole('button', { name: 'Write' }).click();
  await story.getByRole('combobox', { name: /^Viewpoint:/ }).click();
  await page.getByRole('option', { name: 'More…' }).click();
  await page.getByRole('button', { name: 'Nila', exact: true }).click();
  await expect(story.getByRole('combobox')).toHaveAccessibleName('Viewpoint: Nila');
  await page.getByLabel('Story draft').fill('A forward draft.');
  await page.getByLabel('Writing Coauthor draft').fill('A Writing discussion draft.');
  const workspaces = page.getByRole('navigation', { name: 'Workspaces' });
  await workspaces.getByRole('button', { name: 'Brainstorm' }).click();
  const draft = page.getByLabel('Brainstorm draft');
  await draft.pressSequentially('Whose key?', { delay: 300 });
  await expect(draft).toHaveValue('Whose key?');
  await page.getByRole('button', { name: 'Open library' }).click();
  await page.getByRole('button', { name: 'The harbor generator', exact: true }).click();
  await draft.fill('A reusable-generator discussion draft.');
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  for (const field of ['foundation', 'opening'] as const) {
    await page.getByRole('button', { name: `Add ${field}`, exact: true }).click();
    await page.getByRole('button', { name: 'Write my own', exact: true }).click();
    const editor = page.getByRole('dialog', { name: `Edit ${field}` });
    await editor.locator('textarea').fill(`A generator ${field} draft.`);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: `Save changes to the ${field}?` }).getByRole('button', { name: 'Discard changes' }).click();
    await page.getByRole('button', { name: `Close ${field === 'opening' ? 'Opening' : 'Foundation'}`, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Open library' }).click();
  await page.getByRole('button', { name: 'The harbor key', exact: true }).click();
  await expect(page.getByLabel('Story draft')).toHaveValue('A forward draft.');
  await expect(page.getByLabel('Writing Coauthor draft')).toHaveValue('A Writing discussion draft.');
  await workspaces.getByRole('button', { name: 'Brainstorm' }).click();
  await expect(draft).toHaveValue('Whose key?');
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  const sourceUploads = () => fixture.events.filter(event => event.method === 'POST' && event.slot?.startsWith('2.1/')).length;
  const initialUploads = sourceUploads();
  await page.getByRole('button', { name: 'Add foundation', exact: true }).click();
  const foundation = page.getByRole('dialog', { name: 'Edit foundation' }).getByLabel('Foundation', { exact: true });
  await foundation.pressSequentially('The harbor', { delay: 300 });
  await page.waitForTimeout(1200);
  const afterDrafts = await writes();
  expect(afterDrafts.draft).toBeGreaterThan(initial.draft);
  expect(afterDrafts).toMatchObject({ source: initial.source, globals: initial.globals, activity: initial.activity });
  expect(driveMutations()).toBe(initialMutations);
  await foundation.press('Control+Enter');
  await expect.poll(async () => (await writes()).source).toBe(initial.source + 1);
  expect(await writes()).toMatchObject({ source: initial.source + 1, globals: initial.globals, activity: initial.activity });
  await expect.poll(sourceUploads).toBe(initialUploads + 1);
});

test('a completed Drive purge disappears from Settings and stays hidden after unlock', async ({ page }) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  const fixture = new DriveFixture();
  await routes(page, fixture);
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('The night ferry');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  const prose = 'The ferry waited under the lamp.';
  await addPassage(page, prose);
  const connected = await settings(page);
  await connected.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(connected.getByText('Synced', { exact: true })).toBeVisible();
  await connected.getByRole('button', { name: 'Close dialog' }).click();
  const saved = fixture.events.find(event => event.method === 'POST' && event.slot?.startsWith('2.1/'))!;
  fixture.purgeSlots.add(saved.slot!);

  await removeStory(page);
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  const options = await settings(page);
  await options.getByText('Recover removed stories').click();
  const purge = options.getByRole('button', { name: 'Purge from Drive', exact: true });
  const confirmation = page.getByRole('dialog', { name: 'Purge from Google Drive?' });
  await purge.click();
  await expect(confirmation.getByText(/The night ferry/)).toBeVisible();
  const cancel = confirmation.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeFocused();
  await cancel.click();
  expect(fixture.files.has(saved.file!)).toBe(true);
  expect(fixture.events.filter(event => event.method === 'DELETE' && event.slot === saved.slot)).toEqual([]);

  await purge.click();
  await confirmation.getByRole('button', { name: 'Purge from Drive', exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expect(options.getByText('Drive purge complete.')).toBeVisible();
  await expect(options.getByText('Recover removed stories')).toHaveCount(0);
  await expect(options.getByText('The night ferry', { exact: true })).toHaveCount(0);
  await expect(options.getByText('Purged from Drive', { exact: true })).toHaveCount(0);
  expect(fixture.files.has(saved.file!)).toBe(false);

  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  const reopened = await settings(page);
  await expect(reopened.getByRole('status', { name: 'Drive status' })).toHaveText('Synced');
  await expect(reopened.getByText('Recover removed stories')).toHaveCount(0);
  await expect(reopened.getByText('The night ferry', { exact: true })).toHaveCount(0);
  await expect(reopened.getByText('Purged from Drive', { exact: true })).toHaveCount(0);
});

test('Purge all confirms the removed items and keeps only unfinished items available for retry', async ({ page }) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const fixture = new DriveFixture();
  await routes(page, fixture);
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  const connected = await settings(page);
  await connected.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(connected.getByRole('status', { name: 'Drive status' })).toHaveText('Synced');
  await connected.getByRole('button', { name: 'Close dialog' }).click();

  const sourceUploads = () => fixture.events.filter(event => event.method === 'POST' && event.slot?.startsWith('2.1/'));
  const titles = ['The old bridge', 'The empty station', 'The garden'];
  for (const [index, title] of titles.entries()) {
    await page.getByRole('button', { name: 'New story', exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Create story', exact: true }).click();
    await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
    await expect(page.locator('.app-title')).toHaveText(title);
    await expect.poll(() => sourceUploads().length).toBe(index + 1);
    if (index < 2) await removeStory(page);
  }
  const [first, second, active] = sourceUploads();
  fixture.purgeSlots.add(first.slot!);
  fixture.purgeSlots.add(second.slot!);

  const options = await settings(page);
  await expect(options.getByRole('status', { name: 'Drive status' })).toHaveText('Synced');
  await options.getByText('Recover removed stories').click();
  const purge = options.getByRole('button', { name: 'Purge all', exact: true });
  const confirmation = page.getByRole('dialog', { name: 'Purge all removed items from Google Drive?' });
  await purge.click();
  await expect(confirmation.getByText(/2 removed items/)).toBeVisible();
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  expect(fixture.files.has(first.file!)).toBe(true);
  expect(fixture.files.has(second.file!)).toBe(true);

  const request = fixture.request.bind(fixture);
  let interrupt = true;
  fixture.request = async (url, method, body) => {
    if (interrupt && method === 'DELETE' && new URL(url).pathname.endsWith(`/${second.file}`)) {
      interrupt = false;
      return { status: 503 };
    }
    return request(url, method, body);
  };
  await purge.click();
  await confirmation.getByRole('button', { name: 'Purge all from Drive' }).click();
  await expect(confirmation.getByRole('alert')).toContainText('HTTP 503');
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(options.getByText('The old bridge', { exact: true })).toHaveCount(0);
  await expect(options.getByText(/The empty station/)).toBeVisible();
  await expect(options.getByRole('button', { name: 'Retry Drive purge' })).toBeVisible();
  expect(fixture.files.has(first.file!)).toBe(false);
  expect(fixture.files.has(second.file!)).toBe(true);

  await purge.click();
  await expect(confirmation.getByText(/1 removed item/)).toBeVisible();
  await confirmation.getByRole('button', { name: 'Purge all from Drive' }).click();
  await expect(options.getByText('Drive purge complete.')).toBeVisible();
  await expect(options.getByText('Recover removed stories')).toHaveCount(0);
  await expect(options.getByText('Purged from Drive', { exact: true })).toHaveCount(0);
  expect(fixture.files.has(second.file!)).toBe(false);
  expect(fixture.files.has(active.file!)).toBe(true);
});

test('the first encrypted backup works after an offline reload', async ({ page, context }) => {
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Offline archive');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  const prose = 'The keeper lit the lamp.';
  await addPassage(page, prose);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  const panel = await settings(page);
  await panel.getByRole('button', { name: 'Export encrypted backup…' }).click();
  await panel.getByLabel('Backup passphrase', { exact: true }).fill(backupPassword);
  await panel.getByLabel('Confirm backup passphrase', { exact: true }).fill(backupPassword);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download encrypted backup' }).click();
  const path = await (await download).path();
  const [story] = await decodeTransfer(new Blob([new Uint8Array(await readFile(path!))]), backupPassword);
  expect(story).toMatchObject({ title: 'Offline archive', turns: [{ prose }] });
});

test('desktop and phone profile restore selectively, keep both versions, and open an encrypted backup', async ({ page, browser }, testInfo) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  test.setTimeout(65_000);
  const fixture = new DriveFixture();
  await routes(page, fixture);
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('A lighthouse');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'POV & agency' }).click();
  await page.getByRole('button', { name: 'Add character' }).click();
  await page.getByRole('textbox', { name: 'Character name' }).fill('Nila');
  await page.getByLabel('Narrative voice').selectOption('alternating');
  await page.getByRole('button', { name: 'Save partnership' }).click();
  await page.getByRole('combobox', { name: /^Viewpoint:/ }).click();
  await page.getByRole('option', { name: 'More…' }).click();
  await page.getByRole('button', { name: 'Nila', exact: true }).click();
  await addPassage(page, 'The tide reached the steps.');
  await page.getByRole('button', { name: 'Open library' }).click();
  await page.getByRole('button', { name: 'New story generator', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Island generator');
  await page.getByRole('button', { name: 'Create generator', exact: true }).click();
  await expect(page.getByLabel('Brainstorm draft')).toBeVisible();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  for (const [field, text] of [['foundation', 'An island where the lamps never dim.'], ['opening', 'The ferry reached the island.']]) {
    await page.getByRole('button', { name: `Add ${field}`, exact: true }).click();
    await page.getByRole('button', { name: 'Write my own', exact: true }).click();
    const editor = page.getByRole('dialog', { name: `Edit ${field}` });
    await editor.locator('textarea').fill(text);
    await editor.getByRole('button', { name: `Save ${field}`, exact: true }).click();
    await expect(editor).toBeHidden();
    await page.getByRole('button', { name: `Close ${field === 'opening' ? 'Opening' : 'Foundation'}`, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Open library' }).click();
  await page.getByRole('button', { name: 'A lighthouse', exact: true }).click();
  let desktopSettings = await settings(page);
  await desktopSettings.getByRole('combobox', { name: 'Writing prompt' }).selectOption('selective');
  await desktopSettings.getByRole('button', { name: /^Save (other )?settings$/ }).click();
  await expect(desktopSettings).toBeHidden();
  desktopSettings = await settings(page);
  const desktopInstructions = await writingInstructions(page, desktopSettings);
  await desktopInstructions.getByRole('textbox').fill('Keep the description spare near the sea.');
  await desktopInstructions.getByRole('button', { name: 'Save', exact: true }).click();
  await desktopSettings.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(desktopSettings.getByText('Synced', { exact: true })).toBeVisible();
  await desktopSettings.getByRole('button', { name: 'Disconnect this device' }).click();
  await desktopSettings.getByRole('button', { name: 'Close dialog' }).click();
  await addPassage(page, 'The keeper lowered a basket.');
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const phone = await phoneContext.newPage();
  await routes(phone, fixture);
  fixture.events.length = 0;
  await phone.goto('http://127.0.0.1:4197/');
  await phone.getByRole('button', { name: 'Open an existing Google Drive vault…' }).click();
  await phone.getByRole('button', { name: 'Choose Google account' }).click();
  await phone.getByLabel('Vault passphrase').fill(password);
  await phone.getByRole('button', { name: 'Unlock Drive vault' }).click();
  await expect(phone.getByRole('button', { name: 'A lighthouse', exact: true })).toBeVisible();
  const phoneSynced = phone.getByRole('status', { name: 'Synced', exact: true });
  await expect(phoneSynced).toBeVisible();
  expect(fixture.events.filter(event => event.method === 'media').map(event => event.slot)).toEqual(['header', '1', '3']);
  expect(fixture.events.filter(event => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(event.method))).toHaveLength(0);
  const menu = phone.getByLabel('App menu');
  await menu.tap();
  const menuBox = (await phone.getByRole('button', { name: 'Sync diagnostics' }).boundingBox())!;
  expect(menuBox.x + menuBox.width).toBeGreaterThan(350);
  expect(await phoneSynced.locator('.mobile-status').evaluate(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getBoundingClientRect().right <= label.closest('.save-status')!.getBoundingClientRect().right;
  })).toBe(true);
  await phone.screenshot({ path: testInfo.outputPath('phone-drive-library.png') });
  await menu.tap();
  const sourceFile = [...fixture.files.values()].find(file => file.metadata.appProperties.pfSlot.startsWith('2.1/'))!.metadata.id;
  let releaseDownload!: () => void;
  const heldDownload = new Promise<void>(resolve => { releaseDownload = resolve; });
  const sourceMedia = (url: URL) => url.hostname === 'www.googleapis.com' &&
    url.pathname === `/drive/v3/files/${sourceFile}` && url.searchParams.get('alt') === 'media';
  await phone.route(sourceMedia, async route => {
    await heldDownload;
    await route.fallback();
  });
  const downloading = phone.getByRole('status', { name: 'Downloading story…', exact: true });
  const library = phone.locator('.library');
  const beforeDownload = await library.boundingBox();
  const request = phone.waitForRequest(req => sourceMedia(new URL(req.url())));
  try {
    await phone.getByRole('button', { name: 'A lighthouse', exact: true }).click();
    await request;
    await expect(downloading).toBeVisible();
    await expect(downloading.locator('.mobile-status')).toHaveText('Downloading story…');
    expect(await downloading.evaluate(status => status.scrollWidth <= status.clientWidth)).toBe(true);
    expect(await library.boundingBox()).toEqual(beforeDownload);
    await phone.screenshot({ path: testInfo.outputPath('phone-drive-downloading.png') });
  } finally {
    releaseDownload();
  }
  await phone.unroute(sourceMedia);
  await expect(phone.getByText('The tide reached the steps.')).toBeVisible();
  await expect(phone.getByRole('combobox', { name: 'Viewpoint: Nila' })).toBeVisible();
  await menu.tap();
  await phone.getByRole('button', { name: 'POV & agency' }).tap();
  await expect(phone.getByLabel('Narrative voice')).toHaveValue('alternating');
  await phone.getByRole('button', { name: 'Close dialog' }).tap();
  await expect(downloading).toHaveCount(0);
  await addPassage(phone, 'The keeper raised a lantern.');
  await expect(phoneSynced).toBeVisible();
  expect(fixture.events.filter(event => event.method === 'POST' && event.slot?.startsWith('2.1/'))).toHaveLength(1);
  const phoneWriting = await settings(phone);
  await expect(phoneWriting.getByRole('combobox', { name: 'Writing prompt' })).toHaveValue('selective');
  const phoneInstructions = await writingInstructions(phone, phoneWriting);
  await expect(phoneInstructions.getByRole('textbox')).toHaveValue('Keep the description spare near the sea.');
  await phoneInstructions.getByRole('textbox').fill('Let the keeper answer in short fragments.');
  await phoneInstructions.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(phoneWriting.getByText('Synced', { exact: true })).toBeVisible();
  await expect.poll(() => fixture.events.filter(event => event.method === 'POST' && event.slot?.startsWith('2.1/')).length).toBe(2);
  await phoneWriting.getByRole('button', { name: 'Close dialog' }).click();
  await phone.screenshot({ path: testInfo.outputPath('phone-drive-story.png') });
  desktopSettings = await settings(page);
  await desktopSettings.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(desktopSettings.getByText('Two versions were saved for A lighthouse.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('desktop-drive-conflict.png') });
  await desktopSettings.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'View sync diagnostics' }).click();
  const syncConflict = page.getByRole('dialog', { name: 'Sync diagnostics' });
  await expect(syncConflict.getByRole('region', { name: 'Causal evidence' }).getByText('Conflict reconciliation · Preserved')).toBeVisible();
  await syncConflict.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByLabel('App menu').click();
  await expect(page.locator('.menu-group').filter({ hasText: 'Review Drive versions' }).getByRole('button')).toHaveText([
    'Review Drive versions', 'Optimize story storage', 'Diagnostics', 'Sync diagnostics',
  ]);
  await page.getByRole('button', { name: 'Review Drive versions' }).click();
  desktopSettings = page.getByRole('dialog', { name: 'Settings' });
  await desktopSettings.getByRole('button', { name: 'Open and keep a copy of the other version' }).click();
  await desktopSettings.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByText('The keeper raised a lantern.', { exact: true })).toBeVisible();
  desktopSettings = await settings(page);
  await desktopSettings.getByRole('button', { name: 'Export encrypted backup…' }).click();
  await desktopSettings.getByLabel('Backup passphrase', { exact: true }).fill(backupPassword);
  await desktopSettings.getByLabel('Confirm backup passphrase', { exact: true }).fill(backupPassword);
  await desktopSettings.getByLabel('Back up only this story or generator').check();
  const download = page.waitForEvent('download');
  await desktopSettings.getByRole('button', { name: 'Download encrypted backup' }).click();
  const archive = await (await download).path();
  expect(await readFile(archive!, 'utf8')).not.toContain('The keeper raised a lantern.');
  const [archived] = await decodeTransfer(new Blob([await readFile(archive!, 'utf8')]), backupPassword);
  expect(archived.writingInstructions).toBe('Let the keeper answer in short fragments.');
  await expect(desktopSettings.getByText('Synced', { exact: true })).toBeVisible();
  const phoneSettings = await settings(phone);
  await phoneSettings.getByRole('button', { name: 'Sync now' }).click();
  await expect(phoneSettings.getByText('Synced', { exact: true })).toBeVisible();
  await phoneSettings.getByRole('button', { name: 'Close dialog' }).click();
  await expect(phone.getByText('The keeper lowered a basket.', { exact: true })).toBeVisible();
  await phone.getByRole('button', { name: 'Open library', exact: true }).click();
  await phone.getByRole('button', { name: 'Import PF archive', exact: true }).click();
  const importer = phone.getByRole('dialog', { name: 'Import PF archive' });
  await importer.getByLabel('Story archive').setInputFiles({ name: 'sample.pfbackup', mimeType: 'application/octet-stream', buffer: await readFile(archive!) });
  await importer.getByLabel('Backup passphrase').fill(backupPassword);
  await importer.getByRole('button', { name: 'Open encrypted backup' }).click();
  await expect(importer.getByText(/A lighthouse \(recovered version\).*2 passages/)).toBeVisible();
  await importer.getByRole('button', { name: 'Import story', exact: true }).click();
  await expect(phone.getByText('The keeper raised a lantern.', { exact: true })).toBeVisible();
  const generatorConnection = await settings(phone);
  await generatorConnection.getByRole('button', { name: 'Disconnect this device' }).click();
  await generatorConnection.getByRole('button', { name: 'Close dialog' }).click();
  await phone.getByRole('button', { name: 'Open library' }).tap();
  await phone.getByRole('button', { name: 'Island generator', exact: true }).tap();
  await expect(phone.getByText('This generator hasn’t been downloaded. Connect Google Drive and open it again.')).toBeVisible();
  await settings(phone);
  await generatorConnection.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(generatorConnection.getByText('Synced', { exact: true })).toBeVisible();
  await generatorConnection.getByRole('button', { name: 'Close dialog' }).click();
  await phone.getByRole('button', { name: 'Island generator', exact: true }).tap();
  await expect(phone.getByLabel('Brainstorm draft')).toBeVisible();
  await expect(phone.getByText('This generator hasn’t been downloaded.', { exact: false })).toHaveCount(0);
  await phone.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory', exact: true }).tap();
  await expect(phone.getByLabel('Saved Opening', { exact: true })).toHaveText('The ferry reached the island.');
  await phoneContext.close();
});

test('vault unlock reuses encrypted Drive authorization and the header recovers from an expired token', async ({ page }, testInfo) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  const fixture = new DriveFixture();
  await routes(page, fixture);
  const prompts: { configured: string; requested: string; clicked: boolean }[] = [];
  let oauthLoads = 0;
  let closeSilentPopup = false;
  let driveHTTP = 0;
  await page.exposeFunction('fixtureDrivePrompt', (configured: string, requested: string, clicked: boolean) => {
    prompts.push({ configured, requested, clicked });
    return requested === 'none' && closeSilentPopup;
  });
  await page.route('https://accounts.google.com/gsi/client', route => {
    oauthLoads++;
    return route.fulfill({
      contentType: 'application/javascript',
      body: `window.google = {accounts:{oauth2:{initTokenClient: o => ({requestAccessToken: ({prompt}) => {
        window.fixtureDrivePrompt(o.prompt, prompt, navigator.userActivation.isActive).then(close => {
          if (close) o.error_callback({type:'popup_closed'});
          else o.callback({access_token:'fixture-browser',expires_in:3600,scope:o.scope});
        });
      }})}}};`,
    });
  });
  await page.route('https://www.googleapis.com/**', route => driveHTTP ? route.fulfill({ status: driveHTTP }) : route.fallback());
  const header = page.locator('.app-header');
  const synced = header.getByRole('status', { name: 'Synced', exact: true });
  const driveError = header.getByRole('status', { name: 'Drive connection needs attention' });
  const connect = header.getByRole('button', { name: 'Connect Google Drive' });
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  const closeSettings = () => dialog.getByRole('button', { name: 'Close dialog' }).click();
  const unlock = async () => {
    await page.getByLabel('Vault passphrase').fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  };
  const lock = async () => {
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Lock vault' }).click();
    await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
  };
  const geometry = () => page.locator('.app-header, .mobile-panes:visible, .pane-heading:visible, .reading:visible, .composer:visible')
    .evaluateAll(nodes => nodes.map(node => { const { y, height } = node.getBoundingClientRect(); return [y, height]; }));
  const authorizationCache = () => page.evaluate(clientId => new Promise<{ iv: number[]; data: number[] } | undefined>((resolve, reject) => {
    const open = indexedDB.open('private-fiction-v2-local');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction('records').objectStore('records').get(`private-fiction-v2-local/drive/1/${clientId}`);
      read.onerror = () => { db.close(); reject(read.error); };
      read.onsuccess = () => {
        const value = read.result;
        db.close();
        resolve(value && { iv: Array.from(new Uint8Array(value.iv)), data: Array.from(new Uint8Array(value.data)) });
      };
    };
  }), process.env.VITE_GOOGLE_DRIVE_CLIENT_ID);
  const expireToken = async () => page.clock.setFixedTime(await page.evaluate(() => Date.now() + 61 * 60_000));

  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('The keeper');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await addPassage(page, 'The light reached the far shore.');
  expect(prompts).toHaveLength(0);
  expect(fixture.events).toHaveLength(0);
  await settings(page);
  await dialog.getByRole('button', { name: 'Connect Google Drive', exact: true }).click();
  await expect(dialog.getByText('Synced', { exact: true })).toBeVisible();
  await closeSettings();
  const sealed = await authorizationCache();
  expect(sealed?.iv).toHaveLength(12);
  expect(Buffer.from(sealed!.data).toString()).not.toContain('fixture-browser');

  closeSilentPopup = true;
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  const previousOAuthLoads = oauthLoads;
  fixture.events.length = 0;
  await unlock();
  await expect(synced).toBeVisible();
  expect(prompts.map(({ requested }) => requested)).toEqual(['select_account']);
  expect(oauthLoads).toBe(previousOAuthLoads);
  expect(fixture.events.some(event => event.method === 'metadata' && event.slot === 'header')).toBe(true);
  expect(fixture.events.filter(event => ['ids', 'POST', 'PUT', 'DELETE'].includes(event.method))).toHaveLength(0);

  await lock();
  await unlock();
  await expect(synced).toBeVisible();
  expect(prompts).toHaveLength(1);
  await lock();
  driveHTTP = 403;
  await unlock();
  await expect(driveError).toBeVisible();
  expect(await authorizationCache()).toEqual(sealed);
  driveHTTP = 0;
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(synced).toBeVisible();
  expect(prompts).toHaveLength(1);
  await lock();
  await expireToken();
  fixture.events.length = 0;
  await unlock();
  await expect(driveError).toBeVisible();
  expect(prompts.map(({ requested }) => requested)).toEqual(['select_account', 'none']);
  expect(await authorizationCache()).toBeUndefined();
  expect(fixture.events).toHaveLength(0);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Sync diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Sync diagnostics' });
  const failure = diagnostics.getByRole('button').filter({ hasText: 'Drive connection' })
    .filter({ hasText: 'Google sign-in closed before granting access' });
  await failure.click();
  await expect(diagnostics.getByRole('region', { name: 'Causal evidence' }).getByText('Drive connection · Failed')).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByText('The light reached the far shore.')).toBeVisible();
  await expect(connect).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('drive-reconnect-desktop.png') });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(connect).toBeVisible();
  const before = await geometry();
  await page.screenshot({ path: testInfo.outputPath('drive-reconnect-phone.png') });
  await connect.click();
  await expect(synced).toBeVisible();
  expect(await geometry()).toEqual(before);
  expect(prompts.at(-1)).toEqual({ configured: 'select_account', requested: 'select_account', clicked: true });

  driveHTTP = 401;
  await addPassage(page, 'She adjusted the lantern.');
  await expect(driveError).toBeVisible();
  expect(await authorizationCache()).toBeUndefined();
  driveHTTP = 0;
  await connect.click();
  await expect(synced).toBeVisible();
  await settings(page);
  await dialog.getByRole('button', { name: 'Disconnect this device' }).click();
  await closeSettings();
  expect(await authorizationCache()).toBeUndefined();
  await lock();
  await unlock();
  await expect(header.getByRole('status', { name: 'Saved on this device' })).toBeVisible();
  expect(prompts.map(({ requested }) => requested)).toEqual(['select_account', 'none', 'select_account', 'select_account']);

  await settings(page);
  await dialog.getByRole('button', { name: 'Connect Google Drive', exact: true }).click();
  await expect(dialog.getByText('Synced', { exact: true })).toBeVisible();
  await closeSettings();
  await lock();
  await expireToken();
  closeSilentPopup = false;
  await unlock();
  await expect(synced).toBeVisible();
  expect(prompts.map(({ requested }) => requested)).toEqual([
    'select_account', 'none', 'select_account', 'select_account', 'select_account', 'none',
  ]);
  expect(prompts.every(({ configured, requested }) => configured === requested)).toBe(true);
});

test('Sync diagnostics follows the actual receipt and leaves storage, Drive and ordinary diagnostics idle during inspection', async ({ page, context }, testInfo) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  const fixture = new DriveFixture();
  await routes(page, fixture);
  await page.addInitScript(() => {
    const inspect = { transactions: 0, clipboard: '' };
    Object.assign(window, { inspect });
    const transaction = IDBDatabase.prototype.transaction;
    const tracked = function (this: IDBDatabase, ...args: Parameters<typeof transaction>) {
      inspect.transactions++;
      return transaction.apply(this, args);
    };
    IDBDatabase.prototype.transaction = tracked;
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (value: string) => { inspect.clipboard = value; },
    } });
  });
  const inspected = () => page.evaluate(() => (window as unknown as { inspect: { transactions: number; clipboard: string } }).inspect);
  const openPanel = async (name: string) => {
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name, exact: true }).click();
  };
  const close = async () => page.getByRole('button', { name: 'Close dialog' }).click();
  const story = async (title: string) => {
    await page.getByRole('button', { name: 'New story', exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Create story', exact: true }).click();
    await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
    await expect(page.getByLabel('Story draft')).toBeVisible();
  };
  await page.route('https://api.venice.ai/api/v1/chat/completions', async route => {
    const request = route.request().postDataJSON();
    const content = 'Synthetic diagnostic passage';
    await route.fulfill(request.stream ? {
      contentType: 'text/event-stream',
      body: 'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n',
    } : { json: { choices: [{ message: { content: request.max_tokens === 1024 ? '{"sceneCuts":[]}' : '{"reply":"A quiet beat for the next passage."}' }, finish_reason: 'stop' }] } });
  });
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await story('Closed title canary');
  await page.getByRole('button', { name: 'Open library' }).click();
  await story('Current title canary');
  await openPanel('Settings');
  await page.getByLabel('API key', { exact: true }).fill('provider-key-canary');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  await page.getByLabel('Story draft').fill('Write a private draft canary');
  await page.getByLabel('Story draft').press('Control+Enter');
  await expect(page.getByText('A quiet beat for the next passage.')).toBeVisible();
  const copyOrdinary = async () => {
    await openPanel('Diagnostics');
    // A visible reaction can precede its optional derived save and final timing.
    await expect(page.getByRole('dialog', { name: 'Diagnostics' }).getByText('Action to local outcome', { exact: true })).toHaveCount(3);
    await page.getByRole('button', { name: 'Copy redacted' }).click();
    await expect.poll(async () => (await inspected()).clipboard).toContain('narrative');
    const ordinary = (await inspected()).clipboard;
    await close();
    return ordinary;
  };
  const ordinary = await copyOrdinary();
  const opts = await settings(page);
  await opts.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(opts.getByText('Synced', { exact: true })).toBeVisible();
  await close();
  fixture.lose = 'after';
  await addPassage(page, 'Another saved passage canary');
  const attention = page.getByRole('button', { name: 'Uncertain publication', exact: true });
  await expect(attention).toBeVisible();
  const attempted = fixture.events.filter(event => event.method === 'POST').at(-1)!;
  const geometry = () => page.locator('.app-header, .workspace, .composer').evaluateAll(nodes =>
    nodes.map(element => { const box = element.getBoundingClientRect(); return [box.y, box.height]; }));
  const before = { geometry: await geometry(), transactions: (await inspected()).transactions, requests: fixture.events.length };
  await attention.click();

  const dialog = page.getByRole('dialog', { name: 'Sync diagnostics' });
  const dialogGeometry = () => dialog.locator('.dialog-heading, .sync-overview, .sync-toolbar, .sync-body, .sync-footer').evaluateAll(nodes =>
    nodes.map(element => { const box = element.getBoundingClientRect(); return [box.y, box.height]; }));
  const evidence = dialog.getByRole('region', { name: 'Causal evidence' });
  await expect(evidence.getByText('Drive publication · Uncertain')).toBeVisible();
  await expect(evidence.getByText('Outbox · Queued')).toBeVisible();
  await expect(evidence.getByText('Receipt verification · Started')).toBeVisible();
  await expect(dialog.getByText('0 queued · 1 uncertain', { exact: true })).toBeVisible();
  const localStorage = dialog.getByRole('region', { name: 'Local sync storage' });
  await expect(localStorage.getByText(/\d+.*logical/)).toBeVisible();
  await expect(localStorage.getByText(/1 · 0 queued · 1 uncertain/)).toBeVisible();
  const desktopDialog = await dialogGeometry();
  await page.screenshot({ path: testInfo.outputPath('desktop-sync-diagnostics-light.png') });
  await dialog.getByRole('button', { name: 'All in scope' }).click();
  await dialog.getByLabel('Stream scope').selectOption('all');
  await expect(dialog.getByText('Closed title canary · Closed')).toBeVisible();
  await dialog.getByLabel('Filter results').selectOption('attention');
  const list = dialog.getByRole('region', { name: 'Events in scope' });
  await list.getByRole('button').filter({ hasText: 'Drive publication' }).filter({ hasText: 'Uncertain' }).click();
  await dialog.getByRole('button', { name: 'Copy report' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Report copied' })).toBeVisible();
  const raw = (await inspected()).clipboard;
  const report = JSON.parse(raw);
  expect(report).toMatchObject({ schemaVersion: 1, scope: 'all', resultFilter: 'attention', filtered: true,
    overview: { uncertain: 1, localSyncStorage: { outboxBytes: expect.any(Number), protectedPacks: 4, measuredPacks: 4 },
      transfer: { partial: true, uploadedObjects: expect.any(Number), requests: expect.any(Number) } } });
  expect(report.selectedChain).toEqual(expect.arrayContaining([
    expect.objectContaining({ phase: 'queue', outcome: 'queued' }),
    expect.objectContaining({ phase: 'publish', outcome: 'started' }),
    expect.objectContaining({ phase: 'publish', outcome: 'uncertain', httpStatus: 503 }),
  ]));
  expect(report.selectedChain.map((entry: { sequence: number }) => entry.sequence)).toEqual(
    report.selectedChain.map((entry: { sequence: number }) => entry.sequence).sort((a: number, b: number) => a - b));
  for (const canary of ['Closed title canary', 'Current title canary', 'Synthetic diagnostic passage',
    'Another saved passage canary', 'provider-key-canary', 'fixture-browser', attempted.file, 'https://www.googleapis.com']) {
    expect(raw).not.toContain(canary);
  }
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download JSON' }).click();
  expect(await readFile((await (await downloaded).path())!, 'utf8')).toBe(raw);
  expect(await dialogGeometry()).toEqual(desktopDialog);
  await close();
  expect(await geometry()).toEqual(before.geometry);
  expect((await inspected()).transactions).toBe(before.transactions);
  expect(fixture.events).toHaveLength(before.requests);
  expect(await copyOrdinary()).toBe(ordinary);

  const retry = await settings(page);
  await retry.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(retry.getByText('Synced', { exact: true })).toBeVisible();
  expect(fixture.events.filter(event => event.method === 'POST' && event.file === attempted.file)).toHaveLength(1);
  await close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const mobileGeometry = await geometry();
  await openPanel('Settings');
  const settingsNav = page.getByRole('navigation', { name: 'Settings sections' });
  await expect(settingsNav.getByRole('separator')).toBeVisible();
  await settingsNav.getByRole('button', { name: 'Sync diagnostics', exact: true }).click();
  await expect(dialog).toBeVisible();
  const mobileDialog = await dialogGeometry();
  await page.screenshot({ path: testInfo.outputPath('phone-sync-streams-dark.png') });
  await dialog.getByRole('button', { name: /2\.1 Story & author decisions/ }).click();
  const events = dialog.getByRole('region', { name: 'Events in scope' });
  await expect(events).toBeVisible();
  await events.getByRole('button').filter({ hasText: 'Receipt verification' }).filter({ hasText: 'Verified' }).click();
  await expect(dialog.getByRole('button', { name: 'Back to log' })).toBeFocused();
  await expect(evidence.getByText('Receipt verification · Verified')).toBeVisible();
  await expect(evidence.getByText('Drive publication · Uncertain')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('phone-sync-diagnostics-dark.png') });
  await page.keyboard.press('Escape');
  await expect(events).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Receipt verification.*Verified/ })).toBeFocused();
  expect(await dialogGeometry()).toEqual(mobileDialog);
  await close();
  expect(await geometry()).toEqual(mobileGeometry);

  await openPanel('Sync diagnostics');
  await context.setOffline(true);
  await expect(dialog.getByRole('region', { name: 'Sync overview' }).getByText('Offline', { exact: true })).toBeVisible();
  await expect(dialog.locator('.sync-stream').getByText('Synced', { exact: true })).toHaveCount(0);
  await close();
  await context.setOffline(false);
});

test('dirty unlock verifies the uncertain file and drains saved work without hydrating unrelated stories', async ({ page }, testInfo) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  const fixture = new DriveFixture();
  await routes(page, fixture);
  let unavailable = false;
  await page.route('https://www.googleapis.com/**', route => unavailable ? route.fulfill({ status: 503 }) : route.fallback());
  let authorizations = 0;
  page.on('request', request => { if (request.url() === 'https://accounts.google.com/gsi/client') authorizations++; });
  await page.addInitScript(() => {
    Object.defineProperties(navigator.storage, {
      estimate: { value: async () => ({ usage: 94 * 1024 ** 2, quota: 100 * 1024 ** 2 }) },
      persisted: { value: async () => false },
      persist: { value: async () => true },
    });
  });
  const header = page.locator('.app-header');
  const status = (name: string) => header.getByRole('status', { name, exact: true });
  const create = async (title: string) => {
    await page.getByRole('button', { name: 'New story', exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Create story', exact: true }).click();
    await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
    await expect(page.getByLabel('Story draft')).toBeVisible();
  };
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await create('Unrelated closed story');
  await addPassage(page, 'The other story stays closed.');
  await page.getByRole('button', { name: 'Open library' }).click();
  await create('Offline story');
  await addPassage(page, 'The first saved passage.');
  const geometry = () => page.locator('.app-header, .pane-heading:visible, .reading:visible, .composer:visible')
    .evaluateAll(nodes => nodes.map(node => { const { y, height } = node.getBoundingClientRect(); return [y, height]; }));
  const before = await geometry();
  await expect(page.getByText(/Local storage is nearly full/)).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss storage warning' }).click();
  expect(await geometry()).toEqual(before);
  const dialog = await settings(page);
  await dialog.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(dialog.getByText('Synced', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  fixture.lose = 'after';
  await addPassage(page, 'This upload reaches Drive but its response is lost.');
  await expect(header.getByRole('button', { name: 'Uncertain publication' })).toBeVisible();
  const uncertain = fixture.events.filter(event => event.method === 'POST').at(-1)!;
  expect(uncertain.slot).toMatch(/^2\.1\//);
  unavailable = true;
  await addPassage(page, 'A later passage stays on this device until reconnect.');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Lock vault' }).click();
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();

  unavailable = false;
  fixture.events.length = 0;
  const beforeUnlock = authorizations;
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(status('Synced')).toBeVisible();
  expect(authorizations).toBe(beforeUnlock);
  expect(fixture.events.filter(event => event.method === 'POST').map(event => event.slot)).toEqual([uncertain.slot]);
  expect(fixture.events.filter(event => event.method === 'media').map(event => event.file)).toEqual([uncertain.file]);
  expect(fixture.events.filter(event => event.method === 'list' && event.slot?.startsWith('2.')).map(event => event.slot)).toEqual([uncertain.slot]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: testInfo.outputPath('phone-storage-pressure-dark.png') });
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Sync diagnostics', exact: true }).click();
  const storage = page.getByRole('region', { name: 'Local sync storage' });
  await expect(storage.getByText('94.0 MiB / 100.0 MiB estimated')).toBeVisible();
  await expect(storage.getByText('6.0 MiB estimated', { exact: true })).toBeVisible();
  await expect(storage.getByText('granted', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('phone-local-sync-storage-dark.png') });
  await page.getByRole('dialog', { name: 'Sync diagnostics' }).getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByText('A later passage stays on this device until reconnect.')).toBeVisible();
});

test('Chromium quota exhaustion leaves saved writing exportable, with unsaved input and receipts intact', async ({ page, context }, testInfo) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  test.setTimeout(65_000);
  const fixture = new DriveFixture();
  await routes(page, fixture);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'estimate', { value: async () => ({ usage: 2_800_000, quota: 1_179_331_000_000 }) });
  });
  let unavailable = false;
  await page.route('https://www.googleapis.com/**', route => unavailable ? route.fulfill({ status: 503 }) : route.fallback());
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Quota recovery');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await addPassage(page, 'An opening saved before syncing.');
  const driveData = await settings(page);
  const driveStatus = driveData.getByRole('status', { name: 'Drive status' });
  await driveData.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(driveStatus).toHaveText('Synced');
  await driveData.getByRole('button', { name: 'Close dialog' }).click();

  fixture.lose = 'after';
  const attempted = 'The first saved update reached Drive, and its response was lost.';
  await addPassage(page, attempted);
  await expect(page.getByRole('button', { name: 'Uncertain publication' })).toBeVisible();
  const receipt = fixture.events.filter(event => event.method === 'POST').at(-1)!;
  unavailable = true;
  const queued = 'A second saved passage is waiting on this device. ' + 'Pebbles shifted. '.repeat(4000);
  await addPassage(page, queued.trim());

  const cdp = await context.newCDPSession(page);
  const origin = new URL(page.url()).origin;
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 1 });
  // Chromium can reuse its pre-override IndexedDB space estimate for 30 seconds.
  await new Promise(resolve => setTimeout(resolve, 31_000));
  const geometry = () => page.locator('.app-header, .pane-heading:visible, .reading:visible, .composer:visible')
    .evaluateAll(nodes => nodes.map(node => { const { y, height } = node.getBoundingClientRect(); return [y, height]; }));
  const before = await geometry();
  const unsaved = 'An unsaved passage the writer can still copy.';
  await page.getByRole('button', { name: 'Add passage', exact: true }).click();
  const passage = page.getByRole('dialog', { name: 'Add passage' });
  await passage.locator('textarea').fill(unsaved);
  await passage.getByRole('button', { name: 'Save passage' }).click();
  await expect(passage.getByRole('alert')).toContainText('This change could not be saved because the browser reported a storage limit.');
  await expect(passage.locator('textarea')).toHaveValue(unsaved);
  await passage.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(passage).toBeHidden();
  expect(await geometry()).toEqual(before);
  await page.screenshot({ path: testInfo.outputPath('quota-recovery-desktop.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy unsaved input…' }).click();
  const recovery = page.getByRole('dialog', { name: 'Unsaved input' });
  await expect(recovery.getByLabel('Recovery text')).toHaveValue(`Passage\n${unsaved}`);
  await recovery.getByRole('button', { name: 'Copy text' }).click();
  await expect(recovery.getByRole('status')).toHaveText('Copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Passage\n${unsaved}`);
  await recovery.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('button', { name: 'Back up saved writing…' }).click();
  await expect(driveData.getByLabel('Back up only data saved on this device')).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('quota-backup-phone.png') });
  await driveData.getByLabel('Backup passphrase', { exact: true }).fill(backupPassword);
  await driveData.getByLabel('Confirm backup passphrase', { exact: true }).fill(backupPassword);
  const requestCount = fixture.events.length;
  const download = page.waitForEvent('download');
  await driveData.getByRole('button', { name: 'Download encrypted backup' }).click();
  const path = (await (await download).path())!;
  const [saved] = await decodeTransfer(new Blob([new Uint8Array(await readFile(path))]), backupPassword);
  expect(saved.turns.map(turn => turn.prose)).toEqual(['An opening saved before syncing.', attempted, queued.trim()]);
  expect(fixture.events).toHaveLength(requestCount);

  unavailable = false;
  fixture.events.length = 0;
  await driveData.getByRole('button', { name: 'Sync now' }).click();
  await expect(driveData.getByText(/Drive could not save the upload receipt/)).toBeVisible();
  await expect(driveStatus).toHaveText('Uncertain publication');
  expect(fixture.events.filter(event => event.method === 'media' && event.file === receipt.file)).toHaveLength(1);
  expect(fixture.events.filter(event => event.method === 'POST')).toHaveLength(0);

  await cdp.send('Storage.overrideQuotaForOrigin', { origin });
  await driveData.getByRole('button', { name: 'Sync now' }).click();
  await expect(driveStatus).toHaveText('Pending remote refresh');
  expect(fixture.events.filter(event => event.method === 'media' && event.file === receipt.file)).toHaveLength(2);
  expect(fixture.events.filter(event => event.method === 'POST').map(event => event.slot)).toEqual([receipt.slot]);
  expect(fixture.events.filter(event => event.method === 'POST').some(event => event.file === receipt.file)).toBe(false);
  await driveData.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Retry edit' }).click();
  await expect(page.getByText(unsaved, { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Synced', exact: true })).toBeVisible();
  await expect(page.getByText(/Local storage is nearly full/)).toHaveCount(0);
});
