import { randomUUID } from 'node:crypto';
import { errors, expect, test, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import fixtures from '../fixtures/first-use.json' with { type: 'json' };
import drafts from '../fixtures/first-use-drafts.json' with { type: 'json' };

type Scenario = typeof fixtures.cases[number];
const passphrase = 'Synthetic first use vault';
const endpoint = 'https://api.venice.ai/api/v1/chat/completions';
const model = 'google-gemma-4-31b-it';
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const notice = (page: Page) => page.locator('.recovery-toast[role="alert"]');

async function intercept(context: BrowserContext, root: URL, scenario: Scenario) {
  const calls: { task: string; data: Record<string, unknown>; model: string }[] = [];
  const blocked: string[] = [];
  let fail = false;
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === endpoint && request.method() === 'POST') {
      const payload = request.postDataJSON();
      const system = payload.messages[0].content as string;
      const task = payload.stream ? 'narrative' : system.startsWith('You are the scene editor.') ? 'situation'
        : system.includes('After writing') ? 'post' : system.includes('Develop the story together') ? 'brainstorm' : 'unexpected';
      calls.push({ task, data: JSON.parse(payload.messages[1].content), model: payload.model });
      if (fail && (task === 'narrative' || task === 'brainstorm')) {
        fail = false;
        return route.fulfill({ status: 401, json: { error: { message: 'Synthetic credential rejection' } } });
      }
      if (task === 'narrative') return route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ choices: [{ delta: { content: scenario.reply }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
      });
      const content = task === 'situation' ? { sceneCuts: [] } : task === 'post' ? { reply: '', ideas: [], changes: [] }
        : task === 'brainstorm' ? { reply: scenario.reply, ideas: [], changes: [] } : undefined;
      if (content) return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }] } });
    }
    if (request.method() === 'GET' && url.origin === root.origin && url.pathname.startsWith(root.pathname)) return route.continue();
    blocked.push(url.origin + url.pathname);
    return route.abort();
  });
  return { blocked, calls, failNext() { fail = true; } };
}

async function openRoot(page: Page, root: URL, testInfo: TestInfo) {
  const target = testInfo.config.metadata.expectedRoot;
  if (target) expect(root.href).toBe(target);
  await page.goto(root.href);
  await expect(page).toHaveURL(root.href);
  const identity = await page.evaluate(async () => {
    const response = await fetch('build-identity.json', { cache: 'no-store' });
    return response.json();
  });
  expect(identity.app).toBe('private-fiction-v2');
  expect(identity.channel).toBe(testInfo.config.metadata.expectedChannel ?? 'stable');
  if (testInfo.config.metadata.expectedBuiltAt) expect(identity.builtAt).toBe(testInfo.config.metadata.expectedBuiltAt);
  if (testInfo.config.metadata.expectedStorageContract) {
    expect(identity.storageContract).toBe(testInfo.config.metadata.expectedStorageContract);
  }
  if (testInfo.config.metadata.expectedRevision) {
    expect(identity.revision).toBe(testInfo.config.metadata.expectedRevision);
    expect(identity.dirty).toBe(false);
  }
}

const act = (phone: boolean, item: Locator, options?: { timeout: number }) => phone ? item.tap(options) : item.press('Enter', options);
const dimensions = (locator: Locator) => locator.evaluate(node => {
  const { width, height } = node.getBoundingClientRect();
  return [width, height];
});

async function reopenAfterUnlock(phone: boolean, draft: Locator, libraryItem: Locator) {
  await expect(draft.or(libraryItem)).toBeVisible();
  if (!await draft.isVisible()) {
    try {
      await act(phone, libraryItem, { timeout: 3000 });
    } catch (error) {
      // Automatic resume can replace the Library while the manual action is pending.
      if (!(error instanceof errors.TimeoutError) || !await draft.isVisible()) throw error;
    }
  }
  await expect(draft).toBeVisible();
}

async function verifyDiscovery(page: Page, root: URL, info: TestInfo, phone: boolean) {
  await openRoot(page, root, info);
  const primary = button(page, 'Start using Private Fiction');
  const demo = page.getByRole('link', { name: 'Try a demo without a key' });
  const cost = page.getByText('Write locally for free. AI replies use your own provider key and may cost money.', { exact: true });
  const social = page.getByRole('link', { name: /Visit our YouTube channel/ });
  for (const item of [primary, demo, cost]) {
    expect((await item.boundingBox())!.y).toBeLessThanOrEqual((await social.boundingBox())!.y);
  }
  if (phone) {
    for (const item of [primary, demo]) expect(Math.min(...await dimensions(item))).toBeGreaterThanOrEqual(44);
  }
  await act(phone, primary);
  await expect(page.getByLabel('Vault passphrase', { exact: true })).toBeFocused();
}

async function createVault(page: Page, phone: boolean, options: { connected?: boolean; skip?: boolean } = {}) {
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm passphrase', { exact: true }).fill(passphrase);
  await act(phone, button(page, 'Create vault'));
  const guide = dialog(page, 'Getting started');
  if (options.skip) {
    await act(phone, button(guide, 'Skip for now'));
    return;
  }
  await act(phone, button(guide, 'Get started'));
  await expect(guide.getByLabel('Provider', { exact: true })).toHaveValue('venice');
  await expect(guide.getByLabel('Venice recommended models')).toHaveValue(model);
  await expect(guide.getByText(/AI replies may cost money/)).toBeVisible();
  if (options.connected) {
    await guide.getByLabel('API key', { exact: true }).fill('synthetic-' + randomUUID());
    await act(phone, button(guide, 'Save & continue'));
  } else {
    await expect(button(guide, 'Save & continue')).toBeDisabled();
    await act(phone, button(guide, 'Skip'));
  }
  await act(phone, button(guide, 'Skip Drive'));
  while (await button(guide, 'Next').count()) await act(phone, button(guide, 'Next'));
  await act(phone, button(guide, 'Choose how to start'));
  await expect(guide).toBeHidden();
}

function surface(page: Page, scenario: Scenario) {
  const idea = scenario.id === 'idea';
  const pane = page.getByTestId(idea ? 'coauthor-pane' : 'story-pane');
  const draft = pane.getByRole('textbox', { name: idea ? 'Brainstorm draft' : 'Story draft', exact: true });
  const attempt = pane.locator('.submit');
  return { idea, pane, draft, attempt, turns: pane.locator('.turn:not(.streaming)') };
}

async function start(page: Page, scenario: Scenario, phone: boolean) {
  const commands: string[] = [];
  async function command(action: string, target = button(page, action)) {
    await act(phone, target);
    commands.push(action);
  }
  await command(scenario.start);
  const form = dialog(page, scenario.start);
  await form.getByLabel('Title', { exact: true }).fill(scenario.title);
  let fields = 1;
  if (scenario.id === 'play') {
    await form.getByLabel('Who do you play?').fill(scenario.player!);
    await form.getByLabel('Who should Coauthor play?').fill(scenario.partner!);
    await command(`Create & write as ${scenario.player}`, button(form, `Create & write as ${scenario.player}`));
    await expect(page.getByRole('combobox', { name: 'Viewpoint: Nell' })).toBeVisible();
    fields += 2;
  } else if (scenario.id === 'idea') {
    await command('Start brainstorming', button(form, 'Start brainstorming'));
    await expect(page.getByText('Start with a person, a place or a problem. A sentence is enough.', { exact: true })).toBeVisible();
    if (!phone) await expect(button(page, 'Expand Story tools')).toBeVisible();
  } else {
    await command('Create & add passage', button(form, 'Create & add passage'));
    const add = dialog(page, 'Add passage');
    await add.getByLabel('Passage', { exact: true }).fill(scenario.input);
    await command('Save passage', button(add, 'Save passage'));
    fields++;
  }
  await expect(dialog(page, 'Make it your story')).toHaveCount(0);
  const view = surface(page, scenario);
  if (scenario.id === 'continue') {
    await expect(view.turns).toHaveCount(1);
    expect(await view.turns.locator('.prose').innerText()).toBe(scenario.input);
    await expect(view.draft).toBeEmpty();
  } else {
    await expect(view.turns).toHaveCount(0);
    await expect(view.draft).toBeFocused();
    await view.draft.fill(scenario.input);
  }
  await expect(view.attempt).toHaveText(scenario.attempt);
  return { ...view, commands, fields, send: () => command(scenario.attempt, view.attempt) };
}

