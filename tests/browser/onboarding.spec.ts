import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { DriveFixture } from '../driveFixture';
import { initialGlobals, newSource } from '../../src/domain';
import { encodeTransfer } from '../../src/transfer';

const password = 'synthetic onboarding vault';
const testPrompt = [{ role: 'user', content: 'This is a connection test.\nReturn only this JSON object:\n{"status":"ok"}' }];
const success = { choices: [{ message: { content: '<think>fixture</think>{"status":"ok"}' }, finish_reason: 'stop' }] };
const menu = (page: Page) => page.getByLabel('App menu');
const guide = (page: Page) => page.getByRole('dialog', { name: 'Guide', exact: true });
const gettingStarted = (page: Page) => page.getByRole('dialog', { name: 'Getting started' });
const status = (page: Page) => page.getByRole('status', { name: 'AI connection test result' });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function createVault(page: Page) {
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await press(page, 'Create vault');
  await expect(gettingStarted(page).getByRole('heading', { name: 'Welcome to Private Fiction' })).toBeVisible();
}

async function unlockVault(page: Page) {
  await page.getByLabel('Vault passphrase').fill(password);
  await press(page, 'Unlock');
  await expect(gettingStarted(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
}

async function openMenu(page: Page, action: string) {
  await menu(page).click();
  await press(page, action);
}

async function newEntry(page: Page, title: string, kind = 'story') {
  await press(page, kind === 'project' ? 'New story generator' : 'New story');
  await page.getByLabel('Title', { exact: true }).fill(title);
  await press(page, kind === 'project' ? 'Create generator' : 'Create story');
  if (kind === 'story') await press(page, 'Start writing');
  await expect(page.getByLabel(kind === 'story' ? 'Story draft' : 'Brainstorm draft')).toBeVisible();
}

test('provider reading opens separately and keeps unsubmitted connection fields', async ({ page, context }) => {
  const external: string[] = [];
  await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await createVault(page);
  await press(page, 'Get started');
  const provider = page.getByLabel('Provider', { exact: true });
  const model = page.getByLabel('Model ID');
  const key = page.getByLabel('API key', { exact: true });
  await provider.selectOption('openrouter');
  await page.getByText('Endpoint and model ID', { exact: true }).click();
  await model.fill('synthetic/test-model');
  await key.fill('synthetic-unsaved-key');
  await page.getByText('Help with costs, models and connection tests', { exact: true }).click();
  for (const [label, slug] of [['How much does AI writing cost?', 'cost'], ['Choosing an AI model', 'models']]) {
    const link = gettingStarted(page).getByRole('link', { name: `${label} (opens in a new tab)`, exact: true });
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(await link.evaluate(node => node.closest('form'))).toBeNull();
    await link.focus();
    const opened = page.waitForEvent('popup');
    await link.press('Enter');
    const article = await opened;
    await expect(article).toHaveURL(new RegExp(`/about/${slug}/$`));
    expect(await article.evaluate(() => [document.referrer, window.opener])).toEqual(['', null]);
    await article.close();
    await page.bringToFront();
    await expect(link).toBeFocused();
    await expect(provider).toHaveValue('openrouter');
    await expect(model).toHaveValue('synthetic/test-model');
    await expect(key).toHaveValue('synthetic-unsaved-key');
  }
  expect(external).toEqual([]);
});

test('the preview presents the situation choices and parcel example offline', async ({ page, context }, testInfo) => {
  await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => route.abort());
  await page.goto('/');
  await context.setOffline(true);
  const trigger = page.getByRole('button', { name: 'Guide', exact: true });
  const preview = guide(page);
  const chapter = 'Ideas and situations';
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 790 });
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await trigger.press('Enter');
      await preview.getByRole('button', { name: chapter, exact: true }).press('Enter');
      await expect(preview.getByRole('heading', { name: chapter })).toBeFocused();
      await expect(preview.getByRole('link', { name: /How story memory works/ })).toHaveAttribute('href', '/about/story-memory/');
      const list = preview.getByRole('list').filter({ hasText: 'When the situation changes' });
      await expect(list.getByRole('listitem')).toHaveCount(6);
      await expect(list.getByText('Upcoming situation… → Describe when', { exact: true })).toBeVisible();
      const example = preview.locator('.guide-example');
      await expect(example.getByRole('heading', { name: 'Try it with a hidden parcel' })).toBeVisible();
      await expect(example.getByText('When Ada returns to her childhood bedroom.', { exact: false })).toBeVisible();
      await expect(example.getByText('Activate automatically when this condition is met', { exact: true })).toBeVisible();
      await example.scrollIntoViewIfNeeded();
      expect(await preview.locator('.guide-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`ideas-preview-${width}-${theme}.png`) });
      await preview.getByRole('button', { name: 'Contents', exact: true }).press('Enter');
      await expect(preview.getByRole('heading', { name: 'Private Fiction Guide' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
  }
});

test('onboarding saves only the chosen connection, keeps drafts on Back, and preserves theme through a save retry', async ({ page }) => {
  const calls: { url: string; authorization?: string; body: Record<string, unknown> }[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    const request = route.request();
    if (!request.url().endsWith('/chat/completions')) return route.abort();
    calls.push({ url: request.url(), authorization: request.headers()['authorization'], body: request.postDataJSON() });
    const json = request.url().includes('openrouter') ? { choices: [{ message: { content: '{"status":"wrong"}' } }] } : success;
    await route.fulfill({ json });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await createVault(page);
  await press(page, 'Get started');
  const model = page.getByLabel('Model ID');
  const provider = page.getByLabel('Provider', { exact: true });
  const key = page.getByLabel('API key', { exact: true });
  await expect(model).toHaveValue('google-gemma-4-31b-it');
  await page.getByText('Get a key from Venice', { exact: true }).click();
  await page.getByText('Endpoint and model ID', { exact: true }).click();
  await expect(page.getByText('Inference Only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save & continue' })).toBeDisabled();
  await model.fill('  venice/Custom-ID  ');
  await expect(key).toHaveAttribute('type', 'password');
  await key.fill(' synthetic-venice ');
  await press(page, 'Back');
  await press(page, 'Get started');
  await expect(model).toHaveValue('  venice/Custom-ID  ');
  await expect(key).toHaveValue(' synthetic-venice ');
  await press(page, 'Test');
  await expect(status(page)).toHaveText('Connection and JSON response verified.');
  await press(page, 'Switch to dark theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(status(page)).toHaveText('Connection and JSON response verified.');

  await page.getByText('Get a key from Venice', { exact: true }).click();
  await page.getByText('Endpoint and model ID', { exact: true }).click();
  await provider.selectOption('openrouter');
  await expect(status(page)).toBeEmpty();
  await expect(model).toHaveValue('google/gemma-4-31b-it');
  await expect(page.getByText(/regular inference API key/)).toBeVisible();
  await key.fill('synthetic-openrouter');
  await press(page, 'Test');
  await expect(status(page)).toHaveText('Connected, but the model did not return the expected JSON.');
  await provider.selectOption('huggingface');
  await expect(model).toHaveValue('google/gemma-4-31B-it');
  await expect(page.getByText('Make calls to Inference Providers')).toBeVisible();
  const token = page.getByRole('link', { name: 'Create a Hugging Face token' });
  await expect(token).toHaveAttribute('href', 'https://huggingface.co/settings/tokens');
  await expect(token).toHaveAttribute('target', '_blank');
  await expect(token).toHaveAttribute('rel', 'noopener noreferrer');
  await key.fill('synthetic-hf');
  await press(page, 'Test');
  await expect(status(page)).toHaveText('Connection and JSON response verified.');
  await provider.selectOption('venice');
  await expect(model).toHaveValue('  venice/Custom-ID  ');
  await expect(key).toHaveValue(' synthetic-venice ');
  await expect(status(page)).toBeEmpty();

  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === '1') {
        IDBObjectStore.prototype.put = original;
        throw new DOMException('synthetic storage failure', 'QuotaExceededError');
      }
      return original.call(this, value, key);
    };
  });
  await press(page, 'Save & continue');
  await expect(gettingStarted(page).getByRole('alert')).toContainText('storage limit');
  await expect(model).toHaveValue('  venice/Custom-ID  ');
  await press(page, 'Save & continue');
  await expect(gettingStarted(page).getByRole('heading', { name: 'Your stories, on all your devices' })).toBeVisible();
  await press(page, 'Skip Drive');
  await expect(page.getByRole('heading', { name: 'Writing your story' })).toBeVisible();
  await press(page, 'Contents');
  await press(page, 'Story Builder');
  await expect(gettingStarted(page).getByRole('heading', { name: 'Begin with a question' })).toBeVisible();
  await press(page, 'Choose how to start');
  await expect(gettingStarted(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New story', exact: true })).toBeFocused();

  await page.reload();
  await unlockVault(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openMenu(page, 'Settings');
  await expect(model).toHaveValue('venice/Custom-ID');
  await expect(page.getByRole('button', { name: 'Configured · Replace' })).toBeVisible();
  await expect(key).toHaveCount(0);
  await provider.selectOption('openrouter');
  await expect(key).toHaveValue('');
  await provider.selectOption('huggingface');
  await key.fill('synthetic-hf-saved');
  await press(page, 'Save settings');
  await openMenu(page, 'Settings');
  await provider.selectOption('venice');
  await expect(page.getByRole('button', { name: 'Configured · Replace' })).toBeVisible();
  await press(page, 'Configured · Replace');
  await expect(key).toHaveValue('');
  const atRest = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('private-fiction-v2-local');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction('records').objectStore('records').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return JSON.stringify([records, { ...localStorage }, { ...sessionStorage }]);
  });
  expect(atRest).not.toMatch(/synthetic-venice|synthetic-hf-saved/);
  expect(calls.map(({ url, authorization, body }) => [url, authorization, body.model])).toEqual([
    ['https://api.venice.ai/api/v1/chat/completions', 'Bearer synthetic-venice', 'venice/Custom-ID'],
    ['https://openrouter.ai/api/v1/chat/completions', 'Bearer synthetic-openrouter', 'google/gemma-4-31b-it'],
    ['https://router.huggingface.co/v1/chat/completions', 'Bearer synthetic-hf', 'google/gemma-4-31B-it'],
  ]);
  for (const { body } of calls) expect(body).toMatchObject({ stream: false, max_tokens: 128, messages: testPrompt });
});

test('editing, cancelling, skipping and locking fence a pending connection test', async ({ page }) => {
  const replies: (() => void)[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().endsWith('/chat/completions')) return route.abort();
    await new Promise<void>(resolve => replies.push(resolve));
    await route.fulfill({ json: success }).catch(() => {});
  });
  await page.clock.install();
  await createVault(page);
  await press(page, 'Get started');
  const key = page.getByLabel('API key', { exact: true });
  const startTest = async (n: number) => {
    await page.getByRole('button', { name: 'Test', exact: true }).evaluate(button => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect.poll(() => replies.length).toBe(n);
    await expect(page.getByRole('button', { name: 'Testing…' })).toBeDisabled();
  };
  await key.fill('synthetic-pending');
  await startTest(1);
  await page.getByText('Endpoint and model ID', { exact: true }).click();
  await page.getByLabel('Model ID').fill('changed-while-pending');
  replies[0]();
  await expect(status(page)).toBeEmpty();
  await startTest(2);
  await press(page, 'Cancel test');
  replies[1]();
  await expect(status(page)).toHaveText('Test cancelled.');
  await startTest(3);
  await press(page, 'Skip');
  replies[2]();
  await press(page, 'Back');
  await expect(key).toHaveValue('');
  await expect(status(page)).toBeEmpty();
  await key.fill('synthetic-close');
  await startTest(4);
  await page.keyboard.press('Escape');
  replies[3]();
  await expect(gettingStarted(page)).toHaveCount(0);

  await openMenu(page, 'Settings');
  await expect(key).toHaveValue('');
  await page.getByLabel('Lock after inactivity').selectOption('1');
  await press(page, 'Save settings');
  await openMenu(page, 'Guide');
  await press(page, 'Connect an AI provider');
  await key.fill('synthetic-lock');
  await startTest(5);
  await page.clock.fastForward(61_000);
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
  replies[4]();
  await unlockVault(page);
  await openMenu(page, 'Settings');
  await expect(key).toHaveValue('');
  await expect(status(page)).toBeEmpty();
  expect(replies).toHaveLength(5);
});

