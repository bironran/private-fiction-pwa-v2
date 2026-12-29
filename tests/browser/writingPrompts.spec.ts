import 'fake-indexeddb/auto';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { id, type Globals, type Settings } from '../../src/domain';
import { LocalDatabase, Repository } from '../../src/repository';

test.use({ serviceWorkers: 'block' });

const password = 'synthetic writing preferences vault';
const key = 'synthetic-writing-preferences-key';
const title = 'The night desk';
const draft = 'STYLE-SENTINEL Keep the humor dry. Let people talk over each other.\n\nUse concrete verbs.';
const suggestion = 'Let dry humor show through clipped dialogue.';

async function settings(page: Page) {
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  return page.getByRole('dialog', { name: 'Settings', exact: true });
}

const editor = (page: Page) => page.getByRole('dialog', { name: 'Custom writing instructions', exact: true });
const textarea = (page: Page) => editor(page).getByRole('textbox', { name: 'Custom writing instructions' });
const writingPrompt = (page: Page) => page.getByRole('combobox', { name: 'Writing prompt' });

async function seedSettings(page: Page, fields: Partial<Settings>) {
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, password);
  await repo.update('1', [{ apply: value => {
    const globals = value as Globals;
    return { ...globals, settings: { ...globals.settings, keys: { venice: key }, ...fields } };
  } }]);
  const dump = await new Promise<string>(resolve => {
    const records = local.db.transaction('records').objectStore('records');
    const keys = records.getAllKeys();
    const values = records.getAll();
    values.onsuccess = () => resolve(JSON.stringify(keys.result.map((key, index) => [key, values.result[index]]),
      (_key, item) => item instanceof Uint8Array ? { bytes: [...item] } : item instanceof ArrayBuffer ? { buffer: [...new Uint8Array(item)] } : item));
  });
  repo.clear();
  local.db.close();
  await page.goto('/build-identity.json');
  await page.evaluate(dump => new Promise<void>((resolve, reject) => {
    const db = indexedDB.open('private-fiction-v2-local', 2);
    db.onerror = () => reject(db.error);
    db.onupgradeneeded = () => db.result.createObjectStore('records');
    db.onsuccess = () => {
      const tx = db.result.transaction('records', 'readwrite');
      tx.oncomplete = () => { db.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
      const records = tx.objectStore('records');
      for (const [key, value] of JSON.parse(dump, (_key, item) => item?.bytes ? Uint8Array.from(item.bytes)
        : item?.buffer ? Uint8Array.from(item.buffer).buffer : item)) records.put(value, key);
    };
  }), dump);
  await page.goto('/');
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
}

test('a previous prompt survives ordinary Save and can only be replaced', async ({ page, context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/, route => route.abort());
  await seedSettings(page, { systemPromptVersion: '2.2' });
  const panel = await settings(page);
  const prompt = writingPrompt(page);
  await expect(prompt).toHaveValue('previous');
  await expect(prompt.locator('option:checked')).toHaveText('Previous prompt (saved)');
  await expect(prompt.locator('option:checked')).toBeDisabled();
  await expect(prompt).toHaveAccessibleDescription(/Using your previous prompt until you choose a replacement/);
  await panel.getByLabel('Theme', { exact: true }).selectOption('dark');
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await settings(page);
  await expect(prompt).toHaveValue('previous');
  await prompt.selectOption('standard');
  await expect(prompt.locator('option')).toHaveCount(4);
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await settings(page);
  await expect(prompt).toHaveValue('standard');
});

