import { mkdir, readFile } from 'node:fs/promises';
import { zipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

const fixtures = new URL('../fixtures/background/', import.meta.url);
const password = 'local synthetic background test';
const inputKey = 'synthetic-background-testing-only';
const initialVoice = 'Observed in the example: Iria compresses an objection; Oran qualifies his request. Their rhythm shifts with the audience.';
const correction = 'Author direction: let Iria become warmer in private without borrowing Oran’s qualifications.';
const heading = 'Character voices & dialogue';
const originalPath = 'previous-story/part-2.txt';
const archiveNames = ['world/01-rules.txt', 'style/02-author-note.txt', 'style/01-voice.txt', 'previous-story/part-11.txt', originalPath];
type Reading = { parts: { source: string; passages: { anchor: string; text: string }[] }[]; coverage: { complete: boolean } };
type Captured = { stage: string; input: { [key: string]: any; background?: Reading }; system: string; bytes: number; output: number };

async function provider(page: Page, mixed: boolean) {
  const captured: Captured[] = [];
  let hold: Promise<void> | undefined;
  let failAnchor = false;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages, stream, max_tokens: output } = route.request().postDataJSON();
    const system = messages[0].content as string;
    const input = JSON.parse(messages[1].content) as Captured['input'];
    const stage = stream ? 'write'
      : system.includes('Identify the source types') ? 'plan'
      : system.includes('Build a useful companion') ? 'integrate'
      : system.startsWith('Study the supplied source') ? 'focus'
      : system.startsWith('Interpret the supplied') ? 'memory'
      : system.startsWith('Extract only') ? 'foundation'
      : system.startsWith('Summarize this') ? 'summary'
      : system.includes('After writing') ? 'post'
      : system.includes('Develop the story together') ? 'brainstorm' : 'discuss';
    captured.push({ stage, input, system, bytes: Buffer.byteLength(route.request().postData()!), output });
    const firstAnchor = input.background?.parts[0]?.passages[0]?.anchor ?? 'Source1:P1';
    const dialogue = input.background?.parts.find(part => part.passages.some(passage => passage.text.includes('optional original dialogue examples'))) ??
      input.background?.parts.at(-1);
    const spoken = dialogue?.passages.filter(passage => passage.text.includes('The third inch') || passage.text.includes('Fair enough'));
    const voiceAnchors = spoken?.length ? spoken.map(passage => passage.anchor) : [firstAnchor];
    let content: unknown = { reply: 'The source can guide that change while leaving the new scene open.' };
    if (stage === 'plan') {
      if (hold) await hold;
      content = { focus: mixed ? ['world', 'characters', 'literary'] : ['world'], materials: [{ source: 'Source1', types: ['world-rules'] }] };
    } else if (stage === 'focus') {
      content = { observations: [{ text: 'Evidence for this reading.', references: [firstAnchor] }] };
    } else if (stage === 'integrate') {
      const bad = failAnchor;
      failAnchor = false;
      content = { sections: mixed ? [
        { title: heading, description: 'Different registers under pressure', text: initialVoice, references: bad ? ['Source99:P1'] : voiceAnchors },
        { title: 'World and institutions', description: 'The cost of crossing', text: 'Crossing costs a remembered sound.', references: [firstAnchor] },
      ] : [{ title: 'World and institutions', description: 'The cost of crossing', text: 'Crossing costs a remembered sound.', references: [firstAnchor] }] };
    } else if (stage === 'brainstorm' && input.currentAuthor?.includes('warmer')) {
      const section = input.backgroundBrief.sections.find((item: { title: string }) => item.title === heading);
      content = { reply: 'That can bring out their contrast in a private scene.', ideas: [], changes: [{
        kind: 'background-brief', target: section.target, before: section.text, text: correction, references: section.references,
      }] };
    } else if (stage === 'brainstorm' && input.currentAuthor?.includes('supplement')) {
      content = { reply: 'I can record the rule as a supplement.', changes: [{ kind: 'background-supplement', text: 'Two signatures transfer the seal duty.' }] };
    } else if (stage === 'summary') content = { text: 'The author is refining the voices.' };
    else if (stage === 'memory') content = { notes: [] };
    else if (stage === 'foundation') content = { characters: [] };
    else if (stage === 'post') content = { reply: '', ideas: [], changes: [] };
    if (stream) return route.fulfill({ contentType: 'text/event-stream', body: [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Iria listened. Oran left the question open.' }, finish_reason: 'stop' }] })}\n\n`,
      'data: [DONE]\n\n',
    ].join('') });
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(content), reasoning_content: 'hidden-fixture' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1701, completion_tokens: 122 } } });
  });
  return { captured, hold: (value: Promise<void>) => { hold = value; }, rejectAnchor: () => { failAnchor = true; } };
}

