import { documentCard } from './storyTools';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

const passphrase = 'local synthetic passphrase';
const syntheticKey = 'synthetic-never-remote-key';

type Call = { task: string; user: Record<string, unknown>; model: string; authorization?: string; parameters: Record<string, unknown>; system?: string; bytes?: number };
const briefQuestion = 'One word only. Is the radio still on the desk?';
async function fakeProvider(page: Page, brainstormReply = 'We could give the brass key a previous owner.',
  endpoint = 'https://api.venice.ai/api/v1/chat/completions', silentPost = false) {
  const calls: Call[] = [];
  let failNarrative = false;
  let heldNarrative: Promise<void> | undefined;
  const appOrigin = new URL(test.info().project.use.baseURL ?? 'http://127.0.0.1:4197').origin;
  await page.route('**/*', async route => {
    const request = route.request();
    if (new URL(request.url()).origin === appOrigin && ['GET', 'HEAD'].includes(request.method())) return route.fallback();
    if (request.url() !== endpoint) return route.abort();
    const { messages, stream, model, ...parameters } = request.postDataJSON() as {
      messages: { content: string }[]; stream: boolean; model: string; [key: string]: unknown;
    };
    const authorization = request.headers().authorization;
    if (parameters.max_tokens === 128) {
      calls.push({ task: 'test', user: { messages }, model, authorization, parameters });
      return route.fulfill({ json: { choices: [{ message: { content: '{"status":"ok"}' }, finish_reason: 'stop' }] } });
    }
    const system = messages[0].content;
    if (system.startsWith('You are the scene editor.')) {
      return route.fulfill({ json: { choices: [{ message: { content: '{"sceneCuts":[]}' }, finish_reason: 'stop' }] } });
    }
    const user = JSON.parse(messages[1].content);
    const task = stream ? 'narrative' : system.startsWith('Interpret the supplied') ? 'memory' : system.startsWith('Extract only') ? 'foundation' :
      system.startsWith('Summarize this') ? 'summary' : system.includes('After writing') ? 'post' : system.includes('Develop the story together') ? 'brainstorm' : 'discuss';
    calls.push({ task, user, model, authorization, parameters, system, bytes: Buffer.byteLength(request.postData()!) });
    if (stream) {
      const held = heldNarrative;
      heldNarrative = undefined;
      if (held) await held;
      if (failNarrative) {
        failNarrative = false;
        return route.fulfill({ status: 503, body: 'Synthetic failure' });
      }
      const text = user.revision ? 'Orla folded the map. The radio stayed quiet.'
        : 'The signal flickered once. Orla folded the map under her elbow.';
      return route.fulfill({ contentType: 'text/event-stream', body: [
        `data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(0, 27) } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(27) }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n',
      ].join('') }).catch(error => { if (!held) throw error; });
    }
    const content = task === 'post' ? (silentPost ? { reply: '', importance: 'none' } : { reply: 'I want the radio to go quiet before she answers.', ideas: [{ text: 'Wait through one silent beat.' }], changes: [] })
      : task === 'brainstorm' ? { reply: brainstormReply, ideas: [{ text: 'The brass key once belonged to a pilot.', target: null, type: 'world-background' }] }
        : task === 'summary' ? { text: 'Keep the key as an unresolved possibility.' }
          : task === 'memory' ? { notes: ['Orla folded the map.'] } : task === 'foundation' ? { characters: ['Orla'] }
            : { reply: user.currentAuthor === briefQuestion ? 'Yes.' : 'A quiet arrival would make room for her answer.', ideas: [], changes: [] };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(content), reasoning_content: 'hidden-synthetic' }, finish_reason: 'stop' }] } });
  });
  return {
    calls, failNext: () => { failNarrative = true; },
    holdNext: () => {
      let resume!: () => void;
      heldNarrative = new Promise(resolve => { resume = resolve; });
      return resume;
    },
  };
}

async function setup(page: Page, title: string, model = true) {
  await page.goto(test.info().project.use.baseURL ?? '/');
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByLabel('Confirm passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  if (model) {
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('API key', { exact: true }).fill(syntheticKey);
    await page.getByRole('button', { name: 'Save settings' }).click();
  }
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await expect(page.getByLabel('Story draft')).toBeVisible();
}

async function addPassage(page: Page, text: string) {
  await page.getByRole('button', { name: 'Add passage' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add passage' });
  await dialog.locator('textarea').fill(text);
  await dialog.getByRole('button', { name: 'Save passage' }).click();
  await expect(dialog).toBeHidden();
}

function geometry(page: Page, selector = '') {
  return page.evaluate(scope => {
    const fixed = ['.app-header', '.mobile-panes', ...['.pane-heading', '.reading', '.composer', '.composer-tools', '.composer-input', '.composer-actions', '.submit']
      .map(name => scope ? scope + ' ' + name : name)];
    return fixed.flatMap(name => Array.from(document.querySelectorAll(name), element => {
      const rect = element.getBoundingClientRect();
      return [rect.y, rect.height];
    }));
  }, selector);
}

test('Revise keeps independent drafts, targets the retained turn and recovers a removed turn after lock', async ({ page }, testInfo) => {
  const mock = await fakeProvider(page);
  await setup(page, 'Revision drafts');
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  const mode = (name: string) => story.locator('.mode').getByRole('button', { name, exact: true });
  const submit = (name: string) => story.getByRole('button', { name, exact: true });
  await expect(mode('Revise')).toBeDisabled();
  await story.getByLabel('Story draft').fill('Orla reached the landing.');
  await submit('Write').last().click();
  const original = 'The signal flickered once. Orla folded the map under her elbow.';
  await expect(story.getByText(original)).toBeVisible();
  await expect(coauthor.getByText('I want the radio to go quiet before she answers.')).toBeVisible();
  await story.getByLabel('Story draft').fill('Independent forward draft.');
  await coauthor.getByRole('textbox').fill('Independent Coauthor draft.');
  const fixed = await geometry(page);
  await mode('Revise').click();
  const instructions = story.getByPlaceholder('Tell Coauthor how to rewrite the last reply...', { exact: true });
  await expect(story.getByLabel('Original viewpoint: Narrator / No POV')).toBeVisible();
  await expect(story.getByRole('combobox')).toHaveCount(0);
  await instructions.fill('Keep the map but remove the flicker.');
  await mode('Instruction').click();
  await expect(story.getByLabel('Story draft')).toHaveValue('');
  await story.getByLabel('Story draft').fill('Independent instruction draft.');
  await mode('Write').click();
  await expect(story.getByLabel('Story draft')).toHaveValue('Independent forward draft.');
  await mode('Revise').click();
  await expect(instructions).toHaveValue('Keep the map but remove the flicker.');
  expect(await geometry(page)).toEqual(fixed);
  await page.screenshot({ path: testInfo.outputPath('revise-desktop.png') });
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 780, height: desktop.height });
  const split = page.getByRole('separator', { name: 'Resize panes' });
  for (let i = 0; i < 12; i++) await split.press('ArrowLeft');
  await expect(split).toHaveAttribute('aria-valuenow', '35');
  const narrow = await geometry(page);
  const dock = story.locator('.composer');
  expect(await dock.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await mode('Instruction').click();
  expect(await geometry(page)).toEqual(narrow);
  await mode('Revise').click();
  await page.setViewportSize(desktop);

  await submit('direct edit').click();
  const manual = page.getByRole('dialog', { name: 'Edit turn' });
  await expect(manual.getByLabel('Passage')).toHaveValue(original);
  expect(await geometry(page)).toEqual(fixed);
  await page.keyboard.press('Escape');
  await instructions.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
  expect(mock.calls.filter(call => call.task === 'narrative')).toHaveLength(1);
  const finish = mock.holdNext();
  await instructions.press('Control+Enter');
  await expect(submit('Cancel')).toBeVisible();
  await expect(submit('Retry')).toBeDisabled();
  await expect(submit('Edit')).toBeDisabled();
  await expect(submit('direct edit')).toBeDisabled();
  await expect.poll(() => mock.calls.filter(call => call.task === 'narrative').length).toBe(2);
  expect(await geometry(page)).toEqual(fixed);
  await submit('Cancel').click();
  finish();
  await expect(story.getByText(original)).toBeVisible();
  await expect(instructions).toHaveValue('Keep the map but remove the flicker.');
  mock.failNext();
  await submit('Edit').click();
  await expect(page.getByRole('alert')).toContainText('503');
  await expect(story.getByText(original)).toBeVisible();
  expect(await geometry(page)).toEqual(fixed);

  await submit('Edit').click();
  await expect(story.getByText('Orla folded the map. The radio stayed quiet.')).toBeVisible();
  await expect(instructions).toHaveValue('');
  await expect(coauthor.getByRole('textbox')).toHaveValue('Independent Coauthor draft.');
  expect(await geometry(page)).toEqual(fixed);
  expect(mock.calls.filter(call => call.task === 'narrative').at(-1)?.user).toMatchObject({
    currentAuthorContribution: 'Orla reached the landing.',
    revision: { action: 'edit', instructions: 'Keep the map but remove the flicker.', previousReply: original },
  });
  expect(mock.calls.filter(call => call.task === 'discuss')).toHaveLength(0);
  await instructions.fill('Leave the landing quiet.');
  await submit('Edit').click();
  await expect(instructions).toHaveValue('');
  expect(mock.calls.filter(call => call.task === 'narrative').at(-1)?.user.revision).toEqual({
    action: 'edit', instructions: 'Leave the landing quiet.', previousReply: 'Orla folded the map. The radio stayed quiet.',
    earlierAttempts: [{ reply: original, feedback: 'Keep the map but remove the flicker.' }],
  });

  const reader = await page.context().newPage();
  try {
    await reader.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => route.abort());
    await reader.goto('/');
    await reader.getByLabel('Vault passphrase').fill(passphrase);
    await reader.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(reader.getByRole('status', { name: 'Read-only tab' })).toBeVisible();
    await reader.getByRole('button', { name: 'Revision drafts', exact: true }).click();
    const pane = reader.getByTestId('story-pane');
    await pane.getByRole('button', { name: 'Revise', exact: true }).click();
    await expect(pane.getByLabel('Revision instructions')).toHaveAttribute('readonly', '');
    for (const action of ['direct edit', 'Remove', 'Retry', 'Edit']) {
      await expect(pane.getByRole('button', { name: action, exact: true })).toBeDisabled();
    }
  } finally { await reader.close(); }

  await instructions.fill('A draft for the reply before my direct edit.');
  await submit('direct edit').click();
  await manual.getByLabel('Passage').fill('Orla slowly closed the map.');
  await manual.getByRole('button', { name: 'Save passage' }).click();
  await expect(story.getByText('Orla slowly closed the map.')).toBeVisible();
  await submit('Retry').click();
  const stale = page.getByRole('dialog', { name: 'Use these instructions on this version?' });
  await expect(stale).toContainText('A draft for the reply before my direct edit.');
  await stale.getByRole('button', { name: 'Use these instructions' }).click();
  await expect(instructions).toHaveValue('A draft for the reply before my direct edit.');
  await submit('Retry').click();
  await expect(instructions).toHaveValue('');
  const retry = mock.calls.filter(call => call.task === 'narrative').at(-1)!.user;
  expect(retry.revision).toEqual({ action: 'retry', instructions: 'A draft for the reply before my direct edit.' });
  expect(JSON.stringify(retry)).not.toContain('Orla slowly closed the map.');
  await expect(coauthor.getByText('I want the radio to go quiet before she answers.').last()).toBeVisible();

  await story.getByLabel('Actions for turn 1').click();
  await expect(submit('Edit turn')).toBeVisible();
  await expect(submit('Regenerate')).toHaveCount(0);
  await story.getByLabel('Actions for turn 1').click();
  await submit('Remove').click();
  const removal = page.getByRole('dialog', { name: 'Remove Turn 1?' });
  await expect(removal).toContainText('The story will be empty.');
  await expect(removal).toContainText('Orla reached the landing.');
  await expect(removal.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  expect(await geometry(page)).toEqual(fixed);
  await page.screenshot({ path: testInfo.outputPath('revise-remove-confirmation.png') });
  await page.keyboard.press('Escape');
  await expect(story.locator('.turn')).toHaveCount(1);
  const callsBeforeRemoval = mock.calls.filter(call => call.task === 'narrative' || call.task === 'post').length;
  await submit('Remove').click();
  await removal.getByRole('button', { name: 'Remove turn' }).click();
  await expect(story.locator('.turn')).toHaveCount(0);
  await expect(mode('Revise')).toBeDisabled();
  await expect(mode('Instruction')).toHaveAttribute('aria-pressed', 'true');
  await expect(story.getByLabel('Story draft')).toHaveValue('Independent instruction draft.');
  await expect(coauthor.getByText('I want the radio to go quiet before she answers.')).toHaveCount(0);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Lock vault' }).click();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await page.getByRole('button', { name: 'Revision drafts', exact: true }).click();
  await story.getByText('Recover removed turn', { exact: true }).click();
  await submit('Copy recovery text…').click();
  const copy = page.getByRole('dialog', { name: 'Removed turn recovery' });
  await expect(copy.getByLabel('Recovery text')).toHaveValue(/Orla reached the landing.[\s\S]*The radio stayed quiet./);
  await page.keyboard.press('Escape');
  await submit('Restore turn').click();
  await expect(story.locator('.turn')).toHaveCount(1);
  await expect(story.getByText('Recover removed turn')).toHaveCount(0);
  await expect(coauthor.getByRole('textbox')).toHaveValue('Independent Coauthor draft.');
  await page.getByRole('button', { name: 'Use drafts', exact: true }).click();
  await expect(story.getByLabel('Story draft')).toHaveValue('Independent instruction draft.');
  expect(mock.calls.filter(call => call.task === 'narrative' || call.task === 'post')).toHaveLength(callsBeforeRemoval);

  await submit('Add passage').click();
  const passage = page.getByRole('dialog', { name: 'Add passage' });
  await passage.getByLabel('Passage').fill('A pasted final passage.');
  await passage.getByRole('button', { name: 'Save passage' }).click();
  await mode('Revise').click();
  await expect(submit('direct edit')).toBeEnabled();
  await expect(submit('Remove')).toBeEnabled();
  await expect(submit('Edit')).toBeDisabled();
  await expect(submit('Retry')).toBeDisabled();
  await story.getByLabel('Actions for turn 1').click();
  await expect(submit('Edit turn')).toBeVisible();
  await expect(submit('Regenerate')).toHaveCount(0);
  await expect(submit('Fork from here')).toBeVisible();
  await expect(submit('Diagnostics')).toBeVisible();
  await submit('Roll back here').click();
  await page.getByRole('dialog', { name: 'Roll back story' }).getByRole('button', { name: 'Roll back here' }).click();
  await expect(story.locator('.turn')).toHaveCount(1);
  await story.getByText('Recover rolled-back passages', { exact: true }).click();
  await submit('Restore passages').click();
  await expect(story.locator('.turn')).toHaveCount(2);
  await expect(story.getByText('A pasted final passage.')).toBeVisible();
  expect(mock.calls.filter(call => call.task === 'narrative' || call.task === 'post')).toHaveLength(callsBeforeRemoval);
});

for (const format of ['Export story', 'Export library', 'Export encrypted backup…']) test(`${format} restores saved ideas and automatic Memory under the Hosting CSP`, async ({ page, browser }) => {
  const encrypted = format === 'Export encrypted backup…';
  const firebase = JSON.parse(await readFile(new URL('../../firebase.json', import.meta.url), 'utf8')) as typeof import('../../firebase.json');
  const csp = firebase.hosting.headers[0].headers.find(header => header.key === 'Content-Security-Policy')!.value;
  const watchPolicy = async (page: Page) => {
    const violations: string[] = [];
    await page.exposeFunction('notePolicyViolation', (directive: string) => { violations.push(directive); });
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => {
      void (window as unknown as { notePolicyViolation: (directive: string) => Promise<void> }).notePolicyViolation(event.violatedDirective);
    }));
    await page.route('http://127.0.0.1:4197/', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
    });
    return violations;
  };
  const unnamed = (page: Page) => page.locator(':is(input, textarea, select):is(:not([id]), [id=""]):is(:not([name]), [name=""])');
  const openMemory = async (page: Page) => {
    await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
    await page.getByRole('button', { name: 'Memory', exact: true }).click();
    await page.locator('.memory-disclosure > summary').filter({ hasText: 'Remembered details' }).click();
  };

  const violations = await watchPolicy(page);
  await fakeProvider(page);
  await setup(page, 'The keeper’s map');
  await page.getByRole('button', { name: 'Add passage' }).click();
  await page.getByLabel('Passage', { exact: true }).fill('Orla folded the map on the bridge.');
  await page.getByRole('button', { name: 'Save passage' }).click();
  await page.getByLabel('Story draft').fill('A draft that stays here.');
  await expect(unnamed(page)).toHaveCount(0);
  await openMemory(page);
  await page.getByRole('button', { name: 'Rebuild automatic memory', exact: true }).click();
  await page.getByRole('dialog', { name: 'Rebuild automatic memory?' }).getByRole('button', { name: 'Rebuild automatic memory' }).click();
  await expect(page.getByRole('textbox', { name: 'From the story' })).toHaveValue('Orla folded the map.');
  await page.getByLabel('Brainstorm draft').fill('Where did the brass key come from?');
  await page.getByLabel('Brainstorm draft').press('Control+Enter');
  await page.getByRole('button', { name: 'Ideas', exact: true }).click();
  const idea = 'The brass key once belonged to a pilot.';
  await expect(page.getByRole('region', { name: 'Ideas' }).getByText(idea, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Summarize', exact: true }).click();
  await expect(page.getByLabel('Review Brainstorm summary')).toHaveValue('Keep the key as an unresolved possibility.');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Drive & data' }).click();
  if (encrypted) {
    await settings.getByRole('button', { name: format, exact: true }).click();
    await settings.getByLabel('Backup passphrase', { exact: true }).fill('b');
    await settings.getByLabel('Confirm backup passphrase').fill('b');
  }
  await expect(unnamed(page)).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await settings.getByRole('button', { name: encrypted ? 'Download encrypted backup' : format, exact: true }).click();
  const download = await downloading;
  const buffer = await readFile((await download.path())!);
  if (!encrypted) {
    const json = buffer.toString('utf8');
    const exported = JSON.parse(json);
    const story = format === 'Export story' ? exported.story : exported.stories[0];
    expect(story.ideas).toMatchObject([{ text: idea }]);
    expect(story.memory.batches[0].notes).toContain('Orla folded the map.');
    expect(json).not.toContain(syntheticKey);
    expect(json).not.toContain('A draft that stays here.');
  }

  const clean = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const recovery = await clean.newPage();
    const importViolations = await watchPolicy(recovery);
    const model = await fakeProvider(recovery);
    const opened = await recovery.goto(page.url());
    expect(opened?.headers()['content-security-policy']).toBe(csp);
    await expect(unnamed(recovery)).toHaveCount(0);
    await recovery.getByLabel('Vault passphrase').fill('v');
    await recovery.getByLabel('Confirm passphrase').fill('v');
    await recovery.getByRole('button', { name: 'Create vault' }).click();
    await recovery.getByRole('button', { name: 'Skip for now' }).click();
    await recovery.getByRole('button', { name: 'Import PF archive', exact: true }).click();
    const importer = recovery.getByRole('dialog', { name: 'Import PF archive' });
    await importer.getByLabel('Story archive').setInputFiles({ name: download.suggestedFilename(), mimeType: encrypted ? 'application/octet-stream' : 'application/json', buffer });
    if (encrypted) {
      await importer.getByLabel('Backup passphrase').fill('b');
      await importer.getByRole('button', { name: 'Open encrypted backup' }).click();
    }
    await expect(unnamed(recovery)).toHaveCount(0);
    await importer.getByRole('button', { name: 'Import story', exact: true }).click();
    await expect(recovery.getByText('Orla folded the map on the bridge.', { exact: true })).toBeVisible();
    await expect(recovery.getByLabel('Story draft')).toHaveValue('');
    await recovery.reload();
    await recovery.getByLabel('Vault passphrase').fill('v');
    await recovery.getByRole('button', { name: 'Unlock', exact: true }).click();
    await openMemory(recovery);
    await expect(recovery.getByRole('textbox', { name: 'From the story' })).toHaveValue('Orla folded the map.');
    await expect(recovery.getByLabel('Review Brainstorm summary')).toHaveValue('Keep the key as an unresolved possibility.');
    await recovery.getByRole('button', { name: 'Ideas', exact: true }).click();
    await expect(recovery.getByRole('region', { name: 'Ideas' }).getByText(idea, { exact: true })).toBeVisible();
    await expect(unnamed(recovery)).toHaveCount(0);
    expect(model.calls).toEqual([]);
    expect(violations).toEqual([]);
    expect(importViolations).toEqual([]);
  } finally { await clean.close(); }
});

test('automatic participation keeps the workspace fixed and explains unshown replies in turn diagnostics', async ({ page }, testInfo) => {
  const provider = await fakeProvider(page);
  const observation = 'The dry match matters because she only left him one.';
  const postInputs: Record<string, unknown>[] = [];
  await page.route('https://api.venice.ai/api/v1/chat/completions', route => {
    const request = route.request().postDataJSON();
    if (!request.messages[0].content.includes('After writing')) return route.fallback();
    postInputs.push(JSON.parse(request.messages[1].content));
    const reply = postInputs.length === 1 ? { reply: observation, importance: 'worthwhile', ideas: [{ text: 'She leaves one dry match.', type: 'emotional-glimmer' }] } : { reply: '' };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } });
  });
  const personality = async () => {
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Edit Coauthor personality' }).click();
    return page.getByRole('dialog', { name: 'Coauthor personality' });
  };
  await page.emulateMedia({ colorScheme: 'light' });
  await setup(page, 'The dry match');
  const fixed = await geometry(page);
  const editing = await personality();
  await expect(editing.getByLabel('Automatic conversation')).toHaveValue('chatty');
  await expect(editing.getByLabel('Automatic ideas')).toHaveValue('inventive');
  await editing.getByLabel('Automatic conversation').selectOption('quiet');
  await editing.getByLabel('Automatic ideas').selectOption('selective');
  await editing.screenshot({ path: testInfo.outputPath('participation-light.png') });
  await editing.getByRole('button', { name: 'Save personality' }).click();
  await expect(editing).toBeHidden();
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  await expect(page.getByLabel('Writing Coauthor draft')).toHaveAttribute('placeholder', /Discuss the story.*Review ideas here/);
  await page.screenshot({ path: testInfo.outputPath('writing-placeholder-light.png') });
  await story.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(coauthor.getByText('She leaves one dry match.', { exact: true })).toBeVisible();
  await expect(coauthor.getByText(observation, { exact: true })).toHaveCount(0);
  await expect(coauthor.locator('.message-heading')).toHaveCount(0);
  await expect(coauthor.getByRole('button', { name: 'Reply actions' })).toBeVisible();
  expect(await geometry(page)).toEqual(fixed);
  await story.getByLabel('Actions for turn 1').click();
  await story.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  await expect(diagnostics.getByText('Visibility threshold · interesting (3/5)', { exact: true })).toBeVisible();
  await expect(diagnostics.getByText('Importance · worthwhile (2/5) · supplied · unshown', { exact: true })).toBeVisible();
  await expect(diagnostics.getByText('Unshown observation — available')).toBeVisible();
  await expect(diagnostics.getByText('Idea types · emotional-glimmer → small')).toBeVisible();
  await diagnostics.screenshot({ path: testInfo.outputPath('participation-diagnostics.png') });
  await diagnostics.getByText(/^Provider response/).last().click();
  await expect(diagnostics.getByText(observation, { exact: false })).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await coauthor.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(coauthor.getByText('Proposal dismissed', { exact: true })).toBeVisible();
  await story.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(story.locator('.turn')).toHaveCount(2);
  await expect.poll(() => postInputs.length).toBe(2);
  const narrative = provider.calls.filter(call => call.task === 'narrative')[1].user;
  expect(narrative.optionalCreativeObservation).toBe(observation);
  expect(narrative.activeIdeas).toEqual([]);
  expect(JSON.stringify(narrative)).not.toContain('She leaves one dry match.');
  expect(postInputs[1].recentPresentedIdeas).toEqual([{ proposalId: expect.any(String), text: 'She leaves one dry match.', disposition: 'dismissed' }]);
  expect(postInputs[1].writingDiscussion).toEqual([]);
  expect(JSON.stringify(postInputs[1])).not.toContain(observation);
  expect(await geometry(page)).toEqual(fixed);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const mobile = await geometry(page, '.mobile-active');
  const mobileEditing = await personality();
  await expect(mobileEditing.getByLabel('Automatic conversation')).toHaveValue('quiet');
  await expect(mobileEditing.getByLabel('Automatic ideas')).toHaveValue('selective');
  await mobileEditing.screenshot({ path: testInfo.outputPath('participation-dark-phone.png') });
  await mobileEditing.getByRole('button', { name: 'Close dialog' }).click();
  expect(await geometry(page, '.mobile-active')).toEqual(mobile);
});

test('a truncated narrative stays recoverable and exposes the failed attempt in diagnostics', async ({ page }) => {
  await fakeProvider(page);
  let truncate = true;
  const partial = 'The radio hissed. Synthetic unfinished output 亀 []';
  await page.route('https://api.venice.ai/api/v1/chat/completions', route => {
    if (!truncate || !route.request().postDataJSON().stream) return route.fallback();
    truncate = false;
    const frame = JSON.stringify({ choices: [{ delta: { content: partial }, finish_reason: 'length' }] });
    return route.fulfill({ contentType: 'text/event-stream', body: `data: ${frame}\n\ndata: [DONE]\n\n` });
  });
  await setup(page, 'Interrupted passage');
  const story = page.getByTestId('story-pane');
  await story.getByLabel('Story draft').fill('Orla tuned the radio.');
  await story.getByRole('button', { name: 'Write', exact: true }).last().click();
  await expect(story.getByText('Recovered partial reply', { exact: true })).toBeVisible();
  await expect(story.locator('.turn')).toHaveCount(0);
  await page.getByRole('button', { name: 'View diagnostics' }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Diagnostics' });
  await diagnostics.getByText(/^Provider response/).click();
  await expect(diagnostics.getByText(partial, { exact: true })).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await story.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(story.locator('.turn')).toHaveCount(1);
  await expect(story.getByText('The signal flickered once. Orla folded the map under her elbow.')).toBeVisible();
  await expect(story.getByText('Recovered partial reply', { exact: true })).toHaveCount(0);
});

test('failed Post and its retry stay with the retained writing turn', async ({ page }) => {
  let attempts = 0;
  await fakeProvider(page);
  await page.route('https://api.venice.ai/api/v1/chat/completions', route => {
    const { messages } = route.request().postDataJSON();
    if (!messages[0].content.includes('After writing')) return route.fallback();
    const content = (++attempts <= 2 || attempts >= 4) ? '{"reply":42}' : JSON.stringify({ text: 'Let the station go quiet.', ideas: [{ possibility: 'Wait for the second signal.', target: null }] });
    return route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'Radio silence');
  const story = page.getByTestId('story-pane');
  await story.getByLabel('Story draft').fill('Orla raised the antenna.');
  await story.getByRole('button', { name: 'Write', exact: true }).last().click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('invalid proposal envelope');
  await alert.getByRole('button', { name: 'View diagnostics' }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  const timeline = diagnostics.getByLabel('Action timeline');
  await expect(timeline).toContainText('narrative admitted');
  await expect(timeline).toContainText('reply rejected');
  await expect(timeline.getByRole('heading', { name: 'Coauthor reaction · Second chance' })).toBeVisible();
  await timeline.getByText('Request ·', { exact: false }).first().click();
  await expect(timeline.locator('details[open] pre').first()).toContainText('"content": {');
  await timeline.getByText('Provider response', { exact: false }).last().click();
  await expect(timeline.getByText('{"reply":42}', { exact: true }).last()).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByTestId('coauthor-pane').getByRole('button', { name: 'Retry Coauthor reaction' }).click();
  await expect(page.getByText('Let the station go quiet.')).toBeVisible();
  await expect(page.getByText('Wait for the second signal.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save for later' })).toBeVisible();
  await expect(story.getByText('Orla raised the antenna.', { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Reply actions' }).click();
  await page.getByRole('group', { name: 'Reply actions' }).getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await expect(timeline.getByRole('heading', { name: 'Coauthor reaction · Retry' })).toBeVisible();
  await expect(timeline).toContainText('post saved');
  expect(attempts).toBe(3);
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await story.getByLabel('Story draft').fill('Orla waited for the second signal.');
  await story.getByRole('button', { name: 'Write', exact: true }).last().click();
  const conversation = page.getByTestId('coauthor-pane');
  await expect(conversation.getByRole('button', { name: 'Retry Coauthor reaction' })).toBeVisible();
  await conversation.getByLabel('Writing Coauthor draft').fill('What other options do we have?');
  await conversation.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(conversation.getByText('A quiet arrival would make room for her answer.')).toBeVisible();
  const note = conversation.locator('p.reaction-note');
  await expect(note).toHaveText('Coauthor’s reaction to Turn 2 failed. The passage is saved.');
  await expect(conversation.getByRole('button', { name: 'Retry Coauthor reaction' })).toHaveCount(0);
  await expect(conversation.getByRole('button', { name: 'Reaction diagnostics' })).toHaveCount(0);
  expect(await note.evaluate(marker => marker.nextElementSibling?.textContent)).toContain('What other options do we have?');
});

test('a generator can review foundation and opening changes and save an independent duplicate', async ({ page }) => {
  const fake = await fakeProvider(page);
  const existingOpening = 'Mara reached the dock before sunrise.';
  const foundation = 'The ferry only runs before sunrise.';
  const opening = 'Mara heard the ferry before she could see it.';
  const reply = 'The ferry only runs before sunrise.';
  const candidates = { foundation: [foundation], opening: [opening, 'Mara counted the coins on the counter.'] };
  const suggestions = { foundation: 0, opening: 0 };
  await page.route('https://api.venice.ai/api/v1/chat/completions', route => {
    const { messages } = route.request().postDataJSON();
    const context = JSON.parse(messages[1].content);
    const field = context.currentAuthor === 'Draft a Foundation for this story.' ? 'foundation' :
      context.currentAuthor === 'Draft the Opening scene for this story.' ? 'opening' : undefined;
    if (!field) return route.fallback();
    expect(context).not.toHaveProperty('foundation');
    expect(context).not.toHaveProperty('openingDraft');
    for (const saved of [existingOpening, foundation, opening]) expect(messages[1].content).not.toContain(saved);
    expect(messages[0].content).toContain(`"kind":"${field}"`);
    expect(messages[0].content).not.toContain('"kind":"next"');
    if (field === 'opening') expect(messages[0].content).toContain('only to the proposed Opening prose.');
    const content = JSON.stringify({ reply: field === 'foundation' ? 'Start with the morning crossing.' : 'An Opening for review.',
      changes: [{ kind: field, text: candidates[field][suggestions[field]++] }] });
    return route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'Scratch story');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Writing prompt' }).selectOption('guided');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'New story generator', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Island project');
  await page.getByLabel('Opening prose (optional)').fill(existingOpening);
  await page.getByRole('button', { name: 'Create generator', exact: true }).click();
  expect(fake.calls).toEqual([]);
  const charter = await documentCard(page, 'Foundation');
  await page.getByRole('button', { name: 'Draft Foundation', exact: true }).click();
  await charter.getByRole('button', { name: 'Accept Foundation' }).click();
  await charter.getByRole('button', { name: 'Close Foundation' }).click();
  const scene = await documentCard(page, 'Opening');
  await page.getByRole('group', { name: 'Opening revision actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  await scene.getByRole('button', { name: 'Accept revised Opening' }).click();
  await expect(scene).toContainText(opening);
  await page.getByRole('group', { name: 'Opening revision actions' }).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(scene).toContainText('Mara counted the coins on the counter.');
  await scene.getByRole('button', { name: 'Close Opening' }).click();
  expect(suggestions).toEqual({ foundation: 1, opening: 2 });
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(page.getByLabel('Saved Foundation', { exact: true })).toHaveText(foundation);
  await expect(page.getByLabel('Saved Opening', { exact: true })).toHaveText(opening);
  await page.getByLabel('Brainstorm draft').fill('Unsaved directions belong to the source generator.');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Save as / Duplicate…' }).click();
  const duplicate = page.getByRole('dialog', { name: 'Duplicate story generator' });
  await expect(duplicate.getByLabel('Title')).toHaveValue('Island project 2');
  await duplicate.getByRole('button', { name: 'Duplicate generator' }).click();
  await expect(page.locator('.app-title')).toHaveText('Island project 2');
  await expect(page.getByText('Start with the morning crossing.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Brainstorm draft')).toHaveValue('');
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(page.getByLabel('Saved Foundation', { exact: true })).toHaveText('The ferry only runs before sunrise.');
  await expect(page.getByLabel('Saved Opening', { exact: true })).toHaveText('Mara heard the ferry before she could see it.');
  const duplicateCharter = await documentCard(page, 'Foundation');
  await duplicateCharter.getByRole('button', { name: 'Undo' }).click();
  await expect(duplicateCharter).toContainText('No saved Foundation.');
  await duplicateCharter.getByRole('button', { name: 'Close Foundation' }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Island project', exact: true }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(page.getByLabel('Saved Foundation', { exact: true })).toHaveText(reply);
  await expect(page.getByLabel('Brainstorm draft')).toHaveValue('Unsaved directions belong to the source generator.');
  expect(fake.calls.every(call => ['summary', 'foundation'].includes(call.task))).toBe(true);
});

test('story and generator removal requires confirmation and persists across unlock', async ({ page }) => {
  const fake = await fakeProvider(page);
  await setup(page, 'The old pier', false);
  const appMenu = page.getByLabel('App menu');
  const menuActions = page.locator('.app-menu').getByRole('button');
  const removeAction = page.getByRole('button', { name: 'Remove from library', exact: true });
  const confirmation = page.getByRole('dialog', { name: 'Remove from library?' });

  await appMenu.click();
  const storyActions = await menuActions.allTextContents();
  expect(storyActions.slice(storyActions.indexOf('Sync diagnostics'))).toEqual(['Sync diagnostics', 'Remove from library', 'Lock vault']);
  await removeAction.click();
  await expect(confirmation.getByText(/The old pier/)).toBeVisible();
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Story draft')).toBeVisible();

  await appMenu.click();
  await page.getByRole('button', { name: 'Create story generator', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Create story generator' });
  await create.getByLabel('Title', { exact: true }).fill('Pier generator');
  await create.getByRole('button', { name: 'Create story generator', exact: true }).click();
  await expect(page.locator('.app-title')).toHaveText('Pier generator');
  await appMenu.click();
  const generatorActions = await menuActions.allTextContents();
  expect(generatorActions.slice(generatorActions.indexOf('Sync diagnostics'))).toEqual(['Sync diagnostics', 'Remove from library', 'Lock vault']);
  await removeAction.click();
  await expect(confirmation.getByText(/Pier generator/)).toBeVisible();
  await confirmation.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pier generator', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'The old pier', exact: true }).click();
  await appMenu.click();
  await removeAction.click();
  await confirmation.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'How would you like to start?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pier generator', exact: true })).toHaveCount(0);
  expect(fake.calls).toEqual([]);
});

test('desktop writes, accepts, combines, recovers and reopens encrypted', async ({ page }) => {
  const fake = await fakeProvider(page);
  await setup(page, 'The salt map');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Writing prompt' }).selectOption('guided');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  const story = page.getByLabel('Story draft');
  const partner = page.getByLabel('Writing Coauthor draft');
  const storyArea = page.getByTestId('story-pane');
  const initialGeometry = await geometry(page);
  await story.fill('I unfolded the chart.');
  await expect(story).toHaveValue('I unfolded the chart.');
  const submit = storyArea.locator('.composer-actions').getByRole('button', { name: 'Write', exact: true });
  await submit.click();
  await expect(page.getByText('The signal flickered once.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Use now', exact: true }).click();
  await expect(page.getByText('Now · Wait through one silent beat.')).toBeVisible();
  expect(await geometry(page)).toEqual(initialGeometry);
  await story.fill('I waited beside the chart.');
  await partner.fill(briefQuestion);
  await partner.press('Control+Enter');
  await expect(page.getByText('Yes.', { exact: true })).toBeVisible();
  await expect(story).toHaveValue('I waited beside the chart.');
  const direct = fake.calls.filter(call => ['discuss', 'narrative', 'post'].includes(call.task));
  expect(direct.map(call => call.task)).toEqual(['narrative', 'post', 'discuss']);
  expect(direct[2].system).toContain('Stay with the latest exchange.');
  expect(direct[2].user.currentAuthor).toBe(briefQuestion);
  expect(JSON.stringify(direct[2].user)).not.toContain('I waited beside the chart.');
  await expect(page.getByRole('button', { name: 'What stands out?' })).toHaveCount(0);
  await partner.fill('Keep Orla near the radio.');
  fake.failNext();
  await storyArea.getByRole('button', { name: 'Discuss and write' }).click();
  await expect(page.getByRole('alert')).toContainText('503');
  expect(await geometry(page)).toEqual(initialGeometry);
  await expect(story).toHaveValue('I waited beside the chart.');
  await expect(partner).toHaveValue('');
  await expect(page.getByText('Keep Orla near the radio.', { exact: true })).toHaveCount(1);
  await storyArea.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(story).toHaveValue('');
  await expect(page.getByText('I waited beside the chart.', { exact: true })).toBeVisible();
  expect(await geometry(page)).toEqual(initialGeometry);
  const foreground = fake.calls.filter(call => ['narrative', 'post', 'discuss'].includes(call.task));
  await expect.poll(() => fake.calls.filter(call => ['narrative', 'post', 'discuss'].includes(call.task)).map(call => call.task)).toEqual([
    'narrative', 'post', 'discuss', 'narrative', 'narrative', 'post',
  ]);
  const retry = fake.calls.filter(call => call.task === 'narrative').at(-1)!;
  expect(retry.user.currentDiscussion).toBe('Keep Orla near the radio.');
  expect(retry.user.activeIdeas).toEqual(['Wait through one silent beat.']);
  expect(JSON.stringify(retry.user.recentCreativeDiscussion)).toContain(briefQuestion);
  expect(fake.calls.filter(call => ['narrative', 'post'].includes(call.task)).every(call =>
    !call.system?.includes('In open exploration,'))).toBe(true);
  expect(foreground[0].user.currentAuthorContribution).toBe('I unfolded the chart.');

  await story.fill('An unsent local line.');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Lock vault' }).click();
  await expect(page.getByRole('heading', { name: 'Private Fiction' })).toBeVisible();
  const stored = await page.evaluate(() => new Promise<string>((resolve, reject) => {
    const request = indexedDB.open('private-fiction-v2-local');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const result = db.transaction('records').objectStore('records').getAll();
      result.onsuccess = () => { resolve(JSON.stringify(result.result)); db.close(); };
      result.onerror = () => reject(result.error);
    };
  }));
  expect(stored).not.toContain('An unsent local line.');
  expect(stored).not.toContain('The salt map');
  expect(stored).not.toContain(syntheticKey);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(story).toHaveValue('An unsent local line.');
  await expect(page.getByText('The signal flickered once.', { exact: false })).toHaveCount(2);
  await expect(page.getByText('Yes.', { exact: true })).toBeVisible();
});

test('Brainstorm retains epochs, saves an idea-only answer and shares the accepted summary', async ({ page }, testInfo) => {
  const fake = await fakeProvider(page, '');
  await setup(page, 'Harbor weather');
  const story = page.getByLabel('Story draft');
  await story.fill('We waited by the harbor.');
  await page.getByTestId('story-pane').getByRole('button', { name: 'Write', exact: true }).last().click();
  await expect(story).toHaveValue('');
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await expect(page.getByLabel('Brainstorm draft')).toHaveAttribute('placeholder', /Ordinary ideas save automatically.*Accept a summary for Writing/);
  await page.screenshot({ path: testInfo.outputPath('brainstorm-placeholder-light.png') });
  await page.getByLabel('Brainstorm draft').fill('Where did the brass key come from?');
  await page.getByLabel('Brainstorm draft').press('Control+Enter');
  await expect(page.getByRole('button', { name: /^Turn 1:/ })).toBeVisible();
  await expect(page.getByText('The brass key once belonged to a pilot.', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ideas' }).getByText('3 turns', { exact: true })).toBeVisible();
  expect(fake.calls.filter(call => call.task === 'brainstorm')).toHaveLength(1);
  await expect(page.getByText('Summary recommended', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('brainstorm-summary-recommended.png') });
  await page.getByLabel('Brainstorm draft').press('Control+Enter');
  await page.waitForTimeout(1000);
  expect(fake.calls.filter(call => call.task === 'summary')).toHaveLength(0);
  await expect(page.getByLabel('Review Brainstorm summary')).toHaveCount(0);
  await page.getByRole('button', { name: 'Summarize', exact: true }).click();
  await expect(page.getByLabel('Review Brainstorm summary')).toHaveValue('Keep the key as an unresolved possibility.');
  await expect(page.getByText('Summary recommended', { exact: true })).toHaveCount(0);
  await page.getByLabel('Review Brainstorm summary').fill('The key may be useful later.');
  await page.getByRole('button', { name: 'Accept summary' }).click();
  await expect(page.getByText('Accepted Brainstorm summary')).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Writing' }).click();
  await expect(page.getByText('Accepted Brainstorm summary')).toBeVisible();
  await page.getByLabel('Writing Coauthor draft').fill('What should we do in this scene?');
  await page.getByLabel('Writing Coauthor draft').press('Control+Enter');
  await expect.poll(() => fake.calls.filter(call => call.task === 'discuss').length).toBe(1);
  const discuss = JSON.stringify(fake.calls.findLast(call => call.task === 'discuss')?.user);
  expect(discuss).toContain('The key may be useful later.');
  expect(discuss).not.toContain('Where did the brass key come from?');
});

test('tests a key, resumes a rebuild after reload, and displays current foundation extraction', async ({ page }) => {
  const fake = await fakeProvider(page);
  let startScanner: (() => void) | undefined;
  await page.route('https://api.venice.ai/api/v1/chat/completions', async route => {
    if (route.request().postDataJSON().messages[0].content.startsWith('Interpret the supplied') && !startScanner) {
      await new Promise<void>(resolve => { startScanner = resolve; });
      return route.abort();
    }
    return route.fallback();
  });
  const requests: string[] = [];
  await page.route('https://api.venice.ai/api/v1/chat/completions', route => {
    const request = route.request();
    const body = request.postDataJSON();
    if (!body?.messages?.[0]?.content.startsWith('This is a connection test.')) return route.fallback();
    expect(request.method()).toBe('POST');
    expect(body).toMatchObject({ stream: false, max_tokens: 128 });
    expect(body.messages).toEqual([{ role: 'user', content: 'This is a connection test.\nReturn only this JSON object:\n{"status":"ok"}' }]);
    const authorization = request.headers()['authorization'];
    requests.push(authorization);
    return authorization === `Bearer ${syntheticKey}`
      ? route.fulfill({ json: { choices: [{ message: { content: '{"status":"ok"}' }, finish_reason: 'stop' }] } })
      : route.fulfill({ status: 401 });
  });
  await setup(page, 'A canal crossing', false);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const testKey = settings.getByRole('button', { name: 'Test', exact: true });
  await expect(testKey).toBeDisabled();
  await settings.getByLabel('API key', { exact: true }).fill('synthetic-rejected');
  await testKey.click();
  await expect(settings.getByRole('status', { name: 'AI connection test result' })).toContainText('rejected this key');
  await settings.getByLabel('API key', { exact: true }).fill(syntheticKey);
  await testKey.click();
  await expect(settings.getByRole('status', { name: 'AI connection test result' })).toHaveText('Connection and JSON response verified.');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(settings.getByRole('button', { name: 'Configured · Replace' })).toBeVisible();
  await testKey.click();
  await expect(settings.getByRole('status', { name: 'AI connection test result' })).toHaveText('Connection and JSON response verified.');
  await settings.getByRole('button', { name: 'Close dialog' }).click();
  expect(requests).toEqual(['Bearer synthetic-rejected', `Bearer ${syntheticKey}`, `Bearer ${syntheticKey}`]);
  expect(fake.calls).toHaveLength(0);

  await page.getByRole('button', { name: 'Add passage', exact: true }).click();
  const passage = page.getByRole('dialog', { name: 'Add passage' });
  await passage.locator('textarea').fill('Orla folded the map on the bridge.');
  await passage.getByRole('button', { name: 'Save passage' }).click();
  async function openMemory() {
    await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
    await page.getByRole('button', { name: 'Memory', exact: true }).click();
    await page.locator('.memory-disclosure > summary').filter({ hasText: 'Remembered details' }).click();
  }
  await openMemory();
  const confirm = page.getByRole('dialog', { name: 'Rebuild automatic memory?' });
  await page.getByRole('button', { name: 'Rebuild automatic memory' }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect(fake.calls).toHaveLength(0);
  await page.getByRole('button', { name: 'Rebuild automatic memory' }).click();
  await confirm.getByRole('button', { name: 'Rebuild automatic memory' }).click();
  const inProgress = page.getByRole('button', { name: 'Automatic memory rebuild in progress…' });
  await expect(inProgress).toBeDisabled();
  await expect.poll(() => Boolean(startScanner)).toBe(true);
  await page.reload();
  startScanner!();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'Open library', exact: true }).click();
  await page.getByRole('button', { name: 'A canal crossing', exact: true }).click();
  await openMemory();
  await expect(inProgress).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'From the story' })).toHaveValue('Orla folded the map.');
  await expect(page.getByRole('button', { name: 'Rebuild automatic memory' })).toBeEnabled();
  expect(fake.calls.map(call => call.task)).toEqual(['memory']);
  expect(fake.calls[0].user.releasedExchanges).toMatchObject([{ prose: 'Orla folded the map on the bridge.' }]);

  const extracted = page.getByRole('dialog', { name: 'Extracted foundation information' });
  const showExtracted = page.getByRole('button', { name: 'Show extracted information' });
  await page.getByRole('button', { name: 'Add foundation', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit foundation' });
  const foundation = editor.getByRole('textbox', { name: 'Foundation', exact: true });
  await foundation.fill('Orla works as a surveyor near the canal.');
  await foundation.press('Control+Enter');
  await expect(editor).toBeHidden();
  await showExtracted.click();
  await expect(extracted.getByRole('listitem')).toHaveText('Orla');
  await extracted.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Edit foundation', exact: true }).click();
  await foundation.fill('Nila works as a surveyor near the canal.');
  await editor.getByRole('button', { name: 'Save foundation' }).click();
  await expect(editor).toBeHidden();
  await showExtracted.click();
  await expect(extracted.getByRole('listitem')).toHaveCount(0);
});

test('follows the latest text in each transcript while Ideas and Memory stay put', async ({ page }) => {
  await fakeProvider(page);
  await setup(page, 'Scroll positions');
  const reading = page.getByTestId('story-pane').locator('.reading');
  const conversation = page.getByTestId('coauthor-pane').locator('.reading');
  const materials = page.locator('.material-reading');
  const workspaces = page.getByRole('navigation', { name: 'Workspaces' });
  const paragraph = 'Orla stopped and made another note.\n\n'.repeat(36);
  const top = (pane: Locator) => pane.evaluate(node => { node.scrollTop = 0; });
  async function atLatestText(pane: Locator) {
    await expect.poll(() => pane.locator('.turn .prose, .message > p').last().evaluate(text => {
      const reading = text.closest('.reading')!;
      const gap = reading.getBoundingClientRect().bottom - text.getBoundingClientRect().bottom;
      return reading.scrollTop > 0 && gap >= 0 && gap < 64;
    })).toBe(true);
  }
  async function discuss(label: string, text: string) {
    const draft = page.getByLabel(label);
    await draft.fill(text);
    await draft.press('Control+Enter');
    await expect(draft).toHaveValue('');
  }
  await addPassage(page, paragraph);
  await top(reading);
  await addPassage(page, 'The last note.');
  await atLatestText(reading);

  await discuss('Writing Coauthor draft', paragraph);
  const writingReply = conversation.getByText('A quiet arrival would make room for her answer.');
  await expect(writingReply).toHaveCount(1);
  await top(conversation);
  await discuss('Writing Coauthor draft', 'What happens next?');
  await expect(writingReply).toHaveCount(2);
  await atLatestText(conversation);

  await workspaces.getByRole('button', { name: 'Brainstorm' }).click();
  await page.getByLabel('Add', { exact: true }).click();
  await page.getByRole('button', { name: 'Add idea' }).click();
  const addIdea = page.getByRole('dialog', { name: 'Add idea' });
  await addIdea.getByRole('textbox', { name: 'Idea' }).fill(paragraph);
  await addIdea.getByRole('button', { name: 'Save idea' }).click();
  await expect(addIdea).toBeHidden();
  await discuss('Brainstorm draft', paragraph);
  await page.getByRole('button', { name: 'Summarize', exact: true }).click();
  await expect(page.getByLabel('Review Brainstorm summary')).toBeVisible();
  await top(conversation);
  await top(materials);
  await discuss('Brainstorm draft', 'What else can the key open?');
  await expect(materials.getByText('The brass key once belonged to a pilot.')).toHaveCount(2);
  await page.getByRole('button', { name: 'Summarize', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Accept summary' })).toBeEnabled();
  await atLatestText(conversation);
  await expect(page.getByLabel('Review Brainstorm summary')).not.toBeInViewport();
  await expect.poll(() => materials.evaluate(node => node.scrollTop)).toBe(0);

  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await page.locator('.memory-disclosure > summary').filter({ hasText: 'Remembered details' }).click();
  const fact = page.getByRole('textbox', { name: 'Add a remembered detail' });
  for (const name of ['The bridge is iron.', 'The canal is tidal.', 'The lock opens south.']) {
    await fact.fill(name);
    await page.getByRole('button', { name: 'Add detail' }).click();
  }
  await fact.fill('The map is folded.');
  await top(materials);
  await fact.evaluate(node => (node as HTMLTextAreaElement).form!.requestSubmit());
  await expect(page.getByRole('textbox', { name: 'Remembered detail', exact: true }).last()).toHaveValue('The map is folded.');
  await expect.poll(() => materials.evaluate(node => node.scrollTop)).toBe(0);

  await workspaces.getByRole('button', { name: 'Writing' }).click();
  await atLatestText(reading);
  await atLatestText(conversation);
  await top(conversation);
  await workspaces.getByRole('button', { name: 'Brainstorm' }).click();
  await atLatestText(conversation);
});

test('follows Story stream chunks until the new prose fills the pane and holds through save', async ({ page }, testInfo) => {
  await fakeProvider(page);
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (String(input) !== 'https://api.venice.ai/api/v1/chat/completions' ||
          typeof init?.body !== 'string' || !JSON.parse(init.body).stream) return fetchOriginal(input, init);
      const encoder = new TextEncoder();
      return new Response(new ReadableStream({ start(controller) {
        function push(event: Event) {
          event.preventDefault();
          const text = (event as CustomEvent<string | null>).detail;
          if (text === null) {
            window.removeEventListener('synthetic-narrative-frame', push);
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          } else {
            const frame = JSON.stringify({ choices: [{ delta: { content: text } }] });
            controller.enqueue(encoder.encode(`data: ${frame}\n\n`));
          }
        }
        window.addEventListener('synthetic-narrative-frame', push);
      } }), { headers: { 'Content-Type': 'text/event-stream' } });
    };
  });
  await setup(page, 'Read as it arrives');
  await addPassage(page, 'Orla marked the height of the river.\n\n'.repeat(40));
  const story = page.getByTestId('story-pane');
  const reading = story.locator('.reading');
  const prose = reading.locator('.turn .prose').last();
  const position = () => reading.evaluate(node => node.scrollTop);
  const startGap = () => prose.evaluate(text => text.getBoundingClientRect().top - text.closest('.reading')!.getBoundingClientRect().top);
  async function push(text: string | null) {
    await expect.poll(() => page.evaluate(detail => window.dispatchEvent(
      new CustomEvent('synthetic-narrative-frame', { detail, cancelable: true }),
    ), text)).toBe(false);
  }

  await reading.evaluate(node => { node.scrollTop = 0; });
  await story.getByRole('button', { name: 'Continue', exact: true }).click();
  await push('The water fell overnight.');
  await expect(prose).toHaveText('The water fell overnight.');
  await expect(prose).toBeInViewport({ ratio: 1 });
  const firstPosition = await position();
  expect(firstPosition).toBeGreaterThan(0);

  await push('\n\nOrla lowered a lantern.');
  await expect(prose).toContainText('Orla lowered a lantern.');
  await expect(prose).toBeInViewport({ ratio: 1 });
  expect(await position()).toBeGreaterThan(firstPosition);

  await push('\n\nThe light caught on a rung.\n\n'.repeat(40));
  await expect(prose).toContainText('The light caught on a rung.');
  const firstPage = await position();
  expect(await startGap()).toBeGreaterThanOrEqual(0);
  expect(await startGap()).toBeLessThan(32);

  await push('\n\nThere were more rungs below.');
  await expect(prose).toContainText('There were more rungs below.');
  expect(await position()).toBe(firstPage);
  await expect(story.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('stream-first-page.png') });

  await reading.evaluate(node => { node.scrollTop += 150; });
  const manual = await position();
  await push('\n\nThe ladder ended at a platform.');
  await expect(prose).toContainText('The ladder ended at a platform.');
  expect(await position()).toBe(manual);
  await push(null);
  await expect(reading.locator('.turn.streaming')).toHaveCount(0);
  await expect(prose).toContainText('The ladder ended at a platform.');
  expect(await position()).toBe(manual);
});

test('reveals Coauthor text and inline errors without following standalone cards', async ({ page }, testInfo) => {
  await fakeProvider(page);
  let postAttempts = 0;
  const opening = 'The lockkeeper’s voice could carry through the tunnel.';
  await page.route('https://api.venice.ai/api/v1/chat/completions', route => {
    const { messages, stream } = route.request().postDataJSON();
    if (stream) return route.fallback();
    const system = messages[0].content;
    const { currentAuthor } = JSON.parse(messages[1].content);
    let content;
    if (system.includes('After writing')) {
      if (++postAttempts > 1) return route.fulfill({ status: 503, body: 'Synthetic Post failure' });
      content = { reply: '', ideas: [{ text: 'Let the lockkeeper hesitate before answering.' }] };
    } else if (currentAuthor === 'How can we introduce the lockkeeper?') {
      content = { reply: `${opening}\n\n${'Orla hears the echo before she sees anyone.\n\n'.repeat(40)}` };
    } else return route.fallback();
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'Follow the reply');
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  const reading = coauthor.locator('.reading');
  await coauthor.getByLabel('Writing Coauthor draft').fill('How can we introduce the lockkeeper?');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  const reply = reading.getByText(opening, { exact: false });
  await expect(reply).toBeInViewport();
  const gap = await reply.evaluate(text => text.getBoundingClientRect().top - text.closest('.reading')!.getBoundingClientRect().top);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(32);

  await reading.evaluate(node => { node.scrollTop = 0; });
  await story.getByRole('button', { name: 'Continue', exact: true }).click();
  const proposal = reading.getByText('Let the lockkeeper hesitate before answering.');
  await expect(proposal).toBeAttached();
  await expect(proposal).not.toBeInViewport();
  expect(await reading.evaluate(node => node.scrollTop)).toBe(0);

  await story.getByRole('button', { name: 'Continue', exact: true }).click();
  const error = reading.locator('article.card').filter({ hasText: 'The passage is saved.' });
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(error.getByRole('button', { name: 'Retry Coauthor reaction' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('coauthor-error.png') });
});

test.describe('phone', () => {
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

test('Revise fits both themes, three phone widths and a shortened keyboard viewport', async ({ page }, testInfo) => {
  const mock = await fakeProvider(page);
  await setup(page, 'A long viewpoint');
  const story = page.getByTestId('story-pane');
  const mode = (name: string) => story.locator('.mode').getByRole('button', { name, exact: true });
  const button = (name: string) => story.getByRole('button', { name, exact: true });
  const longName = 'Orla of the Windswept Observatory';
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'POV & agency' }).click();
  await page.getByRole('button', { name: 'Add character' }).click();
  await page.getByLabel('Character name').last().fill(longName);
  await page.getByRole('button', { name: 'Save partnership' }).click();
  await story.getByRole('combobox').click();
  await page.getByRole('option', { name: 'More…' }).click();
  await page.getByRole('dialog', { name: 'Viewpoints' }).getByRole('button', { name: longName }).click();
  await button('Continue').click();
  await expect(story.locator('.turn .prose')).toContainText('The signal flickered once.');
  const metrics = () => geometry(page, '.mobile-active');
  for (const theme of ['light', 'dark']) {
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Theme').selectOption(theme);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const fixed = await metrics();
      await mode('Revise').tap();
      const instructions = story.getByLabel('Revision instructions');
      await expect(instructions).not.toBeFocused();
      await expect(story.getByLabel(`Original viewpoint: ${longName}`)).toBeVisible();
      await instructions.fill(width === 320 ? 'Let Orla listen to the silence before she closes the map.' : 'Hold a quiet beat.\n'.repeat(30));
      expect(await metrics()).toEqual(fixed);
      for (const name of ['direct edit', 'Remove', 'Retry', 'Edit']) {
        const action = button(name);
        await expect(action).toBeInViewport({ ratio: 1 });
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      expect(await story.locator('.composer').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      if (width === 320) await page.screenshot({ path: testInfo.outputPath(`revise-${theme}-320.png`) });
      await mode('Write').tap();
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await mode('Revise').tap();
  const instructions = story.getByLabel('Revision instructions');
  await instructions.focus();
  await page.setViewportSize({ width: 390, height: 500 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
  const shortened = await metrics();
  const finish = mock.holdNext();
  await instructions.press('Control+Enter');
  await expect.poll(() => mock.calls.filter(call => call.task === 'narrative').length).toBe(2);
  await expect(button('Cancel')).toBeInViewport({ ratio: 1 });
  expect(await metrics()).toEqual(shortened);
  await page.screenshot({ path: testInfo.outputPath('revise-dark-shortened-cancel.png') });
  finish();
  await expect(instructions).toHaveValue('');
  expect(await metrics()).toEqual(shortened);
  expect(mock.calls.filter(call => call.task === 'narrative').at(-1)?.user).toMatchObject({
    mode: 'write', currentAuthorContribution: '', revision: { action: 'edit' },
  });
});

test('the phone composer follows a panned keyboard viewport', async ({ page }, testInfo) => {
  const provider = await fakeProvider(page);
  await setup(page, 'Keyboard notebook', false);
  await page.getByRole('button', { name: 'Add passage' }).tap();
  const passage = page.getByRole('dialog', { name: 'Add passage' });
  await passage.getByRole('textbox').fill('Orla kept the lamp lit by the window.\n\n'.repeat(50));
  await passage.getByRole('button', { name: 'Save passage' }).tap();
  const story = page.getByTestId('story-pane');
  await expect(story.locator('.prose')).toContainText('Orla kept the lamp lit');

  const setVisualViewport = (height: number, offsetTop: number, event: 'resize' | 'scroll') => page.evaluate(({ height, offsetTop, event }) => {
    const viewport = visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: offsetTop },
    });
    viewport.dispatchEvent(new Event(event));
  }, { height, offsetTop, event });
  const dockPosition = () => story.evaluate(pane => {
    const viewport = visualViewport!;
    const top = viewport.offsetTop;
    const bottom = top + viewport.height;
    const reading = pane.querySelector('.reading')!.getBoundingClientRect();
    const draft = pane.querySelector('.composer-input')!.getBoundingClientRect();
    const submit = pane.querySelector('.submit')!.getBoundingClientRect();
    return {
      readingVisible: reading.top >= top && reading.height > 0,
      editorVisible: draft.top >= top && draft.bottom <= bottom,
      submitGap: bottom - submit.bottom,
    };
  });
  const expectDock = () => expect.poll(dockPosition).toEqual({ readingVisible: true, editorVisible: true, submitGap: 7 });
  const root = page.locator('html');
  const draft = story.getByRole('textbox');
  const normal = await geometry(page, '.mobile-active');
  await draft.tap();
  await expect(root).toHaveAttribute('data-keyboard', 'closed');
  expect(await geometry(page, '.mobile-active')).toEqual(normal);

  await setVisualViewport(430, 280, 'resize');
  await expect(root).toHaveAttribute('data-keyboard', 'open');
  await expect(page.getByLabel('App menu')).toBeHidden();
  await expectDock();

  // Safari can pan farther after the keyboard resize, moving only the visible viewport's origin.
  await setVisualViewport(430, 405, 'scroll');
  await expectDock();
  await draft.fill('She watched for a signal.');
  await expect(draft).toBeFocused();
  await story.locator('.reading').evaluate(node => { node.scrollTop = 100; });
  await expect.poll(() => story.locator('.reading').evaluate(node => node.scrollTop)).toBe(100);
  await expectDock();
  await page.screenshot({ path: testInfo.outputPath('phone-panned-keyboard.png'), clip: { x: 0, y: 405, width: 390, height: 430 } });

  await draft.blur();
  await setVisualViewport(430, 390, 'scroll');
  await expectDock();
  await setVisualViewport(844, 0, 'resize');
  await expect(root).toHaveAttribute('data-keyboard', 'closed');
  expect(await geometry(page, '.mobile-active')).toEqual(normal);
  await expect(draft).toHaveValue('She watched for a signal.');
  expect(provider.calls).toHaveLength(0);
});

test('phone keeps fixed geometry across combined labels, focus, dark theme and keyboard height', async ({ page }, testInfo) => {
  await fakeProvider(page);
  await setup(page, 'Phone notebook', false);
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  const paneNav = page.getByRole('navigation', { name: 'Panes' });
  const metrics = () => geometry(page, '.mobile-active');
  const normal = await metrics();
  await paneNav.getByRole('button', { name: 'Coauthor' }).click();
  await coauthor.getByRole('textbox').fill('A coauthor draft.');
  expect(await metrics()).toEqual(normal);
  await paneNav.getByRole('button', { name: 'Story' }).click();
  await expect(story.getByRole('button', { name: 'Discuss and continue' })).toBeVisible();
  await story.getByRole('textbox').fill('An internal-scroll draft.\n'.repeat(50));
  await expect(story.getByRole('button', { name: 'Discuss and write' })).toBeVisible();
  await story.getByRole('button', { name: 'Instruction' }).click();
  await expect(story.getByRole('textbox')).toHaveValue('');
  await story.getByRole('textbox').fill('An independent instruction.');
  await expect(story.getByRole('button', { name: 'Discuss and instruct' })).toBeVisible();
  expect(await metrics()).toEqual(normal);
  await story.getByRole('combobox').click();
  await expect(page.getByRole('option', { name: 'Narrator / No POV' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'More…' })).toBeVisible();
  expect(await metrics()).toEqual(normal);
  await page.keyboard.press('Escape');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'POV & agency' }).click();
  for (const name of ['Orla', 'Zed', 'Nila', 'Dorian']) {
    await page.getByRole('button', { name: 'Add character' }).click();
    await page.getByLabel('Character name').last().fill(name);
  }
  await page.getByRole('button', { name: 'Save partnership' }).click();
  for (const name of ['Orla', 'Zed', 'Nila', 'Dorian']) {
    await story.getByRole('combobox').tap();
    // Model Safari clearing focus on pointer activation before the click arrives.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.getByRole('option', { name: 'More…' }).tap();
    const chooser = page.getByRole('dialog', { name: 'Viewpoints' });
    if (name === 'Orla') await chooser.screenshot({ path: testInfo.outputPath('phone-more-viewpoints.png') });
    await chooser.getByRole('button', { name }).tap();
  }
  await story.getByRole('combobox').click();
  await expect(page.getByRole('option')).toHaveText(['Dorian', 'Nila', 'Zed', 'Narrator / No POV', 'More…']);
  expect(await metrics()).toEqual(normal);
  await page.keyboard.press('Escape');
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Theme').selectOption('dark');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await metrics()).toEqual(normal);
  await story.getByRole('textbox').focus();
  await page.setViewportSize({ width: 390, height: 500 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
  await expect(page.getByLabel('App menu')).toBeHidden();
  await expect(story.getByRole('button', { name: 'Discuss and instruct' })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('phone-keyboard-height-dark.png') });
  const shortened = await metrics();
  await story.getByRole('textbox').fill('');
  expect(await metrics()).toEqual(shortened);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
  expect(await metrics()).toEqual(normal);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByLabel('App menu')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => {
    scrollTo(200, 200);
    return [scrollX, scrollY, document.documentElement.scrollWidth, innerWidth];
  })).toEqual([0, 0, 320, 320]);
  await expect(story.getByRole('combobox')).toHaveAccessibleName('Viewpoint: Dorian');
  await story.getByRole('combobox').tap();
  await page.getByRole('option', { name: 'Narrator / No POV' }).tap();
  await page.getByRole('button', { name: 'Open library' }).tap();
  await page.getByRole('button', { name: 'Phone notebook', exact: true }).tap();
  await expect(story.getByRole('combobox')).toHaveAccessibleName('Viewpoint: Narrator / No POV');

  await paneNav.getByRole('button', { name: 'Coauthor' }).tap();
  const writingDraft = page.getByLabel('Writing Coauthor draft');
  await expect(writingDraft).toHaveValue('A coauthor draft.');
  await writingDraft.fill('');
  const writingGeometry = await metrics();
  await page.screenshot({ path: testInfo.outputPath('writing-placeholder-dark-320.png') });
  await writingDraft.fill('A coauthor draft.');
  expect(await metrics()).toEqual(writingGeometry);

  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).tap();
  await paneNav.getByRole('button', { name: 'Coauthor' }).tap();
  const brainstormDraft = page.getByLabel('Brainstorm draft');
  await expect(coauthor.getByRole('button', { name: 'Summarize', exact: true })).toBeInViewport({ ratio: 1 });
  const brainstormGeometry = await metrics();
  await page.screenshot({ path: testInfo.outputPath('brainstorm-placeholder-dark-320.png') });
  await brainstormDraft.fill('A different draft.');
  await expect(coauthor.getByRole('button', { name: 'Discuss', exact: true })).toBeInViewport({ ratio: 1 });
  expect(await metrics()).toEqual(brainstormGeometry);
  await paneNav.getByRole('button', { name: 'Ideas', exact: true }).tap();
  const ideas = page.getByRole('region', { name: 'Ideas', exact: true });
  const materialGeometry = await metrics();
  await expect(page.getByRole('button', { name: 'Ideas', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Memory', exact: true })).toHaveCount(1);
  await ideas.getByLabel('Add', { exact: true }).tap();
  await ideas.getByRole('button', { name: 'Add idea', exact: true }).tap();
  const ideaEditor = page.getByRole('dialog', { name: 'Add idea' });
  const idea = 'Leave a lamp on the pier for the returning boats.';
  await ideaEditor.getByRole('textbox', { name: 'Idea', exact: true }).fill(idea);
  await ideaEditor.getByRole('button', { name: 'Save idea', exact: true }).tap();
  await expect(ideas.getByText(idea, { exact: true })).toBeVisible();
  expect(await metrics()).toEqual(materialGeometry);
  await page.screenshot({ path: testInfo.outputPath('phone-brainstorm-ideas.png') });

  await paneNav.getByRole('button', { name: 'Memory', exact: true }).tap();
  const memory = page.getByRole('region', { name: 'Memory', exact: true });
  await expect(memory.getByRole('button', { name: 'Add foundation' })).toBeAttached();
  await expect(memory.getByLabel('Saved Foundation')).toBeVisible();
  expect(await metrics()).toEqual(materialGeometry);
  await page.screenshot({ path: testInfo.outputPath('phone-brainstorm-memory.png') });
});
});

test('a reusable project creates independent stories and the built shell reopens offline', async ({ page, context }, testInfo) => {
  const fake = await fakeProvider(page);
  await setup(page, 'Working story', false);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'New story generator', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Island project');
  await page.getByRole('button', { name: 'Create generator', exact: true }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await page.getByRole('button', { name: 'Add foundation', exact: true }).click();
  await page.getByRole('button', { name: 'Write my own', exact: true }).click();
  const foundation = page.getByRole('dialog', { name: 'Edit foundation' });
  await foundation.getByLabel('Foundation', { exact: true }).fill('An island where the lamps never dim.');
  await foundation.getByRole('button', { name: 'Save foundation' }).click();
  await expect(foundation).toBeHidden();
  await page.getByRole('button', { name: 'Close Foundation', exact: true }).click();
  await page.getByRole('button', { name: 'Add opening', exact: true }).click();
  await page.getByRole('button', { name: 'Write my own', exact: true }).click();
  const opening = page.getByRole('dialog', { name: 'Edit opening' });
  await opening.getByLabel('Opening', { exact: true }).fill('The ferry passed the smallest island.');
  await page.screenshot({ path: testInfo.outputPath('generator-explicit-saves.png') });
  await opening.getByLabel('Opening', { exact: true }).press('Control+Enter');
  await expect(opening).toBeHidden();
  await page.getByRole('button', { name: 'Close Opening', exact: true }).click();
  for (const title of ['The lamp keeper', 'The lamp keeper again']) {
    await page.getByRole('button', { name: 'Review & create story' }).click();
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Create independent story' }).click();
    await expect(page.getByTestId('story-pane').getByText('The ferry passed the smallest island.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Island project', exact: true }).click();
  }
  expect(fake.calls).toEqual([]);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'Open library', exact: true }).click();
  await page.getByRole('button', { name: 'The lamp keeper', exact: true }).click();
  await expect(page.getByTestId('story-pane').getByText('The ferry passed the smallest island.', { exact: true })).toBeVisible();
});

test('a NanoGPT recommendation uses Low for Test, streamed Narrative, Coauthor and admitted Memory', async ({ page }) => {
  const mock = await fakeProvider(page, undefined, 'https://api.nano-gpt.com/api/v1/chat/completions');
  await setup(page, 'NanoGPT station', false);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByLabel('Provider', { exact: true }).locator('option')).toHaveCount(6);
  await settings.getByLabel('Provider', { exact: true }).selectOption('nanogpt');
  await expect(settings.getByLabel('Model ID')).toHaveValue('z-ai/glm-5.3');
  const recommendations = settings.getByLabel('NanoGPT recommended models', { exact: true });
  await expect(recommendations).toHaveValue('z-ai/glm-5.3');
  await recommendations.selectOption('mistralai/mistral-5-flash');
  await expect(settings.getByLabel('Model ID')).toHaveValue('mistralai/mistral-5-flash');
  await expect(settings.getByLabel('API base URL')).toHaveValue('https://api.nano-gpt.com/api/v1');
  await expect(settings.getByLabel('API base URL')).not.toBeEditable();
  await expect(settings.getByLabel('Generation parameters (JSON)')).toBeHidden();
  await settings.getByText('Advanced model parameters (optional)', { exact: true }).click();
  await settings.getByLabel('Generation parameters (JSON)').fill('{"temperature":0.85}');
  await settings.getByLabel('API key', { exact: true }).fill(syntheticKey);
  expect(mock.calls).toHaveLength(0);
  await settings.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(page.getByRole('status', { name: 'AI connection test result' })).toHaveText('Connection and JSON response verified.');
  await expect(page.getByRole('dialog', { name: 'Authorize custom provider' })).toHaveCount(0);
  await settings.getByRole('button', { name: 'Save settings', exact: true }).click();
  const story = page.getByTestId('story-pane');
  for (let turn = 0; turn < 2; turn++) {
    await story.getByLabel('Story draft').fill(turn ? 'Orla turned the radio dial.' : 'Orla reached the platform.');
    await story.locator('.submit').click();
    await expect(story.locator('.turn:not(.streaming)')).toHaveCount(turn + 1);
  }
  await expect(page.getByTestId('coauthor-pane').getByText('I want the radio to go quiet before she answers.').first()).toBeVisible();
  await expect.poll(() => mock.calls.map(call => call.task)).toEqual(expect.arrayContaining(['test', 'narrative', 'post', 'memory']));
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await page.locator('.memory-disclosure > summary').filter({ hasText: 'Remembered details' }).click();
  await expect(page.getByText('Orla folded the map.', { exact: true })).toBeVisible();
  for (const call of mock.calls) {
    expect(call.model).toBe('mistralai/mistral-5-flash');
    expect(call.authorization).toBe('Bearer ' + syntheticKey);
    expect(call.parameters).toEqual({ max_tokens: call.task === 'test' ? 128 : call.task === 'memory' ? 3072 : 8192, reasoning_effort: 'low', temperature: 0.85 });
  }
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Writing', exact: true }).click();
  await expect(story.locator('.turn:not(.streaming)')).toHaveCount(2);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(settings.getByLabel('Provider', { exact: true })).toHaveValue('nanogpt');
  await expect(recommendations).toHaveValue('mistralai/mistral-5-flash');
  await expect(settings.getByLabel('Generation parameters (JSON)')).toBeHidden();
  await settings.getByText('Advanced model parameters (optional)', { exact: true }).click();
  expect(JSON.parse(await settings.getByLabel('Generation parameters (JSON)').inputValue())).toEqual({ temperature: 0.85 });
});

test('changing a recommendation preserves the draft and fences both a cancelled and a superseded Test', async ({ page }) => {
  const endpoint = 'https://api.deepshi.ai/v1/chat/completions';
  const calls: string[] = [];
  const releases: (() => void)[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (route.request().url() !== endpoint) return route.abort();
    const attempt = calls.push(route.request().postDataJSON().model);
    if (attempt <= 2) {
      await new Promise<void>(resolve => releases.push(resolve));
      await route.fulfill({ status: 401 }).catch(() => {}); // The browser may already have aborted it.
    } else {
      await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: '{"status":"ok"}' } }] } });
    }
  });
  await setup(page, 'Station connection', false);
  const openSettings = async () => {
    await page.getByLabel('App menu').click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
  };
  await openSettings();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const provider = settings.getByLabel('Provider', { exact: true });
  const recommendations = settings.getByLabel('Hypercove recommended models', { exact: true });
  const key = settings.getByLabel('API key', { exact: true });
  const parameters = settings.getByLabel('Generation parameters (JSON)');
  const parallel = settings.getByLabel('Maximum parallel analysis requests');
  const result = settings.getByRole('status', { name: 'AI connection test result' });
  const testButton = settings.getByRole('button', { name: 'Test', exact: true });
  const save = settings.getByRole('button', { name: 'Save settings', exact: true });
  await provider.selectOption('hypercove');
  await settings.getByText('Advanced model parameters (optional)', { exact: true }).click();
  await parameters.fill('{"reasoning_effort":');
  await parallel.fill('2');
  await key.fill(syntheticKey);
  await recommendations.selectOption('kimi-k3.2-flash');
  await expect(parameters).toHaveValue('{"reasoning_effort":');
  await expect(testButton).toBeDisabled();
  await expect(save).toBeDisabled();
  await provider.selectOption('openrouter');
  await expect(settings.getByLabel('OpenRouter recommended models', { exact: true })).toHaveValue('google/gemma-4-31b-it');
  await expect(key).toBeEmpty();
  await provider.selectOption('hypercove');
  await expect(recommendations).toHaveValue('kimi-k3.2-flash');
  await expect(parameters).toHaveValue('{"reasoning_effort":');
  await expect(parallel).toHaveValue('2');
  await expect(key).toHaveValue(syntheticKey);
  await parameters.fill('{"reasoning_effort":"none"}');
  await expect(settings.getByText(/This model always reasons\. Use/)).toBeVisible();
  await expect(testButton).toBeDisabled();
  await recommendations.selectOption('hypercove-flash-3.5');
  await expect(parameters).toHaveValue('{"reasoning_effort":"none"}');
  expect(calls).toEqual([]);
  await testButton.click();
  await expect.poll(() => releases.length).toBe(1);
  await settings.getByRole('button', { name: 'Cancel test', exact: true }).click();
  releases[0]();
  await expect(result).toHaveText('Test cancelled.');
  await testButton.click();
  await expect.poll(() => releases.length).toBe(2);
  await recommendations.selectOption('mistral-5-flash');
  await expect(result).toBeEmpty();
  await parameters.fill('{"temperature":0.5}');
  await testButton.click();
  await expect(result).toHaveText('Connection and JSON response verified.');
  releases[1]();
  await expect(result).toHaveText('Connection and JSON response verified.');
  expect(calls).toEqual(['hypercove-flash-3.5', 'hypercove-flash-3.5', 'mistral-5-flash']);
  await save.click();
  await openSettings();
  await expect(recommendations).toHaveValue('mistral-5-flash');
  await settings.getByRole('button', { name: 'Remove key on save', exact: true }).click();
  await recommendations.selectOption('hypercove-pro-3.5');
  await expect(settings.getByText('The saved key will be removed when you save settings.')).toBeVisible();
  await settings.getByRole('button', { name: 'Close dialog' }).click();
  await openSettings();
  await expect(recommendations).toHaveValue('mistral-5-flash');
  await expect(settings.getByRole('button', { name: 'Configured · Replace', exact: true })).toBeVisible();
});

test('The brass ticket crosses library, revisions, scenes, scheduling and Diagnostics', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls: { task: string; data: Record<string, any> }[] = [];
  let hold: Promise<void> | undefined;
  let release = () => {};
  let forward = 0;
  const transition = 'Mira put the untouched cup in the sink. The kitchen went dark.\n\nAt dawn, the ferry sounded its horn. Jo looked away.';
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    const task = stream ? 'narrative' : messages[0].content.startsWith('You are the scene editor.') ? 'marker' : messages[0].content.startsWith('Interpret the supplied') ? 'memory' : 'post';
    calls.push({ task, data });
    let content: string;
    if (task === 'narrative') {
      const pending = hold;
      hold = undefined;
      if (pending) await pending;
      content = data.revision?.instructions === 'Keep the two alone.' ? 'They embraced and made peace.'
        : data.revision ? transition : ++forward === 1 ? 'A detective walked into the kitchen.' : 'Jo turned the brass ticket over in his hand.';
    } else if (task === 'post') content = '{"reply":""}';
    else if (task === 'marker') {
      const candidate = data.scenePositions?.find((item: { right: string }) => item.right.startsWith('At dawn'));
      content = JSON.stringify({ sceneCuts: candidate ? [{ ref: candidate.ref, title: 'The morning ferry' }] : [] });
    } else {
      content = JSON.stringify({ notes: [{ text: 'Jo privately heard a rumor about Tomas.' }],
        ...(data.closingTargets && { sceneSummaries: [{ ref: 'c1', text: 'The kitchen conversation went quiet.' }] }) });
    }
    await route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 50, completion_tokens: 8 } } }).catch(error => { if (!route.request().failure()) throw error; });
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  const storyPane = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  await setup(page, 'Night crossing');
  await button('Open library').click();
  const shelf = page.getByRole('region', { name: 'Stories' });
  const actions = shelf.getByRole('button', { name: 'Library actions for Night crossing' });
  await actions.hover();
  await actions.click();
  await page.getByLabel('Move to').selectOption({ label: 'New folder…' });
  await page.getByLabel('Folder name').fill('Drafts');
  await button('Create and move').click();
  await actions.click();
  await button('Favorite').click();
  await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'Drafts' });
  await button('Night crossing').click();
  await page.getByLabel('App menu').click();
  await button('Settings').click();
  await expect(page.getByLabel('Recover unsent drafts on this device')).toBeChecked();
  await page.keyboard.press('Escape');
  await addPassage(page, 'Mira’s wrist was splinted. Jo alone heard a rumor about Tomas.');
  const writing = page.getByRole('navigation', { name: 'Workspaces' });
  await writing.getByRole('button', { name: 'Brainstorm', exact: true }).click();
  async function addIdea(text: string, options: { director?: boolean; timing?: string; automatic?: boolean } = {}) {
    await page.getByLabel('Add', { exact: true }).click();
    await button(options.director ? 'Add director instructions' : 'Add idea').click();
    const editor = page.getByRole('dialog', { name: options.director ? 'Add Director instructions' : 'Add idea' });
    await editor.locator('textarea[name="idea"]').fill(text);
    if (options.timing) {
      await editor.getByLabel('Activate', { exact: true }).selectOption(options.timing);
      if (options.automatic) await editor.getByLabel('Activate automatically when the situation begins').check();
      await editor.getByLabel('Active for').selectOption('few-turns');
    }
    await editor.getByRole('button', { name: options.director ? 'Save Director instructions' : 'Save idea', exact: true }).click();
    await expect(editor).toBeHidden();
  }
  const a = 'Keep the kitchen conversation quiet.';
  const b = 'Let the ferry noise interrupt the dialogue.';
  await addIdea(a, { director: true });
  await addIdea(b, { director: true, timing: 'next-scene', automatic: true });
  await addIdea('Show the brass ticket.', { timing: 'next-scene' });
  await addIdea('BLUE_COMET_47', { timing: 'maybe' });
  await writing.getByRole('button', { name: 'Writing', exact: true }).click();

  const mode = (name: string) => storyPane.locator('.mode').getByRole('button', { name, exact: true });
  await storyPane.getByLabel('Story draft').fill('A quiet kitchen.');
  await mode('Instruction').click();
  await storyPane.getByLabel('Story draft').fill('Keep the opening quiet.');
  await mode('Write').click();
  await expect(storyPane.getByLabel('Story draft')).toHaveValue('A quiet kitchen.');
  await storyPane.locator('.submit').click();
  await expect(storyPane.getByText('A detective walked into the kitchen.')).toBeVisible();
  const first = calls.find(call => call.task === 'narrative')!.data;
  expect(first.directorInstructions).toEqual([a]);
  expect(JSON.stringify(first)).not.toMatch(/brass ticket|BLUE_COMET_47|ferry noise/);
  await mode('Revise').click();
  await storyPane.getByLabel('Revision instructions').fill('Keep the two alone.');
  await button('Edit').click();
  await expect(storyPane.getByText('They embraced and made peace.')).toBeVisible();
  await storyPane.getByLabel('Revision instructions').fill('Leave the argument unresolved.');
  const geometry = () => page.locator('.app-header,.pane-heading,.reading,.composer').evaluateAll(nodes =>
    nodes.map(node => [node.getBoundingClientRect().top, node.getBoundingClientRect().height]));
  const beforeCut = await geometry();
  await button('Edit').click();
  const divider = storyPane.getByRole('separator', { name: 'The morning ferry' });
  await expect(divider).toBeAttached();
  const card = coauthor.locator('.scene-change-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Situation changed');
  await expect(card).toContainText('The morning ferry');
  expect(await geometry()).toEqual(beforeCut);
  await page.screenshot({ path: testInfo.outputPath('brass-ticket-scene-1440.png') });
  const copied = await divider.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element.closest('[data-story-field]')!);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const value = selection.toString();
    selection.removeAllRanges();
    return value;
  });
  expect(copied).toBe(transition);
  expect(calls.filter(call => call.task === 'marker').at(-1)!.data).toMatchObject({
    previousEnding: 'Mira’s wrist was splinted. Jo alone heard a rumor about Tomas.',
    currentPassage: 'A quiet kitchen.\n\n' + transition,
  });
  const edit = calls.filter(call => call.task === 'narrative').at(-1)!.data;
  expect(edit.revision).toMatchObject({ earlierAttempts: [{ reply: 'A detective walked into the kitchen.', feedback: 'Keep the two alone.' }],
    previousReply: 'They embraced and made peace.', instructions: 'Leave the argument unresolved.' });
  expect(calls.filter(call => call.task === 'memory').every(call => !JSON.stringify(call.data.releasedExchanges).includes('untouched cup'))).toBe(true);
  await coauthor.getByLabel('Writing Coauthor draft').fill('What did Jo hear?');
  await writing.getByRole('button', { name: 'Brainstorm', exact: true }).click();
  await button('Memory').click();
  await page.getByText('Remembered details', { exact: true }).click();
  await page.getByText('Situations', { exact: true }).click();
  await page.locator('.scene-row > summary').filter({ hasText: 'Completed' }).first().click();
  await button('End').click();
  await button('Back to situations').click();
  await expect(button('End')).toBeFocused();
  await button('Discuss with Coauthor').click();
  const sceneDiscussion = page.getByRole('dialog', { name: 'Discuss with Coauthor' });
  await expect(sceneDiscussion.getByLabel('Question')).toBeFocused();
  await sceneDiscussion.getByLabel('Question').fill('What happened around the cup?');
  await sceneDiscussion.getByRole('button', { name: 'Cancel', exact: true }).click();
  await writing.getByRole('button', { name: 'Writing', exact: true }).click();
  await expect(coauthor.getByLabel('Writing Coauthor draft')).toHaveValue('What did Jo hear?');
  await coauthor.getByLabel('Writing Coauthor draft').fill('');
  await mode('Write').click();
  await storyPane.getByLabel('Story draft').focus();

  const beforePreview = calls.filter(call => call.task === 'narrative').length;
  await page.getByLabel('App menu').click();
  await button('Diagnostics').click();
  await button('Preview estimate').click();
  const preview = page.getByRole('region', { name: 'Estimated request' });
  await expect(preview).toContainText('Director instructions');
  await expect(preview).not.toContainText(b);
  await button('Sent request').click();
  await button('Preview estimate').click();
  expect(calls.filter(call => call.task === 'narrative')).toHaveLength(beforePreview);
  await page.screenshot({ path: testInfo.outputPath('brass-ticket-estimate.png') });
  await page.keyboard.press('Escape');

  hold = new Promise<void>(resolve => { release = resolve; });
  await storyPane.locator('.submit').click();
  await expect.poll(() => calls.filter(call => call.task === 'narrative').length).toBe(beforePreview + 1);
  const cancelled = calls.filter(call => call.task === 'narrative').at(-1)!.data;
  expect(cancelled.directorInstructions).toEqual([b]);
  expect(cancelled.activeIdeas).toEqual([]);
  await storyPane.getByRole('button', { name: 'Cancel', exact: true }).click();
  release();
  await storyPane.locator('.submit').click();
  await expect(storyPane.getByText('Jo turned the brass ticket over in his hand.').last()).toBeVisible();
  const admitted = calls.filter(call => call.task === 'narrative').at(-1)!.data;
  expect(admitted.directorInstructions).toEqual(cancelled.directorInstructions);
  expect(admitted.activeIdeas).toEqual(cancelled.activeIdeas);
  await expect.poll(() => calls.some(call => call.task === 'memory' && call.data.closingTargets)).toBe(true);
  const closure = calls.find(call => call.task === 'memory' && call.data.closingTargets)?.data;
  const evidence = closure?.closingTargets[0].evidence.map((ref: { earlier?: string; segment?: string; field: string; from: number; to: number }) =>
    ref.earlier ?? closure.releasedExchanges.find((exchange: { segmentId: string }) => exchange.segmentId === ref.segment)[ref.field].slice(ref.from, ref.to)).join('');
  expect(evidence).toContain('untouched cup');
  expect(evidence).not.toContain('ferry sounded');
  expect(JSON.stringify(calls.map(call => call.data))).not.toContain('BLUE_COMET_47');

  const coauthorActions = coauthor.getByLabel('Coauthor actions');
  for (const { width, height, colorScheme } of [{ width: 1280, height: 860, colorScheme: 'light' },
    { width: 320, height: 525, colorScheme: 'dark' }] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    if (width < 760) await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Coauthor' }).click();
    const fixed = await geometry();
    const trigger = (await coauthorActions.boundingBox())!;
    await coauthorActions.click();
    expect(await geometry()).toEqual(fixed);
    expect(await coauthorActions.boundingBox()).toEqual(trigger);
    expect(await coauthor.getByRole('heading', { name: 'Coauthor', exact: true }).evaluate(node => {
      const text = document.createRange();
      text.selectNodeContents(node);
      return text.getBoundingClientRect().width <= node.getBoundingClientRect().width;
    })).toBe(true);
    for (const action of ['Personality', 'Mark a change here']) {
      const bounds = (await coauthor.getByRole('button', { name: action, exact: true }).boundingBox())!;
      if (width <= 420) {
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        expect(bounds.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
        expect(bounds.height).toBeGreaterThanOrEqual(44);
      } else {
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(trigger.x);
        expect(bounds.y + bounds.height / 2).toBeCloseTo(trigger.y + trigger.height / 2, 0);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`coauthor-actions-${width}-${colorScheme}.png`) });
    if (width >= 760) await coauthorActions.click();
  }
  await button('Mark a change here').click();
  const editor = page.getByRole('dialog', { name: 'Mark a change here' });
  await expect(editor).toBeVisible();
  expect(await editor.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('brass-ticket-mark-scene-dark.png') });
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
});

test('a timely opening cut marks the silent crossing and supplies the next eligible request', async ({ page }) => {
  const hearing = 'The chair dismissed the hearing.';
  const crossing = 'On the ferry she sat alone.';
  const continuation = 'The harbor lights dimmed.';
  const idea = 'Let her count the harbor lights.';
  const calls: { task: string; data: Record<string, any> }[] = [];
  let forward = 0;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const system = messages[0].content as string;
    const data = JSON.parse(messages[1].content);
    const task = stream ? 'narrative' : system.startsWith('You are the scene editor.') ? 'marker' : system.startsWith('Interpret the supplied') ? 'memory' : system.includes('After writing') ? 'post' : 'discuss';
    calls.push({ task, data });
    const result = task === 'narrative' ? (++forward === 1 ? crossing : continuation)
      : JSON.stringify(task === 'discuss' ? { reply: '', ideas: [{ text: `next-scene: ${idea}` }] }
        : task === 'memory' ? { notes: [] }
          : task === 'post' ? { reply: '' } : { sceneCuts: forward === 1 ? [{ ref: 'p1', previousTitle: 'The hearing', title: 'The night ferry' }] : [] });
    await route.fulfill({ json: { choices: [{ message: { content: result }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'The night ferry');
  await addPassage(page, hearing);
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  await coauthor.getByLabel('Writing Coauthor draft').fill('What can she do in the next scene?');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  await coauthor.getByRole('button', { name: 'Schedule for the next change' }).click();
  await expect(coauthor.getByText('Scheduled for the next change · 3 turns')).toBeAttached();

  await story.locator('.submit').click();
  const card = coauthor.locator('.scene-change-card');
  await expect(card).toHaveCount(1);
  await expect(card.getByText('Situation changed', { exact: true })).toBeAttached();
  await expect(card).toContainText('The hearing');
  await expect(card).toContainText('The night ferry');
  const divider = story.getByRole('separator', { name: 'The night ferry' });
  await expect(divider).toBeAttached();
  expect(await divider.evaluate(element => [element.previousSibling?.textContent, element.nextSibling?.textContent]))
    .toEqual([undefined, crossing]);
  expect(calls.find(call => call.task === 'marker')?.data).toMatchObject({
    previousEnding: hearing, currentPassage: crossing,
    scenePositions: [{ ref: 'p1', field: 'prose', left: '', right: crossing }],
  });

  await expect.poll(() => calls.filter(call => call.task === 'memory').length).toBe(1);
  await story.locator('.submit').click();
  await expect(story.getByText(continuation)).toBeVisible();
  await expect.poll(() => calls.filter(call => call.task === 'post').length).toBe(2);
  await expect.poll(() => calls.filter(call => call.task === 'memory').length).toBe(2);
  expect(calls.filter(call => call.task === 'narrative').map(call => call.data.activeIdeas)).toEqual([[], [idea]]);
  expect(calls.filter(call => call.task === 'memory').every(call => !call.data.sceneChecks && !call.data.sceneWindow)).toBe(true);
  await expect(card).toHaveCount(1);
});

test('a freeform activation condition can be edited, reopened and matched on a phone', async ({ page }, testInfo) => {
  const idea = 'Have the inspector discover the missing seal.';
  const condition = 'When the inspector begins examining the shipment records.';
  const edited = 'When the inspector compares the shipment records with the harbor log.';
  const prose = 'The inspector opened the harbor log and compared it with the shipment records.';
  const continuation = 'She held one corner of the paper flat.';
  const reason = 'The inspector compared the shipment records with the harbor log.';
  const markerPackets: Record<string, unknown>[] = [];
  const narrativePackets: Record<string, unknown>[] = [];
  await page.setViewportSize({ width: 320, height: 690 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const system = messages[0].content as string;
    const data = JSON.parse(messages[1].content);
    let content = JSON.stringify({ reply: '', ideas: [{ text: idea, target: null, type: 'plot', start: 'upcoming', activateWhen: condition }] });
    if (stream) {
      narrativePackets.push(data);
      content = narrativePackets.length === 1 ? prose : narrativePackets.length === 2 ? continuation : 'A gust rattled the warehouse latch.';
    }
    else if (system.startsWith('You are the scene editor.')) {
      markerPackets.push(data);
      content = JSON.stringify({ sceneCuts: [], ...([2, 4, 5].includes(markerPackets.length) && { timingChecks: [
        { idea: 'W1', status: 'open', turn: 2, field: 'prose', quote: prose, reason },
      ] }) });
    }
    else if (system.startsWith('Interpret the supplied')) content = '{"notes":[]}';
    else if (system.includes('After writing')) content = '{"reply":""}';
    await route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'Shipment records');
  await addPassage(page, 'The inspector entered the warehouse.');
  const panes = page.getByRole('navigation', { name: 'Panes' });
  const coauthor = page.getByTestId('coauthor-pane');
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  await coauthor.getByLabel('Writing Coauthor draft').fill('What could we save for her inspection?');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  await coauthor.getByRole('button', { name: 'Save for when this happens', exact: true }).click();
  const receipt = coauthor.locator('.scheduled-receipt');
  await expect(receipt).toContainText('Saved for when this happens');
  await receipt.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit idea' });
  const field = editor.getByRole('textbox', { name: 'When should Coauthor suggest this?' });
  await expect(field).toHaveValue(condition);
  await expect(field).toHaveAttribute('placeholder', 'When the inspector begins examining the shipment records…');
  await expect(editor.getByLabel('Upcoming situation', { exact: true }).locator('option:checked')).toHaveText('Describe when');
  await expect(editor.getByLabel('Activate automatically when the situation begins')).toHaveCount(0);
  const automatic = editor.getByLabel('Activate automatically when this condition is met');
  await expect(automatic).not.toBeChecked();
  await automatic.check();
  await field.fill(edited);
  await expect(automatic).not.toBeChecked();
  await field.press('Home');
  expect(await editor.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('activation-condition-320-dark.png') });
  await editor.getByRole('button', { name: 'Save idea', exact: true }).click();
  await expect(receipt).toContainText(edited);

  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  await receipt.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(field).toHaveValue(edited);
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();

  await panes.getByRole('button', { name: 'Story', exact: true }).click();
  await page.getByTestId('story-pane').locator('.submit').click();
  await expect(page.getByText(prose, { exact: true })).toBeVisible();
  await expect.poll(() => markerPackets.length).toBe(1);
  expect(markerPackets[0].waitingIdeas).toEqual([{ idea: 'W1', text: idea, start: 'upcoming', activateWhen: edited }]);
  await testInfo.attach('marker-waiting-ideas.json', { body: JSON.stringify({ waitingIdeas: markerPackets[0].waitingIdeas }, null, 2), contentType: 'application/json' });
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  const offer = coauthor.getByRole('complementary', { name: 'Idea opportunity' });
  await expect(offer).toHaveCount(0);
  const reading = coauthor.locator('.chat-reading');
  const before = await reading.boundingBox();
  await panes.getByRole('button', { name: 'Story', exact: true }).click();
  await page.getByTestId('story-pane').locator('.submit').click();
  await expect(page.getByText(continuation, { exact: true })).toBeVisible();
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  await expect(offer).toContainText('A good time for this idea?');
  await expect(offer).toContainText(reason);
  expect(await reading.boundingBox()).toEqual(before);
  const draft = coauthor.getByLabel('Writing Coauthor draft');
  await draft.fill('A draft to preserve.');
  const evidence = offer.getByRole('button', { name: 'View in story' });
  await evidence.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('story-pane').locator('.story-reading')).toBeFocused();
  await page.getByRole('button', { name: 'Back to Coauthor' }).click();
  await expect(evidence).toBeFocused();
  await expect(draft).toHaveValue('A draft to preserve.');
  await draft.fill('');
  for (const [width, theme] of [[320, 'dark'], [320, 'light'], [390, 'dark'], [390, 'light'], [1300, 'dark'], [1300, 'light']] as const) {
    await page.setViewportSize({ width, height: 690 });
    await page.emulateMedia({ colorScheme: theme });
    await expect(offer.getByRole('button', { name: 'Keep waiting' })).toBeVisible();
    expect(await offer.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await offer.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`idea-opportunity-${width}-${theme}.png`) });
  }
  await page.setViewportSize({ width: 390, height: 690 });
  await panes.getByRole('button', { name: 'Story', exact: true }).click();
  await page.getByTestId('story-pane').locator('.submit').click();
  await expect.poll(() => markerPackets.length).toBe(3);
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  await expect(offer).toContainText('Last seen on turn 3');
  await panes.getByRole('button', { name: 'Story', exact: true }).click();
  const story = page.getByTestId('story-pane');
  await story.getByLabel('Actions for turn 3').click();
  await story.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  const marker = diagnostics.locator('section.diagnostic-step').filter({ has: page.getByRole('heading', { name: 'Situation marker', exact: true }) });
  await expect(marker.getByText('Waiting idea checks', { exact: true })).toBeVisible();
  await expect(marker.getByText('W1 · open', { exact: true })).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await diagnostics.getByRole('button', { name: 'Copy redacted' }).click();
  await expect(diagnostics.getByText('Copied', { exact: true })).toBeVisible();
  const redacted = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(redacted).find((record: { action: string }) => record.action === 'situation-marker')?.timing)
    .toMatchObject({ sent: 1, checks: ['open'], save: 'saved' });
  for (const privateText of [idea, prose, reason, edited]) expect(redacted).not.toContain(privateText);
  await diagnostics.getByRole('button', { name: 'Copy with content' }).click();
  await expect(diagnostics.getByText('Copied', { exact: true })).toBeVisible();
  const content = await page.evaluate(() => navigator.clipboard.readText());
  for (const privateText of [idea, prose, reason, edited]) expect(content).toContain(privateText);
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();

  const workspaces = page.getByRole('navigation', { name: 'Workspaces' });
  const ideas = async () => {
    await workspaces.getByRole('button', { name: 'Brainstorm', exact: true }).click();
    await panes.getByRole('button', { name: 'Ideas', exact: true }).click();
  };
  const write = async () => {
    await workspaces.getByRole('button', { name: 'Writing', exact: true }).click();
    await panes.getByRole('button', { name: 'Story', exact: true }).click();
    await story.locator('.submit').click();
  };
  await panes.getByRole('button', { name: 'Coauthor', exact: true }).click();
  await offer.getByRole('button', { name: 'Keep waiting' }).click();
  await expect(offer).toHaveCount(0);
  await ideas();
  const card = page.getByRole('region', { name: 'Ideas', exact: true }).getByRole('article').filter({ hasText: idea });
  await card.getByRole('button', { name: 'Ask again', exact: true }).click();
  await write();
  await panes.getByRole('button', { name: 'Coauthor', exact: true }).click();
  await offer.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(offer).toHaveCount(0);
  await ideas();
  await expect(card).toContainText('Someday / Maybe');
  await card.getByRole('button', { name: 'Undo dismissal', exact: true }).click();
  await expect(card).toContainText(edited);
  await write();
  await panes.getByRole('button', { name: 'Coauthor', exact: true }).click();
  await expect(offer).toContainText(reason);
  await ideas();
  await expect(card).toContainText(`Timing suggestion · ${reason}`);
  await card.getByRole('button', { name: 'Use now', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Move to later', exact: true })).toBeVisible();
  await write();
  await expect.poll(() => narrativePackets.length).toBe(6);
  expect(narrativePackets.map(packet => packet.activeIdeas)).toEqual([[], [], [], [], [], [idea]]);
});

test('a timed Director proposal needs explicit review in Brainstorm and again to use an opening by hand', async ({ page }) => {
  const technique = 'Use small gestures to carry the pauses between spare answers.';
  const condition = 'When the clerk sits down for the interview.';
  const narrative: Record<string, unknown>[] = [];

  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const system = messages[0].content as string;
    const data = JSON.parse(messages[1].content);
    let content: string;
    if (stream) {
      narrative.push(data);
      content = narrative.length === 1 ? 'The clerk sat down for the interview.' : 'He set his pencil across the closed log.';
    } else if (system.startsWith('You are the scene editor.')) {
      content = JSON.stringify({ sceneCuts: [], ...(data.waitingIdeas && { timingChecks: [{ idea: 'W1', status: 'open',
        turn: 2, field: 'prose', quote: 'The clerk sat down for the interview.', reason: 'The interview is about to start.' }] }) });
    } else if (system.startsWith('Interpret the supplied')) content = '{"notes":[]}';
    else if (system.includes('After writing')) content = '{"reply":""}';
    else content = JSON.stringify({ reply: '', ideas: [{ role: 'director', text: technique, duration: 'few-turns', start: 'upcoming', activateWhen: condition },
      { text: 'The clerk recognizes the seal.', type: 'plot' }] });
    await route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'The interview');
  await addPassage(page, 'The clerk waited outside.');
  const workspaces = page.getByRole('navigation', { name: 'Workspaces' });
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  await workspaces.getByRole('button', { name: 'Brainstorm', exact: true }).click();
  await coauthor.getByLabel('Brainstorm draft').fill('Once the clerk sits down, let the pauses carry the scene for a few turns.');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  const director = coauthor.getByRole('article').filter({ hasText: 'Director instruction' });
  await expect(director).toContainText('3 turns');
  await director.getByRole('button', { name: 'Review Director instructions' }).click();
  const proposal = page.getByRole('dialog', { name: 'Review Director instructions' });
  await expect(proposal.getByRole('textbox', { name: 'When should Coauthor suggest this?' })).toHaveValue(condition);
  await expect(proposal.getByLabel('Activate automatically when this condition is met')).not.toBeChecked();
  await proposal.getByRole('button', { name: 'Accept Director instructions' }).click();
  await expect(proposal).toBeHidden();
  await workspaces.getByRole('button', { name: 'Writing', exact: true }).click();
  await story.locator('.submit').click();
  const match = coauthor.getByRole('complementary', { name: 'Idea opportunity' });
  await expect(match).toContainText(technique);
  await match.getByRole('button', { name: 'Review Director instructions' }).click();
  const review = page.getByRole('dialog', { name: 'Review Director instructions' });
  await expect(review.getByLabel('Activate', { exact: true })).toHaveValue('now');
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(match).toBeVisible();
  await match.getByRole('button', { name: 'Review Director instructions' }).click();
  await review.getByRole('button', { name: 'Use Director instructions' }).click();
  await expect(match).toHaveCount(0);
  await story.locator('.submit').click();
  await expect.poll(() => narrative.length).toBe(2);
  expect(narrative[0].directorInstructions).toBeUndefined();
  expect(narrative[1].directorInstructions).toEqual([technique]);
  expect(narrative[1].activeIdeas).toEqual([]);
});

test('late scene discovery keeps the proposal, story divider and current reading position separate', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const first = 'At noon a records clerk met Mina on the roof to inspect the signal log.';
  const second = 'Mina slid the log across the parapet.';
  const calls: { task: string; data: Record<string, any> }[] = [];
  let finishMemory!: () => void;
  const held = new Promise<void>(resolve => { finishMemory = resolve; });
  let forward = 0;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    const system = messages[0].content as string;
    const task = stream ? 'narrative' : system.startsWith('You are the scene editor.') ? 'marker' : system.startsWith('Interpret the supplied') ? 'memory' : system.includes('After writing') ? 'post' : 'discuss';
    calls.push({ task, data });
    let content: string;
    if (task === 'narrative') content = ++forward === 1 ? first : forward === 2 ? second : 'Mina opened the register.';
    else if (task === 'post') content = '{"reply":"","importance":"none"}';
    else if (task === 'marker') content = JSON.stringify(forward === 1 ? {} : { sceneCuts: [] });
    else if (task === 'discuss') content = JSON.stringify({
      reply: 'The clerk can notice it without saying anything.\n\n'.repeat(25),
      ideas: [{ text: 'next-scene: Let the clerk find the thumbprint.' }, { text: 'next-scene: Leave a loose page on the desk.' }],
    });
    else if (data.sceneChecks?.length) {
      await held;
      const check = data.sceneChecks[0];
      const position = check.positions.find((item: { right: string }) => item.right.startsWith('At noon'));
      content = JSON.stringify({ notes: [{ text: 'The records clerk inspected the log.' }],
        sceneAssessments: [{ segmentId: check.segmentId, sceneCuts: [{ ref: position.ref, title: 'The rooftop inspection',
          previousTitle: 'The signal room' }] }] });
    } else content = '{"notes":[]}';
    await route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
  });
  try {
    await setup(page, 'The signal log');
    await addPassage(page, 'The keeper closed the signal room for the night.');
    const story = page.getByTestId('story-pane');
    const coauthor = page.getByTestId('coauthor-pane');
    const draft = coauthor.getByLabel('Writing Coauthor draft');
    const reading = coauthor.locator('.reading');
    const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    await draft.fill('What detail could pay off later?');
    await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
    const proposals = coauthor.locator('.proposal');
    await expect(proposals).toHaveCount(2);
    await expect(proposals.nth(0)).toContainText('When the situation changes · Active for 3 turns');
    await expect(proposals.nth(1)).toContainText('Leave a loose page on the desk.');
    await expect(proposals.nth(1)).not.toContainText('next-scene:');
    await proposals.nth(0).getByRole('button', { name: 'Schedule for the next change' }).click();
    await expect(coauthor.getByText('Scheduled for the next change · 3 turns')).toBeAttached();
    await story.locator('.submit').click();
    await expect(story.getByText(first)).toBeVisible();
    await expect.poll(() => calls.filter(call => call.task === 'memory').length).toBe(1);
    await story.locator('.submit').click();
    await expect(story.getByText(second)).toBeVisible();
    await expect.poll(() => calls.some(call => call.task === 'memory' && call.data.sceneChecks)).toBe(true);
    expect(calls.filter(call => call.task === 'narrative').map(call => call.data.activeIdeas)).toEqual([[], []]);
    expect(calls.filter(call => call.task === 'marker').map(({ data: { previousEnding, currentPassage } }) =>
      ({ previousEnding, currentPassage }))).toEqual([
      { previousEnding: 'The keeper closed the signal room for the night.', currentPassage: first },
      { previousEnding: first, currentPassage: second },
    ]);
    await draft.fill('Hold this unsent discussion.');
    await draft.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(5, 10));
    await reading.evaluate(element => { element.scrollTop = 0; });
    const before = await geometry(page);
    finishMemory();
    const card = coauthor.locator('.scene-change-card');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('Earlier situation change detected');
    await expect(card).toContainText('Turn 2 · The rooftop inspection');
    await expect(story.getByRole('separator', { name: 'The rooftop inspection' })).toHaveCount(1);
    expect(await geometry(page)).toEqual(before);
    expect(await reading.evaluate(element => element.scrollTop)).toBe(0);
    await expect(draft).toBeFocused();
    expect(await draft.evaluate((element: HTMLTextAreaElement) => [element.selectionStart, element.selectionEnd])).toEqual([5, 10]);
    await expect(draft).toHaveValue('Hold this unsent discussion.');
    for (const [width, theme] of [[1440, 'light'], [768, 'dark'], [390, 'light'], [320, 'dark']] as const) {
      await page.setViewportSize({ width, height: 860 });
      await page.emulateMedia({ colorScheme: theme });
      if (width < 761) await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Coauthor' }).click();
      await card.scrollIntoViewIfNeeded();
      const view = card.getByRole('button', { name: 'View in story' });
      expect((await view.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`late-scene-${width}-${theme}.png`) });
    }
    const jump = card.getByRole('button', { name: 'View in story' });
    await jump.focus();
    await page.keyboard.press('Enter');
    await button('Back to Coauthor').click();
    await expect(jump).toBeFocused();
    await draft.fill('');
    await page.setViewportSize({ width: 1440, height: 900 });
    await story.locator('.submit').click();
    await expect(story.getByText('Mina opened the register.')).toBeVisible();
    expect(calls.filter(call => call.task === 'narrative').at(-1)?.data.activeIdeas).toEqual(['Let the clerk find the thumbprint.']);

    const named = 'The rooftop inspection after the hearing on the missing signal log';
    await card.getByRole('button', { name: 'Adjust', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit situation' });
    await editor.getByLabel('Name', { exact: true }).fill(named);
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(card).toContainText(named);
    await page.setViewportSize({ width: 320, height: 860 });
    await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Coauthor' }).click();
    await page.addStyleTag({ content: '.scene-change-card { font-size: 130%; }' });
    await card.getByLabel(`Actions for situation ${named}`).click();
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await card.getByRole('button', { name: 'Remove change' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('late-scene-large-title-menu.png') });
    await card.getByRole('button', { name: 'Remove change' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /merge|remove/i }).last().click();
    await expect(card).toHaveCount(0);
    await expect(story.getByRole('separator', { name: named })).toHaveCount(0);
    await expect(story.getByText(first)).toBeAttached();
  } finally { finishMemory(); }
});

test('late Situation review survives encrypted reopen and saves or undoes one selection', async ({ page }, testInfo) => {
  let forward = 0;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    let content: string;
    if (stream) content = ++forward === 1
      ? 'At dawn the buyer took her seat at the auction.\n\nSix months later the lawyer opened the sealed orders.'
      : 'The lawyer slid the first envelope across the desk.';
    else if (messages[0].content.startsWith('Interpret the supplied')) {
      const check = data.sceneChecks?.[0];
      content = JSON.stringify({ notes: [], sceneAssessments: check ? [{
        segmentId: check.segmentId, sceneCuts: [
          { ref: check.positions.at(-1).ref, title: 'The sealed orders' },
          { ref: check.positions[0].ref, title: 'The auction' },
        ],
      }] : undefined });
    } else if (messages[0].content.startsWith('You are the scene editor.')) content = JSON.stringify(forward === 1 ? {} : { sceneCuts: [] });
    else content = '{"reply":"","importance":"none"}';
    await route.fulfill({ json: { choices: [{ message: { content }, finish_reason: 'stop' }] } });
  });
  await setup(page, 'The sealed orders');
  await addPassage(page, 'The watch ended while the street was still dark.');
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  const cards = coauthor.locator('.scene-change-card');
  await story.locator('.submit').click();
  await expect(story.getByText(/Six months later the lawyer/)).toBeVisible();
  await story.locator('.submit').click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Review earlier situation changes');
  await expect(cards).toContainText('Turn 2');
  await expect(cards.getByRole('radio').nth(0)).toHaveAccessibleName(/The auction/);
  await expect(cards.getByRole('radio').nth(1)).toHaveAccessibleName(/The sealed orders/);
  await expect(coauthor.locator('.message')).toHaveCount(0);
  await expect(story.getByRole('separator')).toHaveCount(0);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Lock vault', exact: true }).click();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(coauthor.locator('.scene-announcement')).toHaveText('');
  await expect(cards.getByRole('button', { name: 'Confirm change' })).toBeDisabled();
  await expect(cards.getByRole('radio', { checked: true })).toHaveCount(0);
  await cards.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('situation-review-desktop.png') });
  await cards.getByRole('radio').nth(1).check();
  await cards.getByRole('radio').nth(0).check();
  await expect(cards.getByRole('radio').nth(1)).not.toBeChecked();
  await cards.getByRole('button', { name: 'Confirm change' }).click();
  await expect(cards).toContainText('Change confirmed');
  await expect(story.getByRole('separator', { name: 'The auction', exact: true })).toHaveCount(1);
  await expect(story.getByRole('separator', { name: 'The sealed orders', exact: true })).toHaveCount(0);
  await cards.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cards).toContainText('Review earlier situation changes');
  await expect(story.getByRole('separator')).toHaveCount(0);
  await cards.getByRole('button', { name: 'Dismiss all' }).click();
  await expect(cards).toContainText('Changes dismissed');
  await cards.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cards.getByRole('button', { name: 'Confirm change' })).toBeDisabled();
});

test('Situation review keeps the mobile draft and exact row when previewing, adjusting and confirming', async ({ page }, testInfo) => {
  const before = 'The doorman waved to the last of the guests.';
  const passage = 'At the stairs, Ada smiled for the camera.\n\nAlone in the cab with her mother, she folded the speech. The driver took the bridge.\n\nSix years later, Ada found the photograph.\n\nThe next morning she mailed it.';
  const title = 'The private ride with her mother and the address they had promised to keep off the envelope';
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/')) return route.abort();
    const { messages, stream, max_tokens } = route.request().postDataJSON();
    const data = JSON.parse(messages[1].content);
    const response = stream ? passage : max_tokens === 1024 ? JSON.stringify({
      sceneCuts: [
        ['At the stairs', 'The stairs'], ['Alone in the cab', title], ['Six years later', 'The photograph'], ['The next morning', 'The letter'],
      ].map(([start, title]) => ({ ref: data.scenePositions.find((position: { right: string }) => position.right.startsWith(start)).ref, title })),
    }) : messages[0].content.startsWith('Interpret the supplied') ? '{"notes":[]}' : '{"reply":""}';
    await route.fulfill({ json: { choices: [{ message: { content: response }, finish_reason: 'stop' }] } });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await setup(page, 'The last photograph');
  await addPassage(page, before);
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByTestId('coauthor-pane');
  const panes = page.getByRole('navigation', { name: 'Panes' });
  await story.locator('.submit').click();
  await expect(story.getByText(passage)).toBeVisible();
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  const draft = coauthor.getByLabel('Writing Coauthor draft');
  await draft.fill('Keep this draft for later.');
  const card = coauthor.getByRole('complementary', { name: 'Review situation changes' });
  await expect(card).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).filter({ visible: true }).click();
  await page.getByText('Remembered details', { exact: true }).click();
  await page.getByText('Situations', { exact: true }).click();
  await page.getByRole('button', { name: 'Review situation changes · Turn 2' }).click();
  await expect(card).toBeFocused();
  await expect(draft).toHaveValue('Keep this draft for later.');

  await expect(card.getByRole('radio')).toHaveCount(3);
  await expect(card.getByRole('radio', { checked: true })).toHaveCount(0);
  await card.getByRole('button', { name: 'Show all 4' }).click();
  const view = card.getByRole('button', { name: 'View', exact: true }).nth(1);
  await view.focus();
  await view.press('Enter');
  await expect(story.getByRole('separator')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => CSS.highlights?.has('situation-preview'))).toBe(true);
  await story.getByRole('button', { name: 'Back to Coauthor' }).click();
  await expect(view).toBeFocused();
  await expect(draft).toHaveValue('Keep this draft for later.');
  const fixed = await geometry(page);
  await expect(card.getByRole('button', { name: 'Confirm change' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Dismiss all' })).toBeEnabled();
  await card.getByRole('radio').nth(1).check();
  await card.getByRole('button', { name: 'Adjust' }).click();
  const row = card.locator('.situation-choice').nth(1);
  await row.getByRole('textbox', { name: 'Title', exact: true }).fill('Over the bridge');
  await row.getByText('Start partway through a turn').click();
  await row.getByLabel('Start at').selectOption(String(passage.indexOf('The driver')));
  await card.getByRole('button', { name: 'Done editing' }).click();
  expect(await geometry(page)).toEqual(fixed);
  for (const [width, colorScheme] of [[390, 'light'], [320, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await card.scrollIntoViewIfNeeded();
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`situation-review-${width}.png`) });
  }
  await card.getByRole('button', { name: 'Confirm change' }).click();
  const result = coauthor.getByRole('complementary', { name: 'Change confirmed' });
  await expect(result.getByRole('button', { name: 'Undo' })).toBeFocused();
  await expect(result).toContainText('Over the bridge');
  await panes.getByRole('button', { name: 'Story', exact: true }).click();
  const divider = story.getByRole('separator', { name: 'Over the bridge' });
  await expect(divider).toBeVisible();
  expect(await divider.evaluate(node => node.nextSibling?.textContent?.startsWith('The driver'))).toBe(true);
  await story.getByLabel('Actions for turn 2').click();
  await story.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  const marker = diagnostics.locator('section.diagnostic-step').filter({ has: page.getByRole('heading', { name: 'Situation marker', exact: true }) });
  await marker.getByText(/^Request ·/).click();
  await expect(marker.getByText(/previousEnding.*doorman/s)).toBeVisible();
  await expect(marker.getByText(/scenePositions/)).toBeVisible();
  await marker.getByText('Provider response', { exact: true }).click();
  await expect(marker.getByText(/"sceneCuts":/)).toBeVisible();
  await marker.getByText('Candidate evidence', { exact: true }).click();
  await expect(marker.getByText(/"result": "provisional"/)).toBeVisible();
  const review = diagnostics.locator('section.diagnostic-step').filter({ has: page.getByRole('heading', { name: 'Author review', exact: true }) });
  await review.getByText('Review decision', { exact: true }).click();
  await expect(review.getByText(/"title": "Over the bridge"/)).toBeVisible();
  await expect(review.getByText('Provider response', { exact: true })).toHaveCount(0);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await diagnostics.getByRole('button', { name: 'Copy with content' }).click();
  await expect(diagnostics.getByText('Copied', { exact: true })).toBeVisible();
  const exported = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  const markerRecord = exported.find((record: { action: string; providerCall: boolean }) =>
    record.action === 'situation-marker' && record.providerCall);
  expect(JSON.parse(markerRecord.request.messages[1].content).currentPassage).toBe(passage);
  expect(JSON.parse(markerRecord.response).sceneCuts).toHaveLength(4);
  expect(exported.find((record: { stage?: string }) => record.stage === 'Author review')).toMatchObject({
    providerCall: false, scenes: [{ disposition: 'confirmed', review: { adjusted: { title: 'Over the bridge', position: { at: passage.indexOf('The driver') } } } }],
  });
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await panes.getByRole('button', { name: 'Coauthor' }).click();
  await result.getByRole('button', { name: 'Undo' }).click();
  await expect(card.getByRole('button', { name: 'Confirm change' })).toBeDisabled();
  await expect(story.getByRole('separator')).toHaveCount(0);
  await expect(draft).toHaveValue('Keep this draft for later.');
});

test('diagnostics filter clears hidden selections and both copy options use only visible actions', async ({ page }) => {
  await fakeProvider(page);
  await setup(page, 'Diagnostics filter journey');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(settings.getByRole('status', { name: 'AI connection test result' })).toHaveText('Connection and JSON response verified.');
  await settings.getByRole('button', { name: 'Close dialog' }).click();

  const pane = page.getByRole('region', { name: 'Writing Coauthor' });
  const privateText = 'Synthetic discussion with a private story action.';
  await pane.getByRole('textbox').fill(privateText);
  await pane.getByRole('button', { name: 'Discuss', exact: true }).click();
  await pane.getByRole('button', { name: 'Reply actions' }).click();
  await pane.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  const actions = diagnostics.getByRole('navigation', { name: 'Actions' });
  const content = diagnostics.getByRole('button', { name: 'Copy with content' });
  const redacted = diagnostics.getByRole('button', { name: 'Copy redacted' });
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await diagnostics.getByRole('button', { name: 'Select', exact: true }).click();
  await actions.getByRole('button', { name: /Discuss/ }).click();
  await content.click();
  await expect.poll(clipboard).toContain(privateText);
  await expect(diagnostics.getByText('Copied', { exact: true })).toBeVisible();

  await actions.getByLabel('Action type').selectOption('test');
  await expect(diagnostics.getByText('Copied', { exact: true })).toHaveCount(0);
  await expect(diagnostics.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(diagnostics.getByText('0 selected', { exact: true })).toBeVisible();
  await expect(content).toBeDisabled();
  await expect(redacted).toBeDisabled();
  await actions.getByRole('button', { name: /Connection test/ }).click();
  for (const copy of [content, redacted]) {
    await copy.click();
    await expect(diagnostics.getByText('Copied', { exact: true })).toBeVisible();
    const report = JSON.parse(await clipboard());
    expect(report).toHaveLength(1);
    expect(report[0].action).toBe('connection-test');
    expect(JSON.stringify(report)).not.toContain(privateText);
    expect(JSON.stringify(report)).not.toContain(syntheticKey);
    if (copy === redacted) {
      expect(report[0]).not.toHaveProperty('request');
      expect(report[0]).not.toHaveProperty('response');
    } else expect(JSON.stringify(report[0].request)).toContain('This is a connection test.');
  }
});

test('reply actions work with keyboard and touch widths, and diagnostics copy selected requests', async ({ page }) => {
  const mock = await fakeProvider(page);
  await setup(page, 'Reply action journey');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  let pane = page.getByRole('region', { name: 'Writing Coauthor' });
  const workspace = page.getByRole('navigation', { name: 'Workspaces' });
  const mobile = page.getByRole('navigation', { name: 'Panes' });
  const send = async (text: string) => {
    await pane.getByRole('textbox').fill(text);
    await pane.getByRole('button', { name: 'Discuss', exact: true }).click();
  };
  const geometry = () => page.locator('.app-header, .mobile-panes, .pane-heading, .reading, .composer').evaluateAll(nodes =>
    nodes.map(node => { const { y, height } = node.getBoundingClientRect(); return [y, height]; }));
  await send('The earliest synthetic question.');
  await expect(pane.getByRole('button', { name: 'Reply actions' })).toHaveCount(1);
  await send('A later synthetic question.');
  await expect(pane.getByRole('button', { name: 'Reply actions' })).toHaveCount(2);
  const buttons = () => pane.getByRole('button', { name: 'Reply actions' });
  const actions = () => pane.getByRole('group', { name: 'Reply actions' });
  const before = await geometry();
  await buttons().first().focus();
  await page.keyboard.press('Enter');
  await expect(actions()).toBeVisible();
  expect(await geometry()).toEqual(before);
  await page.keyboard.press('Tab');
  await expect(actions().getByRole('button', { name: 'Retry' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => mock.calls.filter(call => call.task === 'discuss').length).toBe(3);
  expect(mock.calls.filter(call => call.task === 'discuss').at(-1)!.user.currentAuthor).toBe('The earliest synthetic question.');
  expect(JSON.stringify(mock.calls.filter(call => call.task === 'discuss').at(-1)!.user)).not.toContain('later synthetic question');
  await expect(buttons()).toHaveCount(2);
  await buttons().first().click();
  await expect(actions().getByRole('button', { name: 'Retry' })).toBeEnabled();
  await actions().getByRole('button', { name: 'Diagnostics' }).click();
  const diagnostics = page.getByRole('dialog', { name: 'Action diagnostics' });
  const rows = diagnostics.getByRole('navigation', { name: 'Actions' }).getByRole('button', { name: /Discuss/ });
  await diagnostics.getByRole('button', { name: 'Select', exact: true }).click();
  await expect(diagnostics.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await rows.nth(0).click();
  await rows.nth(1).click();
  await diagnostics.getByRole('button', { name: 'Copy with content' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('A later synthetic question.');
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied).toHaveLength(2);
  await diagnostics.getByRole('button', { name: 'Copy redacted' }).click();
  await expect.poll(async () => JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))[0]).not.toHaveProperty('request');
  await diagnostics.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(diagnostics.getByRole('button', { name: 'Select', exact: true })).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();

  await page.setViewportSize({ width: 360, height: 720 });
  await mobile.getByRole('button', { name: 'Coauthor' }).click();
  const mobileBefore = await geometry();
  await buttons().first().click();
  await expect(actions().getByRole('button', { name: 'Rollback to here' })).toBeInViewport();
  expect(await geometry()).toEqual(mobileBefore);
  await actions().getByRole('button', { name: 'Rollback to here' }).click();
  const confirm = page.getByRole('dialog', { name: 'Rollback to here' });
  await expect(confirm).toContainText('Remove 2 later messages from Writing Coauthor.');
  await expect(confirm).toContainText('saved changes and story passages will remain');
  await confirm.getByRole('button', { name: 'Remove messages' }).click();
  await expect(pane.getByText('A later synthetic question.')).toHaveCount(0);
  await buttons().first().click();
  await expect(actions().getByRole('button', { name: 'Rollback to here' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(actions()).toBeHidden();

  await workspace.getByRole('button', { name: 'Brainstorm', exact: true }).click();
  pane = page.getByRole('region', { name: 'Brainstorm Coauthor' });
  await send('A first planning question.');
  await expect(buttons()).toHaveCount(1);
  await send('Discard a later planning question.');
  await expect(buttons()).toHaveCount(2);
  await buttons().first().click();
  await actions().getByRole('button', { name: 'Rollback to here' }).click();
  await expect(confirm).toContainText('Remove 2 later messages from Brainstorm.');
  await confirm.getByRole('button', { name: 'Remove messages' }).click();
  await expect(pane.getByText('Discard a later planning question.')).toHaveCount(0);
});

test('rolled-back passages and earlier reactions disappear on reload', async ({ page }) => {
  const mock = await fakeProvider(page);
  await setup(page, 'Transient recovery');
  await addPassage(page, 'The retained beginning.');
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByRole('region', { name: 'Writing Coauthor' });
  await coauthor.getByRole('textbox').fill('Any thoughts on this passage?');
  await story.getByLabel('Story draft').fill('She set down the radio.');
  await story.locator('.submit').click();
  await expect(story.locator('.turn')).toHaveCount(2);
  await expect(coauthor.getByText('I want the radio to go quiet before she answers.')).toBeVisible();
  await story.getByLabel('Actions for turn 1').click();
  await story.getByRole('button', { name: 'Roll back here' }).click();
  await page.getByRole('dialog', { name: 'Roll back story' }).getByRole('button', { name: 'Roll back here' }).click();
  await expect(story.getByText('Recover rolled-back passages', { exact: true })).toBeVisible();
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toBeVisible();
  await story.getByText('Recover rolled-back passages', { exact: true }).click();
  await story.getByRole('button', { name: 'Restore passages' }).click();
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toHaveCount(0);
  await expect(coauthor.getByText('I want the radio to go quiet before she answers.')).toBeVisible();
  const calls = mock.calls.length;
  const rollback = story.getByRole('button', { name: 'Roll back here' });
  if (!await rollback.isVisible()) await story.getByLabel('Actions for turn 1').click();
  await rollback.click();
  await page.getByRole('dialog', { name: 'Roll back story' }).getByRole('button', { name: 'Roll back here' }).click();
  await expect(story.locator('.turn')).toHaveCount(1);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(story.getByText('The retained beginning.')).toBeVisible();
  await expect(story.getByText('Recover rolled-back passages', { exact: true })).toHaveCount(0);
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toHaveCount(0);
  await expect(coauthor.getByText('Any thoughts on this passage?')).toBeVisible();
  expect(mock.calls).toHaveLength(calls);
});

test('discussion rollback dismisses both versions of a combined reaction and recovery keeps them retired', async ({ page }) => {
  const mock = await fakeProvider(page);
  await setup(page, 'Combined reaction rollback');
  await addPassage(page, 'The retained beginning.');
  const story = page.getByTestId('story-pane');
  const coauthor = page.getByRole('region', { name: 'Writing Coauthor' });
  const author = 'Any thoughts on this passage?';
  const reaction = 'I want the radio to go quiet before she answers.';
  await coauthor.getByRole('textbox').fill('What should we keep in view?');
  await coauthor.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(coauthor.getByText('A quiet arrival would make room for her answer.')).toBeVisible();
  await coauthor.getByRole('textbox').fill(author);
  await story.getByLabel('Story draft').fill('She set down the radio.');
  await story.locator('.submit').click();
  await expect(coauthor.getByText(reaction)).toBeVisible();
  await story.getByRole('button', { name: 'Revise', exact: true }).click();
  await story.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toBeVisible();
  await expect(coauthor.getByText(reaction)).toHaveCount(2);
  await story.getByLabel('Actions for turn 1').click();
  await story.getByRole('button', { name: 'Roll back here' }).click();
  await page.getByRole('dialog', { name: 'Roll back story' }).getByRole('button', { name: 'Roll back here' }).click();
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toHaveCount(2);

  const preview = async () => {
    await coauthor.getByRole('button', { name: 'Reply actions' }).first().click();
    await coauthor.getByRole('button', { name: 'Rollback to here' }).click();
  };
  const dialog = page.getByRole('dialog', { name: 'Rollback to here' });
  await preview();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(coauthor.getByText(author)).toBeVisible();
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toHaveCount(2);
  await preview();
  await dialog.getByRole('button', { name: 'Remove message', exact: true }).click();
  await expect(coauthor.getByText(author)).toHaveCount(0);
  await expect(coauthor.getByText('Earlier reaction', { exact: true })).toHaveCount(0);
  await expect(coauthor.getByText(reaction)).toHaveCount(0);
  const posts = mock.calls.filter(call => call.task === 'post').length;
  await story.getByText('Recover rolled-back passages', { exact: true }).click();
  await story.getByRole('button', { name: 'Restore passages' }).click();
  await expect(story.getByText('Orla folded the map. The radio stayed quiet.')).toBeVisible();
  await expect(coauthor.getByText(reaction)).toHaveCount(0);
  expect(mock.calls.filter(call => call.task === 'post')).toHaveLength(posts);
});

test('Next reply receipt follows the first successful save and ignores quoted directions', async ({ page }) => {
  const fake = await fakeProvider(page);
  await setup(page, 'The shutter');
  const coauthor = page.getByLabel('Writing Coauthor draft');
  const story = page.getByTestId('story-pane');
  const direction = 'leave the shutter closed.';
  await coauthor.fill('For the next reply only, ' + direction);
  await coauthor.press('Control+Enter');
  await expect(page.getByText('Next reply', { exact: true })).toBeVisible();
  await expect.poll(() => fake.calls.filter(call => call.task === 'discuss').length).toBe(1);
  fake.failNext();
  await story.getByLabel('Story draft').fill('I looked through the gap.');
  await story.locator('.composer-actions').getByRole('button', { name: 'Write', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('503');
  await expect(page.getByText('Next reply', { exact: true })).toBeVisible();
  await story.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('Next reply · used', { exact: true })).toBeVisible();

  await coauthor.fill('“For the next reply only, open the shutter,” is a line in my notebook.');
  await coauthor.press('Control+Enter');
  await expect.poll(() => fake.calls.filter(call => call.task === 'discuss').length).toBe(2);
  await expect(page.getByText('Next reply', { exact: true })).toHaveCount(0);
  await story.getByLabel('Story draft').fill('I took my hand away.');
  await story.locator('.composer-actions').getByRole('button', { name: 'Write', exact: true }).click();
  await expect.poll(() => fake.calls.filter(call => call.task === 'narrative').map(call => call.user.nextReply))
    .toEqual([[direction], [direction], []]);
  await expect(page.getByText('I took my hand away.', { exact: true })).toBeVisible();
});

for (const route of [
  { model: 'google-gemma-4-31b-it', width: 1280, long: false },
  { model: 'kimi-k2-6', width: 1280, long: true },
  { model: 'synthetic-unlisted-model', width: 412, long: true },
]) {
  test(`Post context keeps the saved exchange on ${route.model}`, async ({ page }) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width: route.width, height: 830 });
    const mock = await fakeProvider(page, undefined, undefined, route.width < 500);
    await setup(page, 'The station bell', !route.long);
    if (route.long) {
      await page.getByLabel('App menu').click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await settings.getByLabel('Model ID', { exact: true }).fill(route.model);
      await settings.getByLabel('API key', { exact: true }).fill(syntheticKey);
      await settings.getByRole('button', { name: 'Save settings', exact: true }).click();
      for (let index = 0; index < 11; index++) {
        await addPassage(page, `Earlier crossing ${index}. ` + '“船來了。” 她望向岸邊。\n'.repeat(190));
      }
    }
    const story = page.getByTestId('story-pane');
    const input = 'Orla closed the window without speaking.';
    await story.getByLabel('Story draft').fill(input);
    await story.locator('.submit').click();
    await expect(story.getByText('The signal flickered once. Orla folded the map under her elbow.')).toBeVisible();
    await expect.poll(() => mock.calls.filter(call => call.task === 'post').length).toBe(1);
    const post = mock.calls.find(call => call.task === 'post')!;
    expect(post.model).toBe(route.model);
    expect(post.parameters.max_tokens).toBe(8192);
    expect(post.user.recent).toEqual(expect.arrayContaining([expect.objectContaining({
      input, prose: 'The signal flickered once. Orla folded the map under her elbow.', historical: false,
    })]));
    const estimate = Math.ceil(post.bytes! / 3);
    if (route.model === 'synthetic-unlisted-model') expect(estimate).toBeLessThan(24_000);
    if (route.model === 'kimi-k2-6') expect(estimate).toBeGreaterThan(24_000);
    if (route.width >= 500) await expect(page.getByTestId('coauthor-pane').getByText('I want the radio to go quiet before she answers.')).toBeVisible();
  });
}