test('a changed recommendation waits for explicit Save and cannot leak through invalid drafts or key removal', async ({ page, context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/, route => route.abort());
  await seedSettings(page, { model: { provider: 'venice', id: 'mistral-5-flash' }, systemPromptVersion: '2.3', followWritingPromptRecommendation: true });
  const panel = await settings(page);
  const prompt = writingPrompt(page);
  const model = panel.getByLabel('Model ID', { exact: true });
  const update = panel.getByRole('button', { name: 'Use updated suggestion' });
  await expect(prompt).toHaveValue('recommended');
  await expect(prompt).toHaveAccessibleDescription('Using Guided. Selective is suggested for this model.');
  await model.fill(' mistral-5-flash ');
  await panel.getByLabel('Theme', { exact: true }).selectOption('dark');
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await settings(page);
  await expect(update).toBeVisible();
  await model.fill('invalid model id');
  await panel.getByLabel('Theme', { exact: true }).selectOption('light');
  await panel.getByRole('button', { name: 'Save other settings' }).click();
  await settings(page);
  await expect(model).toHaveValue('mistral-5-flash');
  await expect(update).toBeVisible();
  await model.fill('unknown-story-model');
  await panel.getByRole('button', { name: 'Remove key on save' }).click();
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await settings(page);
  await expect(model).toHaveValue('mistral-5-flash');
  await expect(update).toBeVisible();
  await expect(panel.getByLabel('API key', { exact: true })).toHaveValue('');
  await update.click();
  await expect(prompt).toHaveAccessibleDescription('Using Selective for this model.');
  await panel.getByRole('button', { name: 'Close dialog' }).click();
  await settings(page);
  await expect(update).toBeVisible();
  await update.click();
  await panel.getByRole('button', { name: 'Save settings' }).click();
  await settings(page);
  await expect(prompt).toHaveValue('recommended');
  await expect(prompt).toHaveAccessibleDescription('Using Selective for this model.');
  await expect(update).toHaveCount(0);
});

async function intercept(page: Page) {
  const requests: { task: string; rules: string; data: Record<string, unknown>; model: string }[] = [];
  const unhandled: string[] = [];
  const violations: string[] = [];
  const firebase = JSON.parse(await readFile(new URL('../../firebase.json', import.meta.url), 'utf8')) as typeof import('../../firebase.json');
  const csp = firebase.hosting.headers[0].headers.find(header => header.key === 'Content-Security-Policy')!.value;
  await page.exposeFunction('recordPolicyViolation', (directive: string) => { violations.push(directive); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
    void (window as unknown as { recordPolicyViolation: (directive: string) => Promise<void> }).recordPolicyViolation(event.violatedDirective);
  }));
  await page.route('http://127.0.0.1:4197/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  let next: { text: string; status?: number; hold?: Promise<void> } | undefined;
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/, async route => {
    const request = route.request();
    if (request.url() === 'https://accounts.google.com/gsi/client') return route.abort();
    if (request.url() !== 'https://api.venice.ai/api/v1/chat/completions') {
      unhandled.push(request.url());
      await route.abort();
      return;
    }
    expect(request.headers().authorization).toBe('Bearer ' + key);
    const body = request.postDataJSON();
    const rules = body.messages[0].content;
    const data = JSON.parse(body.messages[1]?.content ?? '{}');
    const task = rules.startsWith('This is a connection test.') ? 'test' : body.stream ? 'narrative' :
      (data.draft || data.malformed) ? 'advisor' : rules.startsWith('Extract only') ? 'names' : 'coauthor';
    requests.push({ task, rules, data, model: body.model });
    const current = task === 'advisor' ? next : undefined;
    if (task === 'advisor') next = undefined;
    await current?.hold;
    const content = task === 'test' ? '{"status":"ok"}' : task === 'narrative' ? 'Mara waited for her brother to answer.' : task === 'names' ? '{"characters":[]}' :
      task === 'advisor' ? current?.text ?? JSON.stringify({ verdict: 'adjust', summary: 'Keep the dry humor. <img src=x onerror=alert(1)>',
        suggestion, steps: [{ target: 'pov', action: 'Choose Past if it should apply throughout.' }] }) : '{"reply":""}';
    await route.fulfill(current?.status ? { status: current.status, body: 'Synthetic provider failure' } :
      { json: { choices: [{ message: { content }, finish_reason: 'stop' }] } }).catch(error => { if (!current?.hold) throw error; });
  });
  return { requests, unhandled, violations, reply: (spec: typeof next) => { next = spec; } };
}

async function vault(page: Page, theme = 'light') {
  await page.goto('/');
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault', exact: true }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  const panel = await settings(page);
  await expect(writingPrompt(page)).toHaveValue('standard');
  await panel.getByLabel('API key', { exact: true }).fill(key);
  await panel.getByLabel('Theme', { exact: true }).selectOption(theme);
  await panel.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('button', { name: 'Start writing', exact: true }).click();
  await expect(page.getByLabel('Story draft')).toBeVisible();
}

async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Edit custom writing instructions', exact: true }).click();
  await expect(textarea(page)).toBeFocused();
}

