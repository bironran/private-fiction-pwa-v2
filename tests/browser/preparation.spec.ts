import { readFile } from 'node:fs/promises';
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
    /Background & reference/, /Discuss with Coauthor/, /Story checklist/, /POV & agency/, /Narrative style/, /Foundation/, /Opening/, /Starting ideas/, /Discussion summary/, /Coauthor/, /Organize notes/,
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
  await dialog(page, 'Save changes to the opening?').getByRole('button', { name: 'Discard changes' }).click();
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
    if (kind === 'generator') {
      await dialog(page, 'Prepare your story').getByRole('button', { name: 'Discuss with Coauthor' }).click();
    } else {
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

test('Story Builder offers Retry and discussion rollback on a setup reply', async ({ page }) => {
  const setupPackets: string[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const setup = messages[0].content.includes('For this setup request');
    if (setup) setupPackets.push(messages[1].content);
    const number = setupPackets.length;
    const changes = [
      { kind: 'foundation', text: 'A fresh charter ' + number }, { kind: 'opening', text: 'A fresh scene ' + number },
    ];
    const content = !setup ? JSON.stringify({ reply: 'A later planning exchange.' }) :
      number === 1 ? JSON.stringify({ reply: 'Setup reply 1', changes }) : changes.map(change => JSON.stringify(change)).join(',');
    const finish_reason = setup && (number === 2 || number === 3) ? 'length' : 'stop';
    return route.fulfill({ json: { choices: [{ message: { content }, finish_reason }] } });
  });
  await vault(page, true);
  await create(page, 'The test generator', 'generator');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Suggest foundation & opening', exact: true }).click();
  const conversation = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  const first = conversation.locator('.message').filter({ hasText: 'Setup reply 1' });
  await expect(first).toBeVisible();
  await conversation.getByRole('textbox', { name: 'Brainstorm draft' }).fill('Later request for a different direction.');
  await conversation.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(conversation.getByText('A later planning exchange.')).toBeVisible();
  await first.getByRole('button', { name: 'Reply actions' }).click();
  await conversation.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Provider response was incomplete');
  await expect(first.getByText('A fresh charter 1')).toBeVisible();
  await expect(first.getByText('A fresh scene 1')).toBeVisible();
  await first.getByRole('button', { name: 'Reply actions' }).click();
  await conversation.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  const fresh = conversation.locator('.message').filter({ hasText: 'A fresh charter 4' });
  await expect(fresh.getByText('A fresh scene 4')).toBeVisible();
  expect(setupPackets).toHaveLength(4);
  for (const packet of setupPackets.slice(1)) expect(packet).not.toMatch(/Setup reply 1|Later request/);
  await fresh.getByRole('button', { name: 'Reply actions' }).click();
  await conversation.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Rollback to here' }).click();
  const confirm = dialog(page, 'Rollback to here');
  await expect(confirm).toContainText('Remove 2 later messages from Story Builder discussion.');
  await confirm.getByRole('button', { name: 'Remove messages' }).click();
  await expect(conversation.getByText('A later planning exchange.')).toHaveCount(0);
  await fresh.getByRole('button', { name: 'Use as project opening' }).click();
  await expect(fresh.getByText('Memory change accepted')).toBeVisible();
  await expect(fresh.getByRole('button', { name: 'Accept memory change' })).toBeEnabled();
});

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
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Continue brainstorming' }).click();

  const review = dialog(page, 'Review & create story');
  await page.getByRole('button', { name: 'Review & create story' }).click();
  await review.getByRole('button', { name: 'Opening', exact: true }).click();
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

