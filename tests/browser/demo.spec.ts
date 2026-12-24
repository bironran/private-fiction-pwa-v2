import { expect, test, type Locator } from '@playwright/test';

const endpoints = {
  writing: [
    'An actor posing as a statesman', 'glitch in Pheano’s performance', 'Southern Canyons',
    'Wait for the shouting', 'The Martian misses it', 'Penny notices the slip',
    'Now the Martian steps back', 'Penny changes the route home', 'Save it for later',
    'Write the story. Talk about the story.',
  ],
  'story-builder': [
    '3,307 words of background', 'Choose Continue the story', 'In public, a statesman',
    'A missing population', 'She has proof', 'Keep the fact that Evie', 'secret is now in Memory',
    'an actor’s eye', 'Foundation saved', 'back to the theatre', 'Save the opening separately',
    'The summary keeps the plan', 'accepted summary', 'What story would you continue?',
  ],
  'story-builder-premise': [
    'The phone has no cord', 'Nothing has been sent yet', 'Mara cut the cord', 'imitation of a gull',
    'Keep the knock', 'One detail saved', 'Sketch gives you', 'Ask about her father',
    'Read the questions', 'For Nell, a single tap', 'Keep the details', 'a shared history',
    'Keep the call a mystery', 'Foundation saved',
    'The draft gives the secret away', 'Give Nell something', 'Read the directions', 'Now Nell can speak for herself',
    'Save the opening separately', 'The chat stays here', 'How will Mara answer her sister?', 'Now Nell recognizes Mara.',
  ],
};

function fullyVisible(locator: Locator) {
  return locator.evaluate(mark => {
    const pane = mark.closest('.reading')!.getBoundingClientRect();
    return Array.from(mark.getClientRects()).every(box => box.top >= pane.top && box.bottom <= pane.bottom);
  });
}

