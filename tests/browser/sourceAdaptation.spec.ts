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

type Passage = { anchor: string; text: string };
type Finding = { id: string; text: string; time: string; subject: string; kind: string; status: string };
type Packet = { stage?: string; primary?: Passage[]; findings?: Finding[]; guide?: Finding[]; observations?: Finding[];
  mode?: string; intent?: string; currentAuthor?: string; documents?: { label: string; source: string; opening?: string }[] };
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
      body = { recommendations: input.documents!.map(({ source, label }, index) => label === 'Forum serial' ? {
        source, through: 0, reason: 'The opening contains forum logistics.',
      } : { source, through: index === 0 ? 1 : 0, reason: index === 0 ? 'The opening establishes the world.' : 'The opening is from a separate plot.' }) };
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
  await btn(page, '+ Add background').click();
  await btn(page, 'Import files').click();
  const early = (fall + ' The lantern rounds offer a practical rule. '.repeat(31) + '\n\n').repeat(85);
  const late = (future + ' The winter ledger describes another branch. '.repeat(29) + '\n\n').repeat(83) + tail;
  const zip = zipSync({ 'chapter-11.txt': new TextEncoder().encode(late), 'chapter-2.txt': new TextEncoder().encode(early),
    'image.png': new Uint8Array([1, 2, 3]) });
  await page.getByLabel('Text files or ZIP').setInputFiles({ name: 'Lantern.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(page.getByText('Ignored files · image.png')).toBeVisible();
  await expect(dialog(page, 'Import files').getByRole('listitem').first()).toContainText('chapter-2.txt');
  await btn(page, 'Review material').click();
  await page.getByRole('radio', { name: /^Replay the original story/ }).check();
  await btn(page, 'Continue').click();
  const preview = dialog(page, 'Prepare background');
  await expect(preview.getByText(/encrypted on this device/)).toBeVisible();
  await preview.getByText('Advanced reading options', { exact: true }).click();
  await preview.getByLabel('Reading strategy').selectOption('comprehensive');
  await preview.getByLabel('Your intended story (optional)').fill('Mara starts at the first inspection. Keep Ivo’s private knowledge separate.');
  await btn(page, 'Prepare background').click();
  const adaptation = dialog(page, 'Let Coauthor read your material');
  await btn(page, 'Review reading plan').click();
  await expect(dialog(page, 'Ready to read')).toContainText('Comprehensive');
  expect(requests).toHaveLength(0);
  await screenshot(page, 'desktop-light-plan');
  await btn(page, 'Start reading').click();
  const review = dialog(page, 'Review background');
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
  await expect(preparation).toBeVisible();
  await preparation.getByRole('button', { name: 'Background & reference', exact: true }).click();
  await expect(page.getByRole('button', { name: /Autumn voices.*Prepared background/ })).toBeVisible();
  const previousReads = requests.filter(request => request.input.stage === 'source-reading').length;
  await btn(page, 'Use for a different story direction').click();
  await adaptation.getByText('Replay the original story · change story direction', { exact: true }).click();
  await adaptation.getByLabel('How would you like to use it?').selectOption('characters-new-plot');
  await btn(page, 'Prepare using saved reading').click();
  await expect(dialog(page, 'Ready to prepare background')).toContainText('1 expected');
  await btn(page, 'Start preparation').click();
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
  expect(setup.input).not.toHaveProperty('foundation');
  expect(JSON.stringify(setup.input)).not.toContain(direction);
  expect(JSON.stringify(setup.input)).toContain('Distilled source reference');
  expect(JSON.stringify(setup.input)).toContain(' · Replay the original story');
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
  const fixed = await geometry(page);
  await btn(page, '+ Add background').click();
  await btn(page, 'Paste text').click();
  await page.getByLabel('Title (optional)').fill('Apprentice exercises');
  await page.getByLabel('Background text').fill([fall, 'A locked door.', 'Read the notices.', 'Blue chalk.', 'A preliminary hearing.',
    'Nothing has happened yet.', 'Examples only.', 'An apprentice asks privately.', 'Separate possibilities.'].join('\n\n'));
  await btn(page, 'Review material').click();
  await page.getByRole('radio', { name: /^Continue the story/ }).check();
  await btn(page, 'Continue').click();
  const prepare = dialog(page, 'Prepare background');
  await prepare.getByText('Advanced reading options', { exact: true }).click();
  await prepare.getByLabel('Reading strategy').selectOption('quick');
  await expect(prepare).toContainText('Quick can miss details');
  await screenshot(page, 'phone-light-options');
  await btn(page, 'Prepare background').click();
  await btn(page, 'Review reading plan').click();
  await expect(dialog(page, 'Ready to read')).toContainText('Quick sampled');
  expect(requests).toHaveLength(0);
  await page.keyboard.press('Escape');
  expect(requests).toHaveLength(0);
  expect(await geometry(page)).toEqual(fixed);
  await page.getByLabel('App menu').click();
  await btn(page, 'Settings').click();
  await page.getByLabel('Theme').selectOption('dark');
  await btn(page, 'Save settings').click();
  await btn(page, 'Prepare background').click();
  await btn(page, 'Review reading plan').click();
  await btn(page, 'Start reading').click();
  const review = dialog(page, 'Review background');
  await expect(review).toBeVisible();
  await expect(btn(page, 'Accept background')).toBeDisabled();
  await review.getByLabel('I reviewed the limits of this source reading').check();
  await review.getByLabel('Accept the selected material as reference only').check();
  await expect(btn(page, 'Accept background')).toBeEnabled();
  expect((await review.boundingBox())!.width).toBeLessThanOrEqual(390);
  expect(await review.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await screenshot(page, 'phone-dark-review');
  await btn(page, 'Accept background').click();
  await expect(review).toHaveCount(0);
  expect(await geometry(page)).toEqual(fixed);
  expect(requests.filter(request => request.input.stage === 'source-reading').flatMap(request => request.input.primary!)).toHaveLength(5);
});

test('Custom intent survives contextual help and reaches the confirmed Automatic review and portable Background', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = await intercept(page);
  await createGenerator(page, 'Independent lantern plot');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Review & create story', exact: true }).click();
  const creation = dialog(page, 'Review & create story');
  await creation.getByLabel('Title', { exact: true }).fill('Later ferry story');
  await creation.getByLabel('Include the opening').uncheck();
  await creation.getByRole('button', { name: 'Background & Brief' }).click();
  await btn(page, '+ Add background').click();
  await btn(page, 'Import files').click();
  const zip = zipSync({ 'city.txt': new TextEncoder().encode([fall, 'Ferry regulations.', 'The harbor closes at midnight.'].join('\n\n')),
    'draft.md': new TextEncoder().encode('Removed from the preview.'),
    'empty.txt': new Uint8Array(),
    'trial.txt': new TextEncoder().encode([future, 'The ledger was upstairs.', 'An unselected final passage.'].join('\n\n')) });
  await page.getByLabel('Text files or ZIP').setInputFiles({ name: 'City.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(dialog(page, 'Import files')).toContainText('Unreadable or empty text · empty.txt');
  await page.getByRole('button', { name: 'Remove draft.md from preview' }).click();
  await btn(page, 'Review material').click();
  const use = dialog(page, 'Use your material');
  await use.getByRole('radio', { name: /^Or something else/ }).check();
  await expect(btn(page, 'Continue')).toBeDisabled();
  const customIntent = 'Take the harbor’s ferry rules.\n\nMake the inquiry a comedy and keep only Ivo.';
  const intent = use.getByLabel('How would you like to use this material?');
  await intent.fill(`  ${customIntent}  `);
  await use.getByRole('radio', { name: /^Use as reference/ }).check();
  await use.getByRole('radio', { name: /^Or something else/ }).check();
  await btn(page, 'Help').click();
  await expect(dialog(page, 'Writing with existing material')).toContainText('Choose your story');
  await page.keyboard.press('Escape');
  await expect(intent).toHaveValue(`  ${customIntent}  `);
  await expect(btn(page, 'Help')).toBeFocused();
  await intent.scrollIntoViewIfNeeded();
  await screenshot(page, 'phone-light-custom');
  await btn(page, 'Continue').click();
  await btn(page, 'Prepare background').click();
  await btn(page, 'Review reading plan').click();
  await expect(dialog(page, 'Review document openings')).toContainText('zero passages');
  expect(requests).toHaveLength(0);
  await btn(page, 'Start opening review').click();
  const adaptation = dialog(page, 'Recommended reading');
  await expect(adaptation).toContainText('Recommended 0 of 3 passages');
  expect(requests[0].input).toMatchObject({ mode: 'custom', intent: customIntent });
  expect(requests.filter(item => item.input.primary)).toHaveLength(0);
  const openings = requests.flatMap(request => request.input.documents ?? []);
  expect(openings.map(item => item.label)).toEqual(['city.txt', 'trial.txt']);
  await expect(adaptation.getByLabel('trial.txt · passages to read')).toHaveAttribute('placeholder', '0');
  await adaptation.getByLabel('trial.txt · passages to read').fill('2');
  expect(await adaptation.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await screenshot(page, 'phone-light-reading-depth');
  await btn(page, 'Review close-reading plan').click();
  await expect(dialog(page, 'Ready to read')).toContainText('3 of 6 passages');
  expect(requests).toHaveLength(1);
  await btn(page, 'Start reading').click();
  await expect(dialog(page, 'Review background')).toBeVisible();
  expect(requests.flatMap(request => request.input.primary ?? []).map(item => item.anchor).sort()).toEqual(['Source1:P1', 'Source2:P1', 'Source2:P2']);
  const review = dialog(page, 'Review background');
  await expect(review).toContainText('3 of 6 passages');
  expect(requests.find(item => item.input.stage === 'source-adaptation')?.input).toMatchObject({ mode: 'custom', intent: customIntent });
  await review.getByLabel('I reviewed the limits of this source reading').check();
  await review.getByLabel('Apply this reviewed direction').check();
  const edited = 'Keep only Ivo. Set the comedic inquiry in the ferry office.';
  await review.getByLabel('Proposed Foundation addition').fill(edited);
  await expect(btn(page, 'Accept background')).toBeDisabled();
  await review.getByLabel('Apply this reviewed direction').check();
  await btn(page, 'Accept background').click();
  await expect(creation.getByLabel('Title', { exact: true })).toHaveValue('Later ferry story');
  await expect(creation.getByLabel('Include the opening')).not.toBeChecked();
  await expect(creation.getByRole('button', { name: 'Create independent story' })).toBeEnabled();
  await expect(creation.getByRole('button', { name: 'Background & Brief' })).toHaveAccessibleDescription(/Reviewed direction · Custom story direction/);
  await page.keyboard.press('Escape');
  await btn(page, 'Continue brainstorming').click();
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory' }).click();
  await expect(page.getByLabel('Foundation', { exact: true })).toHaveValue(`Story adaptation · Custom story direction\n${edited}`);
});

test('an opening with only forum logistics still recommends reading part of the serial', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = await intercept(page);
  await createGenerator(page, 'The Last Star');
  await dialog(page, 'Prepare your story').getByRole('button', { name: 'Background & reference', exact: true }).click();
  await btn(page, '+ Add background').click();
  await btn(page, 'Paste text').click();
  await page.getByLabel('Title', { exact: false }).fill('Forum serial');
  const material = Array.from({ length: 790 }, (_, index) => index < 8
    ? `Out-of-character scheduling message ${index + 1}. ${'Checking who can make next week and confirming the meeting time. '.repeat(4)}`
    : `Story passage ${index + 1}. ${fall}`).join('\n\n');
  await page.getByLabel('Background text').fill(material);
  await btn(page, 'Review material').click();
  await page.getByRole('radio', { name: /^Replay the original story/ }).check();
  await btn(page, 'Continue').click();
  await btn(page, 'Prepare background').click();
  await btn(page, 'Review reading plan').click();
  await btn(page, 'Start opening review').click();
  const reading = dialog(page, 'Recommended reading');
  await expect(reading).toContainText('Recommended 24 of 790 passages');
  await expect(reading).toContainText('checks for useful material beyond the opening');
  expect(requests[0].input.documents?.[0].opening).not.toContain(fall);
  await screenshot(page, 'phone-light-forum-recommendation');
  await reading.getByLabel('Forum serial · passages to read').fill('0');
  await btn(page, 'Review close-reading plan').click();
  await expect(reading.getByRole('alert')).toContainText('set how many passages to read');
  await reading.getByLabel('Forum serial · passages to read').fill('');
  await btn(page, 'Review close-reading plan').click();
  await expect(dialog(page, 'Ready to read')).toContainText('24 of 790 passages');
  expect(requests).toHaveLength(1);
  await btn(page, 'Start reading').click();
  await expect(dialog(page, 'Review background')).toBeVisible();
  const passages = requests.flatMap(request => request.input.primary ?? []);
  expect(passages.map(passage => passage.anchor)).toEqual(Array.from({ length: 24 }, (_, index) => `Source1:P${index + 1}`));
  expect(passages.some(passage => passage.text.includes(fall))).toBe(true);
});
