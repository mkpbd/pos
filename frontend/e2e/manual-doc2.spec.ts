import { expect, test, type Locator, type Page } from '@playwright/test'

// Captures the new pictures of docs/USER_MANUAL.bn.md (DOC2) against the full-stack backend
// (pos_e2e, see TESTING_GUIDE "End-to-end"). Not part of the suite.
test.skip(!process.env.MANUAL_SHOTS || !process.env.E2E_BACKEND, 'Set MANUAL_SHOTS=1 and E2E_BACKEND=1')
test.setTimeout(180_000)
test.use({ viewport: { width: 1366, height: 860 } })
test.skip(({ isMobile }) => isMobile, 'desktop pictures')

const dir = '../docs/manual/images'

async function shot(target: Page | Locator, name: string, fullPage = false) {
  const page = 'page' in target ? target.page() : target
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(700)
  await target.screenshot({ path: `${dir}/${name}.png`, animations: 'disabled', ...(fullPage ? { fullPage } : {}) })
}

async function signIn(page: Page) {
  await page.goto('/admin/login')
  await page.getByLabel('E-mail').fill('owner@demo.test')
  await page.getByLabel('Password').fill('password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
}

async function visit(page: Page, url: string, name: string, fullPage = false) {
  await page.goto(url)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await shot(page, name, fullPage)
}

async function cart(page: Page) {
  await page.goto('/admin/pos')
  await page.getByText('Atta Flour 2kg').first().click()
  await page.getByText('Bath Soap 100g').first().click()
  await expect(page.getByTestId('cart-total')).not.toHaveText(/BDT 0\.00/)
}

test.beforeEach(async ({ page }) => signIn(page))

test('till: mobile wallet', async ({ page }) => {
  await cart(page)
  await page.keyboard.press('F9')
  const payment = page.getByRole('dialog', { name: 'Payment' })
  await payment.getByRole('combobox', { name: 'Method of payment 1' }).click()
  await page.getByRole('option', { name: 'Mobile banking' }).click()
  await payment.getByRole('combobox', { name: 'Wallet of payment 1' }).click()
  await page.getByRole('option', { name: 'bKash' }).click()
  await payment.getByLabel('Reference of payment 1').fill('BK7Q2X9M1A')
  await shot(page, '89-pos-wallet')
})

test('till: layaway', async ({ page }) => {
  await page.goto('/admin/layaways')
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Layaway settings' })
  const on = settings.getByRole('switch', { name: 'Layaways on' })
  if ((await on.getAttribute('aria-checked')) !== 'true') await on.click()
  await shot(settings, '91-layaway-settings')
  await settings.getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('Layaway settings saved.')).toBeVisible()

  await cart(page)
  await page.keyboard.press('F4')
  await page.getByRole('dialog').getByRole('combobox').fill('a')
  await page.getByRole('option').first().click()
  await expect(page.getByRole('button', { name: 'Walk-in customer' })).toHaveCount(0)
  await page.waitForTimeout(1000)
  const dialog = page.getByRole('dialog', { name: 'Put on layaway' })
  await expect(async () => {
    await page.getByRole('button', { name: 'Layaway', exact: true }).click()
    await expect(dialog.getByLabel('Due date')).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await shot(page, '90-pos-layaway')
})

test('register close: notes and coins', async ({ page }) => {
  await page.goto('/admin/cash-registers/sessions')
  await page.getByRole('link', { name: /SES-/ }).first().click()
  await expect(page.getByRole('button', { name: 'Safe drop' })).toBeVisible()
  await shot(page, '92-register-session')
  await page.getByRole('button', { name: 'Close session' }).click()
  const dialog = page.getByRole('dialog', { name: /^Close SES-/ })
  await dialog.getByRole('button', { name: 'Count notes and coins' }).click()
  await dialog.getByLabel('Number of 1000 notes').fill('2')
  await dialog.getByLabel('Number of 500 notes').fill('3')
  await dialog.getByLabel('Number of 100 notes').fill('4')
  await shot(page, '93-register-close-count')
})

test('products list and variant grid', async ({ page }) => {
  await visit(page, '/admin/products', '94-products-list')
  await page.getByRole('link', { name: 'Cotton Polo Shirt', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Cotton Polo Shirt' })).toBeVisible({ timeout: 30_000 })
  const sameForAll = page.getByRole('textbox', { name: 'Same quantity for every variant' })
  await sameForAll.scrollIntoViewIfNeeded()
  await sameForAll.fill('5')
  await expect(page.getByText('Loading stores…')).toHaveCount(0, { timeout: 30_000 })
  const grid = page.locator('[data-slot="card"]').filter({ has: page.getByText('Quantity goes to') }).first()
  await shot(grid, '95-variant-add-qty')
})

test('loyalty settings', async ({ page }) => {
  await visit(page, '/admin/loyalty', '96-loyalty-settings', true)
})

test('pickup points', async ({ page }) => {
  await page.goto('/admin/storefront/shipping/pickup-points')
  await page.getByRole('button', { name: 'New pickup point' }).click()
  const dialog = page.getByRole('dialog', { name: 'New pickup point' })
  await dialog.getByRole('combobox').first().click()
  await page.getByRole('option').first().click()
  await dialog.getByLabel('Name').fill('Dhanmondi shop')
  await dialog.getByLabel('Instructions (optional)').fill('Open 10 am – 9 pm. Tell the counter your order number.')
  await shot(page, '97-pickup-point')
})

test('register sessions report', async ({ page }) => {
  await visit(page, '/admin/reports/register_sessions', '98-report-register-sessions')
})

test('theme: logo size, page width, dark mode', async ({ page }) => {
  await page.goto('/admin/storefront/theme')
  const dark = page.locator('[data-slot="card"]').filter({ has: page.getByText('Dark mode', { exact: true }) }).first()
  await dark.scrollIntoViewIfNeeded()
  await shot(dark, '99-theme-dark-mode')
  const width = page.locator('[data-slot="card"]').filter({ has: page.getByText('Full width (use the whole screen)') }).first()
  await width.scrollIntoViewIfNeeded()
  await shot(width, '100-theme-page-width')
})

test('menus', async ({ page }) => {
  await page.goto('/admin/storefront/menus')
  await expect(page.getByText('Add to menu').first()).toBeVisible()
  await shot(page, '101-menus-drag')
})

test('permission matrix', async ({ page }) => {
  await visit(page, '/admin/roles?view=matrix', '102-permission-matrix')
})

test('webhooks', async ({ page }) => {
  await page.goto('/admin/settings/webhooks')
  await page.getByRole('button', { name: 'Add endpoint' }).first().click()
  await page.waitForTimeout(300)
  await shot(page, '103-webhooks')
})

test('accounting: mapping and financial reports', async ({ page }) => {
  await visit(page, '/admin/accounting/mapping', '104-account-mapping')
  await visit(page, '/admin/accounting/statements', '105-financial-reports')
})

test('hr: roster and commission', async ({ page }) => {
  for (const [name, code, start, end] of [['Morning', 'M', '09:00', '17:00'], ['Evening', 'E', '14:00', '22:00']]) {
    await page.goto('/admin/hr/shifts')
    await expect(page.getByRole('button', { name: 'Add shift' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    if (await page.getByRole('cell', { name, exact: true }).count()) continue
    await page.getByRole('button', { name: 'Add shift' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByLabel('Code').fill(code)
    await dialog.getByLabel('Starts').fill(start)
    await dialog.getByLabel('Ends').fill(end)
    await dialog.getByRole('button', { name: /^(Save|Add)/ }).last().click()
    await expect(dialog).toBeHidden()
  }
  for (const [name, phone, user] of [['Rahim Uddin', '01711000001', 'Demo Cashier'], ['Karima Begum', '01711000002', null], ['Sohel Rana', '01711000003', null]] as const) {
    await page.goto('/admin/hr/employees')
    await expect(page.getByRole('button', { name: 'New employee' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    if (await page.getByText(name, { exact: true }).count()) continue
    await page.getByRole('button', { name: 'New employee' }).click()
    const dialog = page.getByRole('dialog', { name: 'New employee' })
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Phone', { exact: true }).fill(phone)
    if (user) {
      await dialog.getByPlaceholder('Search users by name or e-mail').fill(user)
      await dialog.getByRole('list', { name: 'Matching users' }).getByRole('button', { name: new RegExp(user) }).first().click()
    }
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page).toHaveURL(/hr\/employees\/[^/]+$/)
    if (user) {
      await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
      const edit = page.getByRole('dialog')
      await edit.getByLabel('Sales commission %').fill('2')
      await edit.getByRole('button', { name: 'Save' }).click()
      await expect(edit).toBeHidden()
    }
  }

  await page.goto('/admin/hr/roster')
  await page.getByRole('button', { name: 'Next week' }).click()
  const table = page.getByRole('table')
  await expect(table.getByRole('combobox', { name: /^Sohel Rana on/ })).toHaveCount(7)
  const plan: [string, number, RegExp][] = [
    ['Rahim Uddin', 0, /^M /], ['Rahim Uddin', 1, /^M /], ['Rahim Uddin', 2, /^E /], ['Rahim Uddin', 3, /^E /], ['Rahim Uddin', 6, /Day off/],
    ['Karima Begum', 0, /^E /], ['Karima Begum', 1, /^E /], ['Karima Begum', 2, /^M /], ['Karima Begum', 3, /Day off/], ['Karima Begum', 4, /^M /],
    ['Sohel Rana', 1, /Day off/], ['Sohel Rana', 2, /^E /], ['Sohel Rana', 3, /^M /], ['Sohel Rana', 4, /^E /], ['Sohel Rana', 5, /^M /],
  ]
  for (const [name, day, option] of plan) {
    await table.getByRole('combobox', { name: new RegExp(`^${name} on`) }).nth(day).click()
    await page.getByRole('option', { name: option }).first().click()
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1600, height: 760 })
  await page.evaluate("for (let e = document.querySelector('table'); e; e = e.parentElement) e.scrollLeft = 0")
  await page.getByRole('heading', { level: 1 }).click()
  await shot(page, '106-duty-roster')
  await page.setViewportSize({ width: 1366, height: 860 })
  const save = page.getByRole('button', { name: 'Save roster' })
  if (await save.isEnabled()) {
    await save.click()
    await expect(page.getByText(/Roster saved/)).toBeVisible()
  }

  await visit(page, '/admin/hr/commission', '107-commission')
})

test('content: ready-made pages', async ({ page }) => {
  await page.goto('/admin/content/pages/new')
  await expect(page.getByText('Start from a ready-made page')).toBeVisible()
  await shot(page, '108-content-ready-made')
})
