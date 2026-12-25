import { documentCard, generatorSummary, storyTools } from './storyTools';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const password = 'synthetic story preparation vault';
const draft = 'Keep the empty house open to visitors.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const titles = (page: Page) => page.locator('.app-title');

async function vault(page: Page, model = false) {
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await button(page, 'Create vault').click();
  await button(page, 'Skip for now').click();
  if (model) {
    await page.getByLabel('App menu').click();
    await button(page, 'Settings').click();
    await page.getByLabel('API key', { exact: true }).fill('synthetic-story-preparation');
    await button(page, 'Save settings').click();
  }
}

async function create(page: Page, title: string, kind: 'story' | 'generator' = 'story') {
  const name = kind === 'generator' ? 'New story generator' : 'New story';
  await button(page, name).click();
  await dialog(page, name).getByLabel('Title', { exact: true }).fill(title);
  await dialog(page, name).getByRole('button', { name: `Create ${kind}`, exact: true }).click();
}

function geometry(page: Page) {
  return page.locator('.app-header, .mobile-panes, .pane-heading, .reading, .composer').evaluateAll(nodes => nodes.map(node => {
    const { y, height } = node.getBoundingClientRect();
    return [y, height];
  }));
}

test('Story Builder welcome', async ({ page }, info) => {
  await page.setViewportSize({ width: 1919, height: 963 });
  await page.emulateMedia({ colorScheme: 'light' });
  let calls = 0;
  let sendReply!: () => void;
  const replyReady = new Promise<void>(resolve => { sendReply = resolve; });
  const reply = 'The ferryman could recognize the missing bell by its sound.';
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/u, async route => {
    if (route.request().url() !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
    calls += 1;
    await replyReady;
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ reply }) }, finish_reason: 'stop' }] } });
  });

  await vault(page, true);
  await expect(dialog(page, 'Settings')).toBeHidden();
  await create(page, 'The missing bell', 'generator');
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  const reading = pane.locator('.reading');
  const heading = reading.getByRole('heading', { name: 'What’s the story so far?', exact: true });
  const importBackground = reading.getByRole('button', { name: 'Import background · Optional', exact: true });
  const sketch = reading.getByRole('button', { name: 'Sketch a premise', exact: true });
  const input = pane.getByRole('textbox', { name: 'Brainstorm draft' });
  await expect(heading).toBeVisible();
  await expect(reading.getByText('Start with a person, a place or a problem. A sentence is enough. You can shape the opening later.', { exact: true })).toBeVisible();
  await expect(importBackground).toBeVisible();
  await expect(sketch).toBeVisible();
  await expect(input).toHaveAttribute('placeholder', 'Share a premise, a character or a question…');

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [[1919, 963], [390, 844], [320, 480]]) {
      await page.setViewportSize({ width, height });
      await expect(heading).toBeInViewport({ ratio: 1 });
      await expect(input).toBeInViewport({ ratio: 0.98 });
      expect(await reading.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      if (width === 320) {
        await sketch.scrollIntoViewIfNeeded();
      } else {
        await page.screenshot({ path: info.outputPath(`welcome-${width}-${colorScheme}.png`) });
      }
      await expect(sketch).toBeInViewport({ ratio: 1 });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });

  const fixed = await geometry(page);
  await input.fill(draft);
  const hub = dialog(page, 'Background & reference');
  await importBackground.click();
  await expect(hub).toBeVisible();
  await hub.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(hub).toBeHidden();
  await expect(input).toHaveValue(draft);
  await sketch.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(new RegExp(`^${draft}\\n\\nSketch the heart of this story`));
  await expect(heading).toBeVisible();
  await pane.getByRole('button', { name: 'Undo sketch insertion' }).click();
  await expect(input).toHaveValue(draft);
  expect(await geometry(page)).toEqual(fixed);

  await importBackground.click();
  await hub.getByRole('button', { name: '+ Add background', exact: true }).click();
  await button(page, 'Paste text').click();
  await page.getByLabel('Title (optional)').fill('Local tide notes');
  await page.getByLabel('Background text').fill('The ferry runs twice a day.');
  await button(page, 'Review material').click();
  await dialog(page, 'Use your material').getByRole('button', { name: 'Continue', exact: true }).click();
  const addBackground = dialog(page, 'Add to background');
  await addBackground.getByRole('button', { name: 'Add to background', exact: true }).click();
  await expect(addBackground).toBeHidden();
  await expect(heading).toBeVisible();
  await importBackground.click();
  await expect(hub.getByRole('button', { name: /Local tide notes.*Pasted text/ })).toBeVisible();
  await hub.getByRole('button', { name: 'Back', exact: true }).click();

  const foundation = await documentCard(page, 'Foundation');
  await expect(heading).toHaveCount(0);
  await foundation.getByRole('button', { name: 'Close Foundation' }).click();
  await dialog(page, 'Story tools').getByRole('button', { name: 'Close dialog' }).click();
  await expect(heading).toBeVisible();
  await expect(input).toHaveValue(draft);
  expect(calls).toBe(0);

  try {
    await pane.getByRole('button', { name: 'Discuss', exact: true }).click();
    await expect(heading).toHaveCount(0);
    await expect(reading.getByText(draft, { exact: true })).toBeVisible();
    await expect.poll(() => calls).toBe(1);
    await expect(reading.getByText(reply, { exact: true })).toHaveCount(0);
    expect(await geometry(page)).toEqual(fixed);
  } finally {
    sendReply();
  }
  await expect(reading.getByText(reply, { exact: true })).toBeVisible();
  await button(page, 'Open library').click();
  await button(page, 'The missing bell').click();
  await expect(reading.getByText(reply, { exact: true })).toBeVisible();
  await expect(heading).toHaveCount(0);

  await button(page, 'Open library').click();
  await create(page, 'A quiet landing');
  await dialog(page, 'Make it your story').getByRole('button', { name: 'Start writing' }).click();
  const writing = page.getByRole('region', { name: 'Writing Coauthor' });
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Coauthor', exact: true }).click();
  await expect(writing.getByRole('heading', { name: 'Write together' })).toBeVisible();
  await expect(writing.getByRole('textbox', { name: 'Writing Coauthor draft' })).toHaveAttribute('placeholder', 'Discuss the story or guide the next reply. Review ideas here…');
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await expect(reading.getByRole('heading', { name: 'Develop the story' })).toBeVisible();
  await expect(input).toHaveAttribute('placeholder', 'Explore. Ordinary ideas save automatically. Accept a summary for Writing…');
  await expect(heading).toHaveCount(0);
  expect(calls).toBe(1);
});

function welcomeLayout(pane: ReturnType<Page['getByRole']>) {
  return pane.evaluate(node => {
    const edges = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const bounds = (selector: string) => edges(node.querySelector(selector)!);
    const viewport = window.visualViewport!;
    const tools = node.closest('.workspace')!.querySelector(
      node.closest('.project-narrow') ? '.story-tools-trigger' : '.story-tools-tab',
    )!;
    const labels = [...node.querySelectorAll('.pane-heading h2, .pane-heading .eyebrow'), tools];
    return {
      viewport: {
        left: viewport.offsetLeft, right: viewport.offsetLeft + viewport.width,
        top: viewport.offsetTop, bottom: viewport.offsetTop + viewport.height,
      },
      workspace: edges(node.closest('.workspace')!),
      pane: edges(node),
      heading: bounds('.pane-heading'),
      tools: edges(tools),
      labels: labels.map(label => ({ text: label.textContent, clipped: label.scrollWidth > label.clientWidth })),
      reading: bounds('.reading'),
      scrollTop: node.querySelector('.reading')!.scrollTop,
      welcomeActions: Array.from(node.querySelectorAll('.generator-welcome-actions button'), edges),
      composer: bounds('.composer'),
      input: bounds('.composer-input'),
      actions: bounds('.composer-actions'),
      submit: bounds('.composer .submit'),
    };
  });
}

