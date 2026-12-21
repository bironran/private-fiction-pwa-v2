import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: false });

test('built HTML gives each public page one preferred identity across its URLs', async ({ page }) => {
  const origin = process.env.PF_SITE_ORIGIN ? new URL(process.env.PF_SITE_ORIGIN).origin : undefined;
  const descriptions = new Set<string>();
  const pages = [
    { path: '/', title: 'Private Fiction — AI Roleplay & Collaborative Story Writing', aliases: ['/test/unknown-path?fixture=1#section'] },
    { path: '/about', title: 'About Private Fiction — Open-Source AI Storytelling', aliases: ['/about/?fixture=1#section', '/info/about.html'] },
    { path: '/privacy', title: 'Privacy Policy — Private Fiction', aliases: ['/privacy/?fixture=1#section', '/info/privacy.html'] },
    { path: '/terms', title: 'Terms of Service — Private Fiction', aliases: ['/terms/?fixture=1#section', '/info/terms.html'] },
  ];
  for (const { path, title, aliases } of pages) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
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
    }
  }
  expect(descriptions.size).toBe(pages.length);
});