test('proposal discussion keeps an ordinary draft and rewrites only the opening', async ({ page }) => {
  const excerpt = 'a paper ticket between her two fingers until the bell had finished ringing';
  const draftOpening = 'At twelve minutes to three, Mara held ' + excerpt + ' and the clerk folded his ledger like a wing.';
  const newOpening = 'He held out his ticket and asked Mara where she might find herself.';
  const authored = 'Only Mara knows that the keeper is actually her father.';
  const borrowed = 'The pier belongs to a family trust.';
  const requests: Record<string, unknown>[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    if (messages[0].content.startsWith('Extract only')) {
      return route.fulfill({ json: { choices: [{ message: { content: '{"characters":[]}' }, finish_reason: 'stop' }] } });
    }
    const data = JSON.parse(messages[1].content);
    requests.push(data);
    const response = data.attachedProposal ? { reply: 'He can ask her to help find herself.', directions: 'Reuse “' + excerpt + '” in the new scene.' } :
      data.authorReviewedDirections ? { reply: 'A new opening.', changes: [{
        kind: 'opening', text: requests.filter(request => request.authorReviewedDirections).length === 1 ? authored + ' ' + borrowed : newOpening,
      }] } :
        { reply: 'An initial pair.', changes: [{ kind: 'foundation', text: 'Mara is on duty at the ferry gate.' }, { kind: 'opening', text: draftOpening }] };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(response) }, finish_reason: 'stop' }] } });
  });
  await page.setViewportSize({ width: 360, height: 650 });
  await vault(page, true);
  await create(page, 'Outer ferry', 'generator');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Suggest foundation & opening', exact: true }).click();
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  const input = pane.getByRole('textbox', { name: 'Brainstorm draft' });
  const fixed = await geometry(page);
  await expect(pane.getByText(draftOpening)).toBeVisible();
  await input.fill('An independent ordinary draft.');
  await pane.getByRole('button', { name: 'Discuss opening proposal', exact: true }).click();
  await expect(input).toHaveValue('');
  expect(await geometry(page)).toEqual(fixed);
  await input.fill('Why does he recognize her?');
  await pane.locator('.composer').getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(pane.getByText('He can ask her to help find herself.')).toBeVisible();
  await pane.getByRole('button', { name: 'Edit directions' }).click();
  const directions = dialog(page, 'Directions for a new opening');
  await expect(directions.getByRole('alert')).toHaveText(/Describe the creative change in new words/);
  await expect(directions.getByRole('button', { name: 'Regenerate opening' })).toBeDisabled();
  await expect(directions.getByRole('textbox', { name: 'Keep these exact words' })).toHaveValue('');
  await directions.getByRole('textbox', { name: 'Directions', exact: true }).fill(authored);
  await directions.getByRole('textbox', { name: 'Keep these exact words' }).fill('paper ticket');
  await directions.getByRole('button', { name: 'Regenerate opening' }).click();
  await expect(pane.getByText(borrowed, { exact: false })).toBeVisible();
  await pane.getByRole('button', { name: 'Remove proposal attachment' }).click();
  await expect(input).toHaveValue('An independent ordinary draft.');
  expect(requests[1].attachedProposal).toMatchObject({ text: draftOpening });
  expect(JSON.stringify(requests[2])).not.toMatch(/between her two fingers|Why does he recognize|An independent ordinary draft/);
  expect(requests[2].keepTheseExactWords).toBe('paper ticket');
  expect(requests[2].authorReviewedDirections).toBe(authored);
  await pane.getByRole('button', { name: 'Edit directions' }).click();
  await expect(directions.getByRole('textbox', { name: 'Keep these exact words' })).toHaveValue('');
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(pane.getByText(borrowed, { exact: false })).toBeVisible();
  const rewrite = pane.getByRole('button', { name: 'Reply actions' }).last();
  await rewrite.click();
  await pane.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(pane.getByText(newOpening)).toBeVisible();
  const retried = requests.at(-1);
  expect(retried).toMatchObject({ authorReviewedDirections: authored, keepTheseExactWords: 'paper ticket' });
  expect(JSON.stringify(retried)).not.toContain(borrowed);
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
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Continue brainstorming' }).click();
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
  await pane.getByRole('button', { name: 'Summarize', exact: true }).click();
  await pane.getByRole('button', { name: 'Accept summary', exact: true }).click();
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
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Continue brainstorming' }).click();
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  await pane.getByLabel('Brainstorm draft').fill('How should the group cross?');
  await button(page, 'Discuss').click();
  await expect(pane.getByText('Take the green ferry.', { exact: true })).toBeVisible();
  await button(page, 'Summarize').click();
  await expect(pane.getByLabel('Review Brainstorm summary')).toHaveValue('Take the green ferry.');
  await button(page, 'Accept summary').click();
  await expect(button(page, 'Update summary')).toHaveCount(0);
  const fixed = await geometry(page);
  replacement = true;
  await pane.getByRole('button', { name: 'Reply actions' }).click();
  await pane.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(pane.getByText('Take the blue tram.', { exact: true })).toBeVisible();
  await expect(button(page, 'Update summary')).toBeEnabled();
  expect(await geometry(page)).toEqual(fixed);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(button(page, 'Update summary')).toBeVisible();

  await page.getByLabel('App menu').click();
  await button(page, 'Prepare story…').click();
  const preparation = dialog(page, 'Prepare your story');
  await expect(preparation.getByText('Discussion coverage incomplete')).toBeVisible();
  await preparation.getByRole('button', { name: 'Review & create story' }).click();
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
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Continue brainstorming' }).click();
  const pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  const input = pane.getByLabel('Brainstorm draft');
  const send = pane.locator('.composer').getByRole('button', { name: 'Discuss', exact: true });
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
  await button(page, 'Summarize').click();
  await expect(pane.getByLabel('Review Brainstorm summary')).toHaveValue('The secret stays private.');
  await expect(group).toHaveCount(1);
  await expect(pane.getByRole('checkbox', { name: 'Select detail 1' })).toHaveCount(0);
  await button(page, 'Accept summary').click();
  expect(outgoing?.corrections).toEqual([corrected]);
  expect(await geometry(page)).toEqual(fixed);
});

