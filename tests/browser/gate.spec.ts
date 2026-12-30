import { expect, test, type Page } from '@playwright/test';

const passphrase = 'x';
const deleteAction = (page: Page) => page.getByRole('button', { name: 'Delete vault', exact: true });
const deletionDialog = (page: Page) => page.getByRole('dialog', { name: 'Delete vault from this browser?' });
const confirmDelete = (page: Page) => deletionDialog(page).getByRole('button', { name: 'Delete vault', exact: true }).click();

test.use({ timezoneId: 'America/Phoenix' });

async function createVault(page: Page) {
  await page.getByLabel('Vault passphrase').fill(passphrase);
  await page.getByLabel('Confirm passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Create vault', exact: true }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
}

async function lockVault(page: Page) {
  await page.getByLabel('App menu').click();
  await page.getByRole('button', { name: 'Lock vault' }).click();
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
}

test('front-page information links open the public pages offline', async ({ page, context }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Create vault', exact: true })).toBeEnabled();
  await expect(deleteAction(page)).toHaveCount(0);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('front-page-light.png') });

  await context.setOffline(true);
  for (const [path, link, heading] of [
    ['about', 'About', 'About Private Fiction'],
    ['privacy', 'Privacy Policy', 'Privacy Policy'],
    ['terms', 'Terms of Usage', 'Terms of Service'],
  ]) {
    const footerLink = page.getByRole('contentinfo').getByRole('link', { name: link, exact: true });
    const cleanPath = '/' + path + (path === 'about' ? '/' : '');
    await expect(footerLink).toHaveAttribute('href', cleanPath);
    await footerLink.click();
    await expect(page).toHaveURL(new RegExp(`${cleanPath}$`));
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await page.goto(`/${path}/?fixture=1#section`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await page.goto(`/info/${path}.html`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Open Private Fiction' }).click();
    await expect(page.getByRole('heading', { name: 'Private Fiction', exact: true })).toBeVisible();
  }
  await page.getByRole('contentinfo').getByRole('link', { name: 'About' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Terms of Service' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await page.getByRole('navigation').getByRole('link', { name: 'Privacy Policy' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole('heading', { name: 'Privacy Policy', exact: true })).toBeVisible();
});

test('create and unlock show the build instant in local time and UTC, including offline', async ({ page, context }, testInfo) => {
  const response = await page.request.get('/build-identity.json');
  expect(response.ok()).toBe(true);
  const { builtAt } = await response.json() as { builtAt: string };
  expect(new Date(builtAt).toISOString()).toBe(builtAt);
  const clock = (iso: string) => `${iso.slice(11, 16)} ${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
  const phoenix = new Date(Date.parse(builtAt) - 7 * 60 * 60 * 1000).toISOString();
  const expected = `${clock(phoenix)} MST (${clock(builtAt)} UTC)`;
  const time = page.locator('time');

  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Create vault', exact: true })).toBeEnabled();
  await expect(time).toHaveAttribute('datetime', builtAt);
  await expect(time).toHaveText(expected);
  await page.screenshot({ path: testInfo.outputPath('create-build-time-light.png') });
  await createVault(page);
  await lockVault(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 320, height: 540 });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeEnabled();
  await expect(time).toHaveAttribute('datetime', builtAt);
  await expect(time).toHaveText(expected);
  await expect(time).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.gate-card')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('unlock-build-time-dark-320.png') });
});

test('confirmed locked-vault deletion is local, password-free and scoped to the selected vault', async ({ page, context }, testInfo) => {
  const external: string[] = [];
  await context.route(/https?:\/\/(?!127\.0\.0\.1:4197)/, route => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  await createVault(page);
  await page.getByRole('button', { name: 'New story', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Disposable story');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
  await page.getByRole('button', { name: 'Add passage' }).click();
  await page.getByLabel('Passage', { exact: true }).fill('The spare radio was on the shelf.');
  await page.getByRole('button', { name: 'Save passage' }).click();
  await expect(page.getByText('The spare radio was on the shelf.')).toBeVisible();
  await page.getByLabel('Story draft').fill('An encrypted local draft.');
  await lockVault(page);
  await expect(page.getByLabel('Vault passphrase')).toHaveValue('');
  await expect(page.getByRole('contentinfo').getByRole('link')).toHaveCount(3);

  await page.evaluate(() => {
    sessionStorage.setItem('private-fiction-v2-local/drive/1/synthetic-client.invalid', 'synthetic tab value');
    sessionStorage.setItem('unrelated-app', 'keep this value');
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 320, height: 540 });
  await deleteAction(page).click();
  await expect(deletionDialog(page)).toContainText('Google Drive copy and exported backups are kept.');
  await expect(deletionDialog(page).getByRole('button', { name: 'Close dialog' })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('delete-vault-dark.png') });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(deletionDialog(page)).toHaveCount(0);

  const other = await context.newPage();
  await other.goto('/');
  await other.getByLabel('Vault passphrase').fill(passphrase);
  await other.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(other.getByText('The spare radio was on the shelf.')).toBeVisible();
  await expect(other.getByLabel('Story draft')).toHaveValue('An encrypted local draft.');
  await deleteAction(page).click();
  await confirmDelete(page);
  await expect(page.getByRole('alert')).toContainText('Another tab is using this vault.');
  await lockVault(other);
  await deleteAction(other).click();

  await deleteAction(page).click();
  await confirmDelete(page);
  await expect(page.getByRole('status')).toHaveText('The local vault was deleted.');
  await expect(deleteAction(page)).toHaveCount(0);
  expect(await page.evaluate(async () => {
    const records = await new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('private-fiction-v2-local');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const count = open.result.transaction('records').objectStore('records').count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
        open.result.close();
      };
    });
    return [records, sessionStorage.getItem('private-fiction-v2-local/drive/1/synthetic-client.invalid'), sessionStorage.getItem('unrelated-app')];
  })).toEqual([0, null, 'keep this value']);

  await page.reload();
  await createVault(page);
  await expect(page.getByRole('button', { name: 'Disposable story', exact: true })).toHaveCount(0);
  await lockVault(page);
  await confirmDelete(other);
  await expect(other.getByRole('alert')).toContainText('The local vault changed in another tab.');
  await other.getByLabel('Vault passphrase').fill(passphrase);
  await other.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(other.getByRole('heading', { name: 'Library' })).toBeVisible();
  expect(external).toEqual([]);
});
