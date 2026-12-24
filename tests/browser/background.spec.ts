import { documentCard, generatorSummary } from './storyTools';
import { mkdir, readFile } from 'node:fs/promises';
import { zipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

const fixtures = new URL('../fixtures/background/', import.meta.url);
const password = 'local synthetic background test';
const inputKey = 'synthetic-background-testing-only';
const initialVoice = 'Observed in the example: Iria compresses an objection; Oran qualifies his request. Their rhythm shifts with the audience.';
const correction = 'Author direction: let Iria become warmer in private without borrowing Oran’s qualifications.';
const heading = 'Character voices & dialogue';
const themeTitle = 'An unresolved tension';
const themeText = 'The cost of a promise could become a private point of trust between Iria and Oran.';
const premise = 'Let us follow Iria as she tries to keep the border crossing open with council clerk Vela.';
const reveal = 'Oran recognizes Iria, but she only finds his voice familiar. Keep Oran unnamed from her POV until the next scene.';
const style = 'Keep Iria direct in private and use nautical imagery sparingly.';
const charter = 'Iria tries to keep the border crossing open alongside council clerk Vela. Their promise to the ferrymen puts public duty and private trust in conflict. Leave the visitor’s reasons unresolved. Keep Iria direct in private.';
const opening = 'The clerk passed me the ledger. Someone in the corridor spoke just loudly enough for me to hear. I knew the voice, or thought I did. I turned back to the clerk.';
const idea = 'Let the council clerk quietly return an unsigned petition.';
const originalPath = 'previous-story/part-2.txt';
const archiveNames = ['world/01-rules.txt', 'style/02-author-note.txt', 'style/01-voice.txt', 'previous-story/part-11.txt', originalPath];
type Reading = { parts: { source: string; passages: { anchor: string; text: string }[] }[]; coverage: { complete: boolean } };
type Captured = { stage: string; input: { [key: string]: any; background?: Reading }; system: string; bytes: number; output: number };

async function provider(page: Page, mixed: boolean) {
  const captured: Captured[] = [];
  let hold: Promise<void> | undefined;
  let holdFocus: Promise<void> | undefined;
  let failAnchor = false;
  await page.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    if (!route.request().url().startsWith('https://api.venice.ai/api/v1/chat/completions')) return route.abort();
    const { messages, stream, max_tokens: output } = route.request().postDataJSON();
    expect(messages.map((message: { role: string }) => message.role)).toEqual(['system', 'user']);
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
      : (system.includes('Develop the story together') || system.includes('For this setup request')) ? 'brainstorm' : 'discuss';
    captured.push({ stage, input, system, bytes: Buffer.byteLength(route.request().postData()!), output });
    const firstAnchor = input.background?.parts?.[0]?.passages[0]?.anchor ?? 'Source1:P1';
    const dialogue = input.background?.parts?.find(part => part.passages.some(passage => passage.text.includes('optional original dialogue examples'))) ??
      input.background?.parts?.at(-1);
    const spoken = dialogue?.passages.filter(passage => passage.text.includes('The third inch') || passage.text.includes('Fair enough'));
    const voiceAnchors = spoken?.length ? spoken.map(passage => passage.anchor) : [firstAnchor];
    let content: unknown = { reply: 'The source can guide that change while leaving the new scene open.' };
    if (stage === 'plan') {
      if (hold) await hold;
      content = mixed ? {
        focus: ['world', 'characters', 'literary'],
        materials: [
          { source: 'Source6:P1–P16', types: ['character-guidance', 'example-prose'] },
          { source: 'Source6:P17–P83', types: ['world-reference'] },
        ],
      } : { focus: ['world'], materials: [{ source: 'Source1', types: ['world-rules'] }] };
    } else if (stage === 'focus') {
      if (holdFocus) await holdFocus;
      const observation = system.includes('pivotal choices') ? 'The promise binds the ferrymen to the council; a witnessed petition is the exception to the sound toll.'
        : system.includes('Distinguish aliases') ? 'Oran knows the agreement. Iria suspects a private obligation and speaks more directly alone.'
          : 'The crossing can test the cost of keeping a promise; the visitor’s motive is still open.';
      content = { observations: [{ text: observation, references: [firstAnchor] }] };
    } else if (stage === 'integrate') {
      const bad = failAnchor;
      failAnchor = false;
      content = { sections: mixed ? [
        { title: heading, description: 'Different registers under pressure', text: initialVoice, references: bad ? ['Source99:P1'] : voiceAnchors },
        { title: 'World and institutions', description: 'The cost of crossing', text: 'The ferrymen owe the council safe passage. Crossing costs a remembered sound unless a petition is witnessed.', references: [firstAnchor] },
        { title: themeTitle, description: 'A possibility', text: themeText, references: [] },
      ] : [{ title: 'World and institutions', description: 'The cost of crossing', text: 'Crossing costs a remembered sound.', references: [firstAnchor] }] };
    } else if (stage === 'brainstorm' && input.currentAuthor === 'Draft a Foundation for this story.') {
      content = { reply: 'A charter for the crossing.', changes: [{ kind: 'foundation', text: charter }] };
    } else if (stage === 'brainstorm' && input.currentAuthor === 'Draft the Opening scene for this story.') {
      content = { reply: 'I would start the scene at the ledger.', changes: [{ kind: 'opening', text: opening }] };
    } else if (stage === 'brainstorm' && input.currentAuthor === reveal) {
      content = { reply: 'One other option would be to let her place the voice immediately.' };
    } else if (stage === 'brainstorm' && input.currentAuthor?.startsWith('Change only Iria')) {
      content = { reply: 'We can sharpen just that sentence.', changes: [
        { kind: 'foundation', before: 'Keep Iria direct in private.', text: 'Keep Iria terse in private.' },
      ] };
    } else if (stage === 'brainstorm' && input.currentAuthor?.includes('waiver agreed')) {
      content = { reply: 'The clerk could give Iria a reason to act.', ideas: [{ target: null, text: idea, type: 'scene' }] };
    } else if (stage === 'brainstorm' && input.currentAuthor?.includes('warmer')) {
      const section = input.backgroundBrief.sections.find((item: { title: string }) => item.title === heading);
      content = { reply: 'That can bring out their contrast in a private scene.', ideas: [], changes: [{
        kind: 'background-brief', target: section.target, before: section.text, text: correction, references: section.references,
      }] };
    } else if (stage === 'brainstorm' && input.currentAuthor?.includes('supplement')) {
      content = { reply: 'I can record the rule as a supplement.', changes: [{ kind: 'background-supplement', text: 'Two signatures transfer the seal duty.' }] };
    } else if (stage === 'summary') content = { text: 'The author is refining the voices.' };
    else if (stage === 'memory') content = { notes: [] };
    else if (stage === 'foundation') content = { characters: Array.isArray(input.background) && input.background.some((part: Reading['parts'][number]) =>
      part.passages.some(passage => passage.text.includes('Iria'))) ? ['Iria', 'Oran', 'iria'] : [] };
    else if (stage === 'post') content = { reply: '', ideas: [], changes: [] };
    if (stream) return route.fulfill({ contentType: 'text/event-stream', body: [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Iria listened. Oran left the question open.' }, finish_reason: 'stop' }] })}\n\n`,
      'data: [DONE]\n\n',
    ].join('') });
    const reply = stage === 'plan' && mixed ? `\`\`\`json\n${JSON.stringify(content)}\n\`\`\`` : JSON.stringify(content);
    return route.fulfill({ json: { choices: [{ message: { content: reply, reasoning_content: 'hidden-fixture' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1701, completion_tokens: 122 }, cost: { diem: 0, usd: 0.00042 } } });
  });
  return { captured, hold: (value: Promise<void>) => { hold = value; }, holdFocus: (value: Promise<void>) => { holdFocus = value; },
    rejectAnchor: () => { failAnchor = true; } };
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
  await page.getByRole('button', { name: 'New story generator', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Create generator', exact: true }).click();
}
const memory = (page: Page) => page.getByRole('region', { name: 'Memory', exact: true });
const material = (page: Page) => memory(page).locator('.background-hub');
const insights = (page: Page) => dialog(page, 'Background insights (Brief)');
async function chooseMaterial(page: Page, view: 'Background' | 'Brief') {
  if (await insights(page).isVisible()) await insights(page).getByRole('button', { name: 'Back', exact: true }).click();
  if (!(await material(page).isVisible())) await memory(page).locator('.memory-disclosure > summary').filter({ hasText: 'Background & reference' }).click();
  if (view === 'Brief' && await button(page, 'View insights').isVisible()) await button(page, 'View insights').click();
}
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
async function openPaste(page: Page) {
  await button(page, '+ Add background').click();
  await button(page, 'Paste text').click();
}
async function referenceRoute(page: Page) {
  await button(page, 'Review material').click();
  await dialog(page, 'Use your material').getByRole('button', { name: 'Continue', exact: true }).click();
}
async function paste(page: Page, title: string, text: string) {
  await openPaste(page);
  await dialog(page, 'Paste text').getByLabel('Title').fill(title);
  await page.getByLabel('Background text').fill(text);
  await referenceRoute(page);
  if (await button(page, 'Add to background').isVisible()) await button(page, 'Add to background').click();
  else {
    await page.getByText('Advanced · add original text').click();
    await expect(button(page, 'Add originals to Background')).toBeDisabled();
    await page.getByRole('checkbox', { name: 'Add originals to story requests, sync and copies' }).check();
    await button(page, 'Add originals to Background').click();
  }
  await expect(button(page, '+ Add background')).toBeVisible();
}
async function brainstorm(page: Page, text: string) {
  const pane = page.getByTestId('coauthor-pane');
  await pane.getByLabel('Brainstorm draft').fill(text);
  await expect(pane.getByLabel('Brainstorm draft')).toHaveValue(text);
  await pane.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(pane.getByLabel('Brainstorm draft')).toHaveValue('');
  await expect(pane.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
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

test('mixed Background and Brief survive generator setup and reach first writing', async ({ page, context }, info) => {
  const mock = await provider(page, true);
  await setup(page, 'The Shoreward Archipelago');
  await button(page, 'Memory').click();
  await chooseMaterial(page, 'Background');
  await openPaste(page);
  await expect(dialog(page, 'Paste text')).toBeVisible();
  await page.keyboard.press('Escape');
  const geometry = await fixed(page);
  await capture(page, 'desktop-light-empty');
  const parts = await Promise.all(archiveNames.map(async name => [name, new Uint8Array(await readFile(new URL(`mirror-gates/${name}`, fixtures)))] as const));
  const zipped = zipSync(Object.fromEntries([...parts, ['.DS_Store', new Uint8Array([1])], ['__MACOSX/._part.txt', new Uint8Array([1])], ['notes.bin', new Uint8Array([1])]]));
  await button(page, '+ Add background').click();
  await button(page, 'Import files').click();
  await page.getByLabel('Text files or ZIP').setInputFiles({ name: 'mixed-originals.zip', mimeType: 'application/zip', buffer: Buffer.from(zipped) });
  const preview = dialog(page, 'Import files');
  await expect(preview.getByRole('listitem')).toHaveCount(5);
  expect((await preview.getByRole('listitem').allTextContents()).slice(0, 2).join(' ')).toMatch(/part-2\.txt.*part-11\.txt/);
  await preview.getByRole('button', { name: 'Move world/01-rules.txt up', exact: true }).click();
  await capture(page, 'desktop-light-import');
  await referenceRoute(page);
  await button(page, 'Add to background').click();
  const voice = await readFile(new URL('character-voices.txt', fixtures), 'utf8') + '\n\n' +
    Array.from({ length: 109 }, (_, index) => `Registry ${index + 1}. Ferrymen mark their shore in the first column. The names of the petitioners are recorded only if a witness agrees to sign.\n\n`).join('');
  await paste(page, 'Voice reference', voice);
  await expect(memory(page).getByText(/Large background.*6,/)).toBeVisible();
  expect(mock.captured).toEqual([]);
  expect(await fixed(page)).toEqual(geometry);
  mock.rejectAnchor();
  let releaseFocus!: () => void;
  mock.holdFocus(new Promise<void>(resolve => { releaseFocus = resolve; }));
  await button(page, 'Study background').click();
  await dialog(page, 'Study background').getByRole('button', { name: 'Analyze & review' }).click();
  const studying = dialog(page, 'Studying background');
  try {
    await expect(studying.getByRole('status')).toHaveText('3 readings in progress');
    await expect(studying.getByRole('listitem').filter({ hasText: 'In progress' })).toHaveCount(3);
    await expect(studying.getByRole('listitem').filter({ hasText: 'Done' })).toHaveCount(1);
    await expect.poll(() => mock.captured.map(item => item.stage)).toEqual(['plan', 'focus', 'focus', 'focus']);
    await capture(page, 'desktop-light-parallel-study');
  } finally { releaseFocus(); }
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
  expect(initial[0].system).toContain('a range within one source');
  for (const item of initial.slice(1, 4)) {
    expect(item.input.readingPlan.materials.map((material: { source: string }) => material.source)).toEqual([
      'Source6:P1–Source6:P16', 'Source6:P17–Source6:P83',
    ]);
  }
  expect(initial[1].system).toMatch(/obligations.*conditions, exceptions/);
  expect(initial[2].system).toContain('Distinguish observed speech and private thoughts from explicit author guidance and tentative suggestions');
  expect(initial[2].system).toContain('what each person knows, suspects or misunderstands');
  expect(initial[2].system).toContain('what changed, what prompted the change when known, and what endured');
  expect(initial[2].system).toContain('current emotional or relational state, and learned behavior or knowledge');
  expect(initial[3].system).toMatch(/unresolved mysteries.*fixed premises/);
  expect(initial[4].system).toContain('Keep grounded contrasts between individuals');
  expect(initial[4].input.focusedReadings.map((item: { observations: unknown[] }) => item.observations)).toEqual([
    [{ text: expect.stringContaining('witnessed petition'), references: ['Source1:P1'] }],
    [{ text: expect.stringContaining('private obligation'), references: ['Source1:P1'] }],
    [{ text: expect.stringContaining('motive is still open'), references: ['Source1:P1'] }],
  ]);
  expect(initial.every(item => item.output === 8192)).toBe(true);
  expect(initial[5].input.validationFeedback.errors[0].field).toBe('sections');
  expect(await review.locator('details[open]').count()).toBe(0);
  await capture(page, 'desktop-light-review');
  await review.getByText(heading, { exact: true }).click();
  await review.getByRole('button', { name: 'Voice reference · ¶4', exact: true }).click();
  await expect(dialog(page, 'Source passage').locator('blockquote')).toContainText('The third inch is in your report.');
  await button(page, 'Back to review').click();
  await dialog(page, 'Review background brief').getByRole('button', { name: 'Discuss', exact: true }).click();
  await page.getByLabel('Brainstorm draft').fill('What does the candidate get from the original dialogue?');
  await page.getByTestId('coauthor-pane').getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect.poll(() => mock.captured.find(item => item.stage === 'brainstorm')?.input.backgroundBriefCandidate?.status).toContain('Unaccepted');
  await expect.poll(() => mock.captured.find(item => item.stage === 'brainstorm')?.input.backgroundBrief).toBeUndefined();
  await button(page, 'Review Brief').click();
  await button(page, 'Accept brief').click();
  await expect(memory(page).getByText('Accepted Brief · v1')).toBeVisible();
  await page.getByLabel('App menu').click();
  await button(page, 'Diagnostics').click();
  const diagnostics = dialog(page, 'Action diagnostics');
  await diagnostics.getByRole('button', { name: /Background analysis/ }).click();
  await expect(diagnostics.getByText(/1,701 input · 122 output/).first()).toBeVisible();
  await expect(diagnostics.getByText(/Provider cost \(USD\).*\$0\.00042/).first()).toBeVisible();
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  await capture(page, 'desktop-light-accepted');
  await theme(page, 'Dark');
  await capture(page, 'desktop-dark-accepted');
  await chooseMaterial(page, 'Brief');
  await button(page, 'Discuss with Coauthor').click();
  await page.getByLabel('Brainstorm draft').fill('Let Iria become warmer when she speaks in private.');
  await page.getByTestId('coauthor-pane').getByRole('button', { name: 'Discuss', exact: true }).click();
  const proposal = page.locator('.proposal').filter({ hasText: 'Proposed brief change' });
  await expect(proposal).toContainText(correction);
  await expect(proposal).toContainText(initialVoice);
  await proposal.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(memory(page).getByText('Accepted Brief · v2')).toBeVisible();
  if (!(await insights(page).isVisible())) await chooseMaterial(page, 'Brief');
  await button(page, 'Regenerate…').click();
  await page.getByLabel('Comments (optional)').fill('Keep the audience distinction.');
  await button(page, 'Regenerate & review').click();
  await expect(review).toBeVisible();
  const regeneration = mock.captured.filter(item => item.stage === 'integrate').at(-1)!;
  expect(regeneration.input.previousBrief[0].text).toBe(correction);
  expect(regeneration.input.activeAuthorCorrections[0].text).toBe(correction);
  expect(regeneration.input.comments).toBe('Keep the audience distinction.');
  expect(regeneration.system).toContain('Preserve useful previous analysis and active author corrections, address regeneration comments');
  expect(fullText(regeneration.input.background!)).toEqual(exact);
  await expect(review.locator('.brief-comparison')).toContainText(correction);
  await expect(review.locator('.brief-comparison')).toContainText(initialVoice);
  await capture(page, 'desktop-dark-review');
  await expect(button(page, 'Accept brief')).toBeDisabled();
  await review.getByRole('checkbox').check();
  await button(page, 'Accept brief').click();
  await expect(memory(page).getByText('Accepted Brief · v3')).toBeVisible();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByLabel('App menu').click();
  await button(page, 'Diagnostics').click();
  await diagnostics.getByRole('button', { name: /Background analysis/ }).first().click();
  await diagnostics.getByRole('button', { name: 'Copy redacted' }).click();
  await expect(diagnostics.getByRole('status')).toHaveText('Copied');
  const redacted = await page.evaluate(() => navigator.clipboard.readText());
  expect(redacted).toContain('Editorial integration');
  expect(redacted).toContain('"costUsd": 0.00042');
  for (const privateText of [originalPath, 'Registry 109', themeText, initialVoice, correction, 'Keep the audience distinction.', inputKey, 'hidden-fixture']) {
    expect(redacted).not.toContain(privateText);
  }
  await diagnostics.getByRole('button', { name: 'Close dialog' }).click();
  const analysisCalls = mock.captured.filter(item => ['plan', 'focus', 'integrate'].includes(item.stage)).length;
  await memory(page).getByRole('button', { name: 'POV & agency', exact: true }).click();
  await page.getByLabel('Narrative voice').selectOption('shared-first');
  await expect(button(page, 'Iria')).toBeVisible();
  await expect(button(page, 'Oran')).toBeVisible();
  const namesRequest = mock.captured.find(item => item.stage === 'foundation')!;
  expect(namesRequest.input).toMatchObject({ foundation: '', backgroundBrief: { interpretation: expect.any(Array) }, background: expect.any(Array) });
  expect(namesRequest.system).toContain('Exclude forum handles');
  await expect(page.getByLabel('Character name')).toHaveCount(0);
  await capture(page, 'desktop-dark-pov-suggestions');
  await button(page, 'Iria').click();
  await page.getByLabel('Shared character').selectOption('Iria');
  await page.getByLabel('Limit narration to viewpoint knowledge').check();
  await button(page, 'Save partnership').click();
  await expect(dialog(page, 'POV & agency')).toHaveCount(0);
  await brainstorm(page, premise);
  await brainstorm(page, reveal);
  await expect(page.getByText('One other option would be to let her place the voice immediately.', { exact: true })).toBeVisible();
  await brainstorm(page, style);
  const foundationCard = await documentCard(page, 'Foundation');
  await button(page, 'Draft Foundation').click();
  await expect(foundationCard).toContainText(charter.slice(0, 100));
  const charterRequest = mock.captured.find(item => item.input.currentAuthor === 'Draft a Foundation for this story.')!;
  expect(charterRequest.system).toMatch(/durable charter.*confirmed premise/);
  await foundationCard.getByRole('button', { name: 'Accept Foundation' }).click();
  await foundationCard.getByRole('button', { name: 'Close Foundation' }).click();
  const openingCard = await documentCard(page, 'Opening');
  await button(page, 'Draft Opening').click();
  await expect(openingCard).toContainText(opening.slice(0, 100));
  const setupRequest = mock.captured.find(item => item.input.currentAuthor === 'Draft the Opening scene for this story.')!;
  expect(setupRequest.system).toMatch(/explicit author constraints.*preserve that asymmetry/);
  expect(setupRequest.input.workingDiscussion.filter((message: { speaker: string }) => message.speaker === 'author').map((message: { text: string }) => message.text))
    .toEqual(expect.arrayContaining([premise, reveal, style]));
  expect(setupRequest.input).not.toHaveProperty('foundation');
  expect(setupRequest.input).not.toHaveProperty('openingDraft');
  expect(setupRequest.input.narrativeAgreement).toMatchObject({ configuredAuthorViewpoint: 'Iria',
    voice: expect.stringContaining('same configured'), viewpointKnowledge: expect.stringContaining('Limit narration') });
  expect(fullText(setupRequest.input.background!)).toEqual(exact);
  expect(setupRequest.input.backgroundBrief.sections).toHaveLength(3);
  await openingCard.getByRole('button', { name: 'Accept Opening' }).click();
  await openingCard.getByRole('button', { name: 'Close Opening' }).click();
  await button(page, 'Memory').click();
  await expect(page.getByLabel('Saved Foundation', { exact: true })).toContainText(charter.slice(0, 200));
  await expect(page.getByLabel('Saved Opening', { exact: true })).toContainText(opening.slice(0, 200));
  await chooseMaterial(page, 'Background');
  await expect(memory(page).getByText('Accepted Brief · v3')).toBeVisible();
  await expect(memory(page).locator('.background-hub .card .warning')).toHaveCount(0);
  await brainstorm(page, 'Change only Iria’s private voice line.');
  const scoped = mock.captured.find(item => item.input.currentAuthor?.startsWith('Change only Iria'))!;
  expect(scoped.system).toMatch(/focused edit, preserve the rest/);
  expect(scoped.system).not.toContain('one complete Foundation proposal');
  await button(page, 'Accept memory change').click();
  await memory(page).getByRole('button', { name: 'Edit foundation', exact: true }).click();
  await button(page, 'direct edit').click();
  const documentEditor = dialog(page, 'Edit foundation');
  const foundationEditor = documentEditor.getByLabel('Foundation', { exact: true });
  const revisedCharter = charter.replace('Keep Iria direct in private.', 'Keep Iria terse in private.');
  await expect(foundationEditor).toHaveValue(revisedCharter);
  const departure = 'In this story the council waived the sound toll. The old obligation still matters to Iria.';
  const latestFoundation = revisedCharter + '\n\n' + departure;
  await foundationEditor.fill(latestFoundation);
  await expect(foundationEditor).toHaveValue(latestFoundation);
  await documentEditor.getByRole('button', { name: 'Save foundation' }).click();
  await expect(documentEditor).toBeHidden();
  await button(page, 'Close Foundation').click();
  await chooseMaterial(page, 'Background');
  await expect(memory(page).getByText('Accepted Brief · v3')).toBeVisible();
  await expect(memory(page).locator('.background-hub .card .warning')).toHaveCount(0);
  await capture(page, 'desktop-dark-foundation-accepted');
  await brainstorm(page, 'With the waiver agreed, what might the background brief suggest?');
  const downstream = mock.captured.find(item => item.input.currentAuthor?.includes('waiver agreed'))!;
  expect(downstream.input.foundation).toBe(latestFoundation);
  expect(downstream.input.openingDraft).toBe(opening);
  expect(downstream.input.backgroundBrief).toEqual(setupRequest.input.backgroundBrief);
  expect(fullText(downstream.input.background!)).toEqual(exact);
  const summaryReview = await generatorSummary(page);
  await summaryReview.getByRole('button', { name: 'Summarize & review' }).click();
  await expect.poll(() => mock.captured.find(item => item.stage === 'summary' &&
    item.input.discussion.some((message: { text: string }) => message.text.includes('waiver agreed')))?.input.historicalBackgroundGuide?.interpretation)
    .toContain(themeText);
  await summaryReview.getByRole('button', { name: 'Accept summary' }).click();
  await expect(button(page, 'Accept summary')).toHaveCount(0);
  await button(page, 'Ideas').click();
  await expect(page.getByRole('region', { name: 'Ideas', exact: true }).getByText(idea, { exact: true })).toBeVisible();
  await page.getByRole('region', { name: 'Ideas', exact: true }).getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(memory(page).getByText('Accepted Brief · v3')).toBeVisible();
  await button(page, 'Review & create story').click();
  await expect(page.getByRole('checkbox', { name: 'Include background and its accepted brief' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Include accepted Brainstorm summaries' })).toBeChecked();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('The Shoreward Archipelago');
  await button(page, 'Create independent story').click();
  await expect(page.locator('.app-title')).toHaveText('The Shoreward Archipelago');
  await expect(page.getByLabel('Story draft')).toBeVisible();
  await page.getByLabel('Story draft').fill('Iria asks Oran whether they can get away before dawn.');
  await page.locator('.story .submit').click();
  await expect(page.getByText('Iria listened. Oran left the question open.', { exact: true })).toBeVisible();
  await expect.poll(() => mock.captured.filter(item => item.stage === 'post').length).toBe(1);
  for (const item of mock.captured.filter(item => ['write', 'post'].includes(item.stage))) {
    expect(item.system).toContain('individual character voice');
    expect(item.system).toMatch(/timing for revelations and reserved actions/);
    expect(fullText(item.input.background!)).toEqual(exact);
    expect(item.input.foundation).toBe(latestFoundation);
    expect(item.input.narrativeAgreement.configuredAuthorViewpoint).toBe('Iria');
    expect(item.input.backgroundBrief.status).toBe('Accepted for current background.');
    expect(item.input.backgroundBrief.sections.map((section: { title: string }) => section.title)).toEqual([heading, 'World and institutions', themeTitle]);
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
  await expect(page.getByTestId('coauthor-pane')).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  await button(page, 'Memory').click();
  await chooseMaterial(page, 'Background');
  await expect(memory(page).getByText('Accepted Brief · v3')).toBeVisible();
  await chooseMaterial(page, 'Brief');
  await insights(page).getByText('From you · retained corrections', { exact: true }).click();
  await expect(insights(page).getByText(correction, { exact: false })).toBeVisible();
  await chooseMaterial(page, 'Background');
  await memory(page).getByRole('button', { name: /^Voice reference/ }).click();
  await page.getByLabel('Original text').fill('A new stylistic example.');
  await button(page, 'Save part').click();
  await expect(memory(page).getByText(/Some source material changed or was removed/)).toBeVisible();
  await chooseMaterial(page, 'Brief');
  await insights(page).locator('summary').getByText(heading, { exact: true }).click();
  const earlier = insights(page).getByRole('button', { name: 'Earlier source passage', exact: true });
  await expect(earlier).toHaveCount(2);
  await expect(earlier.first()).toBeDisabled();
  await capture(page, 'desktop-dark-source-changed');
  await context.setOffline(false);
  await chooseMaterial(page, 'Background');
  await brainstorm(page, 'What guidance still applies from the earlier brief?');
  const afterEdit = mock.captured.find(item => item.input.currentAuthor?.includes('guidance still applies'))!;
  expect(afterEdit.input.backgroundBrief).toMatchObject({ status: expect.stringContaining('changed or were removed'),
    sections: [{ title: 'World and institutions' }], authorCorrections: [{ text: correction }],
  });
  expect(afterEdit.input.backgroundBrief.analyzedRanges).toHaveLength(5);
  expect(fullText(afterEdit.input.background!)).toEqual([...exact.slice(0, -1), 'A new stylistic example.']);
  await expect(page.getByText('Reduced background coverage in a recent request.')).toHaveCount(0);
  await button(page, 'Library').click();
  await page.locator('.shelf').filter({ has: page.getByRole('heading', { name: 'Reusable story generators', exact: true }) })
    .getByRole('button', { name: 'The Shoreward Archipelago', exact: true }).click();
  if (!(await material(page).isVisible())) await button(page, 'Memory').click();
  await chooseMaterial(page, 'Background');
  await expect(memory(page).getByText('Accepted Brief · v3')).toBeVisible();
  await button(page, 'Review & create story').click();
  await page.getByRole('checkbox', { name: 'Include background and its accepted brief' }).uncheck();
  await page.getByLabel('Title', { exact: true }).fill('The independent blank story');
  await button(page, 'Create independent story').click();
  await page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name: 'Brainstorm' }).click();
  if (!(await material(page).isVisible())) await button(page, 'Memory').click();
  await chooseMaterial(page, 'Background');
  await expect(memory(page).getByText('No background yet')).toBeVisible();
  await chooseMaterial(page, 'Brief');
  await expect(memory(page).getByText('Optional study of the material saved in Background.', { exact: true })).toBeVisible();
});

test('Background stays inside the phone workspace and append or cancellation preserve the accepted Brief', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4197', hasTouch: true, viewport: { width: 390, height: 780 } });
  const page = await context.newPage();
  const mock = await provider(page, false);
  await page.setViewportSize({ width: 390, height: 780 });
  await setup(page, 'Phone background');
  await expect(page.locator('.app-header').getByRole('button', { name: 'Review & create story', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory', exact: true }).click();
  await chooseMaterial(page, 'Background');
  const geometry = await fixed(page);
  await openPaste(page);
  await dialog(page, 'Paste text').getByLabel('Title').fill('Rules only');
  await page.getByLabel('Background text').fill('The mirrors cost one sound.');
  expect(mock.captured).toEqual([]);
  await referenceRoute(page);
  await expect(button(page, 'Study first')).toBeVisible();
  await capture(page, 'phone-390-light-study-action');
  await button(page, 'Study first').click();
  expect(mock.captured).toEqual([]);
  await dialog(page, 'Study background').getByRole('button', { name: 'Analyze & review' }).click();
  await expect(dialog(page, 'Review background brief')).toBeVisible();
  expect(mock.captured.map(item => item.stage)).toEqual(['plan', 'focus', 'integrate']);
  expect(mock.captured[1].system).toContain('For rules without characters or prose, leave voice open and cover the rules, costs and exceptions');
  await capture(page, 'phone-390-light-review');
  await button(page, 'Accept brief').click();
  await capture(page, 'phone-390-light');
  await theme(page, 'Dark');
  await capture(page, 'phone-390-dark');
  expect(await fixed(page)).toEqual(geometry);
  await page.setViewportSize({ width: 320, height: 720 });
  await capture(page, 'phone-320-dark');
  await chooseMaterial(page, 'Background');
  await paste(page, 'Long note', 'x'.repeat(24_000));
  await expect(memory(page).getByText(/Large background/)).toBeVisible();
  await expect(memory(page).getByText(/New background material has not been analyzed/)).toHaveCount(1);
  await theme(page, 'Light');
  await capture(page, 'phone-320-light-large');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await openPaste(page);
  await page.getByLabel('Background text').focus();
  await page.setViewportSize({ width: 320, height: 430 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
  await expect(page.getByLabel('App menu')).toBeHidden();
  await page.getByLabel('Background text').fill('Draft while the keyboard is open.');
  await expect(page.getByLabel('Background text')).toBeFocused();
  await button(page, 'Review material').scrollIntoViewIfNeeded();
  await expect(button(page, 'Review material')).toBeInViewport();
  await capture(page, 'phone-320-light-keyboard');
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'closed');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 430 });
  const short = await fixed(page);
  await chooseMaterial(page, 'Background');
  await expect(memory(page).getByText(/New background material has not been analyzed/)).toHaveCount(1);
  expect(await fixed(page)).toEqual(short);
  await page.setViewportSize({ width: 320, height: 720 });
  await capture(page, 'phone-320-light-unread-source');
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Coauthor', exact: true }).click();
  await brainstorm(page, 'How do the rules and the new material work together?');
  const appended = mock.captured.find(item => item.input.currentAuthor?.includes('new material work'))!;
  expect(appended.input.background!.coverage.complete).toBe(true);
  expect(fullText(appended.input.background!)).toEqual(['The mirrors cost one sound.', 'x'.repeat(24_000)]);
  expect(appended.input.backgroundBrief).toMatchObject({ status: expect.stringContaining('has not been analyzed'), analyzedRanges: ['Source1:P1'],
    sections: [{ title: 'World and institutions', references: ['Source1:P1'] }],
  });
  expect(mock.captured.filter(item => item.stage === 'plan')).toHaveLength(1);
  await page.getByRole('navigation', { name: 'Panes' }).getByRole('button', { name: 'Memory', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 430 });
  await chooseMaterial(page, 'Background');
  await chooseMaterial(page, 'Brief');
  await button(page, 'Regenerate…').click();
  await expect(dialog(page, 'Regenerate background brief')).toContainText('The accepted brief stays in use');
  await expect(button(page, 'Regenerate & review')).toBeVisible();
  expect(mock.captured.filter(item => item.stage === 'plan')).toHaveLength(1);
  await dialog(page, 'Regenerate background brief').getByRole('button', { name: 'Cancel', exact: true }).click();
  await chooseMaterial(page, 'Brief');
  let release!: () => void;
  mock.hold(new Promise(resolve => { release = resolve; }));
  if (!(await insights(page).isVisible())) await chooseMaterial(page, 'Brief');
  await button(page, 'Regenerate…').click();
  await expect(dialog(page, 'Regenerate background brief')).toBeVisible();
  expect(mock.captured.filter(item => item.stage === 'plan')).toHaveLength(1);
  await button(page, 'Regenerate & review').click();
  await expect.poll(() => mock.captured.filter(item => item.stage === 'plan').length).toBe(2);
  await button(page, 'Cancel analysis').click();
  release();
  await expect(dialog(page, 'Studying background')).toHaveCount(0);
  await expect(button(page, 'Review Brief')).toHaveCount(0);
  await chooseMaterial(page, 'Brief');
  await expect(insights(page).getByText('World and institutions', { exact: true })).toBeVisible();
  await chooseMaterial(page, 'Background');
  expect(await fixed(page)).toEqual(short);
  await context.close();
});