test('Story Builder welcome fits compact viewports before scrolling', async ({ page }, info) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/u, route => route.abort());
  await page.setViewportSize({ width: 360, height: 640 });
  await vault(page);
  await create(page, 'A tower below the tide', 'generator');
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  await expect(pane.getByRole('heading', { name: 'What’s the story so far?' })).toBeVisible();

  const measurements = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [[360, 640], [320, 480], [320, 568], [375, 667], [390, 844], [844, 390], [1280, 520], [1280, 860]]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator(width <= 760 ? '.project-narrow' : '.project-docked')).toBeVisible();
      await expect(page.locator('.app-header')).toBeVisible();
      await expect(pane.locator('.pane-heading')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
      const layout = await welcomeLayout(pane);
      measurements.push({ width, height, colorScheme, ...layout });
      const context = `${width} × ${height}, ${colorScheme}`;
      const { viewport, workspace, heading, tools, reading, scrollTop, welcomeActions, composer, input, actions, submit } = layout;
      const { left, right } = layout.pane;
      expect.soft(left, `${context}: pane left`).toBeGreaterThanOrEqual(Math.max(workspace.left, viewport.left));
      expect.soft(right, `${context}: pane right`).toBeLessThanOrEqual(Math.min(workspace.right, viewport.right));
      expect.soft(heading.right, `${context}: pane heading right`).toBeLessThanOrEqual(Math.min(right, viewport.right));
      expect.soft(tools.left, `${context}: Story tools left`).toBeGreaterThanOrEqual(viewport.left);
      expect.soft(tools.right, `${context}: Story tools right`).toBeLessThanOrEqual(viewport.right);
      expect.soft(layout.labels.filter(label => label.clipped), `${context}: clipped labels`).toEqual([]);
      expect.soft(input.left - Math.max(composer.left, viewport.left), `${context}: left draft gutter`).toBeGreaterThanOrEqual(14);
      expect.soft(Math.min(composer.right, viewport.right) - Math.max(input.right, submit.right), `${context}: right composer gutter`).toBeGreaterThanOrEqual(14);
      expect.soft(input.top, `${context}: draft top`).toBeGreaterThanOrEqual(Math.max(composer.top, viewport.top));
      expect.soft(input.bottom, `${context}: draft bottom`).toBeLessThanOrEqual(Math.min(composer.bottom, viewport.bottom));
      expect.soft(actions.bottom, `${context}: action row bottom`).toBeLessThanOrEqual(Math.min(composer.bottom, viewport.bottom));
      expect.soft(submit.bottom, `${context}: Discuss bottom`).toBeLessThanOrEqual(Math.min(actions.bottom, viewport.bottom));
      if (width <= 760) {
        expect.soft(tools.right, `${context}: Story tools fits its heading`).toBeLessThanOrEqual(heading.right);
        for (const target of [tools, submit, ...welcomeActions]) {
          expect.soft(target.bottom - target.top, `${context}: touch target height`).toBeGreaterThanOrEqual(44);
        }
      }
      if (width === 360 || width === 375 || width === 390) {
        expect.soft(scrollTop, `${context}: welcome reading starts at the top`).toBe(0);
        for (const action of welcomeActions) {
          expect.soft(action.top, `${context}: welcome action top`).toBeGreaterThanOrEqual(Math.max(reading.top, viewport.top));
          expect.soft(Math.min(reading.bottom, composer.top, viewport.bottom) - action.bottom, `${context}: welcome clearance`).toBeGreaterThan(0);
        }
      }
      if (width === 360 || width === 844 || height === 480) {
        await page.screenshot({ path: info.outputPath(`compact-${width}x${height}-${colorScheme}.png`) });
      }
    }
  }
  await writeFile(info.outputPath('layout.json'), JSON.stringify(measurements, null, 2));
});

test.describe('Story Builder touch layout', () => {
  test.use({ viewport: { width: 320, height: 480 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

  test('welcome actions stay usable and the first draft survives rotation and submission', async ({ page, context }, info) => {
    const reply = 'The tower could mark a harbor that disappeared at high tide.';
    const requests: string[] = [];
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/u, route => {
      if (route.request().url() !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
      requests.push(route.request().postData() ?? '');
      return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ reply }) }, finish_reason: 'stop' }] } });
    });
    await page.emulateMedia({ colorScheme: 'dark' });
    await vault(page, true);
    await create(page, 'A harbor out of sight', 'generator');
    const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
    const reading = pane.locator('.reading');
    const input = pane.getByRole('textbox', { name: 'Brainstorm draft' });
    const submit = pane.getByRole('button', { name: 'Discuss', exact: true });
    const importBackground = reading.getByRole('button', { name: 'Import background · Optional' });
    const sketch = reading.getByRole('button', { name: 'Sketch a premise' });

    await expect(importBackground).toBeVisible();
    const portrait = await geometry(page);
    await importBackground.scrollIntoViewIfNeeded();
    await expect(importBackground).toBeInViewport({ ratio: 1 });
    await importBackground.tap();
    const hub = dialog(page, 'Background & reference');
    await hub.getByRole('button', { name: 'Back', exact: true }).tap();
    await expect(hub).toBeHidden();
    expect(await geometry(page)).toEqual(portrait);

    await input.fill(draft);
    await expect(submit).toBeEnabled();
    expect(await geometry(page)).toEqual(portrait);
    await sketch.evaluate(element => element.scrollIntoView({ block: 'center' }));
    await expect(sketch).toBeInViewport({ ratio: 1 });
    expect(await reading.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await sketch.tap();
    await expect(input).toHaveValue(new RegExp(`^${draft}\\n\\nSketch the heart of this story`));
    expect(await geometry(page)).toEqual(portrait);
    await pane.getByRole('button', { name: 'Undo sketch insertion' }).tap();
    await expect(input).toHaveValue(draft);
    expect(await geometry(page)).toEqual(portrait);
    expect(requests).toEqual([]);

    await input.blur();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('.project-docked')).toBeVisible();
    await expect(page.locator('.app-header')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
    await expect(input).toHaveValue(draft);
    await expect(submit).toBeEnabled();
    const safeArea = 21;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: safeArea } });
    await page.keyboard.press('Tab');
    await submit.focus();
    const landscape = await geometry(page);
    const { viewport, actions, submit: submitBounds } = await welcomeLayout(pane);
    const outline = await submit.evaluate(element => {
      const style = getComputedStyle(element);
      return parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    });
    await writeFile(info.outputPath('landscape.json'), JSON.stringify({ safeArea, viewport, actions, submit: submitBounds, outline }, null, 2));
    expect(outline).toBeGreaterThan(0);
    expect(actions.bottom).toBeLessThanOrEqual(viewport.bottom - safeArea);
    expect(submitBounds.bottom + outline).toBeLessThanOrEqual(viewport.bottom - safeArea);
    await page.screenshot({ path: info.outputPath('landscape-safe-area-focus.png') });
    await submit.tap();
    await expect(reading.getByText(reply, { exact: true })).toBeVisible();
    await expect(sketch).toHaveCount(0);
    expect(await geometry(page)).toEqual(landscape);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain(draft);
  });
});

test('preparation keeps generator discussion direct and review keeps copy choices through an explicit summary retry', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 740 });
  const calls: string[] = [];
  let summaries = 0;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const system = messages[0].content;
    const isSummary = system.startsWith('Summarize this');
    calls.push(isSummary ? 'summary' : 'discussion');
    if (isSummary && ++summaries === 2) return route.fulfill({ status: 400, body: 'Synthetic summary failure' });
    const reply = isSummary ? { text: summaries === 1 ? 'The house has three visitors.' : 'Keep the doors open to visitors.' } :
      { reply: 'We could let the keeper decide who crosses the threshold.' };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } });
  });
  await vault(page, true);
  await create(page, 'The very long house title about a keeper at the threshold', 'generator');
  const prep = await storyTools(page);
  await expect(prep.locator('.preparation-row-action')).toHaveText([
    /Background & reference/, /Discuss your story/, /Organize notes/, /Foundation/, /Opening/, /Review & create/,
  ]);
  await expect(prep.getByText(/Nothing to summarize yet/)).toBeVisible();
  expect((await prep.boundingBox())?.width).toBe(320);
  await page.screenshot({ path: info.outputPath('phone-320-light-story-tools.png') });
  await prep.getByRole('button', { name: 'Story settings' }).click();
  await dialog(page, 'Story settings').getByRole('button', { name: 'POV & agency' }).click();
  await expect(dialog(page, 'POV & agency')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(prep).toBeVisible();
  await prep.getByRole('button', { name: 'Discuss your story' }).click();
  const composer = page.getByRole('textbox', { name: 'Brainstorm draft' });
  await expect(composer).toBeFocused();
  const headerCreate = page.locator('.app-header').getByRole('button', { name: 'Review & create story' });
  for (const width of [375, 390, 430, 580, 760, 761, 840, 1280, 320]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(headerCreate).toBeInViewport({ ratio: 1 });
    await expect(headerCreate.locator(width <= 760 ? '.project-create-short' : '.project-create-full')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const fixed = await geometry(page);
  await expect(headerCreate).toBeInViewport({ ratio: 1 });
  await expect(headerCreate.locator('.project-create-short')).toBeVisible();
  await expect(button(page, 'Discuss')).toBeDisabled();
  await expect(button(page, 'Summarize')).toHaveCount(0);
  await expect(page.locator('.generator-shortcuts')).toHaveCount(0);
  await (await storyTools(page)).getByRole('button', { name: 'Discuss your story' }).click();
  await expect(composer).toBeFocused();
  expect(calls).toEqual([]);
  await composer.fill('There are three visitors.');
  await button(page, 'Discuss').click();
  await composer.fill(draft);
  const firstSummary = await generatorSummary(page);
  await firstSummary.getByRole('button', { name: 'Summarize & review' }).click();
  await expect(firstSummary.getByLabel('Review Brainstorm summary')).toHaveValue('The house has three visitors.');
  await firstSummary.getByLabel('Review Brainstorm summary').fill('Three visitors reach the house in the morning.');
  await firstSummary.getByRole('button', { name: 'Accept summary' }).click();
  await dialog(page, 'Story tools').getByRole('button', { name: 'Discuss your story' }).click();
  await expect(composer).toHaveValue(draft);
  expect(await geometry(page)).toEqual(fixed);
  await button(page, 'Discuss').click();
  await expect(page.getByText('We could let the keeper decide who crosses the threshold.').last()).toBeVisible();
  await composer.fill('A separate unsent thought.');

  const review = dialog(page, 'Review & create story');
  await headerCreate.click();
  await expect(review.getByText('New discussion since summary')).toBeVisible();
  await expect(review.getByText('Newer discussion details may not transfer. The full conversation stays in the generator.')).toBeVisible();
  await review.getByLabel('Title').fill('The independent house');
  for (const name of ['Include the opening', 'Include starting ideas', 'Include background and its accepted brief', 'Include accepted Brainstorm summaries']) {
    await expect(review.getByRole('checkbox', { name })).toBeChecked();
    await review.getByRole('checkbox', { name }).uncheck();
  }
  await review.getByRole('button', { name: 'Discussion summary' }).click();
  const summary = dialog(page, 'Discussion summary');
  await summary.getByRole('button', { name: 'Update summary' }).click();
  await expect(summary.getByText('Summary unavailable · retry')).toBeVisible();
  await expect(summary.getByText('Accepted summary 1')).toBeVisible();
  await summary.getByRole('button', { name: 'Retry summary' }).click();
  await expect(summary.getByLabel('Review Brainstorm summary')).toHaveValue('Keep the doors open to visitors.');
  await summary.getByRole('button', { name: 'Accept summary' }).click();
  await expect(review.getByLabel('Title')).toHaveValue('The independent house');
  await expect(review.getByText('2 accepted summaries excluded')).toBeVisible();
  await expect(review.getByRole('checkbox', { name: 'Include starting ideas' })).not.toBeChecked();
  await review.getByRole('button', { name: 'Opening', exact: true }).click();
  await button(page, 'Write my own').click();
  await dialog(page, 'Edit opening').getByLabel('Opening', { exact: true }).fill('Unsaved opening.');
  await page.keyboard.press('Escape');
  await dialog(page, 'Save changes to the opening?').getByRole('button', { name: 'Discard changes' }).click();
  await button(page, 'Close Opening').click();
  await expect(review.getByLabel('Title')).toHaveValue('The independent house');
  await expect(review.getByRole('checkbox', { name: 'Include the opening' })).not.toBeChecked();
  await expect(review.getByRole('button', { name: 'Create independent story' })).toBeInViewport({ ratio: 1 });
  expect((await review.boundingBox())?.width).toBe(320);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: info.outputPath('phone-320-dark-final-review.png') });
  expect(await geometry(page)).toEqual(fixed);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === '1') {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('Synthetic creation storage limit', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  await review.getByRole('button', { name: 'Create independent story' }).click();
  await expect(review.getByRole('alert')).toBeVisible();
  await expect(review.getByLabel('Title')).toHaveValue('The independent house');
  await expect(review.getByText('2 accepted summaries excluded')).toBeVisible();
  await review.getByRole('button', { name: 'Create independent story' }).evaluate(node => {
    (node as HTMLButtonElement).click();
    (node as HTMLButtonElement).click();
  });
  await expect(titles(page)).toHaveText('The independent house');
  await expect(dialog(page, 'Make it your story')).toHaveCount(0);
  await expect(page.getByText('Accepted Brainstorm summary')).toHaveCount(0);
  await button(page, 'Open library').click();
  await expect(button(page, 'The independent house')).toHaveCount(1);
  await expect(button(page, 'The independent house 2')).toHaveCount(0);
  await button(page, 'The very long house title about a keeper at the threshold').click();
  await expect(dialog(page, 'Prepare your story')).toHaveCount(0);
  await expect(composer).toHaveValue('A separate unsent thought.');
  expect(calls).toEqual(['discussion', 'summary', 'discussion', 'summary', 'summary']);
});