for (const id of ['writing', 'story-builder-premise', 'story-builder'] as const) {
  test(`standalone demo ${id} visits every chapter and exposes the evidence without storing data`, async ({ page, context }) => {
    const requests: string[] = [], errors: string[] = [];
    context.on('request', request => requests.push(new URL(request.url()).pathname));
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/demo/#${id}`);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    const select = page.getByLabel('Go to chapter');
    await expect(select.locator('option')).toHaveCount(endpoints[id].length);
    for (const [index, caption] of endpoints[id].entries()) {
      await select.selectOption(String(index));
      await expect(page.locator('#caption')).toContainText(caption);
      const notes = page.locator('#caption button');
      for (const [note, button] of (await notes.all()).entries()) {
        await expect(button.locator('b')).toHaveText(String(note + 1));
        await button.click();
        const proof = page.getByRole('dialog');
        await expect(proof.locator(`mark[data-n="${note + 1}"]`).first()).toBeVisible();
        await proof.getByRole('button', { name: 'Back to demo' }).click();
      }
    }
    if (id === 'story-builder-premise') {
      await expect(page.locator('#credit')).toContainText('Scripted example');
      await expect(page.locator('#credit')).not.toContainText('gemma');
    } else {
      await expect(page.locator('#credit')).toContainText('google-gemma-4-31b-it');
      await expect(page.locator('#credit')).toContainText(id === 'writing' ? '$0.02–$0.05' : '$0.01–$0.02');
    }
    await expect(page.getByRole('link', { name: /Start your own story/ })).toHaveAttribute('href', '../');
    expect(await page.evaluate(async () => ({
      databases: await indexedDB.databases(), caches: await caches.keys(),
      local: localStorage.length, session: sessionStorage.length, cookies: document.cookie,
      workers: (await navigator.serviceWorker.getRegistrations()).length,
    }))).toEqual({ databases: [], caches: [], local: 0, session: 0, cookies: '', workers: 0 });
    expect(errors).toEqual([]);
    expect(requests.sort()).toEqual(['', 'demo.css', 'material.js', 'player.js', 'script.js'].map(file => '/demo/' + file).sort());
    await page.reload();
    await expect(select).toHaveValue('0');
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}

test('standalone demo keyboard, pause, replay and switching demos', async ({ page }) => {
  await page.clock.install();
  await page.goto('/demo/');
  await page.getByRole('button', { name: /Write together/ }).click();
  await expect(page).toHaveURL(/#writing$/);
  await page.getByRole('dialog').getByRole('button', { name: /Discuss the slip/ }).click();
  await page.clock.fastForward(1500);
  const draft = page.locator('[data-draft="chat"]');
  await expect(draft).toContainText("Let's have Pheano");
  await page.getByRole('button', { name: 'Ⅱ Pause' }).click();
  const partial = await draft.textContent();
  await page.clock.fastForward(1000);
  await expect(draft).toHaveText(partial!);
  await page.locator('#advance').press('Enter');
  await page.clock.fastForward(12_000);
  await expect(page.getByLabel('Go to chapter')).toHaveValue('1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#advance').press('Space');
  await expect(page.getByLabel('Go to chapter')).toHaveValue('2');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByLabel('Go to chapter')).toHaveValue('1');
  await page.keyboard.press('Backspace');
  await expect(page.getByLabel('Go to chapter')).toHaveValue('0');
  await page.getByRole('button', { name: /Auto-play/ }).click();
  await page.clock.fastForward(110_000);
  await expect(page.getByRole('link', { name: /Start your own story/ })).toBeVisible();
  await page.getByRole('button', { name: /Replay/ }).click();
  await expect(page.getByLabel('Go to chapter')).toHaveValue('0');
  await page.getByRole('button', { name: 'All demos' }).click();
  await expect(page.locator('dialog .pick')).toHaveCount(3);
  await page.getByRole('button', { name: /Start with one line/ }).click();
  await expect(page).toHaveURL(/#story-builder-premise$/);
  await expect(page.getByRole('heading', { name: 'A call on a cut line' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'All demos' }).click();
  await page.getByRole('button', { name: /Start with background/ }).click();
  await expect(page).toHaveURL(/#story-builder$/);
  await expect(page.getByRole('heading', { name: 'From a book to an opening' })).toBeVisible();
});

test('standalone demo can jump directly to the character sketch and rewind the save', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/demo/#story-builder-premise');
  await page.getByRole('button', { name: 'Jump to character sketch' }).click();
  const chapters = page.getByLabel('Go to chapter');
  await expect(chapters).toHaveValue('6');
  await expect(page.locator('[data-act="sketchOptions"]')).toBeVisible();
  await chapters.selectOption('11');
  await expect(page.locator('.passage-tile')).toContainText('Mara and Nell on foggy nights');
  await page.locator('#advance').press('ArrowLeft');
  await expect(chapters).toHaveValue('10');
  await expect(page.locator('[data-act="savePassage"]')).toBeVisible();
  await expect(page.locator('[data-act="undoBackground"]')).toHaveCount(0);
  await chapters.selectOption('6');
  await expect(page.locator('.passage-tile')).toHaveCount(0);
  await expect(page.locator('[data-copy="sketchReply"]')).toHaveCount(0);
});

test('standalone demo carries the selected fact, character passage and accepted opening into Writing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/demo/#story-builder-premise');
  await page.getByRole('dialog').getByRole('button', { name: /Sketch a premise/ }).click();
  const next = page.locator('#advance');
  const chat = page.locator('.chat .reading');
  await expect(page.locator('[data-draft="chat"]')).toContainText('The disconnected phone');
  await expect(chat.locator('.message')).toHaveCount(0);
  await next.press('Enter');
  await expect(chat).toContainText('Mara cut the cord herself');
  await next.click();
  await next.click();
  await expect(page.locator('.note-choice[aria-pressed="true"]')).toContainText('secret knock');
  await expect(page.locator('.note-choice[aria-pressed="false"]')).toContainText('gull');
  await next.click();
  await expect(page.locator('.notes-count')).toContainText('1 saved · 1 to review');
  const draft = page.locator('[data-draft="chat"]');
  await next.click();
  await expect(draft).toContainText('a gesture, a way of speaking and a private ambition');
  await expect(page.locator('[data-act="sketchOptions"]')).toBeVisible();
  await next.click();
  await expect(page.getByRole('textbox', { name: 'Who?' })).toHaveText('Mara');
  await expect(page.locator('.facet[aria-checked="true"]')).toHaveCount(2);
  await expect(page.locator('.facet[aria-checked="false"]')).toContainText('wear on watch');
  await next.click();
  await expect(draft).toHaveText('What does Mara still do the way her father taught her? How did she comfort Nell after a fight?');
  await expect(chat).not.toContainText('comfort Nell');
  await next.click();
  await expect(chat).toContainText('Never trust the sky enough to use ink');
  await expect(chat).toContainText('Mara always tapped back once');
  await expect(chat.locator('[data-act="saveSketch"]')).toBeVisible();
  await expect(page.locator('.passage-tile')).toHaveCount(0);
  await next.click();
  await expect(page.getByRole('textbox', { name: 'Passage title' })).toHaveText('Mara and Nell on foggy nights');
  const passage = page.getByRole('textbox', { name: 'Passage', exact: true });
  await expect(passage).toContainText('Even after a fight');
  await expect(passage).toContainText('click of its brass cap');
  await expect(passage).not.toContainText('new keepers');
  const savedSketch = (await passage.textContent())!;
  await expect(page.locator('[data-act="savePassage"]')).toBeVisible();
  await next.click();
  await expect(page.locator('.passage-tile')).toContainText('Mara and Nell on foggy nights');
  await expect(chat.locator('[data-act="undoBackground"]')).toBeVisible();
  await next.click();
  await expect(chat.getByRole('button', { name: 'Accept Foundation' })).toBeVisible();
  await next.click();
  await expect(chat.locator('.doc-status')).toHaveText('Saved');
  await next.click();
  await expect(chat.locator('.opening')).toContainText('used as children');
  await next.click();
  await expect(chat.getByRole('button', { name: 'Use feedback in Revise' })).toBeVisible();
  await next.click();
  await expect(page.locator('[data-draft="chat"]')).toContainText('Cut the childhood explanation');
  await next.click();
  const opening = chat.locator('.opening');
  await expect(opening).toContainText('You said you’d keep looking.');
  await expect(opening).not.toContainText('used as children');
  const revised = (await opening.textContent())!;
  await next.click();
  await expect(chat.locator('.doc-status')).toHaveText('Saved');
  await next.click();
  await expect(page.locator('.material')).toContainText('Remembered details');
  await expect(page.locator('.material')).toContainText('Background & Brief');
  await expect(page.locator('.material')).toContainText('Mara and Nell on foggy nights');
  await expect(page.locator('.material')).not.toContainText('impression of a gull');
  await next.click();
  await expect(page.locator('.story .turn')).toHaveCount(1);
  await expect(page.locator('.story .turn')).toHaveText(revised);
  await expect(chat.locator('.message')).toHaveCount(0);
  await next.click();
  await expect(page.locator('.story .own')).toContainText('With the brass cap of her father’s yellow pencil, Mara tapped the mouthpiece once.');
  const turns = page.locator('.story .turn');
  await expect(turns).toHaveCount(2);
  await expect(turns.first()).toHaveText(revised);
  await expect(turns.last()).toContainText('Still using Dad’s pencil?');
  await expect(turns.last()).toContainText('Some of it.');
  await page.getByRole('button', { name: 'Brainstorm', exact: true }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).last().click();
  await expect(page.locator('.material')).toContainText('secret knock');
  await expect(page.locator('.material [data-copy="savedSketch"]')).toHaveText(savedSketch);
  await expect(page.locator('.material')).not.toContainText('impression of a gull');
});

test('standalone demo capture stays seekable through approval and independent creation', async ({ page }) => {
  await page.goto('/demo/?demo=story-builder-premise&capture=1');
  const result = await page.evaluate(() => {
    const { replay } = window as unknown as { replay: {
      total: number; at(ms: number): number; cues: { start: number; duration: number; button?: string }[];
    } };
    const sequence: string[] = [];
    for (const cue of replay.cues) {
      replay.at(cue.start + cue.duration / 2);
      if (cue.button) {
        const control = document.querySelector<HTMLElement>('[data-act="' + cue.button + '"]');
        if (!control?.getBoundingClientRect().width) throw new Error('Missing control ' + cue.button);
        sequence.push(control.innerText);
      }
    }
    replay.at(replay.total);
    const opening = () => document.querySelector('.story .turn')?.textContent;
    const saved = opening();
    replay.at(0);
    const reset = !opening() && !!document.querySelector('.start');
    replay.at(replay.total);
    return { sequence, reset, saved, repeated: opening() };
  });
  expect(result.sequence).toEqual([
    'Sketch a premise', 'Discuss', 'Discuss', expect.stringMatching(/^Organize notes\b/), expect.stringContaining('secret knock'),
    'Save selected (1)', '← Back', 'Sketch', 'Sketch options', 'Tailor with AI', expect.stringContaining('wear on watch'),
    'Use selected', 'Discuss', 'Save to Background', 'Save passage', expect.stringContaining('Foundation'), 'Draft Foundation', 'Accept Foundation',
    'Close Foundation', expect.stringContaining('Opening'), 'Draft Opening', 'Discuss', 'Discuss',
    'Use feedback in Revise', 'Replace directions', 'Edit', 'Accept Opening', 'Close Opening',
    'Review & create story', 'Create independent story', 'Write',
  ]);
  expect(result.reset).toBe(true);
  expect(result.saved).toContain('You said you’d keep looking.');
  expect(result.repeated).toBe(result.saved);
});

test.describe('standalone demo touch layout', () => {
  test.use({
    viewport: { width: 360, height: 800 }, colorScheme: 'dark',
    reducedMotion: 'reduce', isMobile: true, hasTouch: true,
  });

  test('follows both Story Builder paths at phone size', async ({ page }) => {
    for (const id of ['story-builder-premise', 'story-builder'] as const) {
      const total = endpoints[id].length;
      await page.goto('/demo/#' + id);
      await page.keyboard.press('Escape');
      const chapters = page.getByLabel('Go to chapter');
      for (let i = 0; i < total; i++) {
        await chapters.selectOption(String(i));
        await expect(page.locator('#advance')).toBeInViewport();
        await expect(page.locator('.pane:visible')).toHaveCount(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await expect(page.locator('.story')).toContainText(id === 'story-builder' ? 'Penny left the jug' : 'Still using Dad’s pencil?');
    }
  });

  test('shows Southern Canyons, the renewed cue, Instruction and the activated idea', async ({ page }) => {
    await page.goto('/demo/#writing');
    await page.keyboard.press('Escape');
    const chapters = page.getByLabel('Go to chapter');
    await chapters.selectOption('2');
    const story = page.locator('.story .reading');
    for (const phrase of ['Southern Canyons', 'Lorenzo felt the glitch.', 'The briefing notes', 'explicitly omitted any specific geographic clusters']) {
      expect(await fullyVisible(story.locator('mark').filter({ hasText: phrase }))).toBe(true);
    }
    await page.locator('#mobile').getByRole('button', { name: /Coauthor/ }).click();
    await expect(page.locator('.chat mark').getByText('just a small slip')).toBeInViewport();
    await chapters.selectOption('3');
    await expect(page.locator('.chat mark').getByText('start shouting')).toBeInViewport();
    await chapters.selectOption('5');
    await expect(story.locator('mark').getByText('She had seen the slip')).toBeInViewport();
    await chapters.selectOption('6');
    await expect(story.locator('mark').getByText('slowly, deliberately stepped back')).toBeInViewport();
    await page.locator('#mobile').getByRole('button', { name: /Coauthor/ }).click();
    await expect(page.locator('.chat mark').getByText('the Martian will step back')).toBeInViewport();
    await chapters.selectOption('7');
    const reminder = story.locator('.direction aside');
    await expect(reminder).toContainText('No dialogue.');
    await expect(reminder).toBeInViewport();
    await expect(story.locator('mark').getByText('She touched the control for the long way down.')).toBeInViewport();
    await chapters.selectOption('8');
    await expect(page.locator('.chat .label')).toHaveText('Later');
    await chapters.selectOption('9');
    await expect(story.locator('mark').getByText('office of Gerald Pheano')).toBeInViewport();
    await page.locator('#mobile').getByRole('button', { name: /Coauthor/ }).click();
    await expect(page.locator('.chat .label')).toHaveText('Now · Active in Writing');
  });
});

test('standalone demo route stays independent with an installed app worker', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const precache = await page.evaluate(async () => (await Promise.all(
    (await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(r => new URL(r.url).pathname)),
  )).flat());
  expect(precache.some(path => path.includes('/demo/'))).toBe(false);
  const demo = await context.newPage();
  await demo.goto('/demo/#story-builder');
  await expect(demo.getByRole('heading', { name: 'From a book to an opening' })).toBeVisible();
  await context.setOffline(true);
  await expect(demo.reload()).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Create vault' })).toBeVisible();
});
