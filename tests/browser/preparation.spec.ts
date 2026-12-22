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
  const prep = dialog(page, 'Prepare your story');
  await expect(prep.locator('.preparation-row-action')).toHaveText([
    /Background & reference/, /Discuss with Coauthor/, /POV & agency/, /Narrative style/, /Foundation/, /Opening/, /Starting ideas/, /Discussion summary/, /Coauthor/,
  ]);
  await expect(prep.getByText('Nothing to summarize yet')).toBeVisible();
  await expect(prep.getByRole('button', { name: 'Continue brainstorming' })).toBeInViewport();
  expect((await prep.boundingBox())?.width).toBe(320);
  await page.screenshot({ path: info.outputPath('phone-320-light-prepare.png') });
  await prep.getByRole('button', { name: 'POV & agency' }).click();
  await expect(dialog(page, 'POV & agency')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prep).toBeVisible();
  await prep.getByRole('button', { name: 'Discuss with Coauthor' }).click();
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
  const shortcuts = page.locator('.generator-shortcuts');
  await expect(shortcuts).toHaveJSProperty('open', true);
  await shortcuts.locator('summary').click();
  await expect(shortcuts).toHaveJSProperty('open', false);
  await page.getByLabel('App menu').click();
  await button(page, 'Prepare story…').click();
  await prep.getByRole('button', { name: 'Discuss with Coauthor' }).click();
  await expect(composer).toBeFocused();
  expect(calls).toEqual([]);
  await composer.fill('There are three visitors.');
  await button(page, 'Discuss').click();
  await expect(button(page, 'Summarize')).toBeEnabled();
  await composer.fill(draft);
  await button(page, 'Summarize').click();
  const transcript = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  await expect(transcript.getByLabel('Review Brainstorm summary')).toHaveValue('The house has three visitors.');
  await transcript.getByLabel('Review Brainstorm summary').fill('Three visitors reach the house in the morning.');
  await transcript.getByRole('button', { name: 'Accept summary' }).click();
  await expect(composer).toHaveValue(draft);
  await expect(button(page, 'Summarize')).toHaveCount(0);
  expect(await geometry(page)).toEqual(fixed);
  await button(page, 'Discuss').click();
  await expect(button(page, 'Summarize')).toBeEnabled();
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
  await dialog(page, 'Edit opening').getByLabel('Opening', { exact: true }).fill('Unsaved opening.');
  await page.keyboard.press('Escape');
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
  await expect(dialog(page, 'Prepare your story')).toBeVisible();
  await button(page, 'Continue brainstorming').click();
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
  const prep = dialog(page, 'Prepare your story');
  const style = dialog(page, 'Narrative style');
  await prep.getByRole('button', { name: 'Narrative style' }).click();
  await style.getByRole('checkbox', { name: /^Drama/ }).check();
  await style.getByRole('button', { name: 'Save', exact: true }).click();
  await prep.getByRole('button', { name: 'Review & create story' }).click();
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