test('ordinary setup opens on creation and the versioned preference can be reset', async ({ page }, info) => {
  const external: string[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, route => {
    if (route.request().url() !== 'https://accounts.google.com/gsi/client') external.push(route.request().url());
    return route.abort();
  });
  await vault(page);
  await create(page, 'A shore story');
  const setup = dialog(page, 'Make it your story');
  await expect(setup.getByRole('button', { name: 'POV & agency' })).toHaveAccessibleDescription(/Using defaults/);
  await setup.getByRole('button', { name: 'Your Coauthor' }).click();
  await expect(dialog(page, 'Coauthor personality')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(setup).toBeVisible();
  await page.screenshot({ path: info.outputPath('desktop-light-quick-setup.png') });
  await setup.getByLabel('Do not show this again').check();
  await setup.getByRole('button', { name: 'Start writing' }).click();
  await expect(setup).toHaveCount(0);
  await button(page, 'Open library').click();
  await button(page, 'A shore story').click();
  await expect(setup).toHaveCount(0);
  await button(page, 'Open library').click();
  await create(page, 'A second story');
  await expect(titles(page)).toHaveText('A second story');
  await expect(setup).toHaveCount(0);
  await page.getByLabel('App menu').click();
  await button(page, 'Story setup…').click();
  await expect(setup).toBeVisible();
  await setup.getByRole('button', { name: 'Start writing' }).click();
  await page.getByLabel('App menu').click();
  await button(page, 'Settings').click();
  const settings = dialog(page, 'Settings');
  const preference = settings.getByLabel('Show setup for new stories');
  await expect(preference).not.toBeChecked();
  await preference.check();
  await settings.getByLabel('Theme').selectOption('dark');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await button(page, 'Open library').click();
  await create(page, 'A third story');
  await expect(setup).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(external).toEqual([]);
});

test('ordinary setup saves direct notes and sends large material to a separate generator only when asked', async ({ page }, info) => {
  const external: string[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, route => {
    if (route.request().url() !== 'https://accounts.google.com/gsi/client') external.push(route.request().url());
    return route.abort();
  });
  await page.setViewportSize({ width: 430, height: 850 });
  await vault(page);
  await create(page, 'Borrowed harbor');
  const setup = dialog(page, 'Make it your story');
  const openMaterial = () => setup.getByRole('button', { name: 'Existing material' }).click();
  const paste = async (title: string, text: string) => {
    await button(page, '+ Add background').click();
    await button(page, 'Paste text').click();
    await page.getByLabel('Title (optional)').fill(title);
    await page.getByLabel('Background text').fill(text);
    await button(page, 'Review material').click();
  };
  await openMaterial();
  await paste('Harbor rules', 'The tide gates open twice a day.');
  await button(page, 'Add to background').click();
  await expect(setup).toBeVisible();
  await openMaterial();
  await expect(dialog(page, 'Background & reference').getByRole('button', { name: /Harbor rules.*Pasted text/ })).toBeVisible();
  await paste('Gate archive', 'The harbor’s porters bring the lock operators their evening meals.\n\n'.repeat(550));
  await page.screenshot({ path: info.outputPath('ordinary-430-large-reference.png') });
  await button(page, 'Use a separate generator').click();
  await expect(dialog(page, 'Prepare in a separate generator')).toContainText('Your current story stays as it is.');
  await page.getByLabel('Generator title').fill('Gate archive generator');
  await button(page, 'Create generator').click();
  await expect(titles(page)).toHaveText('Gate archive generator');
  await expect(dialog(page, 'Use your material')).toContainText('Gate archive');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Brainstorm draft')).toBeVisible();
  await button(page, 'Open library').click();
  await button(page, 'Borrowed harbor').click();
  await page.getByLabel('App menu').click();
  await button(page, 'Story setup…').click();
  await openMaterial();
  const hub = dialog(page, 'Background & reference');
  await expect(hub).toContainText('Harbor rules');
  await expect(hub).not.toContainText('Gate archive');
  expect(external).toEqual([]);
});

test('generator style review preserves title and copy choices through the style editor', async ({ page }) => {
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, route => route.abort());
  await vault(page);
  await create(page, 'Reusable workshop', 'generator');
  const prep = await storyTools(page);
  const style = dialog(page, 'Narrative style');
  await prep.getByRole('button', { name: 'Story settings' }).click();
  await dialog(page, 'Story settings').getByRole('button', { name: 'Narrative style' }).click();
  await style.getByRole('checkbox', { name: /^Drama/ }).check();
  await style.getByRole('button', { name: 'Save', exact: true }).click();
  const settings = dialog(page, 'Story settings');
  await expect(style).toBeHidden();
  await settings.getByRole('button', { name: 'Close dialog' }).click();
  await button(page, 'Review & create story').click();
  const review = dialog(page, 'Review & create story');
  await review.getByLabel('Title').fill('Independent workshop');
  await review.getByRole('checkbox', { name: 'Include the opening' }).uncheck();
  const includeStyle = review.getByRole('checkbox', { name: 'Include narrative style' });
  await expect(includeStyle).toBeChecked();
  await includeStyle.uncheck();
  await review.getByRole('button', { name: 'Narrative style' }).click();
  await style.getByRole('checkbox', { name: /^Action/ }).check();
  await style.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(review.getByLabel('Title')).toHaveValue('Independent workshop');
  await expect(review.getByRole('checkbox', { name: 'Include the opening' })).not.toBeChecked();
  await expect(includeStyle).not.toBeChecked();
  await expect(review.getByText('Natural in the new story')).toBeVisible();
  await review.getByRole('button', { name: 'Create independent story' }).click();
  await expect(titles(page)).toHaveText('Independent workshop');
});

