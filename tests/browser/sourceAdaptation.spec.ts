import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';

const password = 'synthetic source adaptation';
const tail = 'RAW CORPUS CANARY · IVORY ROPE';
const fall = 'Mara uses clipped, deferential questions in autumn. Ivo qualifies requests to protect others and keeps the chalk exception private.';
const future = 'Mara might resign at the winter hearing if the ledger is recovered.';
const direction = 'Begin at the autumn inspection. Mara controls her own decisions. Future source beats depend on the playable branch.';
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const background = (page: Page) => page.getByRole('navigation', { name: 'Background & reference' }).getByRole('button', { name: 'Background' });

type Passage = { anchor: string; text: string };
type Finding = { id: string; text: string; time: string; subject: string; kind: string; status: string };
type Packet = { stage?: string; primary?: Passage[]; findings?: Finding[]; guide?: Finding[]; observations?: Finding[];
  mode?: string; currentAuthor?: string; documents?: { label: string; source: string; opening?: string }[] };
async function intercept(page: Page) {
  const requests: { system: string; input: Packet; stream: boolean }[] = [];
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/u, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages, stream } = route.request().postDataJSON();
    const system = messages[0].content as string;
    const input = JSON.parse(messages[1].content) as Packet;
    requests.push({ system, input, stream });
    let body: unknown = { reply: 'Ivo can wait until Mara asks him in private.' };
    if (input.stage === 'source-survey') {
      body = { recommendations: input.documents!.map(({ source }, index) => ({ source, through: index === 0 ? 1 : 0,
        reason: index === 0 ? 'The opening establishes the world.' : 'The opening is from a separate plot.' })) };
    } else if (input.stage === 'source-reading') {
      const isWinter = input.primary!.some(passage => passage.text.includes('winter'));
      body = { findings: [{ subject: 'Mara and Ivo', kind: 'knowledge', time: isWinter ? 'winter' : 'autumn', status: 'observation',
        text: isWinter ? future : fall, references: [input.primary![0].anchor] }] };
    } else if (input.stage === 'source-consolidation') {
      body = { findings: input.findings!.filter((finding, index, all) => index === all.findIndex(item => item.time === finding.time))
        .map(({ id, text, kind, status, subject, time }) => ({ text, kind, status, subject, time, findingIds: [id] })) };
    } else if (input.stage === 'source-adaptation') {
      const details = [...input.guide!, ...input.observations!];
      body = { sections: [
        { title: 'Autumn voices', text: fall, role: 'starting-state', evidenceIds: [(details.find(item => item.time === 'autumn') ?? details[0]).id] },
        { title: 'Winter hearing', text: future, role: 'future-planning', evidenceIds: [(details.find(item => item.time === 'winter') ?? details[0]).id] },
      ], direction: { text: direction } };
    } else if (input.currentAuthor === 'Suggest story foundations and opening.') {
      body = { reply: 'Start with the inspection register.', changes: [{ kind: 'foundation', text: 'Mara is on duty at the autumn inspection. The hearing is still conditional.' },
        { kind: 'opening', text: 'Ivo set the blank register on the counter and stepped away.' }] };
    } else if (system.startsWith('Extract only')) body = { characters: [] };
    else if (system.startsWith('Interpret the supplied')) body = { notes: [] };
    else if (system.includes('After writing')) body = { reply: '' };
    if (stream) return route.fulfill({ contentType: 'text/event-stream', body:
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Ivo handed her the wardens’ bell and waited.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n` });
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(body) }, finish_reason: 'stop' }] } });
  });
  return requests;
}

async function createGenerator(page: Page, title: string) {
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await btn(page, 'Create vault').click();
  await btn(page, 'Skip for now').click();
  await page.getByLabel('App menu').click();
  await btn(page, 'Settings').click();
  await page.getByLabel('API key', { exact: true }).fill('synthetic-browser-source-key');
  await page.getByLabel('Theme').selectOption('light');
  await btn(page, 'Save settings').click();
  await btn(page, 'New story generator').click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await btn(page, 'Create generator').click();
  await expect(dialog(page, 'Prepare your story')).toBeVisible();
}

async function screenshot(page: Page, name: string) {
  const dir = process.env.PF_R01_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png` });
}

