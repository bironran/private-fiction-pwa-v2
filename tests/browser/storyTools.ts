import { expect, type Page } from '@playwright/test';

export async function storyTools(page: Page) {
  const sheet = page.getByRole('dialog', { name: 'Story tools', exact: true });
  if (await sheet.isVisible()) return sheet;
  await page.waitForFunction(() => {
    const workspace = document.querySelector<HTMLElement>('.workspace.brainstorm');
    if (!workspace) return false;
    const width = workspace.clientWidth;
    const fraction = parseFloat(workspace.style.getPropertyValue('--left')) / 100;
    const canDock = width > 760 && width * fraction >= 360 && width * (1 - fraction) >= 340;
    return workspace.classList.contains('project-docked') === canDock;
  });
  const pane = page.getByRole('region', { name: 'Story tools', exact: true });
  const entry = page.getByRole('button', { name: 'Story tools', exact: true });
  if (!await pane.isVisible()) await entry.click();
  await expect(pane.or(sheet)).toBeVisible();
  if (await sheet.isVisible()) return sheet;
  const expand = pane.getByRole('button', { name: 'Expand Story tools', exact: true });
  if (await expand.isVisible()) await expand.click();
  return pane;
}

export async function documentCard(page: Page, field: 'Foundation' | 'Opening') {
  const tools = await storyTools(page);
  await tools.getByRole('button', { name: field, exact: true }).click();
  const card = page.getByRole('article', { name: field, exact: true });
  await expect(card).toBeVisible();
  return card;
}

export async function generatorSummary(page: Page) {
  const tools = await storyTools(page);
  await tools.getByRole('button', { name: /^Summarize discussion/ }).click();
  return page.getByRole('dialog', { name: 'Discussion summary', exact: true });
}