for (const kind of ['generator', 'story'] as const) {
  test('one planning question with no layout shift in ' + kind, async ({ page }) => {
    await page.setViewportSize({ width: kind === 'generator' ? 320 : 1200, height: 820 });
    await page.emulateMedia({ colorScheme: kind === 'generator' ? 'dark' : 'light' });
    const question = 'Find something in this story worth developing. Show me one way it could matter.';
    const premise = 'The mail boat visits each island in summer.';
    const refusal = 'No crockery. She recognizes each engine by sound.';
    const opening = 'The mail boat put in after the tide turned.';
    const requests: { system: string; user: Record<string, unknown> }[] = [];
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/u, async route => {
      if (route.request().url() !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
      const { messages } = route.request().postDataJSON();
      const system = messages[0].content;
      const user = JSON.parse(messages[1].content);
      const names = system.startsWith('Extract only');
      if (!names) requests.push({ system, user });
      const content = JSON.stringify(names ? { characters: [] } : {
        reply: user.currentAuthor === premise ? 'The islanders could leave tea on the landings.'
          : user.currentAuthor === refusal ? 'She could recognize the boat before it clears the headland.'
            : 'Give the boat a shelf for borrowed cups.',
      });
      return route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
    });
    await vault(page, true);
    await page.getByLabel('App menu').click();
    await button(page, 'Settings').click();
    await page.getByRole('combobox', { name: 'System prompt version' }).selectOption('2.3');
    await button(page, 'Save settings').click();
    await create(page, 'June mail', kind);
    const starter = button(page, 'What stands out?');
    if (kind === 'story') {
      await dialog(page, 'Make it your story').getByRole('button', { name: 'Start writing' }).click();
      await expect(starter).toHaveCount(0);
      await button(page, 'Add passage').click();
      const add = dialog(page, 'Add passage');
      await add.locator('textarea').fill(opening);
      await button(page, 'Save passage').click();
      await expect(add).toBeHidden();
      await button(page, 'Brainstorm').click();
    }
    await expect(starter).toBeVisible();
    const before = await geometry(page);
    const draftBox = page.getByRole('textbox', { name: 'Brainstorm draft' });
    await draftBox.fill('Keep me');
    await expect(starter).toHaveCount(0);
    await expect(draftBox).toHaveValue('Keep me');
    expect(await geometry(page)).toEqual(before);
    expect(requests).toEqual([]);
    const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
    if (kind === 'generator') {
      await draftBox.fill(premise);
      await button(page, 'Discuss').click();
      await expect(pane.getByText('The islanders could leave tea on the landings.', { exact: true })).toBeVisible();
      expect(requests.map(call => call.user.currentAuthor)).toEqual([premise]);
      expect(requests[0].system).toContain('Connect a premise detail');
    } else {
      await draftBox.fill('');
    }
    await starter.focus();
    await page.keyboard.press('Enter');
    await expect(pane.getByText('Give the boat a shelf for borrowed cups.', { exact: true })).toBeVisible();
    await expect(pane.getByText(question, { exact: true })).toHaveCount(1);
    const sent = requests.at(-1)!;
    expect(sent.user.currentAuthor).toBe(question);
    expect(sent.system).toContain('Answer the request first.');
    expect(sent.system).toContain('Respect ownership and refusals.');
    if (kind === 'story') {
      expect(requests.map(call => call.user.currentAuthor)).toEqual([question]);
      expect(sent.system).toContain('Check the latest action and who knows what');
      expect(JSON.stringify(sent.user)).toContain(opening);
    }
    await expect(draftBox).toHaveValue('');
    expect(await geometry(page)).toEqual(before);
    for (const width of [320, 390, 840, 1200]) {
      await page.setViewportSize({ width, height: 820 });
      await expect(starter).toBeInViewport({ ratio: 1 });
      expect(await starter.evaluate(el => {
        const r = el.getBoundingClientRect(), row = el.parentElement!.getBoundingClientRect();
        return (innerWidth > 760 || r.height >= 44) && r.top >= row.top - 1 && r.bottom <= row.bottom + 1;
      })).toBe(true);
    }
    await draftBox.fill(refusal);
    await button(page, 'Discuss').click();
    await expect(pane.getByText('She could recognize the boat before it clears the headland.', { exact: true })).toBeVisible();
    expect(requests.map(call => call.user.currentAuthor)).toEqual(kind === 'generator' ? [premise, question, refusal] : [question, refusal]);
    expect(JSON.stringify(requests.at(-1)?.user.workingDiscussion)).toContain('borrowed cups');
    await expect(pane.getByRole('button', { name: 'Accept memory change' })).toHaveCount(0);
  });
}

test('generator recovery keeps saved text visible and requires consent to copy it while editing', async ({ page }) => {
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, route => route.abort());
  await page.setViewportSize({ width: 320, height: 660 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await vault(page);
  await button(page, 'New story generator').click();
  const fresh = dialog(page, 'New story generator');
  await fresh.getByLabel('Title', { exact: true }).fill('Train generator');
  await fresh.getByLabel('Existing text').fill('The last train left without a whistle.');
  await fresh.getByRole('button', { name: 'Create generator', exact: true }).click();

  const review = dialog(page, 'Review & create story');
  await page.getByRole('button', { name: 'Review & create story' }).click();
  await review.getByRole('button', { name: 'Opening', exact: true }).click();
  await button(page, 'direct edit').click();
  const editor = dialog(page, 'Edit opening');
  const input = editor.getByRole('textbox', { name: 'Opening', exact: true });
  await input.fill('A local alternative waits in the station.');
  await page.keyboard.press('Escape');
  const guard = dialog(page, 'Save changes to the opening?');
  await expect(guard.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('A local alternative waits in the station.');
  await page.waitForTimeout(600);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await page.getByRole('button', { name: 'Review & create story' }).click();
  await expect(review.getByText('Unsaved edits to opening')).toBeVisible();
  await expect(review.getByRole('button', { name: 'Create independent story' })).toBeDisabled();
  await review.getByRole('button', { name: 'Use saved version' }).click();
  await expect(review.getByRole('button', { name: 'Create independent story' })).toBeEnabled();
  await review.getByRole('checkbox', { name: 'Include the opening' }).uncheck();
  await review.getByRole('checkbox', { name: 'Include the opening' }).check();
  await expect(review.getByRole('button', { name: 'Create independent story' })).toBeDisabled();
  await review.getByRole('button', { name: 'Use saved version' }).click();
  await review.getByRole('button', { name: 'Create independent story' }).click();
  await expect(page.getByTestId('story-pane').getByText('The last train left without a whistle.')).toBeVisible();
  await expect(page.getByTestId('story-pane').getByText('A local alternative waits in the station.')).toHaveCount(0);
});

test('remembered detail review saves only checked wording and copies it without the summary', async ({ page }) => {
  const note = 'Spare key is in the blue teapot. Take it out before Mum comes.';
  const plan = 'Friday at 4 pm is the print inspection.';
  const requests: string[] = [];
  let nextDiscuss: Record<string, unknown> | undefined;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    const summary = messages[0].content.startsWith('Summarize this');
    if (data.currentAuthor === 'What do we know about the spare key?') {
      nextDiscuss = data;
      return route.fulfill({ json: { choices: [{ message: { content: '{"reply":"The spare key is in the blue teapot."}' }, finish_reason: 'stop' }] } });
    }
    requests.push(summary ? 'summary' : 'brainstorm');
    const partner = data.workingDiscussion?.find((row: { speaker: string }) => row.speaker === 'partner');
    const result = summary ? { text: 'The inspection time is still provisional.', rememberedDetails: [{
      text: note, from: data.discussion.filter((row: { text: string }) =>
        row.text.includes(note) || row.text.startsWith('Keep the note')).map((row: { alias: string }) => row.alias), verbatim: true,
    }] } : partner
      ? { reply: 'These are ready to review.', rememberedDetails: [
        { text: note, from: ['a0', partner.alias], verbatim: true },
        { text: plan, from: ['a0', partner.alias] },
      ] } : { reply: `${plan}\n\n${note}` };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'stop' }] } });
  });
  await vault(page, true);
  await create(page, 'Cinema generator', 'generator');
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  const input = pane.getByRole('textbox', { name: 'Brainstorm draft' });
  const send = pane.locator('.composer').getByRole('button', { name: 'Discuss', exact: true });
  await input.fill('Give me a time for the inspection and one note to leave on the kitchen table.');
  await send.click();
  await expect(pane.getByText(note, { exact: false })).toBeVisible();
  await input.fill('Keep the note exactly. Put the appointment up for review.');
  await send.click();
  const group = pane.locator('.remembered-review');
  await expect(group.getByRole('button', { name: 'Save selected details (0)' })).toBeDisabled();
  await expect(group.getByRole('checkbox')).toHaveCount(2);
  await group.getByRole('checkbox', { name: 'Select detail 1' }).check();
  const summary = await generatorSummary(page);
  await summary.getByRole('button', { name: 'Summarize & review' }).click();
  await summary.getByRole('button', { name: 'Accept summary', exact: true }).click();
  await expect(group.getByText('Remembered details · 0 saved · 2 to review')).toBeVisible();
  await expect(group.getByRole('checkbox', { name: 'Select detail 1' })).toBeChecked();
  await page.getByLabel('App menu').click();
  await button(page, 'Lock vault').click();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(group.getByText('Remembered details · 0 saved · 2 to review')).toBeVisible();
  await group.getByRole('checkbox', { name: 'Select detail 1' }).check();
  await group.getByRole('button', { name: 'Save selected details (1)' }).click();
  await expect(group.getByText('Remembered details · 1 saved · 1 to review')).toBeVisible();
  await page.getByRole('button', { name: 'Review & create story' }).click();
  const review = dialog(page, 'Review & create story');
  await expect(review.getByText(/1 saved · 1 to review/)).toBeVisible();
  await review.getByRole('checkbox', { name: 'Include accepted Brainstorm summaries' }).uncheck();
  await review.getByRole('button', { name: 'Create independent story' }).click();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  const memory = page.getByRole('region', { name: 'Memory', exact: true });
  await memory.locator('#remembered-details > summary').click();
  const remembered = memory.getByRole('textbox', { name: 'Remembered detail', exact: true });
  await expect(remembered).toHaveCount(1);
  await expect(remembered).toHaveValue(note);
  await expect(pane.getByText('The inspection time is still provisional.')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Writing' }).click();
  const coauthor = page.getByRole('region', { name: 'Writing Coauthor' });
  await coauthor.getByRole('textbox', { name: 'Writing Coauthor draft' }).fill('What do we know about the spare key?');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect.poll(() => nextDiscuss?.corrections).toEqual([note]);
  expect(JSON.stringify(nextDiscuss)).not.toContain(plan);
  expect(requests).toEqual(['brainstorm', 'brainstorm', 'summary']);
});

