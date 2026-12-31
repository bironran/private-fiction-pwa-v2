import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const baseUrl = 'http://127.0.0.1:4197';
const playerUrl = 'https://www.youtube-nocookie.com/embed/';
const watchUrl = 'https://www.youtube.com/watch?v=';
const builder = ['Story Builder workflow (v2.3)', 'UpbN0PZcRMo', 'Story Builder'] as const;
const [builderTitle, builderId, builderChapter] = builder;
const builderDescription = 'A disconnected phone rings. Watch a secret knock go from a suggestion in chat to the opening lines of a lighthouse mystery.';
const films = [
  ['Meet your AI coauthor', 'a-Ooq5RODeE', 'Meet your Coauthor'],
  ['Save it for the right moment', 'RZmfxCyYjOs', 'Ideas and situations'],
  ['Explore possibilities together', 'hWnG1Aa7j6k', 'Brainstorm'],
  builder,
  ['Return to a world you love', 'LAmrR6IonA0', 'Foundation and memory'],
] as const;
const password = 'synthetic showcase vault';
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const play = (page: Page, title: string) => page.getByRole('button', { name: `Play ${title}`, exact: true });
const player = (page: Page, title: string) => page.getByRole('dialog', { name: title, exact: true });
const guide = (page: Page) => page.getByRole('dialog', { name: 'Guide', exact: true });

async function openDemo(page: Page, link: ReturnType<Page['getByRole']>, demo: string) {
  const opened = page.waitForEvent('popup');
  await link.click();
  const popup = await opened;
  await expect(popup).toHaveURL(baseUrl + '/demo/#' + demo);
  await expect(popup.getByRole('dialog')).toBeVisible();
  const intro = demo === 'writing' ? 'Inside the briefing room' :
    demo === 'story-builder' ? 'From a book to an opening' : 'A call on a cut line';
  await expect(popup.getByRole('heading', { name: intro, exact: true })).toBeVisible();
  await popup.close();
  await page.bringToFront();
}

async function interceptPlayback(context: BrowserContext) {
  const requests: { url: string; referrer?: string }[] = [];
  let blocked = false;
  await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, async route => {
    const request = route.request();
    requests.push({ url: request.url(), referrer: (await request.allHeaders()).referer });
    if (blocked || !request.url().startsWith(playerUrl)) return route.abort();
    await route.fulfill({ contentType: 'text/html', body: '<p>Intercepted video player</p>' });
  });
  return { requests, block: () => { blocked = true; } };
}

async function createVault(page: Page) {
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await page.getByLabel('Confirm passphrase').fill(password);
  await press(page, 'Create vault');
  await expect(page.getByRole('heading', { name: 'Welcome to Private Fiction' })).toBeVisible();
}

async function openGuide(page: Page) {
  await page.getByLabel('App menu').click();
  await press(page, 'Guide');
}

async function checkBuilderChapter(page: Page) {
  const reading = guide(page).locator('.guide-content');
  await expect(reading.getByRole('heading', { name: builderChapter, exact: true })).toBeFocused();
  await expect(reading.locator(':scope > p').first()).toHaveText('The disconnected phone in a lighthouse starts to ring.');
  await expect(reading.locator('.showcase-video + h4').first()).toHaveText('Begin with a question');
  await expect(reading.getByRole('heading', { level: 4 })).toHaveText([
    'Begin with a question', 'Choose what to keep', 'Sketch a character', 'Save the plan and the prose separately',
    'Start an independent story', 'Optional tools and other starting points',
  ]);
  await expect(reading).toContainText('Save to Background');
  await expect(reading).toContainText('Save passage');
  await expect(reading).toContainText('Jump to character sketch');
  await expect(reading.getByRole('button', { name: /^Play / })).toHaveCount(1);
  await expect(reading.getByRole('link', { name: /Planning stories and creating characters/ }))
    .toHaveAttribute('href', '/about/story-builder/');
}

