import { expect, test, type Page, type TestInfo } from '@playwright/test';

const widths = [1440, 1280, 840, 768, 581, 580, 540, 430, 390, 375, 320];
const storyAction = 'New story';
const generatorAction = 'New story generator';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function checkLayout(page: Page, testInfo: TestInfo, state: string) {
  const library = page.locator('.library');
  const generator = button(page, generatorAction);
  for (const width of widths) {
    const narrow = width <= 580;
    await page.setViewportSize({ width, height: 750 });
    await expect(generator.getByText(narrow ? 'New generator' : generatorAction, { exact: true })).toBeVisible();
    const layout = await library.evaluate(node => {
      const [importButton, storyButton, generatorButton] = node.querySelectorAll<HTMLButtonElement>('.library-heading button');
      const heading = node.querySelector('h1')!.getBoundingClientRect();
      const importBox = importButton.getBoundingClientRect();
      const story = storyButton.getBoundingClientRect();
      const generator = generatorButton.getBoundingClientRect();
      return {
        headingAndImportAlign: Math.abs(heading.bottom - importBox.bottom) < 1,
        actionsAlign: Math.abs(story.top - generator.top) < 1,
        actionsBesideImport: Math.abs(story.top - importBox.top) < 1 && story.left >= importBox.right,
        actionsBelowImport: story.top > importBox.bottom && Math.abs(story.width - generator.width) < 1 &&
          Math.abs(story.left - heading.left) < 1 && Math.abs(generator.right - importBox.right) < 1,
        buttonsFit: [importButton, storyButton, generatorButton].every(button =>
          button.clientWidth >= button.scrollWidth && button.getBoundingClientRect().height === importBox.height && importBox.height >= 44),
        noOverflow: node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      };
    });
    expect(layout, `${state} Library at ${width}px`).toEqual({
      headingAndImportAlign: true, actionsAlign: true, actionsBesideImport: !narrow, actionsBelowImport: narrow,
      buttonsFit: true, noOverflow: true,
    });
    if ([1440, 768, 390, 320].includes(width)) {
      await page.screenshot({ path: testInfo.outputPath(`library-${state}-${width}.png`) });
    }
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`Library actions fit empty and populated shelves in ${colorScheme}`, async ({ page }, testInfo) => {
    const external: string[] = [];
    await page.route('https://**', route => { external.push(route.request().url()); return route.abort(); });
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await page.getByLabel('Vault passphrase', { exact: true }).fill('synthetic library layout vault');
    await page.getByLabel('Confirm passphrase').fill('synthetic library layout vault');
    await button(page, 'Create vault').click();
    await button(page, 'Skip for now').click();
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
    await expect(page.locator('.book')).toHaveCount(0);
    await checkLayout(page, testInfo, 'empty');

    await button(page, storyAction).click();
    const story = page.getByRole('dialog', { name: storyAction, exact: true });
    await expect(story.getByText('Start writing with Coauthor.', { exact: true })).toBeVisible();
    await expect(story.getByRole('combobox')).toHaveCount(0);
    await expect(story.getByLabel('Existing text')).toHaveCount(0);
    await story.getByLabel('Title').fill('Lantern at the ferry');
    await button(page, 'Create story').click();
    await page.getByRole('dialog', { name: 'Make it your story' }).getByRole('button', { name: 'Start writing' }).click();
    await expect(page.getByLabel('Story draft', { exact: true })).toBeVisible();
    await button(page, 'Open library').click();

    await button(page, generatorAction).click();
    const generator = page.getByRole('dialog', { name: generatorAction, exact: true });
    await expect(generator.getByText('Develop a reusable starting point with Coauthor.', { exact: true })).toBeVisible();
    await expect(generator.getByRole('combobox')).toHaveCount(0);
    await generator.getByLabel('Title').fill('Islands after dark');
    await generator.getByLabel('Existing text').fill('The last ferry did not come back.');
    await button(page, 'Create generator').click();
    await page.getByRole('dialog', { name: 'Prepare your story' }).getByRole('button', { name: 'Continue brainstorming' }).click();
    await expect(page.getByLabel('Brainstorm draft', { exact: true })).toBeVisible();
    await button(page, 'Memory').filter({ visible: true }).click();
    await expect(page.getByLabel('Saved Opening', { exact: true })).toHaveText('The last ferry did not come back.');
    await button(page, 'Open library').click();
    await expect(page.locator('.shelf').filter({ has: page.getByRole('heading', { name: 'Stories', exact: true }) })
      .getByRole('button', { name: 'Lantern at the ferry', exact: true })).toBeVisible();
    await expect(page.locator('.shelf').filter({ has: page.getByRole('heading', { name: 'Reusable story generators', exact: true }) })
      .getByRole('button', { name: 'Islands after dark', exact: true })).toBeVisible();
    await checkLayout(page, testInfo, 'populated');
    const actions = button(page, 'Library actions for Lantern at the ferry');
    await actions.focus();
    await expect(actions).toBeFocused();
    await actions.press('Enter');
    await page.getByLabel('Move to').selectOption({ label: 'New folder…' });
    await expect(page.getByLabel('Folder name')).toBeFocused();
    await page.getByLabel('Folder name').fill('Unused');
    await button(page, 'Cancel').press('Enter');
    await expect(page.getByLabel('Move to')).toBeFocused();
    await expect(page.getByLabel('Move to')).toHaveValue('');
    await page.getByLabel('Move to').selectOption({ label: 'New folder…' });
    await page.getByLabel('Folder name').fill('Archived');
    await button(page, 'Create and move').press('Enter');
    await expect(actions).toBeFocused();
    const generatorActions = button(page, 'Library actions for Islands after dark');
    await generatorActions.focus();
    await generatorActions.press('Enter');
    await page.getByLabel('Move to').selectOption('folder:Archived');
    const filter = page.getByLabel('Folder', { exact: true });
    await filter.selectOption('folder:Archived');
    await expect(page.locator('.book')).toHaveCount(2);
    await button(page, 'Rename folder').click();
    await page.getByLabel('Folder name').fill('Coast');
    await page.getByRole('dialog', { name: 'Rename folder' }).getByRole('button', { name: 'Rename folder' }).click();
    await expect(filter).toHaveValue('folder:Coast');
    await page.screenshot({ path: testInfo.outputPath('library-filtered-320.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: testInfo.outputPath('library-filtered-1440.png') });
    await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
    expect(await page.locator('.library').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('library-filtered-200-percent.png') });
    await page.evaluate(() => { document.documentElement.style.zoom = ''; });
    await button(page, 'Remove folder').click();
    await page.getByRole('dialog', { name: 'Remove folder' }).getByRole('button', { name: 'Remove folder' }).click();
    await expect(filter).toHaveCount(0);
    expect(external).toEqual([]);
  });
}