test('summary coverage warns after reply replacement and can be refreshed after unlock', async ({ page }) => {
  let replacement = false;
  let refreshedDiscussion: { text: string }[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    const summary = messages[0].content.startsWith('Summarize this');
    if (summary && replacement) refreshedDiscussion = data.discussion;
    const routeText = replacement ? 'Take the blue tram.' : 'Take the green ferry.';
    const reply = summary ? { text: routeText } : { reply: routeText };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } });
  });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await vault(page, true);
  await create(page, 'Ways across', 'generator');
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  await pane.getByLabel('Brainstorm draft').fill('How should the group cross?');
  await button(page, 'Discuss').click();
  await expect(pane.getByText('Take the green ferry.', { exact: true })).toBeVisible();
  const firstSummary = await generatorSummary(page);
  await firstSummary.getByRole('button', { name: 'Summarize & review' }).click();
  await expect(firstSummary.getByLabel('Review Brainstorm summary')).toHaveValue('Take the green ferry.');
  await firstSummary.getByRole('button', { name: 'Accept summary' }).click();
  await expect(firstSummary).toBeHidden();
  await dialog(page, 'Story tools').getByRole('button', { name: 'Close dialog' }).click();
  const fixed = await geometry(page);
  replacement = true;
  await pane.getByRole('button', { name: 'Reply actions' }).click();
  await pane.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(pane.getByText('Take the blue tram.', { exact: true })).toBeVisible();
  expect(await geometry(page)).toEqual(fixed);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(page.getByLabel('Brainstorm draft')).toBeVisible();
  await button(page, 'Review & create story').click();
  const review = dialog(page, 'Review & create story');
  await expect(review.getByRole('button', { name: 'Create independent story' })).toBeEnabled();
  await expect(review.getByText(/Earlier discussion falls outside the accepted coverage/)).toBeVisible();
  await review.getByRole('button', { name: 'Discussion summary' }).click();
  const summary = dialog(page, 'Discussion summary');
  await summary.getByText('Accepted summary 1').click();
  await expect(summary.getByText('Take the green ferry.', { exact: true })).toBeVisible();
  await summary.getByRole('button', { name: 'Review omitted discussion' }).click();
  await expect(summary.getByText('1 messages in this range')).toBeVisible();
  await summary.getByRole('button', { name: 'Summarize this range' }).click();
  await expect(summary.getByLabel('Review Brainstorm summary')).toHaveValue('Take the blue tram.');
  await expect(refreshedDiscussion).toEqual([expect.objectContaining({ text: 'Take the blue tram.' })]);
  await summary.getByRole('button', { name: 'Accept summary' }).click();
  await expect(review.getByText(/Earlier discussion falls outside the accepted coverage/)).toHaveCount(0);
  await expect(review.getByText('2 accepted summaries')).toBeVisible();
});

test('editing a proposed detail keeps a later summary from offering the superseded claim', async ({ page }) => {
  const original = 'Only Mara knows the bell is cracked.';
  const corrected = 'Only Silas knows the bell is cracked.';
  let outgoing: Record<string, unknown> | undefined;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    const summary = messages[0].content.startsWith('Summarize this');
    if (summary) outgoing = data;
    const result = summary ? { text: 'The secret stays private.', rememberedDetails: [{
      text: original, from: [data.discussion.find((row: { text: string }) => row.text === original).alias],
    }] } : data.currentAuthor === original ? { reply: 'That stays private.', rememberedDetails: [{ text: original, from: ['a0'] }] }
      : { reply: 'There is a tram at six.' };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) }, finish_reason: 'stop' }] } });
  });
  await page.setViewportSize({ width: 360, height: 700 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await vault(page, true);
  await create(page, 'Bell generator', 'generator');
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  const input = pane.getByLabel('Brainstorm draft');
  const send = pane.locator('.composer').getByRole('button', { name: 'Discuss', exact: true });
  await expect(input).toBeVisible();
  const fixed = await geometry(page);
  await input.fill(original);
  await send.click();
  const group = pane.locator('.remembered-review');
  await group.getByRole('button', { name: 'Edit', exact: true }).click();
  await group.getByRole('textbox', { name: 'Detail 1 wording' }).fill(corrected);
  await group.getByRole('button', { name: 'Done editing' }).click();
  await group.getByRole('checkbox', { name: 'Select detail 1' }).check();
  await group.getByRole('button', { name: 'Save selected details (1)' }).click();
  await expect(group.getByText('Remembered details · 1 saved · 0 to review')).toBeVisible();
  await expect(group.getByText(corrected)).toBeVisible();
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(group.getByText(corrected)).toBeVisible();
  await input.fill('When is the tram?');
  await send.click();
  await expect(pane.getByText('There is a tram at six.')).toBeVisible();
  const summary = await generatorSummary(page);
  await summary.getByRole('button', { name: 'Summarize & review' }).click();
  await expect(summary.getByLabel('Review Brainstorm summary')).toHaveValue('The secret stays private.');
  await expect(group).toHaveCount(1);
  await expect(pane.getByRole('checkbox', { name: 'Select detail 1' })).toHaveCount(0);
  await summary.getByRole('button', { name: 'Accept summary' }).click();
  expect(outgoing?.corrections).toEqual([corrected]);
  expect(await geometry(page)).toEqual(fixed);
});

for (const field of ['Foundation', 'Opening'] as const) {
  test(field + ' uses one scoped draft, selected Edit, Discuss, fresh Retry, Remove and Undo', async ({ page }) => {
    const calls: { system: string; body: Record<string, unknown>; raw: string }[] = [];
    const kind = field.toLowerCase();
    const prose = 'At noon, June stood at the locked side door and listened for the pipes to settle.';
    const second = 'June turned the painted key, then called down the corridor to her brother.';
    const third = 'Her brother stayed on the landing, turning the key slowly between his fingers.';
    const staged = 'June laid the painted key on the workbench.';
    let starts = 0;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
      if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
      const { messages } = route.request().postDataJSON();
      if (messages[0].content.startsWith('Extract only')) return route.fulfill({ json: { choices: [
        { message: { content: '{"characters":[]}' }, finish_reason: 'stop' },
      ] } });
      const body = JSON.parse(messages[1].content);
      calls.push({ system: messages[0].content, body, raw: messages[1].content });
      const reply = body.attachedProposal ? { reply: 'Put the key downstairs.', directions: 'Leave the choice with June.' } :
        { reply: 'Ready for review.', changes: [{ kind, text: [prose, second, third][starts++] }] };
      return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } });
    });
    await vault(page, true);
    await create(page, 'A painted key', 'generator');
    const composer = page.getByLabel('Brainstorm draft');
    await composer.fill('Unsent ordinary thought.');
    const fixed = await geometry(page);
    const card = await documentCard(page, field);
    expect(calls).toHaveLength(0);
    expect(await geometry(page)).toEqual(fixed);
    await button(page, `Draft ${field}`).click();
    await expect(card).toContainText(prose);
    await page.locator(`[aria-label="${field} mode"]`).getByRole('button', { name: 'Discuss' }).click();
    const question = page.getByLabel(`Question about ${field}`);
    await question.fill('What should June do with the key?');
    await question.press('Control+Enter');
    await expect(page.getByText('Put the key downstairs.', { exact: true })).toBeVisible();
    expect(calls[1].raw.split(prose)).toHaveLength(2);
    expect(calls[1].body.attachedProposal).toMatchObject({ kind, text: prose });
    expect(await geometry(page)).toEqual(fixed);
    await button(page, 'Revise').click();
    const directions = page.getByLabel(`${field} revision instructions`);
    await directions.fill('Use the key as a source of tension.');
    await directions.press('Control+Enter');
    await expect(card).toContainText(second);
    expect(calls[2].body.revisionInput).toEqual({ field: kind, text: prose });
    expect(calls[2].raw.split(prose)).toHaveLength(2);
    await button(page, 'Retry').click();
    await expect(card).toContainText(third);
    expect(calls[3].raw).not.toContain(second);
    expect(calls[3].raw).not.toContain(prose);
    expect(calls.map(row => row.body.currentAuthor)).toEqual([
      kind === 'opening' ? 'Draft the Opening scene for this story.' : 'Draft a Foundation for this story.',
      'What should June do with the key?', `Revise this ${field} using my directions.`,
      kind === 'opening' ? 'Draft the Opening scene for this story.' : 'Draft a Foundation for this story.',
    ]);
    await button(page, 'Remove').click();
    const removal = dialog(page, 'Remove proposal');
    await expect(removal).toContainText(third);
    await removal.getByRole('button', { name: 'Remove proposal', exact: true }).click();
    await card.getByText('Versions').click();
    await card.getByRole('button', { name: 'Version 2 · Proposal' }).click();
    await button(page, 'direct edit').click();
    await page.getByLabel(`${field} wording`).fill(staged);
    await button(page, 'Done').click();
    await card.getByRole('button', { name: `Accept ${field}` }).click();
    await expect(card).toContainText(staged);
    await card.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(card).toContainText(`No saved ${field}.`);
    await card.getByRole('button', { name: `Close ${field}`, exact: true }).click();
    if (await dialog(page, 'Story tools').isVisible()) await dialog(page, 'Story tools').getByRole('button', { name: 'Close dialog' }).click();
    await expect(composer).toHaveValue('Unsent ordinary thought.');
    expect(calls).toHaveLength(4);
    expect(await geometry(page)).toEqual(fixed);
  });
}

