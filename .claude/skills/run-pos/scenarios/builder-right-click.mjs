// Store builder smoke: open a page, select two items, right-click for the group menu (PB9),
// duplicate them, then right-click an item outside the selection for its own menu (PB3).
import { DOC_ID, elementTypes, mockBuilder } from '../builder-mock.mjs'

export default async ({ page, canvas, shot, expect, mod }) => {
  const backend = await mockBuilder(page)
  await page.goto(`/admin/storefront/builder/${DOC_ID}`)
  await expect(canvas.getByRole('heading', { name: 'Fresh sweets every morning' })).toBeVisible({ timeout: 30_000 })
  await shot('01-editor')

  await canvas.getByText('Order now').click()
  await canvas.getByRole('heading', { name: 'Fresh sweets every morning' }).click({ modifiers: [mod] })
  await expect(page.getByTestId('group-toolbar').getByTestId('selected-count')).toHaveText('2 selected')

  await canvas.getByText('Order now').click({ button: 'right' })
  const menu = page.getByRole('menu', { name: '2 selected items: actions' })
  await expect(menu).toBeVisible()
  console.log('group menu:', (await menu.getByRole('menuitem').allInnerTexts()).map((t) => t.replace(/\n/g, ' ')).join(' | '))
  await shot('02-group-menu')

  await menu.getByRole('menuitem', { name: /^Duplicate all/ }).click()
  await expect.poll(() => elementTypes(backend).length, { timeout: 10_000 }).toBe(5)
  console.log('saved draft:', elementTypes(backend).join(', '))
  await expect(menu).toHaveCount(0)
  await shot('03-after-duplicate')

  await page.keyboard.press('Escape')
  await canvas.getByText('Baked by hand since 1998.').first().click({ button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  console.log('single menu:', await page.getByRole('menu').getAttribute('aria-label'))
  await shot('04-single-menu')
}