test('public showcase opens only the selected video under the Hosting policy', async ({ page, context }, testInfo) => {
  const { requests, block } = await interceptPlayback(context);
  const firebase = JSON.parse(await readFile(new URL('../../firebase.json', import.meta.url), 'utf8')) as typeof import('../../firebase.json');
  const policy = Object.fromEntries(firebase.hosting.headers[0].headers.map(({ key, value }) => [key.toLowerCase(), value]));
  await page.route(`${baseUrl}/discover-test?private-path-fixture=1`, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), ...policy } });
  });
  await page.setViewportSize({ width: 1280, height: 1060 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/discover-test?private-path-fixture=1');
  const showcase = page.getByRole('region', { name: 'Discover Private Fiction' });
  for (const [label, path] of [
    ['About Private Fiction', '/about/'], ['Keeping control of your character', '/about/character-agency/'],
    ['How story memory works', '/about/story-memory/'], ['Planning stories and creating characters', '/about/story-builder/'],
  ]) {
    const link = showcase.getByRole('link', { name: `${label} (opens in a new tab)`, exact: true });
    await expect(link).toHaveAttribute('href', path);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  const filmButtons = showcase.getByRole('button', { name: /^Play / });
  await expect(filmButtons).toHaveCount(films.length);
  for (const [index, [name]] of films.entries()) {
    await expect(filmButtons.nth(index)).toHaveAccessibleName(`Play ${name}`);
  }
  const builderCard = play(page, builderTitle);
  await expect(builderCard).toContainText(builderDescription);
  await expect(builderCard).toContainText('1:35');
  await expect(builderCard.locator('img')).toHaveAttribute('src', '/showcase/story-builder.webp');
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf8');
  for (const id of ['writing', 'story-builder']) expect(readme).toContain('https://private-fiction.top/demo/#' + id + ')');
  expect(readme).toContain('[Try the interactive demos in beta](https://private-fiction.top/beta/demo/)');
  expect(readme).toContain('[Start with one line (beta)](https://private-fiction.top/beta/demo/#story-builder-premise)');
  expect(readme).toContain(`<a href="${watchUrl + builderId}"><img src="public/showcase/story-builder.webp" width="200" alt="Watch ${builderTitle} on YouTube"></a> | **${builderTitle}** · Story Builder · 1:35<br>${builderDescription}`);
  await expect(showcase.getByRole('link', { name: 'Visit our YouTube channel' })).toHaveAttribute('href',
    'https://www.youtube.com/channel/UCykh7lxqaqxYbytBXPHyNIw/');
  await expect(page.getByRole('button', { name: 'Create vault' })).toBeEnabled();
  await expect(page.locator('iframe, link[rel="preconnect"], link[rel="dns-prefetch"]')).toHaveCount(0);
  await expect(page.getByLabel('API key', { exact: true })).toHaveCount(0);
  await openDemo(page, showcase.getByRole('link', { name: /Try the writing demo.*new tab/ }), 'writing');
  await openDemo(page, showcase.getByRole('link', { name: /Try Story Builder.*new tab/ }), 'story-builder-premise');
  await openDemo(page, showcase.getByRole('link', { name: /Try the background demo.*new tab/ }), 'story-builder');
  await press(page, 'Guide');
  await expect(guide(page).getByRole('heading', { name: 'Interactive demos' })).toBeVisible();
  await openDemo(page, guide(page).getByRole('link', { name: /Start with one line.*new tab/ }), 'story-builder-premise');
  await openDemo(page, guide(page).getByRole('link', { name: /Start with background.*new tab/ }), 'story-builder');
  await guide(page).getByRole('button', { name: 'Close dialog' }).click();
  for (const image of await showcase.locator('img').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  expect(await builderCard.locator('img').evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight]))
    .toEqual([800, 450]);

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await builderCard.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`entry-desktop-${theme}.png`) });
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.locator('.gate').evaluate(element => { element.scrollTop = 0; });
      await expect(showcase.getByRole('button', { name: 'Start using Private Fiction' })).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`entry-${width}-${theme}.png`) });
      await builderCard.locator('img').scrollIntoViewIfNeeded();
      await expect(builderCard.locator('img')).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`gallery-${width}-${theme}.png`) });
    }
    expect(await page.locator('.gate').evaluate(element => element.scrollWidth)).toBe(width);
  }
  expect(requests).toEqual([]);
  await press(page, 'Start using Private Fiction');
  await expect(page.getByLabel('Vault passphrase', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Vault passphrase', { exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 1000 });

  for (const [title, id] of films) {
    const trigger = play(page, title);
    await trigger.scrollIntoViewIfNeeded();
    await trigger.press('Enter');
    const popup = player(page, title);
    await expect(popup.frameLocator('iframe').getByText('Intercepted video player')).toBeVisible();
    await expect(popup.locator('iframe')).toHaveAttribute('title', `${title} · YouTube player`);
    await expect(popup.getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', watchUrl + id);
    await page.keyboard.press('Escape');
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  expect(requests).toEqual(films.map(([, id]) => ({
    url: playerUrl + id + '?autoplay=1&cc_load_policy=1&playsinline=1&rel=0', referrer: baseUrl + '/',
  })));

  block();
  const [title] = films[0];
  const failed = page.waitForEvent('requestfailed', request => request.url().startsWith(playerUrl));
  await play(page, title).click();
  await failed;
  await expect(player(page, title)).toContainText(/player is (?:blocked or )?unavailable/);
  await expect(player(page, title).getByRole('link', { name: 'Watch on YouTube' })).toBeVisible();
  await player(page, title).getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create vault' })).toBeEnabled();
});

test('locked Guide puts the Story Builder film before the walkthrough on desktop and phone', async ({ page, context }, testInfo) => {
  const { requests } = await interceptPlayback(context);
  const trigger = guide(page).getByRole('button', { name: `Play ${builderTitle}`, exact: true });
  const reading = guide(page).locator('.guide-content');
  for (const [width, height] of [[1280, 900], [320, 760]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/');
      await press(page, 'Guide');
      await press(page, builderChapter);
      await checkBuilderChapter(page);
      await expect.poll(() => reading.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
      await expect(trigger.locator('img')).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`locked-guide-${width}-${theme}.png`) });
      await trigger.scrollIntoViewIfNeeded();
      const scroll = await reading.evaluate(element => element.scrollTop);
      const before = requests.length;
      await expect(page.locator('iframe')).toHaveCount(0);
      await trigger.click();
      const popup = player(page, builderTitle);
      await expect(popup.frameLocator('iframe').getByText('Intercepted video player')).toBeVisible();
      await expect(popup.getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', watchUrl + builderId);
      expect(requests.slice(before)).toEqual([{
        url: playerUrl + builderId + '?autoplay=1&cc_load_policy=1&playsinline=1&rel=0', referrer: baseUrl + '/',
      }]);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expect(page.locator('iframe')).toHaveCount(0);
      expect(await reading.evaluate(element => element.scrollTop)).toBe(scroll);
      await guide(page).getByRole('button', { name: 'Writing with existing material' }).click();
      await expect(guide(page).getByRole('heading', { name: 'Writing with existing material', exact: true })).toBeFocused();
      await guide(page).getByRole('button', { name: 'Contents' }).click();
      await expect(guide(page).getByRole('button', { name: builderChapter })).toBeVisible();
    }
  }
});

test('onboarding and Guide playback preserve setup, reading position and story state through privacy lock', async ({ page, context }, testInfo) => {
  const { requests } = await interceptPlayback(context);
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await createVault(page);
  const onboarding = page.getByRole('dialog', { name: 'Getting started' });
  const [writingTitle] = films[0];
  const welcomePlay = play(page, 'Meet your Coauthor');
  await expect(onboarding.getByRole('button', { name: /^Play / })).toHaveCount(1);
  await expect(onboarding.getByText('See what writing together feels like.')).toBeVisible();
  expect(requests).toEqual([]);
  await welcomePlay.click();
  await expect(player(page, writingTitle).frameLocator('iframe').getByText('Intercepted video player')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(welcomePlay).toBeFocused();
  await press(page, 'Discover Private Fiction');
  await expect(page.getByRole('dialog', { name: 'Discover Private Fiction' }).getByRole('button', { name: /^Play / })).toHaveCount(films.length);
  await press(page, 'Continue setup');
  await expect(onboarding.getByRole('heading', { name: 'Welcome to Private Fiction' })).toBeVisible();
  await press(page, 'Get started');
  await expect(onboarding.getByLabel('API key', { exact: true })).toHaveValue('');
  await press(page, 'Skip');
  await press(page, 'Skip Drive');
  await press(page, 'Choose how to start');

  await press(page, 'New story');
  await page.getByLabel('Title', { exact: true }).fill('A synthetic showcase story');
  await press(page, 'Create story');
  await press(page, 'Start writing');
  await press(page, 'Add passage');
  await page.getByLabel('Passage', { exact: true }).fill('The library opened just before dawn.');
  await press(page, 'Save passage');
  await expect(page.getByText('The library opened just before dawn.')).toBeVisible();
  await page.getByLabel('Story draft').fill('An unsubmitted draft.');
  const writes = await page.evaluateHandle(() => {
    const writes: IDBValidKey[] = [];
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key !== undefined) writes.push(key);
      return put.call(this, value, key);
    };
    return writes;
  });

  await page.getByLabel('App menu').click();
  await press(page, 'Discover Private Fiction');
  const discovery = page.getByRole('dialog', { name: 'Discover Private Fiction' });
  await openDemo(page, discovery.getByRole('link', { name: /Try the writing demo.*new tab/ }), 'writing');
  await openDemo(page, discovery.getByRole('link', { name: /Try Story Builder.*new tab/ }), 'story-builder-premise');
  await openDemo(page, discovery.getByRole('link', { name: /Try the background demo.*new tab/ }), 'story-builder');
  const discoveryPlay = discovery.getByRole('button', { name: `Play ${builderTitle}` });
  await discoveryPlay.click();
  await expect(player(page, builderTitle).frameLocator('iframe').getByText('Intercepted video player')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(discoveryPlay).toBeFocused();
  await press(page, 'Return to your workspace');
  await openGuide(page);
  await openDemo(page, guide(page).getByRole('link', { name: /Start with one line.*new tab/ }), 'story-builder-premise');
  await openDemo(page, guide(page).getByRole('link', { name: /Start with background.*new tab/ }), 'story-builder');
  for (const [title, id, chapter] of films) {
    await guide(page).getByRole('button', { name: chapter, exact: true }).click();
    const trigger = play(page, title);
    const reading = guide(page).locator('.guide-content');
    await expect(guide(page).getByRole('heading', { name: chapter, exact: true })).toBeVisible();
    if (chapter === 'Meet your Coauthor') {
      await openDemo(page, guide(page).getByRole('link', { name: /Try it.*Write with Coauthor/ }), 'writing');
    }
    if (chapter === builderChapter) {
      await checkBuilderChapter(page);
      await openDemo(page, guide(page).getByRole('link', { name: /Try it.*Start with one line/ }), 'story-builder-premise');
      await openDemo(page, guide(page).getByRole('link', { name: /Try it.*Start with background/ }), 'story-builder');
    }
    await expect(guide(page).getByRole('button', { name: /^Play / })).toHaveCount(1);
    await trigger.scrollIntoViewIfNeeded();
    const scroll = await reading.evaluate(element => element.scrollTop);
    await trigger.press('Enter');
    await expect(player(page, title).frameLocator('iframe').getByText('Intercepted video player')).toBeVisible();
    expect(requests.at(-1)?.url).toContain(playerUrl + id + '?');
    await player(page, title).getByRole('button', { name: 'Close dialog' }).click();
    await expect(trigger).toBeFocused();
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(await reading.evaluate(element => element.scrollTop)).toBe(scroll);
    await press(page, 'Contents');
  }
  await press(page, 'Writing with existing material');
  await openDemo(page, guide(page).getByRole('link', { name: /Try it.*Start with background/ }), 'story-builder');
  await guide(page).getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByLabel('Story draft')).toHaveValue('An unsubmitted draft.');
  expect((await writes.jsonValue()).filter(key => key !== 'device/continuity-v1')).toEqual([]);
  expect(requests.map(({ url }) => url.split('?')[0])).toEqual([films[0], builder, ...films].map(([, id]) => playerUrl + id));

  await openGuide(page);
  await press(page, builderChapter);
  await checkBuilderChapter(page);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await play(page, builderTitle).locator('img').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`guide-desktop-${theme}.png`) });
    await page.setViewportSize({ width: 320, height: 760 });
    await play(page, builderTitle).locator('img').scrollIntoViewIfNeeded();
    await expect(play(page, builderTitle)).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`guide-phone-${theme}.png`) });
  }
  await play(page, builderTitle).click();
  await expect(player(page, builderTitle).locator('iframe')).toBeVisible();
  await page.clock.fastForward(16 * 60_000);
  await expect(page.locator('iframe')).toHaveCount(0);
  const unlock = page.getByRole('button', { name: 'Unlock', exact: true });
  await expect(unlock).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Discover Private Fiction' })).toHaveCount(0);
  await press(page, 'Discover Private Fiction');
  await expect(page.getByRole('dialog', { name: 'Discover Private Fiction' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel('Vault passphrase', { exact: true }).fill(password);
  await unlock.click();
  await expect(onboarding).toHaveCount(0);
  await expect(page.getByText('The library opened just before dawn.')).toBeVisible();
  await expect(page.getByLabel('Story draft')).toHaveValue('An unsubmitted draft.');
});

test('offline playback has a local fallback and leaves onboarding and the Guide usable', async ({ page, context }) => {
  const { requests } = await interceptPlayback(context);
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await createVault(page);
  const [title] = films[0];
  await play(page, 'Meet your Coauthor').click();
  await expect(player(page, title).getByRole('status')).toContainText('needs an internet connection');
  await expect(player(page, title).getByRole('link', { name: 'Watch on YouTube' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await press(page, 'Skip for now');
  await openGuide(page);
  await press(page, 'Brainstorm');
  await expect(guide(page)).toContainText('Explore the bigger picture with Coauthor');
  for (const chapter of ['Brainstorm', 'Ideas and situations', builderChapter] as const) {
    const [offlineTitle, id] = films.find(([, , destination]) => destination === chapter)!;
    if (chapter !== 'Brainstorm') {
      await press(page, 'Contents');
      await press(page, chapter);
    }
    await play(page, offlineTitle).click();
    await expect(player(page, offlineTitle).getByRole('status')).toContainText('needs an internet connection');
    await expect(player(page, offlineTitle).getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('href', watchUrl + id);
    await page.keyboard.press('Escape');
    await expect(play(page, offlineTitle)).toBeFocused();
  }
  await expect(guide(page).getByRole('heading', { name: 'Start an independent story' })).toBeVisible();
  expect(requests).toEqual([]);
});