test('Guide preserves the writing workspace, grouped menus and origin focus', async ({ page, context }, testInfo) => {
  const external: string[] = [];
  await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => {
    external.push(route.request().url());
    return route.abort();
  });
  await createVault(page);
  await press(page, 'Skip for now');
  await expect(page.getByRole('button', { name: 'New story', exact: true })).toBeFocused();
  const groups = () => page.locator('.app-menu .menu-group').evaluateAll(items =>
    items.map(group => [...group.querySelectorAll('button')].map(button => button.textContent?.trim())));
  const app = ['Settings', 'Guide', 'Discover Private Fiction'];
  const maintenance = ['Diagnostics', 'Sync diagnostics'];
  await menu(page).press('Enter');
  expect(await groups()).toEqual([app, maintenance, ['Lock vault']]);
  await expect(page.locator('.menu-items button svg[aria-hidden="true"]')).toHaveCount(app.length + maintenance.length + 1);
  await menu(page).press('Escape');
  await expect(menu(page)).toBeFocused();
  await newEntry(page, 'The clock tower');
  const story = page.getByLabel('Story draft');
  await story.fill('The light flickered.');
  await page.getByTestId('story-pane').locator('.submit').click();
  const error = page.getByRole('alert').filter({ hasText: 'Connect your AI provider to get a reply' });
  const errorGuide = error.getByRole('button', { name: 'Guide' });
  await errorGuide.click();
  await expect(guide(page).getByRole('heading', { name: 'Connect your AI' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(errorGuide).toBeFocused();
  await expect(story).toHaveValue('The light flickered.');
  await press(page, 'Dismiss notice');

  const coauthor = page.getByLabel('Writing Coauthor draft');
  await coauthor.fill('Hold on the empty doorway.');
  const reading = page.getByTestId('story-pane').locator('.reading');
  await press(page, 'Add passage');
  await page.getByLabel('Passage', { exact: true }).fill('The staircase was quiet.\n\n'.repeat(100));
  await press(page, 'Save passage');
  await expect(reading).toContainText('The staircase was quiet.');
  await reading.evaluate(element => { element.scrollTop = 180; });
  const scrollTop = await reading.evaluate(element => element.scrollTop);
  await menu(page).click();
  expect(await groups()).toEqual([app, ['Rename', 'Story setup…', 'POV & agency', 'Fork / Save as…', 'Create story generator'],
    ['Optimize story storage', ...maintenance], ['Remove from library'], ['Lock vault']]);
  await press(page, 'Guide');
  await expect(guide(page).getByRole('heading', { name: 'Private Fiction Guide' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('guide-desktop-light.png') });
  await press(page, 'Switch to dark theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: testInfo.outputPath('guide-desktop-dark.png') });
  await press(page, 'Meet your Coauthor');
  await expect(guide(page)).toContainText('Coauthor discussion is noncanonical, but it influences the story.');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeFocused();
  await expect(story).toHaveValue('The light flickered.');
  await expect(coauthor).toHaveValue('Hold on the empty doorway.');
  expect(await reading.evaluate(element => element.scrollTop)).toBe(scrollTop);

  await openMenu(page, 'POV & agency');
  const editor = page.getByRole('dialog', { name: 'POV & agency' });
  await editor.getByLabel('Narrative voice').selectOption('alternating-fixed');
  await editor.getByLabel('Tense').selectOption('past');
  const examples = editor.getByRole('button', { name: 'Narrative voice examples' });
  await examples.press('Space');
  const voice = page.getByRole('dialog', { name: 'Narrative voice examples' });
  await expect(voice.getByRole('heading', { name: 'Alternating first person — Fixed AI character' })).toBeVisible();
  await expect(voice).toContainText('even if you change to another author-controlled character');
  await voice.getByLabel('Example').selectOption('shared-first');
  await expect(voice).toContainText('From where I stood');
  await page.keyboard.press('Escape');
  await expect(voice).toHaveCount(0);
  await expect(examples).toBeFocused();
  await expect(editor.getByLabel('Narrative voice')).toHaveValue('alternating-fixed');
  await expect(editor.getByLabel('Tense')).toHaveValue('past');
  await page.keyboard.press('Escape');
  await openMenu(page, 'POV & agency');
  await expect(editor.getByLabel('Narrative voice')).toHaveValue('third');
  await page.keyboard.press('Escape');

  await press(page, 'Open library');
  await press(page, 'Import PF archive');
  const legacy = newSource('A saved first-person story', 'story', initialGlobals().settings);
  legacy.partnership.voice = 'first';
  const importer = page.getByRole('dialog', { name: 'Import PF archive' });
  await importer.getByLabel('Story archive').setInputFiles({
    name: 'legacy-voice.json', mimeType: 'application/json', buffer: Buffer.from(encodeTransfer({ source: legacy })),
  });
  await importer.getByRole('button', { name: 'Import story' }).click();
  await openMenu(page, 'POV & agency');
  await expect(editor.getByLabel('Narrative voice')).toHaveValue('first');
  await examples.click();
  await expect(voice).toContainText('This saved preset follows the selected first-person perspective');
  await voice.getByLabel('Example').selectOption('third');
  await press(page, 'Done');
  await expect(editor.getByLabel('Narrative voice')).toHaveValue('first');
  await page.keyboard.press('Escape');

  await press(page, 'Open library');
  await newEntry(page, 'Clock tower generator', 'project');
  await menu(page).click();
  expect(await groups()).toEqual([app, ['Rename', 'Story settings…', 'Save as / Duplicate…'],
    maintenance, ['Remove from library'], ['Lock vault']]);
  await press(page, 'Guide');
  await expect(guide(page).getByRole('heading', { name: 'Private Fiction Guide' })).toBeVisible();
  await press(page, 'Close');
  await expect(page.getByLabel('Brainstorm draft')).toBeVisible();
  expect(external).toEqual([]);

  const reader = await context.newPage();
  await reader.goto('/');
  await unlockVault(reader);
  await expect(reader.getByRole('status', { name: 'Read-only tab' })).toBeVisible();
  for (const action of ['Import PF archive', 'New story', 'New story generator']) {
    await expect(reader.getByRole('button', { name: action, exact: true })).toBeDisabled();
  }
  await openMenu(reader, 'Guide');
  await press(reader, 'POV and agency');
  await expect(guide(reader)).toContainText('Voice determines how the narrative is told.');
  await press(reader, 'Back');
  await press(reader, 'Connect an AI provider');
  await expect(reader.getByLabel('Provider', { exact: true })).toBeDisabled();
  await expect(reader.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
  await expect(reader.getByRole('button', { name: /Switch to .* theme/ })).toBeDisabled();
  await press(reader, 'Skip');
  await expect(guide(reader).getByRole('heading', { name: 'Private Fiction Guide' })).toBeVisible();
  expect(external).toEqual([]);
});

test('Drive setup lets the writer continue during first sync and leaves a restored vault at Library', async ({ page, browser }) => {
  test.skip(!process.env.VITE_GOOGLE_DRIVE_CLIENT_ID, 'Requires the synthetic OAuth client ID in the production build');
  const fixture = new DriveFixture();
  let oauthRequests = 0;
  let pauseSync: (() => void) | undefined;
  let released = false;
  async function intercept(target: Page, initiallyCancel: boolean) {
    await target.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => route.abort());
    await target.route('https://accounts.google.com/gsi/client', route => {
      oauthRequests++;
      return route.fulfill({ contentType: 'application/javascript', body: `
        let attempts = 0;
        window.google = {accounts:{oauth2:{initTokenClient: o => ({requestAccessToken: ({prompt}) => {
          if (o.scope !== 'https://www.googleapis.com/auth/drive.appdata') throw new Error('Unexpected scope');
          if (${initiallyCancel} && ++attempts === 1) o.error_callback({type:'popup_closed'});
          else o.callback({access_token:'fixture-onboarding',expires_in:3600,scope:o.scope});
        }})}}};` });
    });
    await target.route('https://www.googleapis.com/**', async route => {
      const request = route.request();
      if (!released && new URL(request.url()).searchParams.get('q')?.includes("value='3'")) {
        await new Promise<void>(resolve => { pauseSync = resolve; });
      }
      await route.fulfill(await fixture.request(request.url(), request.method(), request.postData() ?? ''));
    });
  }
  await intercept(page, true);
  await createVault(page);
  await press(page, 'Get started');
  await press(page, 'Skip');
  expect(oauthRequests).toBe(0);
  expect(fixture.events).toHaveLength(0);
  const connect = gettingStarted(page).getByRole('button', { name: 'Connect Google Drive', exact: true });
  await connect.click();
  await expect(gettingStarted(page)).toContainText('Google sign-in closed before granting access.');
  await connect.click();
  await expect(gettingStarted(page).getByRole('status', { name: 'Drive status' })).toHaveText('Connected · Syncing…');
  await expect.poll(() => Boolean(pauseSync)).toBe(true);
  await press(page, 'Next');
  await press(page, 'Choose how to start');
  await expect(page.getByRole('status', { name: 'Syncing…', exact: true })).toBeVisible();
  released = true;
  pauseSync!();
  await expect(page.getByRole('status', { name: 'Synced', exact: true })).toBeVisible();
  expect(oauthRequests).toBe(1);

  const other = await browser.newContext({ baseURL: 'http://127.0.0.1:4197' });
  try {
    const restored = await other.newPage();
    await intercept(restored, false);
    await restored.goto('/');
    await press(restored, 'Open an existing Google Drive vault…');
    await press(restored, 'Choose Google account');
    await restored.getByLabel('Vault passphrase').fill(password);
    await press(restored, 'Unlock Drive vault');
    await expect(restored.getByRole('heading', { name: 'Library' })).toBeVisible();
    await expect(gettingStarted(restored)).toHaveCount(0);
    await openMenu(restored, 'Guide');
    await expect(guide(restored).getByRole('heading', { name: 'Private Fiction Guide' })).toBeVisible();
  } finally {
    await other.close();
  }
});

test.describe('phone-width Guide', () => {
  test.use({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, colorScheme: 'light' });

  test('works offline, fits a shortened viewport, and shows each narrative voice in both themes', async ({ page, context }, testInfo) => {
    const external: string[] = [];
    await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => {
      external.push(route.request().url());
      return route.abort();
    });
    await page.goto('/');
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await createVault(page);
    const capture = (name: string) => page.screenshot({ path: testInfo.outputPath(name + '.png') });
    await capture('welcome-light-320');
    await press(page, 'Switch to dark theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await capture('welcome-dark-320');
    await press(page, 'Get started');
    const form = gettingStarted(page);
    const key = form.getByLabel('API key', { exact: true });
    const save = form.getByRole('button', { name: 'Save & continue' });
    await form.getByLabel('Provider', { exact: true }).selectOption('huggingface');
    await key.fill('synthetic-offline');
    const setViewport = (height: number, offsetTop: number) => page.evaluate(({ height, offsetTop }) => {
      const viewport = visualViewport!;
      Object.defineProperties(viewport, {
        height: { value: height, configurable: true }, offsetTop: { value: offsetTop, configurable: true },
      });
      viewport.dispatchEvent(new Event('resize'));
    }, { height, offsetTop });
    await expect(key).toBeFocused();
    await setViewport(350, 170);
    await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
    const visible = async () => {
      const [field, button] = await Promise.all([key.boundingBox(), save.boundingBox()]);
      const body = await form.locator('.guide-content').boundingBox();
      return Boolean(field && button && body && field.y >= body.y && field.y + field.height <= body.y + body.height &&
        button.y + button.height <= 520 && button.height >= 44);
    };
    await expect.poll(visible).toBe(true);
    await setViewport(720, 0);
    await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
    await press(page, 'Test');
    await expect(status(page)).toHaveText('Could not reach the provider to complete the test. Try again.');
    await capture('provider-error-dark-320');
    await press(page, 'Switch to light theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(status(page)).toHaveText('Could not reach the provider to complete the test. Try again.');
    await capture('provider-error-light-320');
    await press(page, 'Skip');
    await expect(form.getByRole('status', { name: 'Drive status' })).toContainText('offline');
    await expect(form.getByRole('button', { name: 'Connect Google Drive' })).toBeDisabled();
    await press(page, 'Skip Drive');
    for (const heading of ['Writing your story', 'Meet your Coauthor', 'Ideas and situations', 'Brainstorm', 'Foundation and memory', 'POV and agency']) {
      await expect(form.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      if (heading === 'Writing your story') {
        const edit = form.getByRole('heading', { name: 'Revise the last reply' });
        await edit.scrollIntoViewIfNeeded();
        await expect(edit).toBeInViewport();
        for (const label of ['Revise', 'Edit', 'Retry', 'direct edit', 'Remove', 'Edit turn']) {
          await expect(form.getByText(label, { exact: true })).toBeVisible();
        }
      }
      if (heading === 'Ideas and situations') {
        const example = form.locator('.guide-example');
        await expect(example.getByRole('heading', { name: 'Try it with a hidden parcel' })).toBeVisible();
        await expect(example.getByText('Upcoming situation… → Describe when', { exact: true })).toBeVisible();
        await expect(form.getByText('Starts with the next reply', { exact: true })).toBeVisible();
      }
      if (heading === 'Meet your Coauthor') {
        await expect(form.getByText(/use the revision box and keep your Coauthor draft/)).toBeVisible();
      }
      await press(page, 'Next');
    }
    await expect(form.getByRole('heading', { name: 'Story Builder', exact: true })).toBeFocused();
    const setupWalkthrough = form.getByRole('heading', { name: 'Start an independent story' });
    await setupWalkthrough.scrollIntoViewIfNeeded();
    await expect(setupWalkthrough).toBeInViewport();
    await press(page, 'Choose how to start');
    await page.reload();
    await unlockVault(page);
    await newEntry(page, 'The night station');
    await menu(page).tap();
    await capture('story-menu-light-320');
    await press(page, 'Guide');
    await press(page, 'Ideas and situations');
    await expect(guide(page).getByRole('heading', { name: 'Try it with a hidden parcel' })).toBeVisible();
    await press(page, 'Contents');
    await press(page, 'POV and agency');
    const link = guide(page).getByRole('button', { name: 'Alternating first person — Fixed AI character' });
    await expect.poll(async () => (await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await link.tap();
    const popup = page.getByRole('dialog', { name: 'Narrative voice examples' });
    await expect(popup.getByRole('heading', { name: 'Alternating first person — Fixed AI character' })).toBeVisible();
    await capture('voice-examples-light-320');
    await popup.getByRole('button', { name: 'Done' }).tap();
    await press(page, 'Switch to dark theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await link.tap();
    await capture('voice-examples-dark-320');
    const selector = popup.getByLabel('Example');
    for (const [value, prose] of [
      ['third', 'as she entered'], ['shared-first', 'From where I stood'],
      ['alternating', 'as Mara entered'], ['alternating-fixed', 'as Mara entered'],
      ['alternating-first-second', 'as you entered'],
    ]) {
      await selector.selectOption(value);
      await expect(popup).toContainText(prose);
    }
    await press(page, 'Done');
    await guide(page).getByRole('button', { name: 'Close dialog' }).click();
    await menu(page).tap();
    await capture('story-menu-dark-320');
    await page.setViewportSize({ width: 320, height: 300 });
    await expect(page.locator('.menu-items').getByRole('button', { name: 'Lock vault' })).not.toBeInViewport();
    await page.locator('.menu-items').getByRole('button', { name: 'Lock vault' }).scrollIntoViewIfNeeded();
    await expect(page.locator('.menu-items').getByRole('button', { name: 'Lock vault' })).toBeInViewport();
    await page.setViewportSize({ width: 320, height: 720 });
    await press(page, 'POV & agency');
    await capture('pov-editor-dark-320');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await openMenu(page, 'Guide');
    await expect(guide(page).getByRole('button', { name: 'Connect an AI provider' })).toBeInViewport();
    await press(page, 'Switch to light theme');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await press(page, 'Close');
    await openMenu(page, 'POV & agency');
    await page.setViewportSize({ width: 320, height: 720 });
    await capture('pov-editor-light-320');
    expect(external.every(url => url === 'https://router.huggingface.co/v1/chat/completions')).toBe(true);
  });
});

test('Custom consent binds the exact destination through Test, save, reopen and revoke under the Hosting CSP', async ({ page }, testInfo) => {
  const { hosting } = JSON.parse(await readFile(new URL('../../firebase.json', import.meta.url), 'utf8')) as typeof import('../../firebase.json');
  const policy = hosting.headers[0].headers.find(({ key }) => key === 'Content-Security-Policy')!.value;
  await page.route('http://127.0.0.1:4197/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  const calls: { url: string; authorization?: string; body: Record<string, unknown>; serviceWorker: boolean }[] = [];
  const endpoint = 'https://custom-fixture.invalid:8443/Story/chat/completions';
  await page.route(/https:\/\//, async route => {
    const request = route.request();
    if (request.url() !== endpoint) return route.abort();
    calls.push({ url: request.url(), authorization: request.headers().authorization, body: request.postDataJSON(), serviceWorker: Boolean(request.serviceWorker()) });
    const body = request.postDataJSON();
    if (body.stream) {
      const event = JSON.stringify({ choices: [{ delta: { content: 'A lantern lit the empty platform.', reasoning: 'fixture hidden' }, finish_reason: 'stop' }] });
      return route.fulfill({ contentType: 'text/event-stream', body: `data: ${event}\n\ndata: [DONE]\n\n` });
    }
    const content = body.max_tokens === 128 ? success : { choices: [{ message: {
      content: '{"reply":"Let the lantern stay lit.","ideas":[],"changes":[]}', reasoning_content: 'fixture hidden',
    }, finish_reason: 'stop' }] };
    await route.fulfill({ json: content });
  });
  await page.setViewportSize({ width: 390, height: 720 });
  await page.emulateMedia({ colorScheme: 'light' });
  await createVault(page);
  await press(page, 'Get started');
  const provider = page.getByLabel('Provider', { exact: true });
  const url = page.getByLabel('API base URL');
  const key = page.getByLabel('API key', { exact: true });
  const testButton = page.getByRole('button', { name: 'Test', exact: true });
  const parameters = page.getByLabel('Generation parameters (JSON)');
  const consent = page.getByRole('dialog', { name: 'Authorize custom provider' });
  await provider.selectOption('custom');
  await expect(page.getByLabel(/recommended models/)).toHaveCount(0);
  await expect(url).toBeEditable();
  await url.fill('http://custom-fixture.invalid/Story');
  await page.getByLabel('Model ID').fill('fixture-model');
  await key.fill('first-typed-custom-key');
  await expect(testButton).toBeDisabled();
  await url.fill(endpoint + '/');
  await expect(key).toHaveValue('');
  await key.fill('synthetic-custom-key');
  await page.getByText('Advanced model parameters (optional)', { exact: true }).click();
  await parameters.fill('{"messages":[]}');
  await expect(page.getByText('Unsupported parameter “messages”.')).toBeVisible();
  await expect(testButton).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save & continue' })).toBeDisabled();
  await parameters.fill('{"thinking":{"type":"disabled"}}');
  await testButton.click();
  await expect(consent.getByText(endpoint, { exact: true })).toBeVisible();
  await expect(consent.getByRole('button', { name: 'Authorize & test' })).toBeDisabled();
  await expect(consent.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('custom-consent-light.png') });
  await page.keyboard.press('Escape');
  await expect(consent).toBeHidden();
  expect(calls).toHaveLength(0);
  await testButton.click();
  await consent.getByRole('checkbox', { name: /I trust this endpoint/ }).check();
  await consent.getByRole('button', { name: 'Authorize & test' }).click();
  await expect(status(page)).toHaveText('Connection and JSON response verified.');
  expect(calls).toEqual([{ url: endpoint, authorization: 'Bearer synthetic-custom-key', body: {
    model: 'fixture-model', messages: testPrompt, stream: false, max_tokens: 128, thinking: { type: 'disabled' },
  }, serviceWorker: false }]);
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.includes('/custom-ai/')))).toBe(false);
  await press(page, 'Save & continue');
  await press(page, 'Skip Drive');
  await gettingStarted(page).getByRole('button', { name: 'Close dialog' }).click();

  await page.reload();
  await unlockVault(page);
  await openMenu(page, 'Settings');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(url).toHaveValue('https://custom-fixture.invalid:8443/Story');
  await expect(settings.getByText('Authorized on this device', { exact: true })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Configured · Replace' })).toBeVisible();
  await provider.selectOption('venice');
  await press(page, 'Save settings');
  await openMenu(page, 'Settings');
  await provider.selectOption('custom');
  await expect(settings.getByText('Authorized on this device', { exact: true })).toBeVisible();
  await expect(settings.getByLabel('Model ID')).toHaveValue('');
  await settings.getByLabel('Model ID').fill('fixture-model');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: testInfo.outputPath('custom-settings-dark.png') });
  await settings.getByRole('button', { name: 'Configured · Replace' }).click();
  await key.fill('replacement-should-not-follow');
  await url.fill('https://custom-fixture.invalid:8443/Other');
  await expect(key).toHaveValue('');
  await expect(testButton).toBeDisabled();
  await url.fill(endpoint);
  await expect(settings.getByRole('button', { name: 'Configured · Replace' })).toBeVisible();
  await press(page, 'Revoke authorization');
  await expect(settings.getByText('Authorization required on this device')).toBeVisible();
  await press(page, 'Authorize endpoint');
  await consent.getByRole('checkbox').check();
  await consent.getByRole('button', { name: 'Authorize', exact: true }).click();
  await expect(settings.getByText('Authorized on this device', { exact: true })).toBeVisible();
  expect(calls).toHaveLength(1);
  await press(page, 'Save settings');
  await page.setViewportSize({ width: 1100, height: 800 });
  await newEntry(page, 'Custom story');
  const story = page.getByTestId('story-pane');
  await story.getByLabel('Story draft').fill('Wait under the station awning.');
  await story.locator('.submit').click();
  await expect(story.getByText('A lantern lit the empty platform.', { exact: true })).toBeVisible();
  const coauthor = page.getByTestId('coauthor-pane');
  await coauthor.getByLabel('Writing Coauthor draft').fill('Should the lantern stay out?');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(coauthor.getByText('Let the lantern stay lit.', { exact: true }).last()).toBeVisible();
  expect(calls.some(item => item.body.stream === true)).toBe(true);
  expect(calls.some(item => item.body.stream === false && item.body.max_tokens === 8192)).toBe(true);
  await expect(page.getByText('fixture hidden', { exact: true })).toHaveCount(0);
});

for (const width of [390, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`Hypercove is selectable in Guide and Settings at ${width}px in ${theme}`, async ({ page, context }) => {
      const endpoint = 'https://api.deepshi.ai/v1/chat/completions';
      const calls: { model: string; authorization?: string }[] = [];
      await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
        const req = route.request();
        if (req.url() !== endpoint) return route.abort();
        const body = req.postDataJSON();
        calls.push({ model: body.model, authorization: req.headers().authorization });
        expect(body).toMatchObject({ messages: testPrompt, max_tokens: 128, stream: false, reasoning_effort: 'none', include_deepshi_system_prompt: false });
        await route.fulfill({ json: { ...success, usage: { cost: { total_cost: 0 } } } });
      });
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme: theme });
      await createVault(page);
      await press(page, 'Get started');
      const provider = page.getByLabel('Provider', { exact: true });
      const model = page.getByRole('textbox', { name: 'Model ID', exact: true });
      const recommendations = page.getByLabel('Hypercove recommended models', { exact: true });
      const key = page.getByLabel('API key', { exact: true });
      await press(page, theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
      await press(page, `Switch to ${theme} theme`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(provider).toHaveValue('venice');
      await provider.selectOption('hypercove');
      await page.getByText('Endpoint and model ID', { exact: true }).click();
      await page.getByText('Get a key from Hypercove', { exact: true }).click();
      await expect(recommendations).toBeVisible();
      expect(await recommendations.locator('optgroup').evaluateAll(groups => groups.map(group => group.getAttribute('label'))))
        .toEqual(['Verifiably Private', 'Incognito']);
      await expect(recommendations.locator('option:not([disabled])')).toHaveText([
        'Hypercove Flash 3.5', 'Hypercove Pro 3.5', 'Mistral 5 Flash', 'Kimi K3.2 Flash',
      ]);
      await expect(model).toHaveValue('hypercove-flash-3.5');
      await expect(page.getByLabel('API base URL')).not.toBeEditable();
      await expect(page.getByRole('link', { name: 'Open the Hypercove API dashboard' })).toHaveAttribute('href', 'https://deepshi.ai/api-integration');
      await recommendations.focus();
      await recommendations.press('ArrowDown');
      await expect(model).toHaveValue('hypercove-pro-3.5');
      await key.fill('fixture-hypercove-key');
      await expect(key).toHaveAttribute('type', 'password');
      await press(page, 'Test');
      await expect(status(page)).toHaveText('Connection and JSON response verified.');
      await context.setOffline(true);
      await press(page, 'Save & continue');
      await press(page, 'Skip Drive');
      await gettingStarted(page).getByRole('button', { name: 'Close dialog' }).click();
      await context.setOffline(false);
      await page.reload();
      await unlockVault(page);
      await openMenu(page, 'Settings');
      await expect(provider).toHaveValue('hypercove');
      await expect(model).toHaveValue('hypercove-pro-3.5');
      await expect(key).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Configured · Replace/ })).toBeVisible();
      await expect(recommendations).toHaveValue('hypercove-pro-3.5');
      await recommendations.selectOption('kimi-k3.2-flash');
      await expect(recommendations).toHaveAccessibleDescription(/Hypercove lists Kimi K3.2 Flash as Incognito.*December 26, 2026/);
      await expect(page.getByRole('link', { name: 'Provider catalog' })).toHaveAttribute('href', 'https://deepshi.ai/api-integration/models');
      await model.fill('another-bare-id');
      await expect(recommendations).toHaveValue('');
      await expect(recommendations.locator('option:checked')).toHaveText('Other model ID');
      await expect(page.getByRole('link', { name: 'Provider catalog' })).toHaveCount(0);
      await model.fill('mistral-5-flash');
      await expect(recommendations).toHaveValue('mistral-5-flash');
      await expect(recommendations).toHaveAccessibleDescription(/Hypercove lists Mistral 5 Flash as Verifiably Private/);
      await recommendations.selectOption('hypercove-flash-3.5');
      await press(page, 'Test');
      await expect(status(page)).toHaveText('Connection and JSON response verified.');
      expect(calls).toEqual([
        { model: 'hypercove-pro-3.5', authorization: 'Bearer fixture-hypercove-key' },
        { model: 'hypercove-flash-3.5', authorization: 'Bearer fixture-hypercove-key' },
      ]);
      await provider.selectOption('venice');
      await expect(page.getByRole('link', { name: 'Provider catalog' })).toHaveCount(0);
      await expect(key).toHaveValue('');
      await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
    });
  }
}

