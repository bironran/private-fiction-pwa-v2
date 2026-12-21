import { expect, test } from '@playwright/test';

test('beta information routes retain noindex and open within beta online and offline', async ({ page, context }) => {
  for (const path of [
    '/beta/', '/beta/about', '/beta/privacy', '/beta/terms',
    '/beta/about/', '/beta/privacy/', '/beta/terms/',
    '/beta/info/about.html', '/beta/info/privacy.html', '/beta/info/terms.html',
  ]) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()['x-robots-tag']).toBe('noindex');
    expect(await response.text()).not.toMatch(/rel="canonical"/);
  }

  await page.goto('/beta/');
  await expect(page.getByRole('heading', { name: 'Private Fiction Beta', exact: true })).toBeVisible();
  await page.getByRole('contentinfo').getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/\/beta\/about$/);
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
