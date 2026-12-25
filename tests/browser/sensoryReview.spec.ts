import { expect, test, type Page } from '@playwright/test';
import { storyTools } from './storyTools';

const password = 'synthetic sensory review vault';
const appearance = 'Mara pins her silver hair up with a black binder clip.';
const voice = 'Mara loses the sound halfway through a laugh.';
const replacement = 'Mara gives a single quiet whistle.';
const otis = '1. Otis (animal)\nTwo clicks and a scrape announce Otis on tile.\n\n2. Otis (animal)\nThe curls on his neck smell like damp wool.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const message = (page: Page, text: string) => page.locator('.message').filter({ hasText: text });

async function reviewBatch(page: Page, url: string, kind: 'story' | 'generator') {
  let requests = 0;
  const replies = [appearance, voice, otis, replacement];
  await page.route('**/*', route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === new URL(url).origin) return route.continue();
    if (requestUrl.href !== 'https://api.venice.ai/api/v1/chat/completions') return route.abort();
    const reply = replies[requests++];
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ reply }) }, finish_reason: 'stop' }] } });
  });
  await page.goto(url);
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await button(page, 'Create vault').click();
  await button(page, 'Skip for now').click();
  await page.getByLabel('App menu').click();
  await button(page, 'Settings').click();
  await page.getByLabel('API key', { exact: true }).fill('synthetic-sensory-review');
  await button(page, 'Save settings').click();

  const creation = kind === 'story' ? 'New story' : 'New story generator';
  await button(page, creation).click();
  await dialog(page, creation).getByLabel('Title', { exact: true }).fill('The night ferry');
  await button(page, `Create ${kind}`).click();
  if (kind === 'story') {
    await dialog(page, 'Make it your story').getByRole('button', { name: 'Start writing', exact: true }).click();
    await button(page, 'Brainstorm').click();
  }
  const open = async () => {
    if (kind === 'story') await button(page, 'Sketch…').click();
    const tools = kind === 'story' ? dialog(page, 'Sketch…') : await storyTools(page);
    await tools.getByRole('button', { name: 'Sketch several…', exact: true }).click();
  };
  const draft = page.getByLabel('Brainstorm draft');
  await draft.fill('Ask about the ferry lights later.');
  await open();
  const list = dialog(page, 'Sketch several');
  const add = list.getByRole('group', { name: 'Add subjects' });
  for (const [category, level, names] of [['person', 'detailed', 'Mara\nMara'], ['animal', 'brief', 'Otis\nOtis']]) {
    await add.getByLabel('Category').selectOption(category);
    await add.getByLabel('Level').selectOption(level);
    await add.getByLabel('Names (one per line)').fill(names);
    await add.getByRole('button', { name: 'Add to list' }).click();
  }
  await list.getByRole('group', { name: 'Mara', exact: true }).nth(0).getByLabel('Focus (optional)').fill('Appearance');
  await list.getByRole('group', { name: 'Mara', exact: true }).nth(1).getByLabel('Focus (optional)').fill('Voice');
  await list.getByRole('group', { name: 'Otis', exact: true }).nth(0).getByLabel('Focus (optional)').fill('Gait');
  await list.getByRole('group', { name: 'Otis', exact: true }).nth(1).getByLabel('Focus (optional)').fill('After rain');
  await button(page, 'Review requests').click();
  expect(requests).toBe(0);
  await button(page, 'Run 3 requests').click();
  const review = dialog(page, 'Review sketches');
  await expect(review.getByText(/4 received · 0 saved/)).toBeVisible();
  expect(requests).toBe(3);
  const row = (name: string) => review.getByRole('group', { name, exact: true });
  return { open, review, draft, requests: () => requests, appearance: row('Mara · Appearance · Detailed'), voice: row('Mara · Voice · Detailed'),
    gait: row('Otis · Gait · Brief'), rain: row('Otis · After rain · Brief') };
}