async function setup(page: Page, title: string) {
  await page.goto('/');
  await page.getByLabel('Vault passphrase').fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('API key', { exact: true }).fill(inputKey);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByRole('button', { name: 'New story' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Start with').selectOption('project');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
}
const memory = (page: Page) => page.getByRole('region', { name: 'Memory', exact: true });
const material = (page: Page, view: string) => page.getByRole('navigation', { name: 'Story foundations' }).getByRole('button', { name: view, exact: true });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const fullText = (reading: Reading) => reading.parts.map(part => part.passages.map(passage => passage.text).join(''));
async function capture(page: Page, name: string) {
  const dir = process.env.PF_BACKGROUND_CAPTURE_DIR;
  if (dir) {
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: `${dir}/${name}.png` });
  }
}
async function paste(page: Page, title: string, text: string) {
  await button(page, 'Paste text').click();
  await dialog(page, 'Paste background').getByLabel('Title').fill(title);
  await page.getByLabel('Background text').fill(text);
  await button(page, 'Save background').click();
  await expect(dialog(page, 'Paste background')).toHaveCount(0);
}
function fixed(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('.app-header, .mobile-panes, .pane-heading, .reading, .composer')].map(el => {
    const rect = el.getBoundingClientRect();
    return [rect.y, rect.height];
  }));
}
async function theme(page: Page, name: 'Light' | 'Dark') {
  await page.getByLabel('App menu').click();
  await button(page, 'Settings').click();
  await page.getByLabel('Theme').selectOption({ label: name });
  await button(page, 'Save settings').click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', name.toLowerCase());
}