for (const width of [320, 1280]) {
  test(`all five recommendation menus fit and round-trip exact model IDs at ${width}px`, async ({ page, context }) => {
    const external: string[] = [];
    await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => {
      external.push(route.request().url());
      return route.abort();
    });
    await page.setViewportSize({ width, height: 800 });
    await createVault(page);
    await press(page, 'Get started');
    const provider = page.getByLabel('Provider', { exact: true });
    const model = page.getByLabel('Model ID', { exact: true });
    await page.getByText('Endpoint and model ID', { exact: true }).click();
    for (const [id, label, suggested, alternate, names] of [
      ['venice', 'Venice', 'google-gemma-4-31b-it', 'kimi-k3-2-flash', ['Gemma 4 31B IT', 'Kimi K3.2 Flash', 'Mistral 5 Flash']],
      ['openrouter', 'OpenRouter', 'google/gemma-4-31b-it', 'moonshotai/kimi-k3.2-flash', ['Gemma 4 31B IT', 'Kimi K3.2 Flash', 'Mistral 5 Flash']],
      ['huggingface', 'Hugging Face', 'google/gemma-4-31B-it', 'mistralai/NemoChonk-Flash-422B-A24B-Preview', ['Gemma 4 31B IT', 'Mistral 5 Flash Preview']],
      ['nanogpt', 'NanoGPT', 'z-ai/glm-5.3', 'mistralai/mistral-5-flash', ['GLM 5.3', 'Kimi K3.2 Flash', 'Mistral 5 Flash']],
      ['hypercove', 'Hypercove', 'hypercove-flash-3.5', 'kimi-k3.2-flash', ['Hypercove Flash 3.5', 'Hypercove Pro 3.5', 'Mistral 5 Flash', 'Kimi K3.2 Flash']],
    ] as const) {
      await provider.selectOption(id);
      const recommendations = page.getByLabel(`${label} recommended models`, { exact: true });
      await expect(recommendations.locator('option:not([disabled])')).toHaveText([...names]);
      await expect(recommendations).toHaveValue(suggested);
      await expect(model).toHaveValue(suggested);
      await recommendations.selectOption(alternate);
      await expect(model).toHaveValue(alternate);
      await expect(model).toBeEditable();
      expect(await gettingStarted(page).evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
      expect((await recommendations.boundingBox())!.width).toBeLessThan(width);
      await model.fill(alternate.toUpperCase());
      await expect(recommendations).toHaveValue('');
      await model.fill(alternate);
      await expect(recommendations).toHaveValue(alternate);
      await recommendations.selectOption(suggested);
      await expect(model).toHaveValue(suggested);
    }
    await provider.selectOption('custom');
    await expect(page.getByLabel(/recommended models/)).toHaveCount(0);
    await expect(model).toBeEmpty();
    expect(external).toEqual([]);
  });
}