async function checkReply(page: Page, scenario: Scenario) {
  const view = surface(page, scenario);
  if (view.idea) {
    await expect(view.pane.getByText(scenario.input, { exact: true })).toHaveCount(1);
    await expect(view.pane.getByText(scenario.reply, { exact: true })).toHaveCount(1);
    await expect(button(view.pane, 'Retry reply')).toHaveCount(0);
    await expect(view.pane.getByRole('button', { name: /Review (Opening|Foundation)/ })).toHaveCount(0);
  } else {
    await expect(view.turns).toHaveCount(scenario.id === 'continue' ? 2 : 1);
    await expect(view.turns.last().locator('.prose')).toHaveText(scenario.reply);
    const original = view.turns.first().locator(scenario.id === 'continue' ? '.prose' : 'blockquote');
    expect(await original.innerText()).toBe(scenario.input);
    if (scenario.id === 'play') await expect(view.turns.first()).toContainText('Turn 1 · As Nell');
  }
}

function checkWire(scenario: Scenario, calls: Awaited<ReturnType<typeof intercept>>['calls']) {
  const main = calls.filter(call => call.task === 'narrative' || call.task === 'brainstorm');
  expect(main).toHaveLength(1);
  const [{ data }] = main;
  const original = JSON.stringify(scenario.input).slice(1, -1);
  expect(JSON.stringify(data).split(original)).toHaveLength(2);
  expect(calls.every(call => call.model === model)).toBe(true);
  if (scenario.id === 'idea') {
    expect(data.currentAuthor).toBe(scenario.input);
    expect(data.foundation).toBe('');
    expect(data.openingDraft || '').toBe('');
    expect(data.recent).toEqual([]);
  } else if (scenario.id === 'play') {
    expect(data).toMatchObject({
      currentAuthorContribution: scenario.input, mode: 'write', authorViewpoint: { selectedCharacter: 'Nell' },
      narrativeAgreement: { characterOwnership: [
        { name: 'Nell', control: expect.stringMatching(/^Author-controlled/) },
        { name: 'Jo', control: expect.stringMatching(/^Coauthor-controlled/) },
      ] },
    });
    expect(data.recent).toEqual([]);
  } else {
    expect(data).toMatchObject({ mode: 'continue', currentAuthorContribution: '', recent: [{ prose: scenario.input, input: '' }] });
    expect(data.recent).toHaveLength(1);
  }
}

for (const [layout, viewport] of Object.entries(fixtures.layouts)) {
  const phone = layout === 'phone';
  const contextOptions = { viewport: { width: viewport.width, height: viewport.height }, isMobile: phone, hasTouch: phone,
    serviceWorkers: 'block' as const, colorScheme: phone ? 'dark' as const : 'light' as const };
  test.describe(layout, () => {
    test.use(contextOptions);
    for (const [index, scenario] of fixtures.cases.entries()) {
      const row = `${phone ? 'M' : 'D'}${index + 1}`;
      test(`${row} ${scenario.start} connects and explicitly retries`, async ({ browser, context, page, baseURL }, info) => {
        test.setTimeout(65_000);
        const root = new URL(baseURL!);
        const mock = await intercept(context, root, scenario);
        const demoContext = await browser.newContext(contextOptions);
        try {
          const demoMock = await intercept(demoContext, root, scenario);
          const discovery = await demoContext.newPage();
          await verifyDiscovery(discovery, root, info, phone);
          await act(phone, discovery.getByRole('link', { name: 'Try a demo without a key' }));
          await expect(discovery.getByRole('heading', { name: 'Try Private Fiction', exact: true })).toBeFocused();
          await expect(discovery.locator('.showcase-demo-grid a')).toHaveCount(3);
          const popup = discovery.waitForEvent('popup');
          await act(phone, discovery.getByRole('link', { name: /Try the writing demo/ }));
          const guided = await popup;
          await expect(guided.getByRole('dialog')).toBeVisible();
          await guided.keyboard.press('Escape');
          await expect(guided.getByLabel('Go to chapter')).toBeVisible();
          expect(new URL(guided.url()).origin).toBe(root.origin);
          expect(await guided.getByLabel('Vault passphrase').count()).toBe(0);
          expect(demoMock.blocked).toEqual([]);
          expect(demoMock.calls).toEqual([]);
        } finally { await demoContext.close(); }

        await verifyDiscovery(page, root, info, phone);
        expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([viewport.width, viewport.height]);
        await createVault(page, phone);
        for (const choice of fixtures.cases) {
          const action = button(page, choice.start);
          await expect(action).toBeInViewport({ ratio: 1 });
          if (phone) expect(Math.min(...await dimensions(action))).toBeGreaterThanOrEqual(44);
        }
        if (index === 0) await page.screenshot({ path: info.outputPath('library.png') });
        for (const action of ['Import PF archive', 'New story', 'New story generator']) {
          await act(phone, button(page, action));
          const ordinary = dialog(page, action);
          await expect(ordinary).toBeVisible();
          await act(phone, button(ordinary, 'Close dialog'));
          await expect(ordinary).toBeHidden();
          if (!phone) await expect(button(page, action)).toBeFocused();
        }
        const view = await start(page, scenario, phone);
        expect(mock.calls).toEqual([]);
        await view.send();
        const error = notice(page);
        await expect(error).toContainText('Connect your AI provider to get a reply. Your writing is still here.');
        await expect(button(error, 'Guide')).toBeVisible();
        await expect(button(error, 'Dismiss notice')).toBeVisible();
        if (phone) for (const control of await error.getByRole('button').all()) {
          expect(Math.min(...await dimensions(control))).toBeGreaterThanOrEqual(44);
        }
        const retry = view.idea ? button(view.pane, 'Retry reply') : view.attempt;
        const retained = async () => {
          if (view.idea) {
            await expect(view.pane.getByText(scenario.input, { exact: true })).toHaveCount(1);
            await expect(retry).toBeVisible();
          } else if (scenario.id === 'play') {
            await expect(view.draft).toHaveValue(scenario.input);
            await expect(page.getByRole('combobox', { name: 'Viewpoint: Nell' })).toBeVisible();
            await expect(view.turns).toHaveCount(0);
          } else {
            await expect(view.turns).toHaveCount(1);
            expect(await view.turns.locator('.prose').innerText()).toBe(scenario.input);
          }
        };
        await retained();
        expect(mock.calls).toEqual([]);
        await page.screenshot({ path: info.outputPath('before.png') });
        await act(phone, button(error, 'Guide'));
        await expect(dialog(page, 'Guide').getByRole('heading', { name: 'Connect your AI' })).toBeVisible();
        await page.keyboard.press('Escape');
        const diagnostics = button(error, 'Diagnostics');
        if (await diagnostics.isVisible()) {
          await act(phone, diagnostics);
          await expect(dialog(page, 'Action diagnostics')).toBeVisible();
          await page.keyboard.press('Escape');
        }
        await act(phone, button(error, 'Dismiss notice'));
        await expect(error).toHaveCount(0);
        await retained();
        await act(phone, retry);
        await expect(error).toBeVisible();
        expect(mock.calls).toEqual([]);
        async function recovery() {
          await act(phone, button(error, 'Connect AI'));
          const form = dialog(page, 'Connect AI');
          await expect(form.getByLabel('Provider', { exact: true })).toHaveValue('venice');
          const key = form.getByLabel('API key', { exact: true });
          await expect(key).toBeFocused();
          await expect(key).toBeInViewport({ ratio: 1 });
          await expect(button(form, 'Save connection')).toBeInViewport({ ratio: 1 });
          return { form, key };
        }
        const first = await recovery();
        await act(phone, button(first.form, 'Cancel'));
        await expect(button(error, 'Connect AI')).toBeFocused();
        await retained();
        await act(phone, page.getByRole('button', { name: 'Open library', exact: true }));
        await expect(button(page, 'Play a character')).toHaveCount(0);
        await act(phone, button(page, scenario.title));
        await retained();
        if (!await error.isVisible()) await act(phone, retry);
        expect(mock.calls).toEqual([]);
        const again = await recovery();
        await again.key.fill('synthetic-' + randomUUID());
        await act(phone, button(again.form, 'Save connection'));
        await expect(again.form).toBeHidden();
        await expect(error).toHaveCount(0);
        await retained();
        if (view.idea) await expect(retry).toBeFocused();
        else await expect(view.draft).toBeFocused();
        expect(mock.calls).toEqual([]);
        await act(phone, retry);
        await checkReply(page, scenario);
        await expect(page.locator('.save-status')).not.toContainText('Saving…');
        checkWire(scenario, mock.calls);
        await page.screenshot({ path: info.outputPath('after.png') });
        const sent = mock.calls.length;
        await page.reload();
        await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
        await act(phone, button(page, 'Unlock'));
        const savedItem = button(page.locator('.shelf'), scenario.title);
        await reopenAfterUnlock(phone, view.draft, savedItem);
        await checkReply(page, scenario);
        if (view.idea) {
          await act(phone, page.getByRole('button', { name: 'Open library', exact: true }));
          await expect(page.getByRole('region', { name: 'Stories', exact: true }).locator('.book')).toHaveCount(0);
          await expect(page.getByRole('region', { name: 'Reusable story generators', exact: true }).locator('.book')).toHaveCount(1);
          await act(phone, button(page, scenario.title));
          await act(phone, button(page, 'Memory').filter({ visible: true }));
          await expect(page.getByText('No saved opening.', { exact: true })).toBeVisible();
          await expect(page.getByText('No saved foundation.', { exact: true })).toBeVisible();
        }
        expect(mock.calls).toHaveLength(sent);
        expect(mock.blocked).toEqual([]);
        await info.attach('summary', { contentType: 'application/json', body: JSON.stringify({
          row, commands: view.commands, fields: view.fields, viewport, mockCalls: mock.calls.map(call => call.task),
          blocked: mock.blocked.length, retainedAfterReload: true,
        }) });
      });

      test(`${row} ${scenario.start} works with a saved connection`, async ({ context, page, baseURL }, info) => {
        const root = new URL(baseURL!);
        const mock = await intercept(context, root, scenario);
        await openRoot(page, root, info);
        await createVault(page, phone, { connected: true });
        const view = await start(page, scenario, phone);
        expect(mock.calls).toEqual([]);
        await view.send();
        await checkReply(page, scenario);
        await expect(notice(page)).toHaveCount(0);
        checkWire(scenario, mock.calls);
        expect(mock.blocked).toEqual([]);
      });
    }
  });
}