function geometry(page: Page) {
  return page.locator('.app-header, .pane-heading, .reading, .composer').evaluateAll(nodes => nodes.map(node => {
    const { y, height } = node.getBoundingClientRect();
    return [y, height];
  }));
}

test('generator reads a comprehensive ZIP, admits an editable replay, and reuses the evidence', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const requests = await intercept(page);
  await createGenerator(page, 'Lantern source generator');
  const preparation = dialog(page, 'Prepare your story');
  await expect(preparation.locator('.preparation-row-action').first()).toHaveAccessibleName('Background & reference');
  await preparation.getByRole('button', { name: 'Background & reference', exact: true }).click();
  const references = dialog(page, 'Background & reference');
  await expect(references.getByRole('button', { name: 'Adapt source material…' })).toBeVisible();
  await btn(page, 'Import text or ZIP').click();
  const early = (fall + ' The lantern rounds offer a practical rule. '.repeat(31) + '\n\n').repeat(85);
  const late = (future + ' The winter ledger describes another branch. '.repeat(29) + '\n\n').repeat(83) + tail;
  const zip = zipSync({ 'chapter-11.txt': new TextEncoder().encode(late), 'chapter-2.txt': new TextEncoder().encode(early),
    'image.png': new Uint8Array([1, 2, 3]) });
  await page.getByLabel('Text files or ZIP').setInputFiles({ name: 'Lantern.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(btn(page, 'Import only')).toBeDisabled();
  await expect(page.getByText('Ignored files · image.png')).toBeVisible();
  await btn(page, 'Prepare as source').click();
  const preview = dialog(page, 'Save source collection');
  await expect(preview.getByRole('listitem').first()).toContainText('chapter-2.txt');
  await expect(preview.getByText(/encrypted on this device/)).toBeVisible();
  await btn(page, 'Save collection').click();
  const adaptation = dialog(page, 'Adapt source material');
  await expect(adaptation.getByLabel('How do you want to use the source?')).toHaveValue('reference');
  await adaptation.getByLabel('How do you want to use the source?').selectOption('replay');
  await adaptation.getByText('Advanced options', { exact: true }).click();
  await adaptation.getByLabel('Reading strategy').selectOption('comprehensive');
  await adaptation.getByLabel('Your intended story (optional)').fill('Mara starts at the first inspection. Keep Ivo’s private knowledge separate.');
  await btn(page, 'Review analysis plan…').click();
  await expect(dialog(page, 'Review analysis plan')).toContainText('Comprehensive');
  expect(requests).toHaveLength(0);
  await screenshot(page, 'desktop-light-plan');
  await btn(page, 'Start analysis').click();
  const review = dialog(page, 'Review distilled background');
  await expect(review).toBeVisible({ timeout: 45_000 });
  await expect(review).toContainText('100%');
  const claimed = requests.flatMap(request => request.input.primary ?? []).sort((a, b) => a.anchor.localeCompare(b.anchor, 'en', { numeric: true }));
  expect(new Set(claimed.map(item => item.anchor)).size).toBe(claimed.length);
  expect(claimed.map(item => item.text).join('')).toBe(early + late);
  expect(requests.filter(request => request.input.stage === 'source-reading').length).toBeGreaterThan(4);
  expect(requests.some(request => request.input.findings?.some(finding => finding.id.startsWith('m0-')))).toBe(true);
  await expect(btn(page, 'Accept background')).toBeDisabled();
  await review.getByLabel('Apply this reviewed direction').check();
  await review.getByLabel('Section text').first().fill(fall + ' Mara is warmer when they are alone.');
  await review.getByRole('button', { name: /chapter-2\.txt/ }).first().click();
  await expect(btn(page, 'Close passage')).toBeVisible();
  await screenshot(page, 'desktop-light-review');
  await btn(page, 'Accept background').click();
  await expect(review).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Autumn voices.*Distilled source/ })).toBeVisible();
  const previousReads = requests.filter(request => request.input.stage === 'source-reading').length;
  await btn(page, 'Adapt source material…').click();
  await adaptation.getByLabel('How do you want to use the source?').selectOption('characters-new-plot');
  await btn(page, 'Adapt using saved analysis…').click();
  await expect(dialog(page, 'Review analysis plan')).toContainText('1 expected');
  await btn(page, 'Start adaptation').click();
  await expect(review).toBeVisible();
  await btn(page, 'Reject').click();
  await adaptation.getByRole('button', { name: 'Close dialog' }).click();
  expect(requests.filter(request => request.input.stage === 'source-reading')).toHaveLength(previousReads);

  await references.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(preparation.getByRole('button', { name: 'Background & reference' })).toHaveAccessibleDescription(
    /Selected mode · Same characters, new plot.*Saved source analysis.*Reviewed direction · Replay the original story/);
  await screenshot(page, 'desktop-light-prepare');
  await preparation.getByRole('button', { name: 'Suggest changes to foundation & opening' }).click();
  await expect.poll(() => requests.find(request => request.input.currentAuthor === 'Suggest story foundations and opening.')).toBeDefined();
  const setup = requests.find(request => request.input.currentAuthor === 'Suggest story foundations and opening.')!;
  expect(setup.system).toContain('Future source beats are conditional');
  expect(JSON.stringify(setup.input)).toContain('Story adaptation · Replay the original story');
  expect(JSON.stringify(setup.input)).not.toContain('Same characters, new plot');
  expect(JSON.stringify(setup.input)).toContain('Mara is warmer when they are alone.');
  expect(JSON.stringify(setup.input)).not.toContain(tail);
  await expect(page.getByText('Start with the inspection register.', { exact: true })).toBeVisible();
  await btn(page, 'Memory').click();
  const memory = page.getByRole('region', { name: 'Memory' });
  await expect(memory.locator('.memory-disclosure > summary').filter({ hasText: 'Background & reference' }))
    .toContainText('Same characters, new plot');
  await btn(page, 'Review & create story').click();
  const creation = dialog(page, 'Review & create story');
  await expect(creation.getByRole('button', { name: 'Background & Brief' })).toHaveAccessibleDescription(
    /Selected mode · Same characters, new plot.*Saved source analysis.*Reviewed direction · Replay the original story/);
  await expect(page.getByText('Original source collection and analysis stay on this device with the generator.')).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill('Independent inspection');
  await btn(page, 'Create independent story').click();
  await page.getByRole('textbox', { name: 'Story draft' }).fill('I tell the wardens and leave the floodgate shut.');
  await page.locator('.story .submit').click();
  await expect(page.getByText('Ivo handed her the wardens’ bell and waited.', { exact: true })).toBeVisible();
  const narrative = requests.find(request => request.stream)!;
  expect(narrative.system).toContain('Follow the player’s choices');
  expect(JSON.stringify(narrative.input)).toContain('I tell the wardens and leave the floodgate shut.');
  expect(JSON.stringify(narrative.input)).not.toContain(tail);
});