test('Story Builder reviews a manually saved Opening, revises it inside Organize notes, and copies only the approval', async ({ page }, info) => {
  test.setTimeout(75_000);
  const old = '“Dad, you’re letting the heat out,” Tamsin called across the lobby.';
  const revised = '“Mr Reed, mind the draught,” Tamsin said from the lobby stairs.';
  const direction = 'Use Mr Reed in the lobby. Dad is only for the projection booth.';
  const requests: Record<string, unknown>[] = [];
  const rules = JSON.parse(await readFile(new URL('../../firebase.json', import.meta.url), 'utf8'));
  const csp = rules.hosting.headers[0].headers.find((header: { key: string }) => header.key === 'Content-Security-Policy').value;
  const policyViolations: string[] = [];
  await page.exposeFunction('storyBuilderPolicyViolation', (directive: string) => { policyViolations.push(directive); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
    const report = (window as unknown as { storyBuilderPolicyViolation: (directive: string) => Promise<void> }).storyBuilderPolicyViolation;
    void report(event.violatedDirective);
  }));
  await page.route('http://127.0.0.1:4197/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    requests.push(data);
    const citation = data.excerpts?.find((row: { text: string }) => row.text === direction)?.alias;
    const reply = data.task === 'opening' ? { findings: [{ kind: 'conflict', from: [citation],
      passage: 'Dad, you’re letting the heat out', reason: 'That form of address is reserved for the booth.', direction }] }
      : data.task === 'facts' || data.task === 'background' || data.task === 'ideas' ? { notes: [] }
      : data.authorReviewedDirections ? { reply: 'Here is the revised lobby scene.', changes: [{ kind: 'opening', text: revised }] }
      : { reply: 'That makes the address a quiet public distinction. Rosa runs the night shift.',
          topicsDiscussed: ['relationships', 'supporting_cast'],
          suggestedDetails: [{ text: 'Rosa runs the night shift.', quote: 'Rosa runs the night shift.' }] };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } });
  });
  await page.setViewportSize({ width: 390, height: 780 });
  await vault(page, true);
  await create(page, 'Iris Cinema', 'generator');
  const prep = dialog(page, 'Prepare your story');
  await prep.getByRole('button', { name: /^Opening/ }).click();
  const editor = dialog(page, 'Edit opening');
  await editor.getByRole('textbox', { name: 'Opening', exact: true }).fill(old);
  await editor.getByRole('button', { name: 'Save opening', exact: true }).click();
  await prep.getByRole('button', { name: 'Discuss with Coauthor' }).click();
  const input = page.getByRole('textbox', { name: 'Brainstorm draft' });
  await input.fill('Keep my unsent idea.\n');
  const before = await geometry(page);
  await button(page, 'Checklist').click();
  const list = dialog(page, 'Story checklist');
  await list.getByRole('button', { name: 'Supporting cast' }).click();
  await list.getByRole('button', { name: 'Sketch it for me' }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(/Keep my unsent idea\.[\s\S]*Sketch one or two/);
  expect(requests).toHaveLength(0);
  expect(await geometry(page)).toEqual(before);
  await input.fill(direction);
  await button(page, 'Discuss').click();
  await expect(page.getByText(/Discussed · Relationships, Supporting cast/)).toBeVisible();
  await expect(page.getByText('Remembered details · 0 saved · 1 to review')).toBeVisible();
  await button(page, 'Save to Background').click();
  const supplement = dialog(page, 'Save to Background');
  await supplement.getByRole('textbox', { name: 'Passage title' }).fill('Sunday crew');
  await supplement.getByRole('textbox', { name: 'Passage', exact: true }).fill('Rosa runs the bakery shift on Sunday.');
  await supplement.getByRole('button', { name: 'Save passage' }).click();
  await expect(button(page, 'Undo Background save')).toBeVisible();
  await input.fill('This draft must stay in the composer.');
  await page.getByText('Story tools', { exact: true }).click();
  await button(page, 'Organize notes').click();
  const notes = dialog(page, 'Organize notes');
  expect(requests).toHaveLength(1);
  await notes.getByRole('button', { name: 'Start review' }).click();
  await expect(notes.getByText('That form of address is reserved for the booth.')).toBeVisible();
  await expect(notes.getByRole('progressbar')).toHaveAttribute('value', '4');
  await expect(notes.getByText('No saved Foundation')).toBeVisible();
  expect(JSON.stringify(requests)).not.toContain('This draft must stay');
  const check = requests.find(item => item.task === 'opening');
  expect(check?.documents).toMatchObject({ opening: old, foundation: '' });
  await notes.getByRole('button', { name: 'Suggest a revised opening' }).click();
  await expect(notes.getByRole('textbox', { name: 'Directions' })).toHaveValue(direction);
  await notes.getByRole('button', { name: 'Generate revision' }).click();
  await expect(notes.getByText(revised, { exact: true })).toBeVisible();
  expect(JSON.stringify(requests.find(item => item.authorReviewedDirections))).not.toContain(old);
  await notes.getByRole('button', { name: 'Accept revised opening' }).click();
  await expect(notes.getByText('Opening saved', { exact: true })).toBeVisible();
  await expect(notes.getByText('Opening updated · Recheck available', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('story-builder-opening-reviewed-390.png') });
  await notes.getByRole('button', { name: 'Close dialog' }).click();
  await expect(input).toHaveValue('This draft must stay in the composer.');
  await page.getByLabel('App menu').click();
  await button(page, 'Lock vault').click();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(page.getByText('Opening saved', { exact: true })).toBeVisible();
  await button(page, 'Review & create story').click();
  const createReview = dialog(page, 'Review & create story');
  await expect(createReview.getByRole('checkbox', { name: 'Include the opening' })).toBeChecked();
  await createReview.getByRole('button', { name: 'Create independent story' }).click();
  await expect(page.getByText(revised, { exact: true })).toBeVisible();
  await expect(button(page, 'Checklist')).toHaveCount(0);
  expect(policyViolations).toEqual([]);
});

