import { expect, test } from '@playwright/test';
import { articles } from '../articleFixture';

test('beta information routes retain noindex and open within beta online and offline', async ({ page, context }) => {
  for (const path of [
    '/beta/', '/beta/about', '/beta/privacy', '/beta/terms',
    '/beta/about/', '/beta/privacy/', '/beta/terms/',
    '/beta/info/about.html', '/beta/info/privacy.html', '/beta/info/terms.html', '/beta/demo/',
  ]) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()['x-robots-tag']).toBe('noindex');
    expect(await response.text()).not.toMatch(/rel="canonical"/);
  }

  await page.goto('/beta/');
  await expect(page.getByRole('heading', { name: 'Private Fiction Beta', exact: true })).toBeVisible();
  await page.getByRole('contentinfo').getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/\/beta\/about\/$/);
  await expect(page.getByRole('heading', { name: 'About Private Fiction', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open Private Fiction' }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/beta\/sw\.js$/);

  await context.setOffline(true);
  await page.getByRole('link', { name: 'Privacy Policy', exact: true }).click();
  await expect(page).toHaveURL(/\/beta\/privacy$/);
  await expect(page.getByRole('heading', { name: 'Privacy Policy', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Terms of Service', exact: true }).click();
  await expect(page).toHaveURL(/\/beta\/terms$/);
  await expect(page.getByRole('heading', { name: 'Terms of Service', exact: true })).toBeVisible();
  await page.goto('/beta/about/?fixture=1#section');
  await expect(page.getByRole('heading', { name: 'About Private Fiction', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open Private Fiction' }).click();
  await expect(page).toHaveURL(/\/beta\/$/);
  await expect(page.getByRole('heading', { name: 'Private Fiction Beta', exact: true })).toBeVisible();
});

test('all beta articles have static identities and both installed channels can read their own text offline', async ({ page, context }) => {
  const hub = await page.request.get('/beta/about/');
  expect(await hub.text()).toContain('<h1>About Private Fiction</h1>');
  const betaSitemap = await page.request.get('/beta/sitemap.xml');
  expect(await betaSitemap.text()).not.toContain('<loc>');
  for (const article of articles) {
    const { slug, title, body, related } = article;
    const clean = `/beta/about/${slug}/`;
    const response = await page.request.get(clean, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()['x-robots-tag']).toBe('noindex');
    const html = await response.text();
    expect(html).toContain(`<h1>${title}</h1>`);
    expect(html).toContain(body);
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).not.toMatch(/rel="canonical"|\/beta\/beta\/|<script\b/);
    expect(html).toContain('href="/beta/">Try Private Fiction');
    expect(html).toContain('href="/beta/about/">About');
    expect(html).toContain('href="/beta/info/info.css"');
    for (const other of related) expect(html).toContain(`href="/beta/about/${other}/"`);
    if ('demo' in article) expect(html).toContain(`href="/beta/demo/#${article.demo}"`);
    if ('art' in article) expect(html).toContain(`src="/beta/showcase/${article.art}"`);
    for (const path of [clean, `${clean}?read=1`, `${clean.slice(0, -1)}?read=1`, `${clean}index.html`, `/beta/info/articles/${slug}.html`]) {
      const get = await page.request.get(path);
      expect(await get.text()).toBe(html);
      const head = await page.request.head(path);
      expect(head.status()).toBe(200);
      expect(head.headers()['content-type']).toMatch(/^text\/html/);
      expect(head.headers()['x-robots-tag']).toBe('noindex');
    }
  }

  const stableHub = await page.request.get('/about/');
  const stableHasArticles = (await stableHub.text()).includes('Explore Private Fiction');
  for (const base of ['/', '/beta/']) {
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller &&
      new URL(navigator.serviceWorker.controller.scriptURL).pathname)).toBe(base + 'sw.js');
  }
  const cacheNames = await page.evaluate(() => caches.keys());
  expect(cacheNames.some(name => name.startsWith('private-fiction-v2-shell-'))).toBe(true);
  expect(cacheNames.some(name => name.startsWith('private-fiction-v2-beta-shell-'))).toBe(true);
  await context.setOffline(true);
  // The deployment pair may retain a pre-article stable build.
  for (const base of stableHasArticles ? ['/beta/', '/'] : ['/beta/']) {
    await page.goto(base + 'about/?offline=1');
    await page.getByRole('link', { name: 'How story memory works' }).click();
    await expect(page.locator('h1')).toHaveText(articles[1].title);
    await page.getByRole('link', { name: 'Planning stories and creating characters' }).click();
    await expect(page.locator('h1')).toHaveText(articles[3].title);
    await page.goto(base + 'info/articles/privacy.html?offline=1');
    await expect(page.locator('h1')).toHaveText(articles[6].title);
    await page.getByRole('link', { name: 'Read the Privacy Policy' }).click();
    await expect(page.locator('h1')).toHaveText('Privacy Policy');
    await page.getByRole('navigation').getByRole('link', { name: 'About' }).click();
    await expect(page.locator('h1')).toHaveText('About Private Fiction');
  }
  expect(await page.evaluate(() => caches.keys())).toEqual(cacheNames);
});
