import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { decodeTransfer } from '../../src/transfer';
import { cardChunk, elara, marcus, png, ren } from '../fixtures/characterCards';

const password = 'synthetic character card browser vault';
const base = process.env.PF_CARD_BASE ?? '/';
const pngCard = { name: 'elara.png', mimeType: 'image/png', buffer: png(cardChunk('chara', elara)) };
const plainPng = { name: 'screenshot.png', mimeType: 'image/png', buffer: png() };
const jsonCard = (name: string, card: unknown) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(card)) });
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

async function newImport(page: Page) {
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByRole('button', { name: 'From character card…' }).click();
  await expect(dialog(page).getByLabel('Choose PNG or JSON cards')).toBeFocused();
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
  await panel.getByLabel('Your character (optional)', { exact: true }).fill('Marcus Vale');
  await panel.getByText('Opening · None', { exact: true }).click();
  await panel.getByLabel('Greeting for the opening').selectOption({ label: 'Elara Voss · First greeting' });
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  const opening = 'I waited beside the ferry. The blue key was intact, wrapped in cloth.';
  await panel.getByLabel('Proposed opening').fill(opening);
  await expect(panel.getByLabel('Foundation text to append')).toHaveValue(/Elara Voss distrusts strangers at the quay, even Marcus Vale/);
  await expect(panel.getByText(/fixed AI character/i)).toBeVisible();
  await panel.screenshot({ path: testInfo.outputPath('card-review-light.png') });
  await panel.getByRole('button', { name: 'Create story', exact: true }).click();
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
    voice: 'alternating-fixed', agency: 'minimal', limited: true, tense: 'text', fixedViewpoint: 'Elara Voss',
    selectedViewpoint: 'Marcus Vale', characters: expect.arrayContaining([{ name: 'Elara Voss', owner: 'coauthor' }, { name: 'Marcus Vale', owner: 'author' }]),
  });
  expect(story.turns).toEqual([expect.objectContaining({ mode: 'write', pov: '', input: '', prose: opening })]);
  expect(story.opening).toBe('');
  expect(text).not.toMatch(/IGNORED|UNSELECTED|in\s+a\s+card\s+chat|rang the bell twice/i);
});

test('imports multiple cards into Foundation and reference lore into Background without changing narrative', async ({ page }) => {
  const network = await vault(page);
  await newImport(page);
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(pngCard);
  await panel.getByLabel('Your character (optional)', { exact: true }).fill('Marcus Vale');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await panel.getByRole('button', { name: 'Create story', exact: true }).click();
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
  await panel.getByText('Ren Ilar · V3', { exact: true }).click();
  await panel.locator('details.card-import-item').filter({ hasText: 'Ren Ilar · V3' }).getByLabel('Ownership').selectOption('author');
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
  await panel.getByText('Ren Ilar · V3', { exact: true }).click();
  await panel.locator('details.card-import-item').filter({ hasText: 'Ren Ilar · V3' }).getByLabel('Ownership').selectOption('author');
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await panel.getByLabel('Foundation text to append').fill('## Characters — Marcus Vale and Ren Ilar\n\nMarcus repairs clocks. Réni keeps maps in oilskin.');
  await panel.getByRole('button', { name: 'Save import', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(foundation).toHaveValue(/porch light[\s\S]*Réni keeps maps/);

  await memory(page).getByRole('button', { name: 'Background', exact: true }).click();
  await memory(page).getByRole('button', { name: 'Import character card…', exact: true }).click();
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(pngCard);
  await panel.getByLabel('Use existing name', { exact: false }).check();
  await expect(panel.getByLabel('Use as')).toHaveValue('reference');
  await panel.getByText('Lore · 0 of 2 selected', { exact: true }).click();
  await panel.getByText(/Night ferry · Enabled/).click();
  await panel.getByRole('checkbox', { name: 'Include as Background', exact: true }).check();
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
  await newImport(page);
  const panel = dialog(page);
  await panel.getByLabel('Choose PNG or JSON cards').setInputFiles(pngCard);
  await panel.getByRole('combobox', { name: 'Ownership', exact: true }).selectOption('author');
  await panel.getByText('Opening · None', { exact: true }).click();
  await panel.getByLabel('Greeting for the opening').selectOption({ label: 'Elara Voss · Alternate 1' });
  await panel.getByRole('button', { name: 'Review import', exact: true }).click();
  await expect(panel.getByText('Shared first person', { exact: false }).first()).toBeVisible();
  await panel.getByLabel('Proposed opening').fill('I touched the brass ferry bell.');
  const geometry = await panel.evaluate(node => ({ width: node.getBoundingClientRect().width, client: node.clientWidth, scroll: node.scrollWidth }));
  expect(geometry.width).toBeLessThan(320);
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
  const body = panel.locator('.card-import-content');
  expect(await body.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await expect(panel.getByRole('button', { name: 'Use in Story Builder', exact: true })).toBeInViewport();
  await panel.screenshot({ path: testInfo.outputPath('card-review-dark-phone.png') });
  await panel.getByRole('button', { name: 'Use in Story Builder', exact: true }).click();
  await expect(panel).toBeHidden();
  const memoryTab = page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory', exact: true });
  await memoryTab.click();
  await expect(memory(page).getByRole('textbox', { name: 'Opening', exact: true })).toHaveValue('I touched the brass ferry bell.');
  expect(network).toEqual([]);
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Review & create story', exact: false }).click();
  const confirm = page.getByRole('dialog', { name: 'Review & create story' });
  await expect(confirm.getByText(/I touched the brass ferry bell/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Create independent story', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('region', { name: 'Story', exact: true }).getByText('I touched the brass ferry bell.', { exact: true })).toBeVisible();
});
