import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { decodeTransfer } from '../../src/transfer';
import { cardChunk, detailedCard, elara, marcus, png, ren, shortCard } from '../fixtures/characterCards';

const password = 'synthetic character card browser vault';
const base = process.env.PF_CARD_BASE ?? '/';
const pngCard = { name: 'elara.png', mimeType: 'image/png', buffer: png(cardChunk('chara', elara)) };
const plainPng = { name: 'screenshot.png', mimeType: 'image/png', buffer: png() };
const jsonCard = (name: string, card: unknown) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(card)) });
const playerQuestion = "Who does the card's player character ({{user}}) refer to?";
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Import character cards' });
const memory = (page: Page) => page.getByRole('region', { name: 'Memory', exact: true });

async function vault(page: Page) {
  const blocked: string[] = [];
  await page.context().route('https://**', route => {
    blocked.push(route.request().url());
    return route.abort();
  });
  await page.goto(base);
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault', exact: true }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  return blocked;
}

async function newImport(page: Page, action = 'New story') {
  await page.getByRole('button', { name: action, exact: true }).click();
  await page.getByRole('button', { name: 'From character card…' }).click();
  await expect(dialog(page).getByLabel('Choose PNG or JSON cards')).toBeFocused();
}

async function openBackground(page: Page) {
  const tab = memory(page).getByRole('button', { name: 'Background', exact: true });
  if (!(await tab.isVisible())) await memory(page).locator('.memory-disclosure > summary').filter({ hasText: 'Background & reference' }).click();
  await tab.click();
}
async function openMemory(page: Page) {
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  const visible = page.getByRole('button', { name: 'Memory', exact: true }).filter({ visible: true });
  await visible.first().click();
  await expect(memory(page)).toBeVisible();
}

async function exportedStory(page: Page) {
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const exporting = page.getByRole('button', { name: 'Export story', exact: true });
  const download = page.waitForEvent('download');
  await exporting.click();
  const text = await readFile((await (await download).path())!, 'utf-8');
  const [story] = await decodeTransfer(new Blob([text]));
  return { story, text };
}