test('Background R01 reads exact mixed source, reviews character voices, carries corrections and works on first writing', async ({ page, context }, info) => {
  const mock = await provider(page, true);
  await setup(page, 'The Shoreward Archipelago');
  await button(page, 'Add background').click();
  await expect(dialog(page, 'Paste background')).toBeVisible();
  await page.keyboard.press('Escape');
  const geometry = await fixed(page);
  await capture(page, 'desktop-light-empty');
  const parts = await Promise.all(archiveNames.map(async name => [name, new Uint8Array(await readFile(new URL(`mirror-gates/${name}`, fixtures)))] as const));
  const zipped = zipSync(Object.fromEntries([...parts, ['.DS_Store', new Uint8Array([1])], ['__MACOSX/._part.txt', new Uint8Array([1])], ['notes.bin', new Uint8Array([1])]]));
  await button(page, 'Import text or ZIP').click();
  await page.getByLabel('Text files or ZIP').setInputFiles({ name: 'mixed-originals.zip', mimeType: 'application/zip', buffer: Buffer.from(zipped) });
  const preview = dialog(page, 'Import text or ZIP');
  await expect(preview.getByRole('listitem')).toHaveCount(5);
  expect((await preview.getByRole('listitem').allTextContents()).slice(0, 2).join(' ')).toMatch(/part-2\.txt.*part-11\.txt/);
  await preview.getByRole('button', { name: 'Move world/01-rules.txt up', exact: true }).click();
  await capture(page, 'desktop-light-import');
  await button(page, 'Import only').click();
  const voice = await readFile(new URL('character-voices.txt', fixtures), 'utf8');
  await paste(page, 'Voice reference', voice);
  expect(mock.captured).toEqual([]);
  expect(await fixed(page)).toEqual(geometry);
  mock.rejectAnchor();
  await button(page, 'Analyze & review').click();
  await dialog(page, 'Analyze background').getByRole('button', { name: 'Analyze & review' }).click();
  const review = dialog(page, 'Review background brief');
  await expect(review).toBeVisible();
  const initial = mock.captured.filter(item => ['plan', 'focus', 'integrate'].includes(item.stage));
  expect(initial.map(item => item.stage)).toEqual(['plan', 'focus', 'focus', 'focus', 'integrate', 'integrate']);
  const expected = [originalPath, 'previous-story/part-11.txt', 'style/01-voice.txt', 'world/01-rules.txt', 'style/02-author-note.txt'];
  const exact = [...await Promise.all(expected.map(name => readFile(new URL(`mirror-gates/${name}`, fixtures), 'utf8'))), voice.replace(/\r\n/g, '\n')];
  for (const item of initial) {
    expect(item.input.background?.coverage.complete).toBe(true);
    expect(fullText(item.input.background!)).toEqual(exact);
  }
  expect(initial[0].system).toContain('attributable dialogue');
  expect(initial[2].system).toContain('tentative suggestions');
  expect(initial[4].system).toContain('named contrasts');
  expect(initial[5].input.validationFeedback.errors[0].field).toBe('sections');
  expect(await review.locator('details[open]').count()).toBe(0);
  await capture(page, 'desktop-light-review');
  await review.getByText(heading, { exact: true }).click();
  await review.getByRole('button', { name: 'Voice reference · ¶4', exact: true }).click();
  await expect(dialog(page, 'Source passage').locator('blockquote')).toContainText('The third inch is in your report.');
  await button(page, 'Back to review').click();
  await button(page, 'Discuss').click();
  await page.getByLabel('Brainstorm draft').fill('What does the candidate get from the original dialogue?');
  await page.getByTestId('coauthor-pane').getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect.poll(() => mock.captured.find(item => item.stage === 'brainstorm')?.input.backgroundBriefCandidate?.status).toContain('Unaccepted');
  await expect.poll(() => mock.captured.find(item => item.stage === 'brainstorm')?.input.backgroundBrief).toBeUndefined();
  await button(page, 'Review candidate').click();
  await button(page, 'Accept brief').click();
  await expect(memory(page).getByText('Accepted brief · v1')).toBeVisible();
  await page.getByLabel('App menu').click();
  await button(page, 'Diagnostics').click();
  const diagnostics = dialog(page, 'Action diagnostics');
  await diagnostics.getByRole('button', { name: /Background analysis/ }).click();
  await expect(diagnostics.getByText(/1,701 input · 122 output/).first()).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await capture(page, 'desktop-light-accepted');
  await theme(page, 'Dark');
  await capture(page, 'desktop-dark-accepted');
  await button(page, 'Discuss with Coauthor').click();
  await page.getByLabel('Brainstorm draft').fill('Let Iria become warmer when she speaks in private.');
  await page.getByTestId('coauthor-pane').getByRole('button', { name: 'Discuss', exact: true }).click();
  const proposal = page.locator('.proposal').filter({ hasText: 'Proposed brief change' });
  await expect(proposal).toContainText(correction);
  await expect(proposal).toContainText(initialVoice);
  await proposal.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(memory(page).getByText('Accepted brief · v2')).toBeVisible();
  await button(page, 'Regenerate…').click();
  await page.getByLabel('Comments (optional)').fill('Keep the audience distinction.');
  await button(page, 'Regenerate & review').click();
  await expect(review).toBeVisible();
  const regeneration = mock.captured.filter(item => item.stage === 'integrate').at(-1)!;
  expect(regeneration.input.previousBrief[0].text).toBe(correction);
  expect(regeneration.input.activeAuthorCorrections[0].text).toBe(correction);
  expect(regeneration.input.comments).toBe('Keep the audience distinction.');
  await expect(review.locator('.brief-comparison')).toContainText(correction);
  await expect(review.locator('.brief-comparison')).toContainText(initialVoice);
  await capture(page, 'desktop-dark-review');
  await expect(button(page, 'Accept brief')).toBeDisabled();
  await review.getByRole('checkbox').check();
  await button(page, 'Accept brief').click();
  await expect(memory(page).getByText('Accepted brief · v3')).toBeVisible();
  const analysisCalls = mock.captured.filter(item => ['plan', 'focus', 'integrate'].includes(item.stage)).length;
  await button(page, 'Review & create story').click();
  await expect(page.getByRole('checkbox', { name: 'Include background and its accepted brief' })).toBeChecked();
  await page.getByLabel('Title', { exact: true }).fill('The independent sequel');
  await button(page, 'Create independent story').click();
  await expect(page.getByLabel('Story draft')).toBeVisible();
  await page.getByLabel('Story draft').fill('Iria asks Oran whether they can get away before dawn.');
  await page.locator('.story .submit').click();
  await expect(page.getByText('Iria listened. Oran left the question open.', { exact: true })).toBeVisible();
  await expect.poll(() => mock.captured.filter(item => item.stage === 'post').length).toBe(1);
  for (const item of mock.captured.filter(item => ['write', 'post'].includes(item.stage))) {
    expect(item.system).toContain('individual character voice');
    expect(item.system).toContain('reserved agency');
    expect(fullText(item.input.background!)).toEqual(exact);
    expect(item.input.backgroundBrief.authorCorrections[0].text).toBe(correction);
    expect(item.input.backgroundBriefCandidate).toBeUndefined();
  }
  expect(mock.captured.filter(item => ['plan', 'focus', 'integrate'].includes(item.stage)).length).toBe(analysisCalls);
  const chainCapture = mock.captured.map(({ stage, bytes, output, input }) => ({ stage, bytes, output,
    coverage: input.background?.coverage?.complete, parts: input.background?.parts?.length }));
  await info.attach('packet-counts-and-bytes', { body: JSON.stringify(chainCapture, null, 2), contentType: 'application/json' });
  if (process.env.PF_BACKGROUND_CAPTURE_DIR) console.log(chainCapture);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault passphrase').fill(password);
  await button(page, 'Unlock').click();
  await button(page, 'The independent sequel').click();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await button(page, 'Memory').click();
  await material(page, 'Brief').click();
  await expect(memory(page).getByText('Accepted brief · v3')).toBeVisible();
  await memory(page).getByText('From you · retained corrections', { exact: true }).click();
  await expect(memory(page).getByText(correction, { exact: false })).toBeVisible();
  await material(page, 'Background').click();
  await memory(page).getByRole('button', { name: /^Voice reference/ }).click();
  await page.getByLabel('Original text').fill('A new stylistic example.');
  await button(page, 'Save part').click();
  await material(page, 'Brief').click();
  await expect(memory(page).getByText('Needs review · background or foundation changed')).toBeVisible();
  await memory(page).locator('summary').getByText(heading, { exact: true }).click();
  const earlier = memory(page).getByRole('button', { name: 'Earlier source passage', exact: true });
  await expect(earlier).toHaveCount(2);
  await expect(earlier.first()).toBeDisabled();
  await button(page, 'Library').click();
  await button(page, 'The Shoreward Archipelago').click();
  if (!(await material(page, 'Brief').isVisible())) await button(page, 'Memory').click();
  await material(page, 'Brief').click();
  await expect(memory(page).getByText('Accepted brief · v3')).toBeVisible();
  await button(page, 'Review & create story').click();
  await page.getByRole('checkbox', { name: 'Include background and its accepted brief' }).uncheck();
  await page.getByLabel('Title', { exact: true }).fill('The independent blank story');
  await button(page, 'Create independent story').click();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  if (!(await material(page, 'Brief').isVisible())) await button(page, 'Memory').click();
  await material(page, 'Background').click();
  await expect(memory(page).getByText('No background yet')).toBeVisible();
  await material(page, 'Brief').click();
  await expect(memory(page).getByText('No accepted brief')).toBeVisible();
});