test('Story tools stay reachable and toggles and Sketch preserve draft and geometry', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(5000);
  const external: string[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, route => { external.push(route.request().url()); return route.abort(); });
  await vault(page);
  await create(page, 'A school show', 'generator');
  const draft = page.getByLabel('Brainstorm draft');
  await draft.fill('June Park has one painting to hang.');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [[320, 680], [390, 844], [760, 860], [900, 800], [1919, 963]] as const) {
      await page.setViewportSize({ width, height });
      const tools = await storyTools(page);
      const rows = tools.locator('.story-topic-list li');
      await expect(rows).toHaveCount(8);
      await expect(rows.locator('label')).toHaveText(['Premise', 'Main characters', 'Relationships', 'Supporting cast',
        'Places & routines', 'Sensory details', 'Rules & limits', 'Opening situation']);
      const offset = await rows.first().locator('label').evaluate(el => {
        const box = el.querySelector('input')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNode(el.lastChild!);
        const text = range.getBoundingClientRect();
        return Math.abs(box.top + box.height / 2 - text.top - text.height / 2);
      });
      expect(offset).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const first = rows.first().getByRole('checkbox');
      const fixed = await geometry(page);
      await first.click();
      await expect(first).toBeChecked();
      await first.click();
      await expect(first).not.toBeChecked();
      expect(await geometry(page)).toEqual(fixed);
      if (await dialog(page, 'Story tools').isVisible()) await dialog(page, 'Story tools').getByRole('button', { name: 'Close dialog' }).click();
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const tools = await storyTools(page);
  await tools.getByRole('button', { name: 'Sketch supporting cast' }).click();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(/June Park has one painting to hang.\n\nSuggest three people/);
  await button(page, 'Undo sketch insertion').click();
  await expect(draft).toHaveValue('June Park has one painting to hang.');
  await (await storyTools(page)).getByRole('button', { name: 'Sketch sensory details' }).click();
  await expect(draft).toHaveValue(/hang\.\n\nSketch the physical and sensory details of the important people/);
  await button(page, 'Sketch options').click();
  const sensory = dialog(page, 'Sketch · Sensory details');
  await sensory.getByLabel('Who or what?').fill('Ôtis’s paws and the $& latch');
  await sensory.getByRole('button', { name: 'Use for this sketch', exact: true }).click();
  await expect(draft).toHaveValue(/Ôtis’s paws and the \$& latch/);
  await button(page, 'Undo sketch insertion').click();
  await expect(draft).toHaveValue('June Park has one painting to hang.');
  expect(external).toEqual([]);
});

test('named sketch, chosen facets and scan findings lead to independently approved material', async ({ page }) => {
  const calls: { system: string; input: Record<string, any> }[] = [];
  const first = 'June Park calls her friend Inez by her first name at school.';
  const sketchAnswer = 'Inez hangs her yellow raincoat on the coat rack beside the studio.';
  const savedOpening = '“Ms Park,” Inez said, as June left the school studio.';
  const correctedOpening = '“June,” Inez said, and lifted the coat off the studio peg.';
  await page.setViewportSize({ width: 900, height: 800 });
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const system = messages[0].content;
    const input = JSON.parse(messages[1].content);
    calls.push({ system, input });
    const a = input.excerpts?.find((item: { text: string }) => item.text === first)?.alias;
    let reply: unknown = { reply: 'The public name and place can shape the scene.',
      topicsDiscussed: ['relationships', 'setting'], characterMentions: [{ name: 'June Park', source: 'a0', quote: first }] };
    if (system.startsWith('Identify up to five missing details')) reply = { heading: 'What June sees', facets: [
      { label: 'A small habit', prompt: 'Give June Park a habit that shows when she feels at home.' },
      { label: 'A keepsake', prompt: 'Give June Park an object to pass to Inez.' },
    ] };
    else if (input.task === 'opening') reply = { findings: [{ kind: 'conflict', passage: 'Ms Park',
      from: [a], reason: 'The greeting at school uses first names.', direction: 'Use the agreed greeting at the studio.' }] };
    else if (input.task) reply = { notes: [] };
    else if (input.revisionInput) reply = { reply: 'The greeting follows the school routine.', changes: [{ kind: 'opening', text: correctedOpening }] };
    else if (input.currentAuthor?.includes('a habit that shows')) reply = { reply: sketchAnswer,
      suggestedDetails: [{ text: 'Inez hangs her yellow raincoat beside the studio.', quote: sketchAnswer }] };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } });
  });
  await vault(page, true);
  await button(page, 'New story generator').click();
  await page.getByLabel('Title', { exact: true }).fill('The studio coat');
  await page.getByLabel('Existing text').fill(savedOpening);
  await button(page, 'Create generator').click();
  await page.getByLabel('Brainstorm draft').fill(first);
  await button(page, 'Discuss').click();
  await button(page, 'Sketch June Park').click();
  await button(page, 'Sketch options').click();
  const options = dialog(page, 'Sketch · Main characters');
  await options.getByText('June Park · Your message').click();
  await expect(options).toContainText(first);
  await options.getByRole('button', { name: 'Tailor with AI' }).click();
  await options.getByRole('checkbox', { name: /A keepsake/ }).uncheck();
  await options.getByRole('button', { name: 'Use selected' }).click();
  await expect(page.getByLabel('Brainstorm draft')).toHaveValue('Give June Park a habit that shows when she feels at home.');
  expect(calls).toHaveLength(2);
  await button(page, 'Discuss').click();
  await expect(page.getByTestId('coauthor-pane').locator('.message > p').filter({ hasText: sketchAnswer })).toBeVisible();
  await button(page, '1 details to review').click();
  const notes = page.getByRole('region', { name: 'Organize notes' });
  await notes.getByRole('checkbox', { name: 'Select detail 1' }).check();
  await notes.getByRole('button', { name: 'Save selected (1)' }).click();
  await expect(notes.getByText(/1 saved · 0 to review/)).toBeVisible();
  await notes.getByRole('button', { name: 'All discussion' }).click();
  await notes.getByRole('button', { name: 'Scan discussion' }).click();
  await expect(notes.getByRole('status')).toContainText('4 of 4 steps');
  expect(calls.filter(call => call.input.revisionInput)).toHaveLength(0);
  await notes.getByRole('button', { name: 'Review revision' }).click();
  const opening = page.getByRole('article', { name: 'Opening', exact: true });
  await expect(opening).toContainText(savedOpening);
  await expect(page.getByLabel('Opening revision instructions')).toHaveValue('Use the agreed greeting at the studio.');
  await page.getByRole('group', { name: 'Opening revision actions' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(opening).toContainText(correctedOpening);
  const wire = calls.find(call => call.input.revisionInput)!.input;
  expect(wire.revisionInput).toEqual({ field: 'opening', text: savedOpening });
  expect(wire.corrections).toContain('Inez hangs her yellow raincoat beside the studio.');
  await opening.getByRole('button', { name: 'Accept revised Opening' }).click();
  await expect(opening.getByText('Saved', { exact: true })).toBeVisible();
  await opening.getByRole('button', { name: 'Close Opening' }).click();
  await expect(notes.getByText('Opening · Recheck available')).toBeVisible();
  const before = calls.length;
  await button(page, 'Review & create story').click();
  await dialog(page, 'Review & create story').getByRole('button', { name: 'Create independent story' }).click();
  await expect(page.getByTestId('story-pane')).toContainText(correctedOpening);
  expect(calls.filter(call => !call.system.startsWith('Extract only'))).toHaveLength(before);
});