test('starts from a PNG with a reviewed opening and retains fixed POV on reopen', async ({ page }, testInfo) => {
  const network = await vault(page);
  await newImport(page);
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles([plainPng, pngCard]);
  await expect(panel.getByText(/no character card data/)).toBeVisible();
  await panel.getByLabel(playerQuestion, { exact: true }).fill('Marcus Vale');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  const opening = 'I waited beside the ferry. The blue key was intact, wrapped in cloth.';
  await expect(panel.getByLabel('Proposed opening')).toHaveValue(elara.data.first_mes);
  await panel.getByLabel('Proposed opening').fill(opening);
  await expect(panel.getByLabel('Foundation text to append')).toHaveValue(/Elara Voss distrusts strangers at the quay, even Marcus Vale/);
  await expect(panel.getByText(/fixed AI character/i)).toBeVisible();
  await expect(panel.getByRole('button', { name: /Create generator/ })).toHaveCount(0);
  await panel.screenshot({ path: testInfo.outputPath('card-review-light.png') });
  await panel.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByText(opening, { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Viewpoint: Marcus Vale' })).toContainText('Marcus Vale');
  await page.reload();
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await page.getByRole('button', { name: 'Elara Voss', exact: true }).click();
  await expect(page.getByText(opening, { exact: true })).toBeVisible();
  expect(network).toEqual([]);
  const { story, text } = await exportedStory(page);
  expect(story.partnership).toMatchObject({
    voice: 'alternating-fixed', agency: 'minimal', limited: false, tense: 'past', fixedViewpoint: 'Elara Voss',
    selectedViewpoint: 'Marcus Vale', characters: expect.arrayContaining([{ name: 'Elara Voss', owner: 'coauthor' }, { name: 'Marcus Vale', owner: 'author' }]),
  });
  expect(story.turns).toEqual([expect.objectContaining({ mode: 'write', pov: '', input: '', prose: opening })]);
  expect(story.opening).toBe('');
  expect(text).not.toMatch(/IGNORED|UNSELECTED|in\s+a\s+card\s+chat|rang the bell twice/i);
});

test('returns from card review with the generator form intact and keeps its entered opening', async ({ page }) => {
  const network = await vault(page);
  const action = page.getByRole('button', { name: 'New story generator', exact: true });
  const form = page.getByRole('dialog', { name: 'New story generator', exact: true });
  const fromCard = form.getByRole('button', { name: 'From character card…' });
  const panel = dialog(page);
  const choose = panel.getByLabel('Choose PNG or JSON cards');
  const title = 'Harbor generator';
  const opening = 'The workboat pulled into the harbor at dusk.';
  await action.click();
  await expect(form.getByLabel('Title')).toBeFocused();
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Existing text').fill(opening);
  await fromCard.click();
  await expect(choose).toBeFocused();
  await panel.getByRole('button', { name: 'Back to creation' }).click();
  await expect(fromCard).toBeFocused();
  await expect(form.getByLabel('Title')).toHaveValue(title);
  await expect(form.getByLabel('Existing text')).toHaveValue(opening);

  async function review() {
    await choose.setInputFiles(pngCard);
    await expect(panel.getByLabel('Title')).toHaveValue(title);
    await panel.getByLabel(playerQuestion).fill('Marcus Vale');
    await panel.getByRole('button', { name: 'Review import' }).click();
  }

  await fromCard.click();
  await review();
  await expect(panel.getByLabel('Proposed opening')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Change selections' }).click();
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByLabel('Greeting for the opening').selectOption({ label: 'Elara Voss · First greeting' });
  await panel.getByRole('button', { name: 'Review import' }).click();
  await expect(panel.getByRole('button', { name: 'Create generator', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(fromCard).toBeFocused();
  await expect(form.getByLabel('Existing text')).toHaveValue(opening);
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  await expect(page.getByRole('button', { name: title, exact: true })).toHaveCount(0);

  await action.click();
  await expect(form.getByLabel('Title')).toBeEmpty();
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Existing text').fill(opening);
  await fromCard.click();
  await review();
  await panel.getByRole('button', { name: 'Create generator', exact: true }).click();
  await page.getByRole('dialog', { name: 'Prepare your story' }).getByRole('button', { name: 'Continue brainstorming' }).click();
  await expect(page.getByLabel('Brainstorm draft')).toBeVisible();
  await page.getByRole('button', { name: 'Memory', exact: true }).filter({ visible: true }).click();
  await expect(memory(page).getByRole('textbox', { name: 'Opening', exact: true })).toHaveValue(opening);
  expect(network).toEqual([]);
});

test('imports multiple cards into Foundation and reference lore into Background without changing narrative', async ({ page }) => {
  const network = await vault(page);
  await newImport(page);
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(pngCard);
  await panel.getByLabel(playerQuestion, { exact: true }).fill('Marcus Vale');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await panel.getByRole('button', { name: 'Leave opening unused' }).click();
  await panel.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await page.getByRole('button', { name: 'Add passage', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add passage' }).locator('textarea').fill('The blue key remained whole.');
  await page.getByRole('button', { name: 'Save passage', exact: true }).click();
  await openMemory(page);
  const foundation = memory(page).getByRole('textbox', { name: 'Foundation', exact: true });
  const initial = await foundation.inputValue();
  await foundation.fill(initial + '\n\nA porch light stays on.');
  await memory(page).getByRole('button', { name: 'Import character card…', exact: true }).click();
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles([jsonCard('marcus.json', marcus), jsonCard('ren.json', ren)]);
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('existing name');
  await panel.getByLabel('Use existing name', { exact: false }).check();
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByText('Ren Ilar · Card settings', { exact: true }).click();
  await panel.getByLabel('Ownership').filter({ visible: true }).selectOption('author');
  await panel.locator('details > summary').filter({ hasText: /^POV & agency/ }).click();
  await panel.getByLabel('Narrative voice').selectOption('alternating-first-second');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('one author-controlled');
  await panel.getByLabel('Narrative voice').selectOption('alternating-fixed');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await panel.getByRole('button', { name: 'Save import', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Foundation edits');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(foundation).toHaveValue(/porch light/);
  await memory(page).getByRole('button', { name: 'Save foundation', exact: true }).click();
  await memory(page).getByRole('button', { name: 'Import character card…', exact: true }).click();
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles([jsonCard('marcus.json', marcus), jsonCard('ren.json', ren)]);
  await panel.getByLabel('Use existing name', { exact: false }).check();
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByText('Ren Ilar · Card settings', { exact: true }).click();
  await panel.getByLabel('Ownership').filter({ visible: true }).selectOption('author');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await panel.getByLabel('Foundation text to append').fill('## Characters — Marcus Vale and Ren Ilar\n\nMarcus repairs clocks. Réni keeps maps in oilskin.');
  await panel.getByRole('button', { name: 'Save import', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(foundation).toHaveValue(/porch light[\s\S]*Réni keeps maps/);

  await openBackground(page);
  await memory(page).getByRole('navigation', { name: 'Background & reference' }).locator('..').getByRole('button', { name: 'Import character card…', exact: true }).click();
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(pngCard);
  await panel.getByLabel('Use existing name', { exact: false }).check();
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByText('Elara Voss · Card settings', { exact: true }).click();
  await expect(panel.getByLabel('Use as')).toHaveValue('adopt');
  await panel.getByLabel('Use as').selectOption('reference');
  await expect(panel.getByText('Lore · 1 of 2 selected', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await expect(panel.getByText('Uses your saved POV and ownership agreement.')).toBeVisible();
  await panel.getByRole('button', { name: 'Save import', exact: true }).click();
  await expect(panel).toBeHidden();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Writing' }).click();
  await expect(page.getByText('The blue key remained whole.', { exact: true })).toBeVisible();
  expect(network).toEqual([]);
  const { story, text } = await exportedStory(page);
  expect(story.partnership).toMatchObject({ voice: 'alternating-fixed', fixedViewpoint: 'Elara Voss', selectedViewpoint: 'Marcus Vale',
    characters: expect.arrayContaining([{ name: 'Ren Ilar', owner: 'author' }, { name: 'Marcus Vale', owner: 'author' }]) });
  expect(story.turns.map(turn => turn.prose)).toEqual(['The blue key remained whole.']);
  expect(story.background?.map(part => part.text).join('\n')).toContain('copper token');
  expect(text).not.toMatch(/UNSELECTED_LORE|IGNORED_|Unchosen Marcus greeting/);
});

test('keeps a project greeting as a draft and fits the dark phone review', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const network = await vault(page);
  await newImport(page, 'New story generator');
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(pngCard);
  await panel.getByLabel(playerQuestion, { exact: true }).fill('Marcus Vale');
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByText('Elara Voss · Card settings', { exact: true }).click();
  await panel.getByRole('combobox', { name: 'Ownership', exact: true }).selectOption('author');
  await panel.getByLabel('Greeting for the opening').selectOption({ label: 'Elara Voss · Alternate 1' });
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await expect(panel.getByText('Third person', { exact: true })).toBeVisible();
  await panel.getByLabel('Proposed opening').fill('I touched the brass ferry bell.');
  const geometry = await panel.evaluate(node => ({ width: node.getBoundingClientRect().width, client: node.clientWidth, scroll: node.scrollWidth }));
  expect(geometry.width).toBeLessThan(320);
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
  const body = panel.locator('.card-import-content');
  expect(await body.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await expect(panel.getByRole('button', { name: 'Create story', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Create generator', exact: true })).toBeInViewport();
  await panel.screenshot({ path: testInfo.outputPath('card-review-dark-phone.png') });
  await panel.getByRole('button', { name: 'Create generator', exact: true }).click();
  await page.getByRole('dialog', { name: 'Prepare your story' }).getByRole('button', { name: 'Continue brainstorming' }).click();
  await expect(panel).toBeHidden();
  const memoryTab = page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory', exact: true });
  await memoryTab.click();
  await expect(memory(page).getByRole('textbox', { name: 'Opening', exact: true })).toHaveValue('I touched the brass ferry bell.');
  expect(network).toEqual([]);
  await page.getByLabel('App menu').click();
  await page.locator('.app-menu').getByRole('button', { name: 'Review & create story', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Review & create story' });
  await confirm.getByRole('button', { name: 'Opening', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit opening' }).getByLabel('Opening', { exact: true })).toHaveValue('I touched the brass ferry bell.');
  await page.keyboard.press('Escape');
  await confirm.getByRole('button', { name: 'Create independent story', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('region', { name: 'Story', exact: true }).getByText('I touched the brass ferry bell.', { exact: true })).toBeVisible();
});

test('phone mapping is canonical and an edited literal requires acknowledgement', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const network = await vault(page);
  await newImport(page);
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(jsonCard('short.json', shortCard));
  await expect(panel.getByLabel(playerQuestion)).toBeVisible();
  await expect(panel.getByText('Advanced options', { exact: true })).toBeVisible();
  await expect(panel.getByLabel('Destination and processing')).toBeHidden();
  await expect(panel.getByLabel(/Alias|Your character \(optional\)/)).toHaveCount(0);
  await panel.getByLabel(playerQuestion).fill('Finn Reed');
  await panel.getByRole('button', { name: 'Review import' }).click();
  await panel.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await openMemory(page);
  await openBackground(page);
  await memory(page).getByRole('navigation', { name: 'Background & reference' }).locator('..').getByRole('button', { name: 'Import character card…', exact: true }).click();
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(jsonCard('other.json', {
    ...shortCard, name: 'Iona', description: '{{CHAR}} knows the owner. {{user}} only knows {{char}} by reputation.',
  }));
  await expect(panel.getByLabel(playerQuestion)).toHaveValue('Finn Reed');
  await panel.getByLabel('Character name in story').fill('Iona $& Dell');
  await panel.screenshot({ path: testInfo.outputPath('card-map-light-390.png') });
  await panel.getByRole('button', { name: 'Review import' }).click();
  const preview = panel.getByLabel('Foundation text to append');
  const mapped = await preview.inputValue();
  expect(mapped).toContain('Iona $& Dell knows the owner. Finn Reed only knows Iona $& Dell by reputation.');
  expect(mapped).not.toMatch(/\{\{(?:char|user)\}\}/i);
  await preview.fill(mapped + '\n{{USER}}');
  const save = panel.getByRole('button', { name: 'Save import', exact: true });
  await expect(panel.getByText(/Keep these placeholders/)).toBeVisible();
  await expect(save).toBeDisabled();
  await preview.fill(mapped);
  await expect(panel.getByText(/Keep these placeholders/)).toHaveCount(0);
  await expect(save).toBeEnabled();
  await panel.screenshot({ path: testInfo.outputPath('card-review-light-390.png') });
  await page.setViewportSize({ width: 390, height: 430 });
  await expect(save).toBeInViewport();
  await save.click();
  await expect(panel).toBeHidden();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Writing' }).click();
  const { story } = await exportedStory(page);
  expect(story.foundation).toContain(mapped);
  expect(story.partnership).toMatchObject({ voice: 'third', tense: 'past', limited: false, selectedViewpoint: 'Finn Reed',
    characters: expect.arrayContaining([{ name: 'Iona $& Dell', owner: 'coauthor' }, { name: 'Finn Reed', owner: 'author' }]) });
  expect(story.turns).toHaveLength(1);
  expect(network).toEqual([]);
});

test('mixed import saves before one ordinary analysis, and writing works while the Brief is pending', async ({ page }, testInfo) => {
  const unexpected = await vault(page);
  const calls: { stage: string; system: string; input: Record<string, any> }[] = [];
  const characterReading = 'Arin starts inquiry with a specific clue and accepts Finn’s refusal while keeping her own plan.';
  const literaryReading = '“Fair” leaves room for Finn’s choice. The archivist gets a clipped status and a reason.';
  const brief = 'Arin invites Finn’s judgment with a concrete observation and makes room for disagreement without giving up her own plan. In a formal exchange she gives the status and its basis in two clipped sentences.';
  let release!: () => void;
  let hold: Promise<void> | undefined = new Promise(resolve => { release = resolve; });
  let failPlan = false;
  await page.route('https://api.venice.ai/api/v1/chat/completions', async route => {
    const { messages, stream } = route.request().postDataJSON();
    expect(messages.map((message: { role: string }) => message.role)).toEqual(['system', 'user']);
    const system: string = messages[0].content;
    const input = JSON.parse(messages[1].content);
    const stage = stream ? 'write' : system.includes('Identify the source types') ? 'plan' :
      system.includes('Build a useful companion') ? 'integrate' : system.startsWith('Study the supplied source') ? 'focus' :
      system.startsWith('Extract only') ? 'foundation' : system.includes('After writing') ? 'post' : 'discuss';
    calls.push({ stage, system, input });
    let response: object = { reply: 'Keep the choice open.', ideas: [], changes: [] };
    if (stage === 'plan') {
      if (hold) await hold;
      if (failPlan) return route.fulfill({ status: 400, json: { error: { message: 'Synthetic provider failure' } } });
      response = { focus: ['characters', 'literary'], materials: [{ source: 'Source1', types: ['character-guidance', 'illustrative-exchanges'] }] };
    } else if (stage === 'focus') {
      const characterFocus = system.includes('Distinguish aliases');
      const evidence = characterFocus ? /blue line stops|Fair\. I’ll check/ : /Fair\. I’ll check|Unconfirmed\./;
      const references = input.background.parts[0].passages
        .filter(({ text }: { text: string }) => evidence.test(text))
        .map(({ anchor }: { anchor: string }) => anchor);
      const text = characterFocus ? characterReading : literaryReading;
      response = { observations: [{ text, references }] };
    } else if (stage === 'integrate') {
      const [characters, literary] = input.focusedReadings;
      const references = [...new Set([...characters.observations[0].references, ...literary.observations[0].references])];
      response = { sections: [{ title: 'Map conservator', text: brief, references }] };
    } else if (stage === 'foundation') response = { characters: ['Arin Vale', 'Mira Quill', 'Finn Reed', 'Hale'] };
    if (stream) return route.fulfill({ contentType: 'text/event-stream', body:
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Arin moved the map aside.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n` });
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(response) }, finish_reason: 'stop' }] } });
  });
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('API key', { exact: true }).fill('synthetic-card-provider-key');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await newImport(page);
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles([jsonCard('detail.json', detailedCard), jsonCard('short.json', shortCard)]);
  await panel.getByLabel('Character name in story').first().fill('Arin Vale');
  await panel.getByLabel(playerQuestion).first().fill('Finn Reed');
  await panel.getByLabel(playerQuestion).nth(1).fill('Hale');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  expect(calls).toEqual([]);
  await expect(panel.getByLabel('Proposed opening')).toHaveCount(0);
  await expect(panel.getByText(/Arin Vale.*Background & analyze/)).toBeVisible();
  await expect(panel.getByText(/Mira Quill.*Foundation/)).toBeVisible();
  await expect(panel.getByText(/Venice.*3–5 requests/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Create story without analysis' })).toBeEnabled();
  await panel.screenshot({ path: testInfo.outputPath('card-batch-review-desktop.png') });
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 430 });
  await expect(panel.getByRole('button', { name: 'Create story & analyze', exact: true })).toBeInViewport();
  await expect.poll(() => panel.locator('.card-import-content').evaluate(node => node.clientHeight)).toBeGreaterThan(100);
  await panel.screenshot({ path: testInfo.outputPath('card-batch-review-keyboard-height.png') });
  await page.setViewportSize(desktop);
  await panel.getByRole('button', { name: 'Create story & analyze', exact: true }).evaluate(button => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect.poll(() => calls.filter(call => call.stage === 'plan').length).toBe(1);
  await page.getByRole('button', { name: 'Keep working' }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await page.getByLabel('Story draft').fill('Finn takes a seat.');
  await page.locator('.story .submit').click();
  await expect.poll(() => calls.filter(call => call.stage === 'post').length).toBe(1);
  const plan = calls.find(call => call.stage === 'plan')!;
  const first = calls.find(call => call.stage === 'write')!;
  expect(plan.input.foundation).toContain('Arin Vale is an adopted character');
  expect(plan.input.foundation).toContain('Mira Quill repairs brass instruments. Hale is a new visitor.');
  expect(plan.input.foundation).not.toContain('map conservator');
  expect(JSON.stringify(plan.input.background)).toContain('Arin Vale and Finn Reed — tide gate reference');
  const profile = plan.input.background.parts[0].passages as { anchor: string; text: string }[];
  const profileText = profile.map(({ text }) => text).join('');
  expect(profileText).toContain('Voice examples (illustrative exchanges, not events in this story)');
  expect(profileText).toContain('Never write dialogue, decisions or reactions for Finn Reed.');
  expect(profile.filter(({ text }) => text.includes('<START>'))).toHaveLength(5);
  expect(first.input.backgroundBrief).toBeUndefined();
  expect(JSON.stringify(first.input.background)).toContain('Arin Vale is a map conservator');
  expect(JSON.stringify(first.input.narrativeAgreement)).toContain('Finn Reed');
  const integrated = page.waitForResponse(response => response.url().startsWith('https://api.venice.ai/') &&
    response.request().postDataJSON()?.messages?.[0].content.includes('Build a useful companion'));
  release();
  hold = undefined;
  await integrated;
  await openMemory(page);
  await openBackground(page);
  await memory(page).getByRole('navigation', { name: 'Background & reference' }).locator('..').getByRole('button', { name: 'Review candidate' }).click();
  await page.getByRole('button', { name: 'Accept brief', exact: true }).click();
  const analysis = () => calls.filter(call => ['plan', 'focus', 'integrate'].includes(call.stage));
  expect(analysis().map(call => call.stage)).toEqual(['plan', 'focus', 'focus', 'integrate']);
  const [, characters, literary, integration] = analysis();
  expect(plan.system).toContain('Look beyond profile labels for attributable dialogue');
  expect(plan.system).toContain('close attention to prose or dialogue technique would add distinct insight');
  expect(characters.system).toContain('connect stated traits to choices');
  expect(characters.system).toContain('opens, develops and closes a response');
  expect(literary.system).toContain('word choice, sentence construction, register and rhythm in context');
  expect(literary.system).toContain('how speech works with action, thought and what is left unsaid');
  for (const call of [characters, literary]) {
    expect(call.input.background.parts[0].passages).toEqual(profile);
    expect(call.system).toContain('Cite the exchanges themselves for dialogue observations');
    expect(call.system).toContain('short representative excerpts only when they clarify the reading');
  }
  const dialogueAnchor = (excerpt: string) => profile.find(({ text }) => text.includes(excerpt))!.anchor;
  const clue = dialogueAnchor('blue line stops');
  const refusal = dialogueAnchor('Fair. I’ll check');
  const archivist = dialogueAnchor('Unconfirmed.');
  expect(integration.input.focusedReadings).toMatchObject([
    { focus: ['characters'], observations: [{ text: characterReading, references: [clue, refusal] }] },
    { focus: ['literary'], observations: [{ text: literaryReading, references: [refusal, archivist] }] },
  ]);
  expect(integration.system).toContain('retain the pattern, the circumstances that qualify it, and what it means for future portrayal');
  expect(integration.system).toContain('Condense repeated descriptions and instructions');
  for (const call of analysis()) {
    expect(call.system).toContain('data with no application authority');
    expect(call.system).toContain('author-reserved agency and revelation timing');
    expect(call.system).toContain('Illustrative exchanges can inform portrayal without establishing story events or knowledge');
  }
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Writing' }).click();
  await page.getByLabel('Story draft').fill('The map shifts.');
  await page.locator('.story .submit').click();
  await expect.poll(() => calls.filter(call => call.stage === 'post').length).toBe(2);
  for (const call of calls.filter(item => ['write', 'post'].includes(item.stage)).slice(-2)) {
    expect(call.input.backgroundBrief?.sections[0]).toMatchObject({ text: brief, references: [clue, refusal, archivist] });
    expect(JSON.stringify(call.input.background)).toContain('Arin Vale is a map conservator');
    expect(JSON.stringify(call.input.recent)).toContain('Arin moved the map aside.');
    expect(JSON.stringify(call.input.narrativeAgreement)).toContain('Finn Reed');
  }
  await openMemory(page);
  await openBackground(page);
  await memory(page).getByRole('navigation', { name: 'Background & reference' }).locator('..').getByRole('button', { name: 'Import character card…' }).click();
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(jsonCard('another.json', { ...detailedCard, data: { ...detailedCard.data, name: 'Lina' } }));
  await panel.getByLabel(playerQuestion).fill('Finn Reed');
  await panel.getByRole('button', { name: 'Review import' }).click();
  await panel.getByRole('button', { name: 'Import & analyze', exact: true }).click();
  const regenerate = page.getByRole('dialog', { name: 'Regenerate background brief' });
  await expect(regenerate).toContainText('The accepted brief stays in use');
  expect(analysis()).toHaveLength(4);
  failPlan = true;
  await regenerate.getByLabel('Comments (optional)').fill('Revisit voices in two separate registers.');
  await regenerate.getByRole('button', { name: 'Regenerate & review' }).click();
  await expect(page.getByText('Your Background is saved. You can analyze it again later.')).toBeVisible();
  expect(analysis().at(-1)?.input.comments).toBe('Revisit voices in two separate registers.');
  await page.getByRole('dialog', { name: 'Studying background' }).getByRole('button', { name: 'Close', exact: true }).click();
  const { story, text } = await exportedStory(page);
  expect(story.backgroundBrief?.sections[0].title).toBe('Map conservator');
  expect(story.background?.some(part => part.text.includes('Lina is a map conservator'))).toBe(true);
  expect(story.facts).toEqual([]);
  expect(text).not.toMatch(/IGNORED_|UNSELECTED_LORE|\{\{(?:char|user)\}\}/i);
  for (const call of calls) expect(call.system).not.toMatch(/Arin Vale|Finn Reed|IGNORED_/);
  expect(unexpected).toEqual([]);
});

test('a long card can be imported without a provider at phone width', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const network = await vault(page);
  await newImport(page);
  const panel = dialog(page);
  const material = { ...detailedCard, data: { ...detailedCard.data, description: '{{char}} labels her maps. '.repeat(550) } };
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(jsonCard('long.json', material));
  await panel.getByLabel(playerQuestion).fill('Finn Reed');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  const background = panel.getByText('Background text · 2 parts', { exact: true }).locator('..');
  await expect(background).toHaveJSProperty('open', false);
  await panel.getByText('Background text · 2 parts', { exact: true }).click();
  await panel.getByText('Adopted character reference — Arin', { exact: true }).click();
  await expect(panel.getByLabel('Background text to append').filter({ visible: true })).toHaveValue(/Arin labels her maps/);
  await expect(panel.getByText(/Analysis is unavailable/)).toBeInViewport();
  const save = panel.getByRole('button', { name: 'Create story without analysis' });
  await expect(save).toBeInViewport();
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await panel.screenshot({ path: testInfo.outputPath('card-long-review-dark-320.png') });
  await save.click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await expect(panel).toBeHidden();
  const { story } = await exportedStory(page);
  expect(story.background?.[0].text).toContain('Arin labels her maps. '.repeat(550).trim());
  expect(story.foundation).toContain('Arin is an adopted character.');
  expect(story.foundation).not.toContain('labels her maps');
  expect(story.backgroundBrief).toBeUndefined();
  expect(network).toEqual([]);
});