test.describe('first-use regressions', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });

  test('short phone layouts keep entry, editing and recovery controls reachable', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const scenario = fixtures.cases[2];
    const mock = await intercept(context, root, scenario);
    await openRoot(page, root, info);
    await page.setViewportSize(fixtures.checks[0]);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await verifyDiscovery(page, root, info, true);
      await page.locator('.gate').evaluate(node => {
        (document.activeElement as HTMLElement | null)?.blur();
        node.scrollTop = 0;
      });
      await expect(page.getByRole('link', { name: 'Try a demo without a key' })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(`discovery-312-${theme}.png`) });
    }
    await createVault(page, true, { skip: true });
    for (const choice of fixtures.cases) await expect(button(page, choice.start)).toBeInViewport();
    await page.screenshot({ path: info.outputPath('library-312-dark.png') });
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });

    await page.setViewportSize(fixtures.checks[1]);
    await button(page, 'Play a character').tap();
    const play = dialog(page, 'Play a character');
    await play.getByLabel('Title').fill('The dresser');
    await play.getByLabel('Who do you play?').fill('Nell');
    await play.getByLabel('Who should Coauthor play?').fill('Jo');
    await button(play, 'Cancel').scrollIntoViewIfNeeded();
    await expect(button(play, 'Cancel')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('play-390x460-dark.png') });
    await button(play, 'Cancel').tap();
    await expect(page.locator('.book')).toHaveCount(0);

    await page.setViewportSize(fixtures.checks[2]);
    const view = await start(page, scenario, true);
    await view.send();
    await expect(notice(page)).toBeVisible();
    for (const size of fixtures.checks.slice(1)) {
      await page.setViewportSize(size);
      await button(notice(page), 'Connect AI').tap();
      const form = dialog(page, 'Connect AI');
      const key = form.getByLabel('API key', { exact: true });
      await expect(key).toBeInViewport({ ratio: 1 });
      for (const action of ['Cancel', 'Save connection']) {
        const control = button(form, action);
        await expect(control).toBeInViewport({ ratio: 1 });
        expect(Math.min(...await dimensions(control))).toBeGreaterThanOrEqual(44);
      }
      await button(form, 'Cancel').tap();
      await expect(view.attempt).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await button(notice(page), 'Connect AI').tap();
    const form = dialog(page, 'Connect AI');
    const key = form.getByLabel('API key', { exact: true });
    await expect(key).toBeFocused();
    for (const top of [0, 78]) {
      await page.evaluate(offsetTop => {
        const viewport = window.visualViewport!;
        Object.defineProperties(viewport, {
          height: { value: 460, configurable: true }, offsetTop: { value: offsetTop, configurable: true },
        });
        viewport.dispatchEvent(new Event('resize'));
      }, top);
      await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
      for (const control of [key, button(form, 'Save connection'), button(form, 'Cancel')]) {
        await expect.poll(async () => {
          const { y, height } = (await control.boundingBox())!;
          return y >= top && y + height <= top + 460;
        }).toBe(true);
      }
    }
    await button(form, 'Cancel').tap();
    expect(mock.calls).toEqual([]);
    expect(mock.blocked).toEqual([]);
  });

  test('blank or duplicate names, local failures, and rapid activation create one story', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const scenario = fixtures.cases[0];
    const mock = await intercept(context, root, scenario);
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    await button(page, scenario.start).tap();
    const form = dialog(page, scenario.start);
    const title = form.getByLabel('Title');
    await title.fill(' ');
    await form.getByLabel('Who do you play?').fill('Nell');
    await form.getByLabel('Who should Coauthor play?').fill(' nell ');
    await button(form, 'Create as narrator').tap();
    await expect(form.getByRole('alert')).toHaveText('Enter a title.');
    await title.fill(scenario.title);
    await button(form, 'Create as narrator').tap();
    await expect(form.getByRole('alert')).toHaveText('Choose two different character names.');
    await form.getByLabel('Who should Coauthor play?').fill('Jo');
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === '1') {
          IDBObjectStore.prototype.put = put;
          throw new DOMException('Synthetic storage limit', 'QuotaExceededError');
        }
        return put.call(this, value, key);
      };
    });
    const create = button(form, 'Create as narrator');
    await create.tap();
    await expect(form.getByRole('alert')).toContainText('storage limit');
    await expect(title).toHaveValue(scenario.title);
    await expect(form.getByLabel('Who should Coauthor play?')).toHaveValue('Jo');
    await create.evaluate((element: HTMLButtonElement) => { element.click(); element.click(); });
    await expect(form).toBeHidden();
    const view = surface(page, scenario);
    const viewpoint = view.pane.getByRole('combobox');
    await expect(viewpoint).toHaveAccessibleName('Viewpoint: Narrator / No POV');
    await viewpoint.tap();
    await expect(page.getByRole('option')).toHaveText(['Nell', 'Narrator / No POV', 'More…']);
    await page.keyboard.press('Escape');
    await page.getByLabel('App menu').tap();
    await button(page, 'POV & agency').tap();
    const owners = dialog(page, 'POV & agency');
    await expect(owners.getByLabel('Character name').first()).toHaveValue('Nell');
    await expect(owners.getByLabel('Character owner').first()).toHaveValue('author');
    await expect(owners.getByLabel('Character owner').last()).toHaveValue('coauthor');
    await page.keyboard.press('Escape');
    await button(page, 'Open library').tap();
    await expect(page.locator('.book')).toHaveCount(1);
    expect(mock.calls).toEqual([]);
    expect(mock.blocked).toEqual([]);
  });

  test('ordinary setup fills viewpoint slots and keeps drafts, and recovery handles an invalid key and failed retry', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const scenario = fixtures.cases[0];
    const mock = await intercept(context, root, scenario);
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    await button(page, 'New story').tap();
    await dialog(page, 'New story').getByLabel('Title').fill(scenario.title);
    await button(page, 'Create story').tap();
    const setup = dialog(page, 'Make it your story');
    await expect(button(setup, 'Background & references')).toHaveAccessibleDescription(/To add story text, use Add passage/);
    await button(setup, 'POV & agency').tap();
    const partner = dialog(page, 'POV & agency');
    for (const name of ['Nell', 'Jo']) {
      await button(partner, 'Add character').tap();
      await partner.getByLabel('Character name').last().fill(name);
    }
    await partner.getByLabel('Character owner').last().selectOption('coauthor');
    await button(partner, 'Save partnership').tap();
    await button(setup, 'Start writing').tap();
    const view = surface(page, scenario);
    await view.draft.fill(scenario.input);
    await view.pane.getByRole('combobox').tap();
    await expect(page.getByRole('option')).toHaveText(['Nell', 'Narrator / No POV', 'More…']);
    await page.getByRole('option', { name: 'Nell', exact: true }).tap();
    await expect(view.draft).toHaveValue(scenario.input);
    await button(view.pane, 'Instruction').tap();
    await view.pane.getByRole('combobox').tap();
    await expect(page.getByRole('option', { name: 'Nell', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await button(view.pane.locator('.mode'), 'Write').tap();
    await view.attempt.tap();
    await button(notice(page), 'Guide').tap();
    await expect(dialog(page, 'Guide').getByRole('heading', { name: 'Connect your AI' })).toBeVisible();
    await page.keyboard.press('Escape');
    await button(notice(page), 'Dismiss notice').tap();
    await expect(notice(page)).toHaveCount(0);
    await view.attempt.tap();
    await button(notice(page), 'Connect AI').tap();
    const recover = dialog(page, 'Connect AI');
    const key = recover.getByLabel('API key', { exact: true });
    await key.fill('synthetic with spaces');
    await expect(key).toHaveAttribute('aria-invalid', 'true');
    await expect(button(recover, 'Save connection')).toBeDisabled();
    await key.fill('synthetic-' + randomUUID());
    await button(recover, 'Save connection').tap();
    await expect(recover).toBeHidden();
    expect(mock.calls).toEqual([]);
    mock.failNext();
    await view.attempt.tap();
    await expect(notice(page)).toBeVisible();
    await expect(button(notice(page), 'Connect AI')).toHaveCount(0);
    await expect(view.draft).toHaveValue(scenario.input);
    await expect(view.turns).toHaveCount(0);
    await button(view.pane, 'Retry').tap();
    await checkReply(page, scenario);
    expect(mock.calls.filter(call => call.task === 'narrative')).toHaveLength(2);
    expect(mock.blocked).toEqual([]);
  });

  test('a cancelled passage leaves an empty story and an idle lock clears recovery navigation', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const scenario = fixtures.cases[2];
    const mock = await intercept(context, root, scenario);
    await page.clock.install();
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    await button(page, scenario.start).tap();
    await dialog(page, scenario.start).getByLabel('Title').fill(scenario.title);
    await button(page, 'Create & add passage').tap();
    const passage = dialog(page, 'Add passage');
    await passage.getByLabel('Passage', { exact: true }).fill(scenario.input);
    await button(passage, 'Cancel').tap();
    await expect(button(passage, 'Keep editing')).toBeVisible();
    await button(passage, 'Discard passage').tap();
    await button(page, 'Open library').tap();
    await button(page, scenario.title).tap();
    const view = surface(page, scenario);
    await expect(view.turns).toHaveCount(0);
    await expect(button(view.pane, 'Add passage')).toBeVisible();
    await view.draft.fill('The hall was silent.');
    await view.attempt.tap();
    await button(notice(page), 'Connect AI').tap();
    await expect(dialog(page, 'Connect AI')).toBeVisible();
    await page.clock.fastForward(31 * 60_000);
    await expect(dialog(page, 'Connect AI')).toHaveCount(0);
    await expect(page.getByLabel('Vault passphrase', { exact: true })).toBeVisible();
    await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
    await button(page, 'Unlock').tap();
    const savedItem = button(page.locator('.shelf'), scenario.title);
    await reopenAfterUnlock(true, view.draft, savedItem);
    await expect(notice(page)).toHaveCount(0);
    expect(mock.calls).toEqual([]);
    const retry = button(view.pane, 'Retry');
    await retry.tap();
    await button(notice(page), 'Connect AI').tap();
    const recovery = dialog(page, 'Connect AI');
    await recovery.getByLabel('API key', { exact: true }).fill('synthetic-' + randomUUID());
    await button(recovery, 'Save connection').tap();
    await expect(recovery).toBeHidden();
    expect(mock.calls).toEqual([]);
    await retry.tap();
    await expect(view.turns).toHaveCount(1);
    expect(mock.calls.find(call => call.task === 'narrative')?.data.currentAuthorContribution).toBe('The hall was silent.');
    expect(mock.blocked).toEqual([]);
  });
});