test('Background R01 stays inside the phone workspace and cancels without publishing', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4197', hasTouch: true, viewport: { width: 390, height: 780 } });
  const page = await context.newPage();
  const mock = await provider(page, false);
  await page.setViewportSize({ width: 390, height: 780 });
  await setup(page, 'Phone background');
  await page.getByLabel('App menu').click();
  await expect(button(page, 'Review & create story')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory', exact: true }).click();
  await material(page, 'Background').click();
  const geometry = await fixed(page);
  await button(page, 'Paste text').click();
  await dialog(page, 'Paste background').getByLabel('Title').fill('Rules only');
  await page.getByLabel('Background text').fill('The mirrors cost one sound.');
  expect(mock.captured).toEqual([]);
  await button(page, 'Save & analyze').click();
  await expect(dialog(page, 'Review background brief')).toBeVisible();
  expect(mock.captured.map(item => item.stage)).toEqual(['plan', 'focus', 'integrate']);
  await capture(page, 'phone-390-light-review');
  await button(page, 'Accept brief').click();
  await capture(page, 'phone-390-light');
  await theme(page, 'Dark');
  await capture(page, 'phone-390-dark');
  expect(await fixed(page)).toEqual(geometry);
  await page.setViewportSize({ width: 320, height: 720 });
  await capture(page, 'phone-320-dark');
  await material(page, 'Background').click();
  await paste(page, 'Long note', 'x'.repeat(24_000));
  await expect(memory(page).getByText(/Large background/)).toBeVisible();
  await theme(page, 'Light');
  await capture(page, 'phone-320-light-large');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await button(page, 'Paste text').click();
  await page.getByLabel('Background text').focus();
  await page.setViewportSize({ width: 320, height: 430 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
  await expect(page.getByLabel('App menu')).toBeHidden();
  await page.getByLabel('Background text').fill('Draft while the keyboard is open.');
  await expect(page.getByLabel('Background text')).toBeFocused();
  await button(page, 'Save background').scrollIntoViewIfNeeded();
  await expect(button(page, 'Save background')).toBeInViewport();
  await capture(page, 'phone-320-light-keyboard');
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
  await button(page, 'Cancel').click();
  await page.setViewportSize({ width: 320, height: 430 });
  const short = await fixed(page);
  await material(page, 'Brief').click();
  await expect(memory(page).getByText('Needs review · background or foundation changed')).toBeVisible();
  expect(await fixed(page)).toEqual(short);
  let release!: () => void;
  mock.hold(new Promise(resolve => { release = resolve; }));
  await button(page, 'Regenerate…').click();
  await button(page, 'Regenerate & review').click();
  await expect.poll(() => mock.captured.filter(item => item.stage === 'plan').length).toBe(2);
  await button(page, 'Cancel analysis').click();
  release();
  await expect(dialog(page, 'Studying background')).toHaveCount(0);
  await expect(button(page, 'Review candidate')).toHaveCount(0);
  await expect(memory(page).getByText('World and institutions', { exact: true })).toBeVisible();
  expect(await fixed(page)).toEqual(short);
  await context.close();
});