test('the checklist fits narrow and wide layouts and keeps the draft and focus when dismissed', async ({ page }) => {
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, route => route.abort());
  await vault(page);
  await create(page, 'A reusable cinema', 'generator');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Continue brainstorming' }).click();
  const input = page.getByRole('textbox', { name: 'Brainstorm draft' });
  await input.fill('Keep the draft as is.\nSecond line.');
  for (const [width, colorScheme] of [[320, 'dark'], [390, 'light'], [760, 'dark'], [1860, 'light']] as const) {
    await page.setViewportSize({ width, height: 740 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const header = button(page, 'Checklist');
    const before = await geometry(page);
    await header.click();
    const dock = page.getByRole('complementary', { name: 'Story checklist' });
    const list = dialog(page, 'Story checklist');
    if (width === 1860) await expect(dock).toBeVisible();
    const surface = width === 1860 ? dock : list;
    await surface.getByRole('button', { name: 'Rules & limits' }).click();
    await expect(surface.getByRole('button', { name: 'Ask me' })).toBeVisible();
    expect(await surface.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(header).toBeFocused();
    expect(await geometry(page)).toEqual(before);
    await expect(input).toHaveValue('Keep the draft as is.\nSecond line.');
  }
  await page.setViewportSize({ width: 390, height: 740 });
  await button(page, 'Checklist').click();
  await dialog(page, 'Story checklist').getByRole('button', { name: 'Supporting cast' }).click();
  await dialog(page, 'Story checklist').getByRole('button', { name: 'Sketch it for me' }).click();
  await button(page, 'Undo checklist insertion').click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Keep the draft as is.\nSecond line.');
});