test('returning writers can use the shortcuts and keep the optional setup preference', async ({ page, context, baseURL }, info) => {
  const root = new URL(baseURL!);
  const scenario = fixtures.cases[1];
  const mock = await intercept(context, root, scenario);
  await openRoot(page, root, info);
  await createVault(page, false, { skip: true });
  async function settings() {
    await page.getByLabel('App menu').press('Enter');
    await button(page, 'Settings').press('Enter');
    return dialog(page, 'Settings');
  }
  const preferences = await settings();
  await preferences.getByLabel('Show setup for new stories').uncheck();
  await preferences.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Drive & data', exact: true }).press('Enter');
  await expect(preferences.getByRole('heading', { name: 'Drive & data', exact: true })).toBeInViewport();
  await button(preferences, 'Save settings').press('Enter');
  await expect(preferences).toBeHidden();

  await button(page, 'New story').press('Enter');
  const blank = dialog(page, 'New story');
  await blank.getByLabel('Title').fill('An ordinary story');
  await button(blank, 'Create story').press('Enter');
  await expect(page.getByLabel('Story draft')).toBeVisible();
  await expect(dialog(page, 'Make it your story')).toHaveCount(0);
  await button(page, 'Open library').press('Enter');
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toHaveCount(0);

  await button(page, 'New story generator').press('Enter');
  const generator = dialog(page, 'New story generator');
  await expect(generator.getByLabel('Opening prose (optional)', { exact: true })).toBeVisible();
  await button(generator, scenario.start).press('Enter');
  const form = dialog(page, scenario.start);
  await expect(form.getByLabel('Opening prose (optional)')).toHaveCount(0);
  await form.getByLabel('Title').fill(scenario.title);
  await button(form, 'Start brainstorming').press('Enter');
  await button(page, 'Expand Story tools').press('Enter');
  const tools = page.getByRole('region', { name: 'Story tools', exact: true });
  await expect(button(tools, 'Foundation')).toBeVisible();
  const view = surface(page, scenario);
  await view.draft.fill(scenario.input);
  await view.attempt.press('Enter');
  await button(notice(page), 'Connect AI').press('Enter');
  await page.keyboard.press('Escape');
  await expect(button(tools, 'Foundation')).toBeVisible();
  await expect(view.pane.getByText(scenario.input, { exact: true })).toHaveCount(1);
  const current = await settings();
  await expect(current.getByLabel('Show setup for new stories')).not.toBeChecked();
  await page.keyboard.press('Escape');
  expect(mock.calls).toEqual([]);
  // The ordinary Settings dialog preloads the sign-in script. The route aborts it.
  expect(mock.blocked.every(url => url === 'https://accounts.google.com/gsi/client')).toBe(true);
});