test('review is optional, uses committed settings, and saves only a story’s narrative preferences', async ({ page }, testInfo) => {
  const mock = await intercept(page);
  await page.addInitScript(() => {
    let count = 0;
    Object.defineProperty(window, 'sourceWrites', { get: () => count });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (typeof key === 'string' && /^2\.1\/[^/]+$/.test(key)) this.transaction.addEventListener('complete', () => count++, { once: true });
      return request;
    };
  });
  const sourceWrites = () => page.evaluate(() => (window as unknown as { sourceWrites: number }).sourceWrites);
  await vault(page);
  const before = await sourceWrites();
  const geometry = () => page.locator('.app-header,.pane-heading,.reading,.composer').evaluateAll(nodes =>
    nodes.map(node => [node.getBoundingClientRect().top, node.getBoundingClientRect().height]));
  const layout = await geometry();
  const panel = await settings(page);
  await writingPrompt(page).selectOption('guided');
  await panel.getByLabel('Model ID', { exact: true }).fill('unsaved-test-model');
  await openEditor(page);
  await expect(editor(page).getByText('Writing prompt is Standard.', { exact: false })).toBeVisible();
  await textarea(page).fill(draft);
  expect(mock.requests).toHaveLength(0);
  await editor(page).getByRole('button', { name: 'Analyze instructions' }).click();
  await expect(editor(page).getByRole('heading', { name: 'Suggested changes' })).toBeVisible();
  await expect(editor(page).getByRole('status')).toHaveText('Review ready.');
  await expect(editor(page).getByText('<img src=x onerror=alert(1)>', { exact: false })).toBeVisible();
  await expect(editor(page).locator('img')).toHaveCount(0);
  expect(mock.requests).toHaveLength(1);
  expect(mock.requests[0].model).not.toBe('unsaved-test-model');
  expect(mock.requests[0].data).toMatchObject({ draft, writingPrompt: 'Standard' });
  await editor(page).screenshot({ path: testInfo.outputPath('instructions-desktop-light.png') });
  await editor(page).getByRole('button', { name: 'Use suggestion' }).click();
  await expect(textarea(page)).toHaveValue(suggestion);
  await editor(page).getByRole('button', { name: 'Undo suggestion' }).click();
  await expect(textarea(page)).toHaveValue(draft);
  expect(await sourceWrites()).toBe(before);

  await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor(page)).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Edit custom writing instructions' })).toBeFocused();
  await expect(writingPrompt(page)).toHaveValue('guided');
  await expect(panel.getByLabel('Model ID', { exact: true })).toHaveValue('unsaved-test-model');
  expect(await sourceWrites()).toBe(before + 1);
  await panel.getByRole('button', { name: 'Close dialog' }).click();
  expect(await geometry()).toEqual(layout);

  await page.getByRole('button', { name: 'Open library' }).click();
  await settings(page);
  await expect(writingPrompt(page)).toHaveValue('standard');
  await writingPrompt(page).selectOption('guided');
  await panel.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(panel).toBeHidden();
  await page.reload();
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await page.getByRole('button', { name: title, exact: true }).click();
  await settings(page);
  await expect(writingPrompt(page)).toHaveValue('guided');
  await openEditor(page);
  await expect(textarea(page)).toHaveValue(draft);
  await editor(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await panel.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByTestId('story-pane').getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Mara waited for her brother to answer.', { exact: true })).toBeVisible();
  await expect.poll(() => mock.requests.filter(item => item.task === 'coauthor').length).toBeGreaterThan(0);
  const narrative = mock.requests.find(item => item.task === 'narrative')!;
  expect(narrative.rules).toContain('Let each character respond');
  expect(narrative.data.writingInstructions).toBe(draft);
  for (const coauthor of mock.requests.filter(item => item.task === 'coauthor')) {
    expect(coauthor.data).not.toHaveProperty('writingInstructions');
  }
  expect(mock.unhandled).toEqual([]);
  expect(mock.violations).toEqual([]);
});