for (const width of [320, 1160]) {
  test(`one writing prompt follows exact routes and keeps manual choices at ${width}px`, async ({ page, context }, testInfo) => {
    const external: string[] = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/, route => {
      if (route.request().url() !== 'https://accounts.google.com/gsi/client') external.push(route.request().url());
      return route.abort();
    });
    await page.setViewportSize({ width, height: width === 320 ? 740 : 940 });
    await createVault(page);
    await press(page, 'Get started');
    const provider = page.getByLabel('Provider', { exact: true });
    const model = page.getByLabel('Model ID', { exact: true });
    const prompt = page.getByRole('combobox', { name: 'Writing prompt', exact: true });
    const disclosure = page.getByText('What does each prompt optimize for?', { exact: true });
    const details = page.locator('details.writing-prompt-help');
    const shortlist = page.getByLabel('Hypercove recommended models');
    await page.getByText('Endpoint and model ID', { exact: true }).click();
    await expect(prompt).toHaveCount(1);
    await expect(prompt.locator('option')).toHaveText(['Recommended for this model', 'Standard', 'Guided', 'Selective']);
    await expect(prompt).toHaveValue('recommended');
    await expect(prompt).toHaveAccessibleDescription('Using Standard for this model.');
    await expect(details).not.toHaveAttribute('open', '');
    await disclosure.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await expect(details).toContainText('Switching to Standard keeps your saved styles for later.');
    await disclosure.press('Space');
    await expect(details).not.toHaveAttribute('open', '');
    await expect(prompt).toHaveValue('recommended');

    await provider.selectOption('hypercove');
    await shortlist.selectOption('mistral-5-flash');
    await expect(prompt).toHaveAccessibleDescription('Using Guided for this model.');
    await expect(page.getByText(/worked well in longer roleplay with automatic Memory/)).toBeVisible();
    await prompt.selectOption('guided'); // An explicit pin even when equal to the suggestion.
    await model.fill('  mistral-5-flash  ');
    await page.getByLabel('API key', { exact: true }).fill('synthetic-connection');
    await expect(prompt).toHaveValue('guided');
    await model.fill('inkling-2-mini');
    await expect(prompt).toHaveValue('guided');
    await expect(shortlist).toHaveValue('');
    await expect(page.getByText(/Some writing trials ended/)).toBeVisible();
    await expect(shortlist.locator('option:not([disabled])')).toHaveCount(4);
    await prompt.scrollIntoViewIfNeeded();
    expect(await gettingStarted(page).evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
    if (width === 320) await page.screenshot({ path: testInfo.outputPath('writing-prompt-narrow.png') });
    await model.fill('unknown-story-model');
    await expect(prompt).toHaveAccessibleDescription('Using Guided. Standard is suggested for this model.');
    await expect(page.getByText(/Prompt fit is unverified/)).toBeVisible();
    await model.fill('mistral-5-flash');
    await press(page, 'Save & continue');
    await press(page, 'Skip Drive');
    await gettingStarted(page).getByRole('button', { name: 'Close dialog' }).click();
    await page.reload();
    await unlockVault(page);

    await openMenu(page, 'Settings');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(prompt).toHaveValue('guided');
    await expect(details).not.toHaveAttribute('open', '');
    await disclosure.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await disclosure.press('Enter');
    await expect(model).toHaveValue('mistral-5-flash');
    await shortlist.selectOption('kimi-k3.2-flash');
    await expect(prompt).toHaveAccessibleDescription('Using Guided. Standard is suggested for this model.');
    await prompt.selectOption('recommended');
    await expect(prompt).toHaveAccessibleDescription('Using Standard for this model.');
    await provider.selectOption('venice');
    await model.fill('mistral-5-flash');
    await expect(prompt).toHaveAccessibleDescription('Using Selective for this model.');
    await settings.getByRole('button', { name: 'Close dialog' }).click();
    await openMenu(page, 'Settings');
    await expect(prompt).toHaveValue('guided');
    await expect(model).toHaveValue('mistral-5-flash');
    await shortlist.selectOption('kimi-k3.2-flash');
    await prompt.selectOption('recommended');
    await prompt.scrollIntoViewIfNeeded();
    expect(await settings.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
    if (width === 1160) await page.screenshot({ path: testInfo.outputPath('writing-prompt-desktop.png') });
    await press(page, 'Save settings');
    await openMenu(page, 'Settings');
    await expect(prompt).toHaveValue('recommended');
    await expect(prompt).toHaveAccessibleDescription('Using Standard for this model.');
    await provider.selectOption('custom');
    await model.fill('mistral-5-flash');
    await expect(prompt).toHaveAccessibleDescription('Using Standard for this model.');
    await expect(page.getByText(/Prompt fit is unverified/)).toBeVisible();
    expect(external).toEqual([]);
  });
}