for (const [layout, viewport] of Object.entries(fixtures.layouts)) {
  const phone = layout === 'phone';
  test.describe(`R02 ${layout}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height }, isMobile: phone, hasTouch: phone,
      serviceWorkers: 'block', colorScheme: phone ? 'dark' : 'light' });

    const generator = (page: Page) => dialog(page, 'New story generator');
    const idea = (page: Page) => dialog(page, 'Develop an idea');
    const opening = (form: Locator) => form.getByLabel('Opening prose (optional)');
    async function fresh(page: Page, context: BrowserContext, baseURL: string, info: TestInfo, scenario = fixtures.cases[1],
      connected = false) {
      const root = new URL(baseURL);
      const mock = await intercept(context, root, scenario);
      await openRoot(page, root, info);
      expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([viewport.width, viewport.height]);
      await createVault(page, phone, connected ? { connected } : { skip: true });
      return mock;
    }
    async function enterGenerator(page: Page, draft: { title: string; opening: string } = drafts.generator) {
      await act(phone, button(page, 'New story generator'));
      const form = generator(page);
      await form.getByLabel('Title').fill(draft.title);
      await opening(form).fill(draft.opening);
      return form;
    }
    async function goToIdea(page: Page, text: string) {
      await act(phone, button(generator(page), 'Develop an idea'));
      const child = idea(page);
      await expect(child.getByText('Your opening prose will be saved with this generator.')).toHaveCount(text.trim() ? 1 : 0);
      await expect(opening(child)).toHaveCount(0);
      return child;
    }
    async function emptyLibrary(page: Page) {
      await act(phone, button(page, 'Open library'));
      await expect(page.getByRole('region', { name: 'Stories', exact: true }).locator('.book')).toHaveCount(0);
      return page.getByRole('region', { name: 'Reusable story generators', exact: true }).locator('.book');
    }
    async function checkOpening(page: Page, text: string) {
      await act(phone, button(page, 'Memory').filter({ visible: true }));
      const saved = page.locator('[aria-label="Saved Opening"]');
      await expect(saved).toBeVisible();
      if (text.length > 280) await act(phone, button(saved.locator('..'), 'Show all'));
      expect(await saved.textContent()).toBe(text || 'No saved opening.');
      await expect(page.getByText('No saved foundation.', { exact: true })).toBeVisible();
      if (phone) await act(true, button(page.getByRole('navigation', { name: 'Panes' }), 'Coauthor'));
    }
    async function dismiss(page: Page, form: Locator, how: 'Cancel' | 'Escape' | 'Close dialog') {
      if (how === 'Escape') await page.keyboard.press('Escape');
      else await act(phone, button(form, how));
    }

    test('G1 restores the typed generator after Cancel', async ({ context, page, baseURL }, info) => {
      const mock = await fresh(page, context, baseURL!, info);
      const { title, opening: text } = drafts.reproduction;
      const parent = await enterGenerator(page, { title, opening: text });
      const shortcut = button(parent, 'Develop an idea');
      await act(phone, shortcut);
      await act(phone, button(idea(page), 'Cancel'));
      await expect(parent).toBeVisible();
      await expect(parent.getByLabel('Title')).toHaveValue(title);
      await expect(opening(parent)).toHaveValue(text);
      await expect(shortcut).toBeFocused();
      await page.screenshot({ path: info.outputPath('restored-generator.png') });
      await act(phone, button(parent, 'Close dialog'));
      await expect(page.locator('.book')).toHaveCount(0);
      await expect(button(page, 'New story generator')).toBeFocused();
      await act(phone, button(page, 'New story generator'));
      await expect(parent.getByLabel('Title')).toBeEmpty();
      await expect(opening(parent)).toBeEmpty();
      expect(mock.calls).toEqual([]);
      expect(mock.blocked).toEqual([]);
    });

    test('G2 restores the parent independently of child edits and focuses the invoking control', async ({ context, page, baseURL }, info) => {
      const mock = await fresh(page, context, baseURL!, info);
      const parent = await enterGenerator(page);
      let text = drafts.generator.opening;
      for (const method of ['Escape', 'Close dialog', 'Back to edit opening', 'Escape'] as const) {
        const child = await goToIdea(page, text);
        await expect(child.getByLabel('Title')).toHaveValue(drafts.generator.title);
        await child.getByLabel('Title').fill(drafts.generator.editedTitle);
        if (method === 'Back to edit opening') await act(phone, button(child, method));
        else await dismiss(page, child, method);
        await expect(parent.getByLabel('Title')).toHaveValue(drafts.generator.title);
        await expect(opening(parent)).toHaveValue(text);
        await expect(method === 'Back to edit opening' ? opening(parent) : button(parent, 'Develop an idea')).toBeFocused();
        text += '\nΩ';
        await opening(parent).fill(text);
      }
      await act(phone, button(parent, 'Close dialog'));
      await expect(page.locator('.book')).toHaveCount(0);
      expect(mock.calls).toEqual([]);
      expect(mock.blocked).toEqual([]);
    });

    test('G3 saves the exact opening once and sends it as opening context after encrypted reopen', async ({ context, page, baseURL }, info) => {
      const scenario = fixtures.cases[1];
      const mock = await fresh(page, context, baseURL!, info, scenario, true);
      const { editedTitle, opening: text } = drafts.generator;
      await enterGenerator(page);
      const child = await goToIdea(page, text);
      await child.getByLabel('Title').fill(editedTitle);
      await page.screenshot({ path: info.outputPath('carried-opening.png') });
      await act(phone, button(child, 'Start brainstorming'));
      const view = surface(page, scenario);
      await expect(view.draft).toBeFocused();
      await expect(view.pane.locator('.message')).toHaveCount(0);
      await checkOpening(page, text);
      expect(mock.calls).toEqual([]);
      const projects = await emptyLibrary(page);
      await expect(projects).toHaveCount(1);
      await act(phone, button(page.locator('.shelf'), editedTitle));
      await checkOpening(page, text);
      await page.reload();
      await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
      await act(phone, button(page, 'Unlock'));
      await reopenAfterUnlock(phone, view.draft, button(page.locator('.shelf'), editedTitle));
      await checkOpening(page, text);
      await expect(view.pane.locator('.message')).toHaveCount(0);
      await view.draft.fill(scenario.input);
      await act(phone, view.attempt);
      await checkReply(page, scenario);
      expect(mock.calls).toHaveLength(1);
      expect(mock.calls[0]).toMatchObject({ task: 'brainstorm', model, data: {
        foundation: '', openingDraft: text, currentAuthor: scenario.input, recent: [],
      } });
      expect(mock.blocked).toEqual([]);
    });

    test('G4 clearing the parent opening prevents a stale carry and direct Library cancellation returns focus', async ({ context, page, baseURL }, info) => {
      const mock = await fresh(page, context, baseURL!, info);
      const direct = button(page, 'Develop an idea');
      for (const method of ['Cancel', 'Escape', 'Close dialog'] as const) {
        await act(phone, direct);
        await expect(opening(idea(page))).toHaveCount(0);
        await expect(button(idea(page), 'Back to edit opening')).toHaveCount(0);
        await dismiss(page, idea(page), method);
        await expect(direct).toBeFocused();
      }
      const parent = await enterGenerator(page);
      const child = await goToIdea(page, drafts.generator.opening);
      await act(phone, button(child, 'Back to edit opening'));
      await opening(parent).clear();
      await goToIdea(page, '');
      await expect(button(child, 'Back to edit opening')).toHaveCount(0);
      await act(phone, button(child, 'Start brainstorming'));
      await checkOpening(page, '');
      const projects = await emptyLibrary(page);
      await expect(projects).toHaveCount(1);
      await enterGenerator(page, { ...drafts.generator, title: 'Ordinary blank', opening: '' });
      await act(phone, button(parent, 'Create generator'));
      await checkOpening(page, '');
      expect(mock.calls).toEqual([]);
      expect(mock.blocked).toEqual([]);
    });

    for (const [index, scenario] of [fixtures.cases[0], fixtures.cases[2]].entries()) {
      test(`S${index + 1} preserves the title through all ${scenario.start} cancellation paths`, async ({ context, page, baseURL }, info) => {
        const mock = await fresh(page, context, baseURL!, info, scenario);
        await act(phone, button(page, 'New story'));
        const parent = dialog(page, 'New story');
        const child = dialog(page, scenario.start);
        const shortcut = button(parent, scenario.start);
        await parent.getByLabel('Title').fill(drafts.story.title);
        for (const method of ['Cancel', 'Escape', 'Close dialog'] as const) {
          await act(phone, shortcut);
          await expect(child.getByLabel('Title')).toHaveValue(drafts.story.title);
          await child.getByLabel('Title').fill('Unsaved child title');
          await dismiss(page, child, method);
          await expect(parent.getByLabel('Title')).toHaveValue(drafts.story.title);
          await expect(shortcut).toBeFocused();
        }
        await act(phone, shortcut);
        await child.getByLabel('Title').fill(drafts.story.editedTitle);
        if (index === 0) {
          await child.getByLabel('Who do you play?').fill(scenario.player!);
          await child.getByLabel('Who should Coauthor play?').fill(scenario.partner!);
          await act(phone, button(child, 'Create & write as Nell'));
          await expect(page.getByRole('combobox', { name: 'Viewpoint: Nell' })).toBeVisible();
          await expect(page.getByLabel('Story draft')).toBeFocused();
          await act(phone, page.getByLabel('App menu'));
          await act(phone, button(page, 'POV & agency'));
          const owners = dialog(page, 'POV & agency');
          await expect(owners.getByLabel('Character name').first()).toHaveValue('Nell');
          await expect(owners.getByLabel('Character owner').first()).toHaveValue('author');
          await expect(owners.getByLabel('Character name').last()).toHaveValue('Jo');
          await expect(owners.getByLabel('Character owner').last()).toHaveValue('coauthor');
          await page.keyboard.press('Escape');
        } else {
          await act(phone, button(child, 'Create & add passage'));
          const passage = dialog(page, 'Add passage');
          await expect(passage).toBeVisible();
          await act(phone, button(passage, 'Cancel'));
        }
        await expect(dialog(page, 'Make it your story')).toHaveCount(0);
        await expect(surface(page, scenario).turns).toHaveCount(0);
        await act(phone, button(page, 'Open library'));
        await expect(page.locator('.book')).toHaveCount(1);
        await expect(button(page.locator('.shelf'), drafts.story.editedTitle)).toBeVisible();
        expect(mock.calls).toEqual([]);
        expect(mock.blocked).toEqual([]);
      });
    }

    test('N1 leaves all pane controls reachable and connects from the exact failed discussion', async ({ context, page, baseURL }, info) => {
      const scenario = fixtures.cases[2];
      const mock = await fresh(page, context, baseURL!, info, scenario);
      const view = await start(page, scenario, phone);
      const alert = notice(page);
      const nav = page.getByRole('navigation', { name: 'Panes' });
      const heading = view.pane.locator('.pane-heading');
      const composerBefore = await view.draft.boundingBox();
      await view.send();
      await expect(alert).toBeVisible();
      if (phone) {
        const box = (await alert.boundingBox())!;
        const prose = view.turns.first().locator('.prose');
        const controls = await alert.getByRole('button').all();
        expect(box.height).toBeLessThanOrEqual(96);
        expect(box.y).toBeGreaterThanOrEqual((await heading.boundingBox())!.y + (await heading.boundingBox())!.height);
        for (const control of [...controls, button(nav, 'Coauthor'), button(view.pane, 'Add passage'), view.draft, view.attempt]) {
          await hit(control);
        }
        for (const control of controls) expect(Math.min(...await dimensions(control))).toBeGreaterThanOrEqual(44);
        expect(new Set(await Promise.all(controls.map(async control => (await control.boundingBox())!.y))).size).toBe(1);
        expect((await prose.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);
        await expect(prose).toBeInViewport();
        const firstLine = await prose.evaluate(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const first = [...range.getClientRects()].find(rect => rect.width > 10 && rect.height > 0)!;
          return { y: first.y, hit: node.contains(document.elementFromPoint(first.x + 8, first.y + first.height / 2)) };
        });
        expect(firstLine.hit).toBe(true);
        await info.attach('notice-geometry', { contentType: 'application/json', body: JSON.stringify({
          alert: box, heading: await heading.boundingBox(), prose: await prose.boundingBox(), firstLine, draft: await view.draft.boundingBox(),
          actions: await Promise.all(controls.map(control => control.boundingBox())),
        }) });
      }
      expect(await view.draft.boundingBox()).toEqual(composerBefore);
      await page.screenshot({ path: info.outputPath('continue-notice.png') });
      await act(phone, button(alert, 'Guide'));
      await expect(dialog(page, 'Guide').getByRole('heading', { name: 'Connect your AI' })).toBeVisible();
      await page.keyboard.press('Escape');
      await act(phone, button(alert, 'Dismiss notice'));
      await expect(alert).toHaveCount(0);
      expect(await view.draft.boundingBox()).toEqual(composerBefore);

      await act(phone, button(view.pane, 'Add passage'));
      const add = dialog(page, 'Add passage');
      await add.getByLabel('Passage', { exact: true }).fill('The porter turned another page.\n\n'.repeat(40));
      await act(phone, button(add, 'Save passage'));
      await expect(view.turns).toHaveCount(2);
      const reading = view.pane.locator('.story-reading');
      await reading.evaluate(node => { node.scrollTop = 180; });
      const readingTop = () => reading.evaluate(node => node.scrollTop);
      await expect.poll(readingTop).toBe(180);
      await view.send();
      await expect(alert).toBeVisible();
      expect(await readingTop()).toBe(180);
      await act(phone, button(alert, 'Dismiss notice'));
      expect(await readingTop()).toBe(180);

      if (phone) await act(true, button(nav, 'Coauthor'));
      const chat = page.getByRole('region', { name: 'Writing Coauthor' });
      const draft = chat.getByRole('textbox', { name: 'Writing Coauthor draft', exact: true });
      const premise = fixtures.cases[1].input;
      await draft.fill(premise);
      await act(phone, button(chat, 'Discuss'));
      const retry = button(chat, 'Retry reply');
      await expect(chat.getByText(premise, { exact: true })).toHaveCount(1);
      await act(phone, button(alert, 'Diagnostics'));
      await expect(dialog(page, 'Action diagnostics')).toBeVisible();
      await page.keyboard.press('Escape');
      const connect = button(alert, 'Connect AI');
      await act(phone, connect);
      const form = dialog(page, 'Connect AI');
      await act(phone, button(form, 'Cancel'));
      await expect(connect).toBeFocused();
      await act(phone, retry);
      expect(mock.calls).toEqual([]);
      await act(phone, connect);
      await form.getByLabel('API key', { exact: true }).fill('synthetic-' + randomUUID());
      await act(phone, button(form, 'Save connection'));
      await expect(retry).toBeFocused();
      await expect(alert).toHaveCount(0);
      await expect(chat.getByText(premise, { exact: true })).toHaveCount(1);
      expect(mock.calls).toEqual([]);
      expect(mock.blocked).toEqual([]);
    });

    test('N2 keeps connection and retry reachable at short height', async ({ context, page, baseURL }, info) => {
      const scenario = fixtures.cases[0];
      const mock = await fresh(page, context, baseURL!, info, scenario);
      const view = await start(page, scenario, phone);
      const alert = notice(page);
      const connect = button(alert, 'Connect AI');
      const form = dialog(page, 'Connect AI');
      const key = form.getByLabel('API key', { exact: true });
      const cancel = button(form, 'Cancel');
      const save = button(form, 'Save connection');
      for (const size of phone ? fixtures.checks : [{ width: 1363, height: 460 }]) {
        await page.setViewportSize(size);
        await page.emulateMedia({ colorScheme: size.width === 312 ? 'light' : 'dark' });
        await page.evaluate(large => { document.documentElement.style.fontSize = large ? '125%' : ''; }, size.width === 312);
        await view.send();
        await hit(view.attempt);
        await hit(connect);
        if (phone) {
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          expect(await alert.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        }
        await act(phone, connect);
        await expect(key).toBeFocused();
        await hit(key);
        await hit(cancel);
        await expect(save).toBeInViewport();
        await act(phone, cancel);
        await expect(connect).toBeFocused();
        await act(phone, button(view.pane, 'Retry'));
        await expect(alert).toBeVisible();
        await expect(view.draft).toHaveValue(scenario.input);
      }
      await page.setViewportSize(viewport);
      await act(phone, connect);
      if (phone) {
        await page.evaluate(() => {
          const visual = window.visualViewport!;
          Object.defineProperties(visual, { height: { value: 460, configurable: true },
            offsetTop: { value: 78, configurable: true } });
          visual.dispatchEvent(new Event('resize'));
        });
        await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
      }
      for (const control of [key, cancel, save]) {
        await expect(control).toBeInViewport();
        if (phone) {
          const bounds = (await control.boundingBox())!;
          expect(bounds.y).toBeGreaterThanOrEqual(78);
          expect(bounds.y + bounds.height).toBeLessThanOrEqual(538);
        }
      }
      await page.screenshot({ path: info.outputPath('connection-short.png') });
      await key.fill('synthetic-' + randomUUID());
      await act(phone, save);
      await expect(form).toBeHidden();
      await expect(alert).toHaveCount(0);
      await expect(view.draft).toBeFocused();
      await expect(view.draft).toHaveValue(scenario.input);
      await hit(view.attempt);
      expect(mock.calls).toEqual([]);
      expect(mock.blocked).toEqual([]);
    });
  });
}

async function hit(item: Locator) {
  await expect(item).toBeInViewport();
  await expect.poll(() => item.evaluate(node => {
    const box = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
}

test.describe('R02 local safeguards', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });

  test('a maximum-length carried opening survives quota failure, validation and repeated submit', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const mock = await intercept(context, root, fixtures.cases[1]);
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    const generator = dialog(page, 'New story generator');
    const idea = dialog(page, 'Develop an idea');
    const text = 'A'.repeat(31_996) + '\n\nΩ!';
    const create = button(idea, 'Start brainstorming');
    await button(page, 'New story generator').tap();
    await generator.getByLabel('Title').fill(drafts.generator.title);
    await generator.getByLabel('Opening prose (optional)').fill(text);
    await button(generator, 'Develop an idea').tap();
    await idea.getByLabel('Title').fill(' ');
    await create.tap();
    await expect(idea.getByRole('alert')).toHaveText('Enter a title.');
    await idea.getByLabel('Title').fill(drafts.generator.editedTitle);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === '1') {
          IDBObjectStore.prototype.put = put;
          throw new DOMException('Synthetic storage limit', 'QuotaExceededError');
        }
        return put.call(this, value, key);
      };
    });
    await create.tap();
    await expect(idea.getByRole('alert')).toContainText('storage limit');
    await expect(idea.getByLabel('Title')).toHaveValue(drafts.generator.editedTitle);
    await expect(button(idea, 'Back to edit opening')).toBeVisible();
    await create.evaluate((element: HTMLButtonElement) => {
      element.form!.requestSubmit(element);
      element.form!.requestSubmit(element);
      (element.closest('dialog')!.querySelector('[aria-label="Close dialog"]') as HTMLButtonElement).click();
    });
    await expect(idea).toBeHidden();
    await button(page, 'Memory').filter({ visible: true }).tap();
    const saved = page.locator('[aria-label="Saved Opening"]');
    await button(saved.locator('..'), 'Show all').tap();
    expect(await saved.textContent()).toBe(text);
    await button(page, 'Open library').tap();
    await expect(page.locator('.book')).toHaveCount(1);

    for (const [title, opening, shortcut] of [
      ['Ordinary long opening', text, false], ['Ordinary spaces', '  \n\t  ', false], ['Shortcut spaces', '  \n\t  ', true],
    ] as const) {
      await button(page, 'New story generator').tap();
      await generator.getByLabel('Title').fill(title);
      await generator.getByLabel('Opening prose (optional)').fill(opening);
      if (shortcut) {
        await button(generator, 'Develop an idea').tap();
        await expect(button(idea, 'Back to edit opening')).toHaveCount(0);
        await create.tap();
      } else {
        await button(generator, 'Create generator').tap();
      }
      await button(page, 'Memory').filter({ visible: true }).tap();
      if (opening === text) await button(saved.locator('..'), 'Show all').tap();
      expect(await saved.textContent()).toBe(opening);
      await button(page, 'Open library').tap();
    }
    await expect(page.locator('.book')).toHaveCount(4);
    expect(mock.calls).toEqual([]);
    expect(mock.blocked).toEqual([]);
  });

  test('read-only and idle lock do not resume an unsaved creation snapshot', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const mock = await intercept(context, root, fixtures.cases[1]);
    await page.clock.install();
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    const generator = dialog(page, 'New story generator');
    await button(page, 'New story generator').tap();
    await generator.getByLabel('Title').fill(drafts.generator.title);
    await generator.getByLabel('Opening prose (optional)').fill(drafts.generator.opening);
    await button(generator, 'Develop an idea').tap();
    const reader = await context.newPage();
    try {
      await openRoot(reader, root, info);
      await reader.getByLabel('Vault passphrase').fill(passphrase);
      await button(reader, 'Unlock').tap();
      await expect(reader.getByRole('status', { name: 'Read-only tab' })).toBeVisible();
      await expect(button(reader, 'New story generator')).toBeDisabled();
      await expect(button(reader, 'Develop an idea')).toBeDisabled();
    } finally { await reader.close(); }
    await page.clock.fastForward(31 * 60_000);
    await expect(dialog(page, 'Develop an idea')).toHaveCount(0);
    await page.getByLabel('Vault passphrase').fill(passphrase);
    await button(page, 'Unlock').tap();
    await expect(page.locator('.book')).toHaveCount(0);
    await button(page, 'New story generator').tap();
    await expect(generator.getByLabel('Title')).toBeEmpty();
    await expect(generator.getByLabel('Opening prose (optional)')).toBeEmpty();
    expect(mock.calls).toEqual([]);
    expect(mock.blocked).toEqual([]);
  });

  test('stale forward draft review keeps its own rescue actions ahead of connection recovery', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const scenario = fixtures.cases[2];
    const mock = await intercept(context, root, scenario);
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    const view = await start(page, scenario, true);
    const waiting = 'This draft was written before the extra passage.';
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        const result = put.call(this, value, key);
        if (key === 'device/continuity-v1') this.transaction.addEventListener('complete', () => {
          document.documentElement.dataset.fixtureDraftCommitted = 'true';
          IDBObjectStore.prototype.put = put;
        }, { once: true });
        return result;
      };
    });
    await view.draft.fill(waiting);
    await expect(page.locator('html')).toHaveAttribute('data-fixture-draft-committed', 'true');
    await button(view.pane, 'Add passage').tap();
    const add = dialog(page, 'Add passage');
    await add.getByLabel('Passage', { exact: true }).fill('The porter returned.');
    await button(add, 'Save passage').tap();
    await expect(view.turns).toHaveCount(2);
    await page.reload();
    await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
    await button(page, 'Unlock').tap();
    const item = button(page.locator('.shelf'), scenario.title);
    await reopenAfterUnlock(true, view.draft, item);
    const rescue = page.locator('.recovery-toast[role="status"]');
    await expect(rescue).toContainText('The story changed since these drafts were saved.');
    await expect(rescue).not.toHaveClass(/connection-notice/);
    await rescue.getByText('Review recovered text').tap();
    await expect(rescue).toContainText(waiting);
    const tabs = page.getByRole('navigation', { name: 'Panes' });
    await rescue.getByText('Review recovered text').tap();
    await button(rescue, 'Use drafts').tap();
    await expect(view.draft).toHaveValue(waiting);
    await expect(rescue).toHaveCount(0);
    await hit(button(tabs, 'Coauthor'));
    await view.send();
    await expect(notice(page)).toHaveClass(/connection-notice/);
    expect(mock.calls).toEqual([]);
    expect(mock.blocked).toEqual([]);
  });

  test('Custom missing-key guidance survives compact layout and a local connection save failure', async ({ page, context, baseURL }, info) => {
    const root = new URL(baseURL!);
    const scenario = fixtures.cases[0];
    const mock = await intercept(context, root, scenario);
    await openRoot(page, root, info);
    await createVault(page, true, { skip: true });
    await page.getByLabel('App menu').tap();
    await button(page, 'Settings').tap();
    const settings = dialog(page, 'Settings');
    const endpoint = 'https://custom-fixture.invalid:8443/Story';
    await settings.getByLabel('Provider', { exact: true }).selectOption('custom');
    await settings.getByLabel('API base URL').fill(endpoint);
    await settings.getByLabel('Model ID', { exact: true }).fill('fixture-model');
    await expect(button(settings, 'Test')).toBeDisabled();
    const consent = dialog(page, 'Authorize custom provider');
    const authorize = async (form: Locator) => {
      await form.getByLabel('API key', { exact: true }).fill('synthetic-' + randomUUID());
      await button(form, 'Authorize endpoint').tap();
      await expect(consent.getByText(endpoint + '/chat/completions', { exact: true })).toBeVisible();
      await expect(button(consent, 'Authorize')).toBeDisabled();
      await consent.getByRole('checkbox').check();
      await button(consent, 'Authorize').tap();
    };
    await authorize(settings);
    await button(settings, 'Save settings').tap();
    await expect(settings).toBeHidden();
    await page.getByLabel('App menu').tap();
    await button(page, 'Settings').tap();
    await button(settings, 'Remove key on save').tap();
    await button(settings, 'Save settings').tap();
    await expect(settings).toBeHidden();
    const view = await start(page, scenario, true);
    await view.send();
    const alert = notice(page);
    await expect(alert).toContainText('Enter an API key for the saved Custom endpoint in Settings.');
    await expect(alert.getByText('Connect AI to get a reply.')).toHaveCount(0);
    await hit(view.attempt);
    const connect = button(alert, 'Connect AI');
    await connect.tap();
    const form = dialog(page, 'Connect AI');
    await expect(form.getByLabel('Provider', { exact: true })).toHaveValue('custom');
    await expect(form.getByLabel('API base URL')).toHaveValue(endpoint);
    await authorize(form);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === '1') {
          IDBObjectStore.prototype.put = put;
          throw new DOMException('Synthetic storage limit', 'QuotaExceededError');
        }
        return put.call(this, value, key);
      };
    });
    await button(form, 'Save connection').tap();
    await expect(form.getByRole('alert')).toContainText('storage limit');
    await expect(form.getByLabel('API key', { exact: true })).not.toBeEmpty();
    await button(form, 'Cancel').tap();
    await expect(view.draft).toHaveValue(scenario.input);
    expect(mock.calls).toEqual([]);
    expect(mock.blocked.every(url => url === 'https://accounts.google.com/gsi/client')).toBe(true);
  });
});