test('phone-width Quick reading needs partial acknowledgement and keeps the pane geometry in both themes', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = await intercept(page);
  await createGenerator(page, 'Pocket source generator');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Continue brainstorming' }).click();
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory' }).click();
  await page.getByRole('region', { name: 'Memory' }).locator('.memory-disclosure > summary').filter({ hasText: 'Background & reference' }).click();
  await background(page).click();
  const fixed = await geometry(page);
  await btn(page, 'Adapt source material…').click();
  await btn(page, 'Paste source text').click();
  await page.getByLabel('Part title').fill('Apprentice exercises');
  await page.getByLabel('Source text', { exact: true }).fill([fall, 'A locked door.', 'Read the notices.', 'Blue chalk.', 'A preliminary hearing.',
    'Nothing has happened yet.', 'Examples only.', 'An apprentice asks privately.', 'Separate possibilities.'].join('\n\n'));
  await btn(page, 'Add to local preview').click();
  await btn(page, 'Save collection').click();
  const adaptation = dialog(page, 'Adapt source material');
  await expect(adaptation).toBeVisible();
  await adaptation.getByText('Advanced options', { exact: true }).click();
  await page.getByLabel('Reading strategy').selectOption('quick');
  await expect(adaptation).toContainText('Important details');
  await screenshot(page, 'phone-light-options');
  await btn(page, 'Review analysis plan…').click();
  await expect(dialog(page, 'Review analysis plan')).toContainText('Quick sampled');
  expect(requests).toHaveLength(0);
  await page.keyboard.press('Escape');
  expect(requests).toHaveLength(0);
  expect(await geometry(page)).toEqual(fixed);
  await page.getByLabel('App menu').click();
  await btn(page, 'Settings').click();
  await page.getByLabel('Theme').selectOption('dark');
  await btn(page, 'Save settings').click();
  await btn(page, 'Adapt source material…').click();
  await btn(page, 'Review analysis plan…').click();
  await btn(page, 'Start analysis').click();
  const review = dialog(page, 'Review distilled background');
  await expect(review).toBeVisible();
  await expect(btn(page, 'Accept background')).toBeDisabled();
  await review.getByLabel('I reviewed the limits of this source reading').check();
  await expect(btn(page, 'Accept background')).toBeEnabled();
  expect((await review.boundingBox())!.width).toBeLessThan(390);
  expect(await review.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await screenshot(page, 'phone-dark-review');
  await btn(page, 'Accept background').click();
  await expect(review).toHaveCount(0);
  expect(await geometry(page)).toEqual(fixed);
  expect(requests.filter(request => request.input.stage === 'source-reading').flatMap(request => request.input.primary!)).toHaveLength(5);
});