test('phone editor keeps save reachable and ignores late analysis after draft edits', async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mock = await intercept(page);
  await vault(page, 'dark');
  await settings(page);
  await openEditor(page);
  const dialog = editor(page);
  const analyze = dialog.getByRole('button', { name: 'Analyze instructions' });
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  await expect(analyze).toBeDisabled();
  await textarea(page).fill('🧵'.repeat(4_000));
  await expect(dialog.getByText('Long instructions leave less room', { exact: false })).toHaveCount(0);
  const long = 'a'.repeat(4_001);
  await textarea(page).fill(long);
  await expect(dialog.getByText('Long instructions leave less room', { exact: false })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 390 });
  await expect(save).toBeInViewport();
  await dialog.screenshot({ path: testInfo.outputPath('instructions-short-phone-dark.png') });
  await textarea(page).fill('Keep sentences short. Prefix each response with a tracker.');
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  mock.reply({ text: JSON.stringify({ verdict: 'adjust', summary: 'Remove the tracker.', suggestion: 'Keep sentences short.', steps: [] }), hold });
  await analyze.click();
  await expect(dialog.getByRole('status')).toHaveText('Analyzing instructions…');
  await expect(analyze).toBeDisabled();
  await expect.poll(() => mock.requests.length).toBe(1);
  const sameDraft = await textarea(page).inputValue();
  await textarea(page).fill('An intervening edit.');
  await textarea(page).fill(sameDraft);
  release();
  await expect(dialog.getByRole('heading', { name: 'Suggested changes' })).toHaveCount(0);
  await expect(analyze).toBeEnabled();

  mock.reply({ text: '', status: 429 });
  await analyze.click();
  await expect(dialog.getByRole('alert')).toContainText('HTTP 429');
  await expect(textarea(page)).toHaveValue(sameDraft);
  const summary = 'Clear the draft because the entire request belongs in Tense.';
  mock.reply({ text: JSON.stringify({ verdict: 'adjust', summary, suggestion: '', steps: [{ target: 'pov', action: 'Choose Present in Tense.' }] }) });
  await analyze.click();
  await expect(dialog.getByText(summary)).toBeVisible();
  await dialog.getByRole('button', { name: 'Clear draft' }).click();
  await expect(textarea(page)).toHaveValue('');
  await dialog.getByRole('button', { name: 'Undo suggestion' }).click();
  await expect(textarea(page)).toHaveValue(sameDraft);

  await context.setOffline(true);
  await expect(analyze).toBeDisabled();
  await expect(dialog.getByText('Connect to the internet to analyze.', { exact: false })).toBeVisible();
  await expect(save).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  const discard = page.getByRole('dialog', { name: 'Discard writing instructions draft?' });
  await discard.getByRole('button', { name: 'Keep editing' }).click();
  await expect(textarea(page)).toHaveValue(sameDraft);
  await save.click();
  await expect(dialog).toBeHidden();
  expect(mock.requests.filter(item => item.task === 'advisor')).toHaveLength(3);
  expect(mock.unhandled).toEqual([]);
  expect(mock.violations).toEqual([]);
});

