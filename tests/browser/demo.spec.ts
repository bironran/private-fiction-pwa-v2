import { expect, test, type Locator } from '@playwright/test';

const endpoints = {
  writing: [
    'An actor posing as a statesman', 'glitch in Pheano’s performance', 'Southern Canyons',
    'Wait for the shouting', 'The Martian misses it', 'Penny notices the slip',
    'Now the Martian steps back', 'Penny changes the route home', 'Save it for later',
    'Write the story. Talk about the story.',
  ],
  'story-builder': [
    '3,307 words of background', 'Choose to continue the story', 'In public, a statesman',
    'A missing population', 'She has proof', 'An actor’s eye', 'back to the theatre',
    'Accept the summary', 'What story would you continue?',
  ],
};

function fullyVisible(locator: Locator) {
  return locator.evaluate(mark => {
    const pane = mark.closest('.reading')!.getBoundingClientRect();
    return Array.from(mark.getClientRects()).every(box => box.top >= pane.top && box.bottom <= pane.bottom);
  });
}

for (const id of ['writing', 'story-builder'] as const) {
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
    await expect(page.locator('#credit')).toContainText('google-gemma-4-31b-it');
    await expect(page.locator('#credit')).toContainText(id === 'writing' ? '$0.02–$0.05' : '$0.01–$0.02');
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
  await page.getByRole('button', { name: /Build a story/ }).click();
  await expect(page).toHaveURL(/#story-builder$/);
  await expect(page.getByRole('heading', { name: 'From a book to an opening' })).toBeVisible();
});

test.describe('standalone demo touch layout', () => {
  test.use({
    viewport: { width: 360, height: 800 }, colorScheme: 'dark',
    reducedMotion: 'reduce', isMobile: true, hasTouch: true,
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