test('automatic reading reviews every opening before the author changes a reading depth', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = await intercept(page);
  await createGenerator(page, 'Independent lantern plot');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Background & reference', exact: true }).click();
  await btn(page, 'Adapt source material…').click();
  const zip = zipSync({ 'city.txt': new TextEncoder().encode([fall, 'Ferry regulations.', 'The harbor closes at midnight.'].join('\n\n')),
    'trial.txt': new TextEncoder().encode([future, 'The ledger was upstairs.', 'An unselected final passage.'].join('\n\n')) });
  await page.getByLabel('Source text files or ZIP').setInputFiles({ name: 'City.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await btn(page, 'Save collection').click();
  const adaptation = dialog(page, 'Adapt source material');
  await adaptation.getByLabel('How do you want to use the source?').selectOption('world-new-story');
  await btn(page, 'Review analysis plan…').click();
  await expect(dialog(page, 'Review analysis plan')).toContainText('Opening excerpts');
  expect(requests).toHaveLength(0);
  await btn(page, 'Review document openings').click();
  await expect(adaptation).toContainText('Recommended 0 of 3 passages');
  const openings = requests.flatMap(request => request.input.documents ?? []);
  expect(openings.map(item => item.label)).toEqual(['city.txt', 'trial.txt']);
  await expect(adaptation.getByLabel('trial.txt · passages to read')).toHaveAttribute('placeholder', '0');
  await adaptation.getByLabel('trial.txt · passages to read').fill('2');
  expect(await adaptation.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await screenshot(page, 'phone-light-reading-depth');
  await btn(page, 'Review analysis plan…').click();
  await expect(dialog(page, 'Review analysis plan')).toContainText('3 of 6 passages');
  expect(requests).toHaveLength(1);
  await btn(page, 'Start analysis').click();
  await expect(dialog(page, 'Review distilled background')).toBeVisible();
  expect(requests.flatMap(request => request.input.primary ?? []).map(item => item.anchor).sort()).toEqual(['Source1:P1', 'Source2:P1', 'Source2:P2']);
  await expect(dialog(page, 'Review distilled background')).toContainText('3 of 6 passages');
});
