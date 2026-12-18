import { expect, type Page } from '@playwright/test'

/**
 * B23b: the page builder's left panels (Add, Layers, Templates, Global) are buttons on the
 * "Panels" rail, and pressing the open one hides the panel. This opens a panel and leaves it
 * open when it already is (what the old tabs did).
 */
export async function openPanel(page: Page, name: 'Add' | 'Layers' | 'Templates' | 'Global') {
  const button = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
  await expect(button).toBeVisible()
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
}

/** B23b: the mini toolbar's less used actions (select the parent, motion timeline, other layouts, hide) are in its ⋯ menu. */
export async function miniMenu(page: Page, item: string | RegExp) {
  await page.getByTestId('mini-toolbar').getByRole('button', { name: /^More actions for / }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
