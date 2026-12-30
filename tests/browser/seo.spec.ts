import { expect, test } from '@playwright/test';
import { articles } from '../articleFixture';

test.use({ javaScriptEnabled: false });

test('built HTML gives each public page one preferred identity across its URLs', async ({ page }) => {
  const origin = process.env.PF_SITE_ORIGIN ? new URL(process.env.PF_SITE_ORIGIN).origin : undefined;
  const descriptions = new Set<string>();
  const pages = [
    { path: '/', title: 'Private Fiction — AI Roleplay & Collaborative Story Writing', aliases: ['/test/unknown-path?fixture=1#section'] },
    { path: '/about/', title: 'About Private Fiction — Open-Source AI Storytelling', aliases: ['/about?fixture=1#section', '/info/about.html', '/about/index.html'] },
    { path: '/privacy', title: 'Privacy Policy — Private Fiction', aliases: ['/privacy/?fixture=1#section', '/info/privacy.html'] },
    { path: '/terms', title: 'Terms of Service — Private Fiction', aliases: ['/terms/?fixture=1#section', '/info/terms.html'] },
    ...articles.map(({ slug, title }) => ({
      path: `/about/${slug}/`, title: `${title} — Private Fiction`,
      aliases: [`/about/${slug}?fixture=1`, `/about/${slug}/index.html`, `/info/articles/${slug}.html`],
    })),
  ];
  for (const { path, title, aliases } of pages) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const head = await page.request.head(path, { maxRedirects: 0 });
    expect(head.status()).toBe(200);
    expect(head.headers()['content-type']).toMatch(/^text\/html/);
    await expect(page).toHaveTitle(title);
    const canonical = page.locator('head link[rel="canonical"]');
    if (origin) await expect(canonical).toHaveAttribute('href', origin + path);
    else await expect(canonical).toHaveCount(0);
    const description = page.locator('head meta[name="description"]');
    await expect(description).toHaveAttribute('content', /\S/);
    descriptions.add((await description.getAttribute('content'))!);
    await expect(page.locator('head meta[name="robots"]')).toHaveCount(0);
    const html = await response!.text();
    for (const alias of aliases) {
      const aliased = await page.goto(alias);
      expect(aliased?.status()).toBe(200);
      expect(await aliased!.text()).toBe(html);
      const aliasHead = await page.request.head(alias);
      expect(aliasHead.status()).toBe(200);
      expect(aliasHead.headers()['content-type']).toMatch(/^text\/html/);
    }
  }
  expect(descriptions.size).toBe(pages.length);
});

test('all About articles are readable and connected before scripts run', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  await context.route(url => url.origin !== origin, route => {
    external.push(route.request().url());
    return route.abort();
  });
  const rawHub = await page.goto('/about/');
  const hubLinks = page.locator('.article-index a');
  await expect(hubLinks).toHaveText(articles.map(article => article.label));
  expect(await rawHub!.text()).not.toMatch(/<script\b/);
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]));
  expect(urls.every(url => !url.search && !url.hash && !url.pathname.startsWith('/beta/'))).toBe(true);
  for (const path of ['/', '/about/', '/privacy', '/terms', ...articles.map(article => `/about/${article.slug}/`)]) {
    expect(urls.filter(url => url.pathname === path)).toHaveLength(1);
  }

  for (const article of articles) {
    const { slug, label, title, body, related } = article;
    const path = `/about/${slug}/`;
    const slashless = await page.request.get(path.slice(0, -1) + '?read=1', { maxRedirects: 0 });
    expect(slashless.status()).toBe(301);
    expect(slashless.headers().location).toBe(path + '?read=1');
    const entry = hubLinks.filter({ hasText: label });
    const teaser = await entry.locator('xpath=following-sibling::p').textContent();
    await expect(entry).toHaveAttribute('href', path);
    await entry.click();
    await expect(page).toHaveURL(origin + path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /width=device-width/);
    await expect(page.locator('meta[name=description]')).toHaveAttribute('content', teaser!);
    await expect(page.locator('h1')).toHaveText(title);
    await expect(page.locator('main')).toContainText(body);
    const levels = await page.getByRole('heading').evaluateAll(nodes => nodes.map(node => node.tagName));
    expect(levels).toEqual(['H1', ...Array<string>(levels.length - 1).fill('H2')]);
    await expect(page.getByRole('heading', { name: 'In the Guide' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Try Private Fiction' })).toHaveAttribute('href', '/');
    const links = await page.locator('a[href], img[src], link[rel=stylesheet]').evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('href') ?? node.getAttribute('src') ?? ''));
    expect(links.every(link => link && !/[\[\] ]|\)\(|\/beta\//.test(link))).toBe(true);
    if ('art' in article) {
      const image = page.locator(`img[src="/showcase/${article.art}"]`);
      await expect(image).toBeVisible();
      expect(await image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
        .toEqual([Number(await image.getAttribute('width')), Number(await image.getAttribute('height'))]);
      await expect(page.locator('figcaption')).toBeVisible();
    } else {
      await expect(page.getByRole('table')).toBeVisible();
    }
    if ('demo' in article) {
      await expect(page.getByRole('link', { name: /Try the guided/ })).toHaveAttribute('href', `/demo/#${article.demo}`);
      await expect(page.locator('main')).toContainText(/prepared (responses|replies)|responses are prepared/);
    }
    if (slug === 'privacy') {
      await page.getByRole('link', { name: 'Read the Privacy Policy' }).click();
      await expect(page.locator('h1')).toHaveText('Privacy Policy');
      await page.goBack();
    }
    if (slug === 'cost') {
      await expect(page.locator('main')).toContainText('$0.010');
      await expect(page.locator('main')).toContainText('$0.20');
    }
    const relatedLinks = page.locator('h2').filter({ hasText: 'Related reading' }).locator('+ ul a');
    await expect(relatedLinks).toHaveText(related.map(other => articles.find(item => item.slug === other)!.label));
    for (const [index, other] of related.entries()) {
      await expect(relatedLinks.nth(index)).toHaveAttribute('href', `/about/${other}/`);
    }
    await page.reload();
    await expect(page.locator('main')).toContainText(body);
    await relatedLinks.first().click();
    await expect(page.locator('h1')).toHaveText(articles.find(item => item.slug === related[0])!.title);
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(origin + '/about/');
  }
  const terms = await (await page.request.get('/terms')).text();
  expect(terms).not.toMatch(/href="[^"]*[\[\]]/);
  expect(external).toEqual([]);
});

test('article headings, tables and links fit narrow screens and both themes', async ({ page }, testInfo) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/about/');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Open Private Fiction' })).toBeFocused();
      expect(await page.locator(':focus').evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
      await page.screenshot({ path: testInfo.outputPath(`about-${width}-${colorScheme}.png`), fullPage: true });
      for (const { slug } of articles) {
        await page.goto(`/about/${slug}/`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (slug === 'story-memory' || slug === 'story-builder' || slug === 'cost') {
          await page.screenshot({ path: testInfo.outputPath(`${slug}-${width}-${colorScheme}.png`), fullPage: true });
        }
      }
    }
    await page.goto('/about/story-memory/');
    await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`story-memory-200-percent-${colorScheme}.png`), fullPage: true });
  }
});