test('instruction review shows a clarification question and diagnostics preserve request and response content', async ({ page }) => {
  const mock = await intercept(page);
  await vault(page);
  const panel = await settings(page);
  await panel.getByLabel('Model ID', { exact: true }).fill('unsaved-test-model');
  await panel.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(panel.getByText('Connection and JSON response verified.')).toBeVisible();
  await openEditor(page);
  await textarea(page).fill(draft);
  const summary = 'The preference could refer to two different voices.';
  const question = 'Should the narrator or the Coauthor use this tone?';
  const result = '```json\n' + JSON.stringify({ verdict: 'clarify', summary, suggestion: null, steps: [], question }) + '\n```';
  mock.reply({ text: result });
  const analyze = editor(page).getByRole('button', { name: 'Analyze instructions' });
  await analyze.click();
  await expect(editor(page).getByRole('heading', { name: 'Clarification needed' })).toBeVisible();
  await expect(editor(page).getByText(question)).toBeVisible();
  await expect(textarea(page)).toHaveValue(draft);
  await expect(editor(page).getByRole('button', { name: 'Use suggestion' })).toHaveCount(0);
  expect(mock.requests.filter(request => request.task === 'advisor')).toHaveLength(1);

  const malformed = result.replace(',"summary"', ',,"summary"');
  mock.reply({ text: malformed });
  // The fixture response for the repair preserves the original fields and values.
  await page.route('https://api.venice.ai/api/v1/chat/completions', async route => {
    const body = route.request().postDataJSON();
    if (!body.messages[0].content.startsWith('You repair structured-output formatting only.')) return route.fallback();
    expect(JSON.parse(body.messages[1].content)).toEqual({ malformed });
    await route.fulfill({ json: { choices: [{ message: { content: result }, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 8 } } });
  });
  await analyze.click();
  await expect(editor(page).getByText(question)).toBeVisible();
  await editor(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await panel.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  await expect(diagnostics.getByRole('heading', { name: 'Analyze instructions · Format repair' })).toBeVisible();
  const steps = diagnostics.locator('.diagnostic-step');
  await expect(steps).toHaveCount(2);
  await steps.first().getByText(/^Request ·/).click();
  await expect(steps.first().getByText(/STYLE-SENTINEL/)).toBeVisible();
  await steps.first().getByText('Provider response', { exact: true }).click();
  await expect(steps.first().locator('pre').last()).toHaveText(malformed);
  await steps.last().getByText('Provider response', { exact: true }).click();
  await expect(steps.last().locator('pre').last()).toHaveText(result);

  await diagnostics.getByLabel('Action type').selectOption('test');
  await expect(diagnostics.getByRole('heading', { name: 'Connection test' })).toBeVisible();
  await diagnostics.getByText('Request · venice / unsaved-test-model', { exact: true }).click();
  await expect(diagnostics.getByText(/This is a connection test\./)).toBeVisible();
  await diagnostics.getByText('Provider response', { exact: true }).click();
  await expect(steps.first().locator('pre').last()).toHaveText('{"status":"ok"}');
  expect(await diagnostics.textContent()).not.toContain(key);
  expect(mock.unhandled).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`narrative style saves locally and preserves settings and writing geometry in ${theme}`, async ({ page }) => {
    const mock = await intercept(page);
    await page.setViewportSize(theme === 'dark' ? { width: 320, height: 425 } : { width: 1260, height: 830 });
    await vault(page, theme);
    const story = page.getByTestId('story-pane');
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'POV & agency' }).click();
    await page.getByRole('button', { name: 'Add character' }).click();
    const narrator = theme === 'dark';
    await page.getByLabel('Character name').last().fill(narrator ? 'Mara' : 'Kit');
    if (narrator) {
      await page.getByLabel('Character owner').last().selectOption('coauthor');
      await page.getByLabel('Narrative voice').selectOption('alternating-fixed');
      await page.getByRole('combobox', { name: /^Fixed AI character/ }).selectOption('Mara');
    }
    await page.getByRole('button', { name: 'Save partnership' }).click();
    if (!narrator) {
      await story.getByRole('combobox').click();
      await page.getByRole('option', { name: 'More…' }).click();
      await page.getByRole('dialog', { name: 'Viewpoints' }).getByRole('button', { name: 'Kit', exact: true }).click();
    }
    const geometry = () => page.locator('.app-header, .mobile-panes, .pane-heading, .reading, .composer').evaluateAll(nodes =>
      nodes.map(node => { const { y, height } = node.getBoundingClientRect(); return [y, height]; }));
    const before = await geometry();
    const panel = await settings(page);
    await writingPrompt(page).selectOption('guided');
    const edit = panel.getByRole('button', { name: 'Edit narrative style' });
    await edit.click();
    const style = page.getByRole('dialog', { name: 'Narrative style', exact: true });
    await expect(style.getByText('Choose Guided or Selective in Settings', { exact: false })).toBeVisible();
    const drama = style.getByRole('checkbox', { name: 'Drama', exact: true });
    await drama.check();
    await style.getByRole('checkbox', { name: /^Dialogue/ }).check();
    await style.getByText('More profiles', { exact: true }).click();
    const close = style.getByRole('checkbox', { name: 'Close narration', exact: true });
    await expect(close).toHaveAccessibleDescription(/Adds conversational guidance only/);
    await close.check();
    await drama.uncheck();
    await expect(close).not.toHaveAccessibleDescription(/Already covered in prose and conversation/);
    await drama.check();
    await close.uncheck();
    const stage = style.getByRole('checkbox', { name: 'Theatrical tension' });
    await stage.check();
    await expect(stage).not.toHaveAccessibleDescription(/Already covered in prose and conversation/);
    await expect(close).toHaveAccessibleDescription(/Adds conversational guidance only/);
    await style.getByText('Techniques', { exact: true }).click();
    const subtext = style.getByRole('combobox', { name: 'Subtext', exact: true });
    await subtext.selectOption('omit');
    await style.getByText('Preview guidance', { exact: true }).click();
    await expect(style.getByRole('heading', { name: 'Prose guidance' })).toBeVisible();
    await expect(style.getByRole('heading', { name: 'Conversational guidance' })).toBeVisible();
    await expect(style.locator('.narrative-style-preview').first()).not.toContainText('unstated personal stake');
    await expect(style.getByRole('button', { name: 'Save', exact: true })).toBeInViewport();
    await page.keyboard.press('Escape');
    const discard = page.getByRole('dialog', { name: 'Discard narrative style draft?' });
    await expect(discard.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await discard.getByRole('button', { name: 'Keep editing' }).click();
    await style.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(style).toBeHidden();
    await expect(edit).toBeFocused();
    await expect(writingPrompt(page)).toHaveValue('guided');
    expect(mock.requests).toHaveLength(0);
    await panel.getByRole('button', { name: 'Save settings', exact: true }).click();
    await expect(panel).toBeHidden();
    expect(await geometry()).toEqual(before);
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Lock vault', exact: true }).click();
    await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByLabel('Story draft')).toBeVisible();
    const reopened = await settings(page);
    await expect(writingPrompt(page)).toHaveValue('guided');
    await writingPrompt(page).selectOption('standard');
    await reopened.getByRole('button', { name: 'Save settings' }).click();
    await settings(page);
    await reopened.getByRole('button', { name: 'Edit narrative style' }).click();
    await expect(style.getByText('Choose Guided or Selective in Settings', { exact: false })).toBeVisible();
    await expect(style.getByRole('checkbox', { name: /^Drama/ })).toBeChecked();
    await style.getByRole('button', { name: 'Cancel', exact: true }).click();
    await writingPrompt(page).selectOption('guided');
    await reopened.getByRole('button', { name: 'Save settings' }).click();
    await settings(page);
    await reopened.getByRole('button', { name: 'Edit narrative style' }).click();
    await expect(style.getByRole('checkbox', { name: /^Drama/ })).toBeChecked();
    await style.getByRole('button', { name: 'Clear profiles' }).click();
    await style.getByText('Techniques', { exact: true }).click();
    await expect(subtext).toHaveValue('omit');
    await style.getByRole('button', { name: 'Reset to Natural' }).click();
    await expect(subtext).toHaveValue('auto');
    await style.getByRole('button', { name: 'Cancel', exact: true }).click();
    await discard.getByRole('button', { name: 'Discard draft' }).click();
    await expect(reopened.getByText('Drama + Dialogue + Theatrical tension')).toBeVisible();
    await reopened.getByRole('button', { name: 'Close dialog' }).click();
    const contribution = narrator ? 'The bell rang. “Back!” Mara called.' : 'I slide the drawer shut.';
    await page.getByLabel('Story draft').fill(contribution);
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
    const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
    await diagnostics.getByRole('button', { name: 'Preview estimate' }).click();
    await expect(diagnostics.getByRole('region', { name: 'Estimated request' })).toContainText('input tokens');
    await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
    await story.getByRole('button', { name: 'Write', exact: true }).last().click();
    await expect(story.locator('.turn .prose')).toContainText('Mara waited for her brother to answer.');
    const narrative = mock.requests.find(request => request.task === 'narrative');
    expect(narrative?.data).toMatchObject({ currentAuthorContribution: contribution });
    if (narrator) {
      expect(narrative?.data.authorViewpoint).toMatch(/^Narrator \/ No POV/);
      expect(narrative?.data.narrativeAgreement).toMatchObject({
        voice: expect.stringContaining('follow the supplied text without assuming an author character'),
        fixedAIViewpoint: 'Mara', characterOwnership: [{ name: 'Mara', control: expect.stringContaining('Coauthor-controlled') }],
      });
      expect(narrative?.rules).toContain('including explicit names and dialogue tags');
    } else expect(narrative?.data.authorViewpoint).toEqual({ selectedCharacter: 'Kit' });
    expect(narrative?.rules).toContain('Use reach, distance or position to show who can do what.');
    expect(narrative?.rules).not.toContain('unstated personal stake');
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
    await diagnostics.getByRole('button', { name: /^Write turn 1/ }).click();
    const narrativeStep = diagnostics.locator('.diagnostic-step').filter({ has: page.getByRole('heading', { name: 'Write', exact: true }) });
    await narrativeStep.getByText(/^Request ·/).click();
    await expect(narrativeStep.getByText(/Use reach, distance or position to show who can do what\./)).toBeVisible();
    expect(mock.violations).toEqual([]);
    expect(mock.unhandled).toEqual([]);
  });
}