test('existing-story sketches stay local and exact reply wording can become the first Background passage', async ({ page }) => {
  test.setTimeout(60_000);
  const selected = 'The fan swallows quiet voices.\nThe latch feels <warm>.';
  const reply = `${selected}\n\nThe fan swallows quiet voices. It runs all night.`;
  const opening = 'Mara closed the diner and checked the switch.';
  const requests: { system: string; user: Record<string, unknown>; stream: boolean }[] = [];
  let releaseTailoring!: () => void;
  const delayed = new Promise<void>(resolve => { releaseTailoring = resolve; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/, async route => {
    if (route.request().url() !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const system = messages[0].content;
    const user = JSON.parse(messages[1].content);
    if (!system.startsWith('Extract only')) requests.push({ system, user, stream });
    if (stream) return route.fulfill({ contentType: 'text/event-stream', body:
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'In the quiet, Mara turned the latch.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n` });
    let response: unknown = user.currentAuthor ? { reply } : { characters: [], sceneCuts: [], reply: '' };
    if (system.startsWith('Identify up to five missing details')) {
      if (user.subject === 'Mara’s kitchen') {
        await delayed;
        response = { heading: 'Earlier draft', facets: [{ label: 'Stale', prompt: 'An obsolete question?' }] };
      } else response = { heading: 'After the shift', facets: [
        { label: 'Warmth', prompt: 'What holds the warmth after closing?' },
        { label: 'Airflow', prompt: 'What moves when the door opens?' },
      ] };
    }
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(response) }, finish_reason: 'stop' }] } });
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await vault(page, true);
  await create(page, 'After closing');
  await dialog(page, 'Make it your story').getByRole('button', { name: 'Start writing' }).click();
  await expect(button(page, 'Sketch…')).toHaveCount(0);
  await button(page, 'Add passage').click();
  await dialog(page, 'Add passage').locator('textarea').fill(opening);
  await button(page, 'Save passage').click();
  await button(page, 'Brainstorm').click();
  const draft = page.getByLabel('Brainstorm draft');
  const sketch = button(page, 'Sketch…');
  const choices = dialog(page, 'Sketch…');
  const label = 'Sensory details';
  await expect(button(page, 'Summarize')).toBeVisible();
  await expect(button(page, 'What stands out?')).toHaveCount(0);
  await sketch.click();
  await expect(choices.locator('.story-sketch-choices button:not(.preparation-link)')).toHaveText([
    'A character', 'A relationship', 'Supporting characters', 'A place or routine', label, 'A world rule or limitation', 'A forthcoming situation',
  ]);
  await page.keyboard.press('Escape');
  await expect(sketch).toBeFocused();
  for (const choice of ['A character', 'A relationship', 'Supporting characters', 'A place or routine', label, 'A world rule or limitation', 'A forthcoming situation']) {
    await sketch.click();
    await choices.getByRole('button', { name: choice, exact: true }).click();
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(/Use what the retained story establishes\./);
    await button(page, 'Undo sketch insertion').click();
    await expect(draft).toHaveValue('');
  }
  await draft.fill('Keep this question.\n');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [[320, 480], [320, 568], [360, 640], [375, 667], [390, 844], [844, 390], [1280, 520], [1280, 860]]) {
      await page.setViewportSize({ width, height });
      const before = await geometry(page);
      await sketch.click();
      await choices.getByRole('button', { name: label, exact: true }).click();
      await expect(button(page, 'Sketch options')).toBeInViewport();
      await expect(button(page, 'Discuss')).toBeInViewport({ ratio: 0.98 });
      await button(page, 'Undo sketch insertion').click();
      await expect(draft).toHaveValue('Keep this question.\n');
      expect(await geometry(page)).toEqual(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  for (const version of ['2.2', '2.3']) {
    await page.getByLabel('App menu').click();
    await button(page, 'Settings').click();
    await page.getByRole('combobox', { name: 'System prompt version' }).selectOption(version);
    await button(page, 'Save settings').click();
    await expect(dialog(page, 'Settings')).toBeHidden();
    await expect(sketch).toBeVisible();
    await expect(draft).toHaveValue('Keep this question.\n');
    await draft.press('Control+a');
    await draft.press('Backspace');
    await expect(draft).toHaveValue('');
    await expect(button(page, 'What stands out?')).toHaveCount(version === '2.3' ? 1 : 0);
    await expect(button(page, 'Summarize')).toBeVisible();
    await draft.fill('Keep this question.\n');
  }
  expect(requests).toEqual([]);
  await draft.fill('What changes when Mara turns the fan off?');
  await button(page, 'Discuss').click();
  const prose = page.locator('.message > p').filter({ hasText: 'It runs all night.' });
  await expect(prose).toBeVisible();
  await expect(button(page, 'Summarize')).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(JSON.stringify(requests[0].user)).toContain(opening);
  const save = button(page, 'Save to Background');
  const review = dialog(page, 'Save to Background');
  // A cross-boundary selection falls back to the whole reply.
  await prose.evaluate(node => {
    const range = document.createRange();
    range.setStart(node.parentElement!.querySelector('.eyebrow')!.firstChild!, 0);
    range.setEnd(node.firstChild!, 10);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await save.click();
  await expect(review).toContainText('Whole reply');
  await expect(review.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(reply);
  await page.keyboard.press('Escape');
  await prose.evaluate((node, length) => {
    const range = document.createRange();
    range.setStart(node.firstChild!, 0);
    range.setEnd(node.firstChild!, length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  }, selected.length);
  await save.click();
  await expect(review).toContainText('Selected text');
  await expect(review.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(selected);
  const approved = 'At full speed the extractor swallows quiet voices.\nThe latch feels <warm>.';
  await review.getByLabel('Passage title').fill('Fan and latch');
  await review.getByRole('textbox', { name: 'Passage', exact: true }).fill(approved);
  await review.getByRole('button', { name: 'Save passage' }).click();
  await expect(review).toBeHidden();
  await expect(page.getByText('Saved to Background · Fan and latch')).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].system).toContain('a physical detail that changes what someone can hear or do');
  await sketch.click();
  await choices.getByRole('button', { name: label, exact: true }).click();
  await draft.fill('Keep my edited draft.');
  await button(page, 'Sketch options').click();
  const options = dialog(page, 'Sketch · Sensory details');
  const subject = options.getByLabel('Who or what?');
  await subject.fill('Mara’s kitchen');
  await button(page, 'Tailor with AI').click();
  await expect.poll(() => requests.at(-1)?.user.subject).toBe('Mara’s kitchen');
  await subject.fill('the night shift');
  releaseTailoring();
  await expect(button(page, 'Tailor with AI')).toBeEnabled();
  await expect(options.getByText('Stale', { exact: true })).toHaveCount(0);
  await button(page, 'Tailor with AI').click();
  await options.getByRole('checkbox', { name: /Airflow/ }).uncheck();
  await button(page, 'Append selected questions').click();
  await expect(draft).toHaveValue('Keep my edited draft.\n\nAbout the night shift:\n\nWhat holds the warmth after closing?');
  await expect(button(page, 'Undo sketch insertion')).toBeVisible();
  await button(page, 'Undo sketch insertion').click();
  await expect(draft).toHaveValue('Keep my edited draft.');
  await draft.fill('');
  await expect(button(page, 'What stands out?')).toBeVisible();
  await button(page, 'Writing').click();
  await button(page, 'Continue').click();
  await expect(page.getByTestId('story-pane')).toContainText('In the quiet, Mara turned the latch.');
  const written = requests.find(item => item.stream)!;
  expect(JSON.stringify(written.user)).toContain(JSON.stringify(approved));
  expect(JSON.stringify(written.user)).not.toContain('It runs all night.');
  await button(page, 'Brainstorm').click();
  await page.getByRole('button', { name: 'Undo Background save · Fan and latch' }).click();
  await expect(page.getByText('Saved to Background · Fan and latch')).toHaveCount(0);
});

test('Sketch several keeps one mixed diner batch and selectively saves a shared reply', async ({ page }) => {
  const requests: { system: string; user: { currentAuthor: string } }[] = [];
  let inFlight = 0, peak = 0;
  const replies = [
    'Mara holds her silver hair back with a black binder clip. She speaks in a rough alto and runs out of sound halfway through a laugh.',
    'Daniel has a button-sized burn on his wrist. He softens the last word when speaking to a regular.',
    'At full speed the extractor pulls the back door against its frame. The tile by the fryer holds heat past closing.',
    '1. Otis (animal)\nTwo clicks and a scrape give Otis away on tile.\n\n2. Ruth (person)\nRuth’s visor has gone cloudy.\n\n3. The counter (place)\nThe chrome lip chills bare forearms.\n\n4. Pepper (animal)\nA white tail feather flashes as the crow skitters.',
  ];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/u, async route => {
    if (route.request().url() !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
    const { messages } = route.request().postDataJSON();
    const index = requests.length;
    requests.push({ system: messages[0].content, user: JSON.parse(messages[1].content) });
    peak = Math.max(peak, ++inFlight);
    inFlight--;
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ reply: replies[index],
      topicsDiscussed: ['sensory', 'rules'], ideas: [{ text: 'Unsolicited idea' }] }) }, finish_reason: 'stop' }] } });
  });
  await vault(page, true);
  await create(page, 'The last diner shift', 'generator');
  const composer = page.getByLabel('Brainstorm draft');
  await composer.fill('My unsent draft about the night shift.');
  await (await storyTools(page)).getByRole('button', { name: 'Sketch sensory details', exact: true }).click();
  const inserted = await composer.inputValue();
  const geometryBefore = await geometry(page);
  await (await storyTools(page)).getByRole('button', { name: 'Sketch several…' }).click();
  const list = dialog(page, 'Sketch several');
  const preview = dialog(page, 'Review requests');
  const review = dialog(page, 'Review sketches');
  const add = list.getByRole('group', { name: 'Add subjects' });
  const append = async (kind: string, level: string, names: string) => {
    await add.getByLabel('Category').selectOption(kind);
    await add.getByLabel('Level').selectOption(level);
    await add.getByLabel('Names (one per line)').fill(names);
    await expect(list.getByRole('button', { name: 'Review requests' })).toBeDisabled();
    await add.getByRole('button', { name: 'Add to list' }).click();
  };
  await expect(list.getByText('0 sketches · 0 requests')).toBeVisible();
  await append('person', 'detailed', 'Mara\nDaniel');
  await append('place', 'detailed', 'The kitchen');
  await append('animal', 'brief', 'Otis');
  await append('person', 'brief', 'Ruth');
  await append('place', 'brief', 'The counter');
  await append('animal', 'brief', 'Pepper');
  await list.getByLabel('Shared focus (optional)').fill('What would a regular notice after closing?');
  await expect(list.getByText('7 sketches · 4 requests')).toBeVisible();
  const otis = list.getByRole('group', { name: 'Otis', exact: true });
  await otis.getByLabel('Level').selectOption('detailed');
  await expect(list.getByText('7 sketches · 5 requests')).toBeVisible();
  await list.getByRole('button', { name: 'Review requests' }).click();
  await preview.getByText('Detailed · Otis').click();
  await expect(preview.getByText(/Give distinctive markings or shape/)).toBeVisible();
  await preview.getByRole('button', { name: 'Back' }).click();
  await otis.getByLabel('Level').selectOption('brief');
  await list.getByRole('button', { name: 'Review requests' }).click();
  await expect(preview.getByText('7 sketches · 4 requests')).toBeVisible();
  expect(requests).toEqual([]);
  await preview.getByRole('button', { name: 'Run 4 requests' }).click();
  await expect(review.getByText('7 received · 0 saved · 4 of 4 requests attempted this run')).toBeVisible();
  expect(peak).toBe(1);
  expect(requests).toHaveLength(4);
  expect(requests[0].user.currentAuthor).toContain('Mara (person)');
  expect(requests[1].user.currentAuthor).toContain('Daniel (person)');
  expect(JSON.stringify(requests.slice(1))).not.toContain('binder clip');
  expect(requests[2].user.currentAuthor).toContain('The kitchen (place)');
  expect(requests[3].user.currentAuthor).toContain('4. Pepper (animal)');
  for (const request of requests) {
    expect(request.user.currentAuthor.match(/What would a regular notice after closing\?/g)).toHaveLength(1);
    expect(JSON.stringify(request)).not.toContain('My unsent draft');
    expect(request.system).not.toContain('Valid structured ideas save');
  }
  const reviewOtis = review.getByRole('group', { name: 'Otis · Brief' });
  const reviewCounter = review.getByRole('group', { name: 'The counter · Brief' });
  await expect(reviewOtis.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue('Two clicks and a scrape give Otis away on tile.');
  await reviewOtis.getByRole('checkbox').check();
  await reviewCounter.getByRole('checkbox').check();
  await review.getByRole('button', { name: 'Save selected (2)' }).click();
  await expect(review.getByText(/7 received · 2 saved/)).toBeVisible();
  await reviewOtis.getByRole('button', { name: 'Undo Background save' }).click();
  await expect(review.getByText(/7 received · 1 saved/)).toBeVisible();
  await review.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(composer).toHaveValue(inserted);
  await expect(page.getByText('Saved to Background · The counter')).toBeVisible();
  await expect(page.getByText('Saved to Background · Otis')).toHaveCount(0);
  expect(await geometry(page)).toEqual(geometryBefore);
  await expect(page.getByText('Unsolicited idea')).toHaveCount(0);
  await button(page, 'Undo sketch insertion').click();
  await expect(composer).toHaveValue('My unsent draft about the night shift.');
  expect(requests).toHaveLength(4);
});