for (const kind of ['story', 'generator'] as const) {
  test(`${kind} sketch review keeps current selections after Retry`, async ({ page, baseURL }) => {
    const batch = await reviewBatch(page, baseURL!, kind);
    const text = batch.voice.getByRole('textbox', { name: 'Passage', exact: true });
    const edit = 'The laugh ends in a small breath, just short of a cough.';
    await batch.voice.getByLabel('Passage title').fill('Voice at closing');
    await text.fill(edit);
    for (const row of [batch.appearance, batch.voice, batch.gait]) await row.getByRole('checkbox').check();
    await button(page, 'Done').click();
    await message(page, voice).getByRole('button', { name: 'Reply actions' }).click();
    await button(page, 'Retry').click();
    await expect(message(page, replacement)).toBeVisible();
    await expect(message(page, voice)).toHaveCount(0);

    await batch.open();
    await expect(batch.review.getByText(/3 available · 1 out of date · 0 saved/)).toBeVisible();
    await expect(batch.voice.getByRole('status')).toContainText('Review any replacement in the discussion');
    await expect(batch.voice.getByRole('checkbox')).toHaveCount(0);
    await expect(batch.voice.getByLabel('Passage title')).toHaveValue('Voice at closing');
    await expect(text).toHaveValue(edit);
    await expect(text).toHaveAttribute('readonly', '');
    await expect(batch.appearance.getByRole('checkbox')).toBeChecked();
    await expect(batch.gait.getByRole('checkbox')).toBeChecked();
    await button(page, 'Save selected (2)').click();
    await expect(batch.review.getByText(/3 available · 1 out of date · 2 saved/)).toBeVisible();
    await button(page, 'Done').click();
    await expect(message(page, replacement).getByText('Saved to Background', { exact: false })).toHaveCount(0);
    await message(page, replacement).getByRole('button', { name: 'Save to Background', exact: true }).click();
    const editor = dialog(page, 'Save to Background');
    await expect(editor.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(replacement);
    await editor.getByRole('button', { name: 'Close dialog' }).click();
    await expect(batch.draft).toHaveValue('Ask about the ferry lights later.');
    expect(batch.requests()).toBe(4);
  });

  test(`${kind} sketch review excludes both results from a rolled-back reply`, async ({ page, baseURL }) => {
    const batch = await reviewBatch(page, baseURL!, kind);
    const edit = 'Otis clicks twice, but only on the way into the galley.';
    const text = batch.gait.getByRole('textbox', { name: 'Passage', exact: true });
    await text.fill(edit);
    await batch.gait.getByRole('checkbox').check();
    await batch.voice.getByRole('checkbox').check();
    await button(page, 'Done').click();
    await message(page, voice).getByRole('button', { name: 'Reply actions' }).click();
    await button(page, 'Rollback to here').click();
    const rollback = dialog(page, 'Rollback to here');
    await expect(rollback.getByText(/Remove 2 later messages/)).toBeVisible();
    await rollback.getByRole('button', { name: 'Remove messages', exact: true }).click();
    await expect(message(page, 'Two clicks and a scrape')).toHaveCount(0);

    await batch.open();
    await expect(batch.review.getByText(/2 available · 2 out of date · 0 saved/)).toBeVisible();
    for (const row of [batch.gait, batch.rain]) {
      await expect(row.getByRole('status')).toContainText('changed or was removed');
      await expect(row.getByRole('checkbox')).toHaveCount(0);
    }
    await expect(text).toHaveValue(edit);
    await expect(text).toHaveAttribute('readonly', '');
    await expect(batch.voice.getByRole('checkbox')).toBeChecked();
    await button(page, 'Save selected (1)').click();
    await expect(batch.review.getByText(/2 available · 2 out of date · 1 saved/)).toBeVisible();
    await button(page, 'Done').click();
    await expect(message(page, voice).getByText('Saved to Background · Mara · Voice', { exact: true })).toBeVisible();
    await expect(message(page, 'Two clicks and a scrape')).toHaveCount(0);
    expect(batch.requests()).toBe(3);
  });
}

test('Undo from discussion reopens only its own sketch and respects Background edits and removal', async ({ page, baseURL }) => {
  const batch = await reviewBatch(page, baseURL!, 'generator');
  const wording = 'Mara stops mid-laugh, as if she has heard the crossing bell.';
  const passage = batch.voice.getByRole('textbox', { name: 'Passage', exact: true });
  const receipt = (text: string) => message(page, text).getByRole('button', { name: 'Undo Background save · Mara', exact: true });
  await passage.fill(wording);
  for (const row of [batch.appearance, batch.voice]) {
    await row.getByLabel('Passage title').fill('Mara');
    await row.getByRole('checkbox').check();
  }
  await button(page, 'Save selected (2)').dblclick();
  await expect(batch.review.getByText(/4 received · 2 saved/)).toBeVisible();
  await button(page, 'Done').click();
  await receipt(voice).click();
  await expect(receipt(voice)).toHaveCount(0);
  await expect(receipt(appearance)).toBeEnabled();

  await batch.open();
  await expect(batch.review.getByText(/4 received · 1 saved/)).toBeVisible();
  await expect(batch.appearance.getByText('Saved to Background', { exact: true })).toBeVisible();
  await expect(batch.appearance.getByRole('checkbox')).toHaveCount(0);
  await expect(batch.voice.getByRole('checkbox')).not.toBeChecked();
  await expect(batch.voice.getByLabel('Passage title')).toHaveValue('Mara');
  await expect(passage).toHaveValue(wording);
  await expect(passage).toBeEditable();
  await batch.voice.getByRole('checkbox').check();
  await button(page, 'Save selected (1)').dblclick();
  await expect(batch.review.getByText(/4 received · 2 saved/)).toBeVisible();
  await button(page, 'Done').click();
  await expect(receipt(appearance)).toHaveCount(1);
  await expect(receipt(voice)).toHaveCount(1);

  const tools = await storyTools(page);
  await tools.getByRole('button', { name: 'Background & reference', exact: true }).click();
  const background = dialog(page, 'Background & reference');
  const maraParts = background.getByRole('button', { name: /^Mara Author supplement/ });
  const part = dialog(page, 'Background part');
  await expect(maraParts).toHaveCount(2);
  await maraParts.nth(1).click();
  const edited = 'The crossing bell always interrupts Mara’s laugh.';
  await expect(part.getByLabel('Original text')).toHaveValue(wording);
  await part.getByLabel('Original text').fill(edited);
  await part.getByRole('button', { name: 'Save part' }).click();
  await background.getByRole('button', { name: 'Back', exact: true }).click();
  await batch.open();
  await expect(batch.voice.getByText('Edited in Background', { exact: true })).toBeVisible();
  await expect(batch.voice.getByText(edited, { exact: true })).toBeVisible();
  await expect(batch.voice.getByRole('button', { name: 'Undo Background save', exact: true })).toBeDisabled();
  await button(page, 'Done').click();
  await (await storyTools(page)).getByRole('button', { name: 'Background & reference', exact: true }).click();
  await maraParts.nth(1).click();
  await part.getByRole('button', { name: 'Remove…', exact: true }).click();
  await part.getByRole('button', { name: 'Remove part', exact: true }).click();
  await background.getByRole('button', { name: 'Back', exact: true }).click();
  await batch.open();
  await expect(batch.review.getByText(/4 received · 1 saved/)).toBeVisible();
  await expect(batch.voice.getByText('Removed from Background', { exact: true })).toBeVisible();
  await expect(batch.voice.getByRole('checkbox')).toHaveCount(0);
  await button(page, 'Done').click();
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await expect(receipt(appearance)).toHaveCount(1);
  await expect(receipt(voice)).toHaveCount(0);
  expect(batch.requests()).toBe(3);
});