test('Repeated sensory sketches keep their identities through review, retry, copy and reopen', async ({ page }) => {
  const questions: string[] = [];
  const appearance = 'Mara pins her silver hair up with a black binder clip.';
  const voice = 'Toward closing, Mara runs out of sound halfway through a laugh.';
  const gait = 'Two clicks and a scrape announce Otis on tile.';
  const rain = 'After rain, the curls on Otis’s neck smell like damp wool.';
  const responses = [
    appearance, voice, `1. Otis (animal)\n${gait}`, `1. Otis (animal)\n${rain}`, appearance,
  ];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4197\/)/u, async route => {
    if (route.request().url() !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
    const { messages } = route.request().postDataJSON();
    const { currentAuthor } = JSON.parse(messages[1].content);
    questions.push(currentAuthor);
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ reply: responses[questions.length - 1] }) },
      finish_reason: 'stop' }] } });
  });
  await vault(page, true);
  await create(page, 'Two looks at the diner', 'story');
  await dialog(page, 'Make it your story').getByRole('button', { name: 'Start writing' }).click();
  await button(page, 'Brainstorm').click();
  const composer = page.getByLabel('Brainstorm draft');
  await composer.fill('My unrelated question.');
  const openBatch = async () => {
    await button(page, 'Sketch…').click();
    await dialog(page, 'Sketch…').getByRole('button', { name: 'Sketch several…', exact: true }).click();
  };
  await openBatch();
  const list = dialog(page, 'Sketch several');
  const preview = dialog(page, 'Review requests');
  const review = dialog(page, 'Review sketches');
  await page.keyboard.press('Escape');
  const batchEntry = dialog(page, 'Sketch…').getByRole('button', { name: 'Sketch several…', exact: true });
  await expect(batchEntry).toBeFocused();
  await batchEntry.click();
  const add = list.getByRole('group', { name: 'Add subjects' });
  await add.getByLabel('Level').selectOption('detailed');
  await add.getByRole('button', { name: 'Add a row' }).click();
  await list.getByRole('group', { name: 'New sketch' }).getByLabel('Name', { exact: true }).fill('Mara');
  await list.getByRole('button', { name: 'Add another sketch for Mara' }).click();
  const maras = list.getByRole('group', { name: 'Mara', exact: true });
  await expect(maras).toHaveCount(2);
  await expect(maras.nth(1).getByLabel('Focus (optional)')).toBeFocused();
  await maras.nth(0).getByLabel('Focus (optional)').fill('Appearance');
  await maras.nth(1).getByLabel('Focus (optional)').fill('Voice when tired');
  await add.getByLabel('Level').selectOption('brief');
  await add.getByLabel('Category').selectOption('animal');
  await add.getByLabel('Names (one per line)').fill('Otis\nOtis');
  await add.getByRole('button', { name: 'Add to list' }).click();
  const otises = list.getByRole('group', { name: 'Otis', exact: true });
  await otises.nth(0).getByLabel('Focus (optional)').fill('Gait');
  await otises.nth(1).getByLabel('Focus (optional)').fill('Smell after rain');
  await list.getByLabel('Shared focus (optional)').fill('Keep the curtain drawn.');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [width, height] of [[320, 480], [390, 290], [844, 390], [1280, 860]]) {
      await page.setViewportSize({ width, height });
      const action = list.getByRole('button', { name: 'Review requests' });
      await expect(action).toBeInViewport({ ratio: 1 });
      await action.click();
      await expect(preview.getByText('4 sketches · 3 requests')).toBeVisible();
      await expect(preview.getByRole('button', { name: 'Run 3 requests' })).toBeInViewport({ ratio: 1 });
      await preview.getByRole('button', { name: 'Back', exact: true }).click();
    }
  }
  expect(questions).toEqual([]);
  await list.getByRole('button', { name: 'Review requests' }).click();
  await preview.getByRole('button', { name: 'Run 3 requests' }).click();
  await expect(review.getByText(/3 received · 0 saved/)).toBeVisible();
  expect(questions[0]).toContain('Appearance');
  expect(questions[0]).not.toContain('Voice when tired');
  expect(questions[1]).toContain('Voice when tired');
  expect(questions[2]).toContain('1. Otis (animal)\nFocus for this entry: Gait\n\n2. Otis (animal)\nFocus for this entry: Smell after rain');
  const mara = (focus: string) => review.getByRole('group', { name: `Mara · ${focus} · Detailed`, exact: true });
  const first = mara('Appearance');
  const second = mara('Voice when tired');
  await first.getByLabel('Passage title').fill('Mara');
  await first.getByRole('checkbox').check();
  await review.getByRole('button', { name: 'Save selected (1)' }).click();
  await expect(first.getByText('Saved to Background', { exact: true })).toBeVisible();
  await second.getByLabel('Passage title').fill('Mara');
  await second.getByRole('textbox', { name: 'Passage', exact: true }).fill(voice + ' Her vowels fray first.');
  await second.getByRole('checkbox').check();
  await expect(second.getByText(/wording matches/)).toHaveCount(0);
  const another = dialog(page, 'Another sketch');
  await first.getByRole('button', { name: 'Another sketch for Mara' }).click();
  await another.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(second.getByRole('checkbox')).toBeChecked();
  await review.getByRole('button', { name: 'Review remaining' }).click();
  await expect(preview.getByText('1 sketch · 1 request')).toBeVisible();
  await preview.getByRole('button', { name: 'Run 1 request' }).click();
  await expect(review.getByText(/4 received · 1 saved/)).toBeVisible();
  expect(questions[3]).toContain('1. Otis (animal)\nFocus for this entry: Smell after rain');
  expect(questions[3]).not.toContain('Gait');
  await first.getByRole('button', { name: 'Another sketch for Mara' }).click();
  await another.getByLabel('Focus (optional)', { exact: true }).fill('Hands at closing');
  await another.getByRole('button', { name: 'Review requests' }).click();
  await expect(preview.getByText('1 sketch · 1 request')).toBeVisible();
  await preview.getByRole('button', { name: 'Run 1 request' }).click();
  await expect(review.getByText(/5 received · 1 saved/)).toBeVisible();
  expect(questions).toHaveLength(5);
  expect(questions[4]).toContain('Hands at closing');
  await expect(second.getByRole('checkbox')).toBeChecked();
  await expect(second.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(voice + ' Her vowels fray first.');
  const copy = mara('Hands at closing');
  const passage = copy.getByRole('textbox', { name: 'Passage', exact: true });
  await passage.fill('  ' + appearance.toUpperCase().replaceAll(' ', '  '));
  await expect(copy.getByText(/This wording matches “Mara”/)).toBeVisible();
  await passage.fill('The heel of her hand smells of lemon soap.');
  await expect(copy.getByText(/This wording matches/)).toHaveCount(0);
  await passage.fill(appearance);
  await copy.getByRole('checkbox').check();
  await review.getByRole('button', { name: 'Save selected (2)' }).dblclick();
  await expect(review.getByText(/5 received · 3 saved/)).toBeVisible();
  await first.getByRole('button', { name: 'Undo Background save' }).click();
  await expect(review.getByText(/5 received · 2 saved/)).toBeVisible();
  await review.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(composer).toHaveValue('My unrelated question.');
  await openBatch();
  await expect(review.getByText(/5 received · 2 saved/)).toBeVisible();
  await review.getByRole('button', { name: 'Done', exact: true }).click();
  const original = page.locator('.message').filter({ has: page.locator('p').getByText(appearance, { exact: true }) }).first();
  await original.getByRole('button', { name: 'Save to Background', exact: true }).click();
  const editor = dialog(page, 'Save to Background');
  await expect(editor.getByText(/This wording matches “Mara · Hands at closing”/)).toBeVisible();
  await editor.getByRole('button', { name: 'Save another copy' }).click();
  await expect(page.getByText('Saved to Background · Discussion sketch')).toBeVisible();
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await button(page, 'Brainstorm').click();
  await expect(page.getByText('Saved to Background · Discussion sketch')).toBeVisible();
  await expect(page.getByText('Saved to Background · Mara · Hands at closing')).toBeVisible();
  await openBatch();
  await expect(list.getByText('0 sketches · 0 requests')).toBeVisible();
  expect(questions).toHaveLength(5);
});
