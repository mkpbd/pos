import { expect, test, type Locator, type Page } from '@playwright/test'

// Captures the pictures of docs/manual/PRODUCT_ENTRY.bn.md against the full-stack backend
// (pos_e2e, see TESTING_GUIDE "End-to-end"). Not part of the suite.
test.skip(!process.env.MANUAL_SHOTS || !process.env.E2E_BACKEND, 'Set MANUAL_SHOTS=1 and E2E_BACKEND=1')
test.setTimeout(300_000)

const dir = '../docs/manual/images'
const stamp = String(Date.now()).slice(-4)
const herbal = `Herbal tea ${stamp}`
const [first, second, copy] = [`Tulsi Tea 100g ${stamp}`, `Green Tea 100g ${stamp}`, `Green Tea 250g ${stamp}`]

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(600)
}

async function shot(target: Page | Locator, name: string, fullPage = false) {
  const page = 'page' in target ? target.page() : target
  await settle(page)
  await target.screenshot({ path: `${dir}/${name}.png`, animations: 'disabled', ...(fullPage ? { fullPage } : {}) })
}

/** Waits until earlier toasts are gone, so a picture shows only what it is about. */
const noToasts = (page: Page) => expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 })

const card = (page: Page, title: string) => page.locator('[data-slot="card"]').filter({ has: page.getByText(title, { exact: true }) }).first()

async function signIn(page: Page) {
  await page.goto('/admin/login')
  await page.getByLabel('E-mail').fill('owner@demo.test')
  await page.getByLabel('Password').fill('password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
}

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop pictures')
  test.use({ viewport: { width: 1366, height: 860 } })

  test('product entry pictures', async ({ page }) => {
    await signIn(page)
    await page.goto('/admin/products/new')
    await page.getByLabel('Name', { exact: true }).fill(first)

    // A category that does not exist yet, made from the form.
    await page.getByRole('combobox', { name: 'Category', exact: true }).click()
    await page.getByPlaceholder('Search categories…').fill(herbal)
    await expect(page.getByRole('button', { name: `Create “${herbal}”` })).toBeVisible()
    await shot(card(page, 'Details'), '78-category-create')
    await page.getByRole('button', { name: `Create “${herbal}”` }).click()
    const dialog = page.getByRole('dialog', { name: 'New category' })
    await expect(dialog.getByLabel('Name')).toHaveValue(herbal)
    await shot(page, '79-category-quick-add')
    await dialog.getByRole('button', { name: 'Create category' }).click()
    await expect(page.getByRole('combobox', { name: 'Category', exact: true })).toHaveText(herbal)

    // Price from cost and profit %, a barcode made by the shop, and the stock in hand.
    await page.getByLabel('Cost price').fill('40')
    await page.getByLabel('Profit %').fill('25')
    await expect(page.getByLabel('Selling price')).toHaveValue('50.00')
    await page.getByRole('switch', { name: 'Make a barcode' }).click()
    await shot(card(page, 'Price'), '80-price-profit-barcode')
    await page.getByLabel('Quantity in stock').fill('24')
    const store = page.getByRole('combobox', { name: 'In store' })
    if ((await store.textContent())?.includes('Choose')) {
      await store.click()
      await page.getByRole('option', { name: /Main Store/ }).first().click()
    }
    await shot(card(page, 'Opening stock'), '81-opening-stock')
    await noToasts(page)
    await page.evaluate('window.scrollTo(0, 0)')
    await shot(page, '82-new-product-form', true)

    await page.getByRole('button', { name: 'Create & add another' }).click()
    await expect(page.getByText(`${first} created.`)).toBeVisible()
    await page.evaluate('window.scrollTo(0, 0)')
    await shot(page, '83-add-another')

    // The same name or a used barcode is named before saving.
    await page.getByLabel('Name', { exact: true }).fill(first)
    await expect(page.getByText(`A product named ${first} already exists.`)).toBeVisible()
    await shot(card(page, 'Details'), '84-name-exists')
    await page.getByLabel('Name', { exact: true }).fill(second)
    await page.getByLabel('Cost price').fill('30')
    await page.getByLabel('Selling price').fill('45')
    await page.getByRole('button', { name: 'Create product' }).click()
    await expect(page.getByRole('heading', { level: 1, name: second })).toBeVisible()

    // A copy: same details and prices, its own name and SKU.
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Copy', exact: true }).click()
    await expect(page.getByText(`Copied from ${second}.`, { exact: false })).toBeVisible()
    await page.getByLabel('Name', { exact: true }).fill(copy)
    await noToasts(page)
    await page.evaluate('window.scrollTo(0, 0)')
    await shot(page, '85-copy-product')
    await page.getByRole('button', { name: 'Create product' }).click()
    await expect(page.getByRole('heading', { level: 1, name: copy })).toBeVisible()

    // Bulk edit: add the chosen products to one more category.
    await page.goto(`/admin/products?search=${encodeURIComponent(stamp)}`)
    for (const name of [first, second, copy]) await page.getByRole('checkbox', { name: `Select ${name}` }).click()
    await shot(page, '86-products-selected')
    await page.getByRole('button', { name: 'Edit selected' }).click()
    const bulk = page.getByRole('dialog', { name: 'Edit 3 products' })
    await bulk.getByRole('checkbox', { name: 'Add to categories' }).click()
    await bulk.getByRole('combobox', { name: 'Add to categories' }).click()
    await page.getByPlaceholder('Search categories…').fill('Bever')
    await page.getByRole('option', { name: 'Grocery › Beverages' }).click()
    await page.keyboard.press('Escape')
    await expect(bulk.getByRole('list', { name: 'Chosen categories' })).toContainText('Beverages')
    await shot(bulk, '87-bulk-add-categories')
    await bulk.getByRole('button', { name: 'Apply to 3 products' }).click()
    await expect(page.getByText(/^3 products updated/)).toBeVisible()
  })
})

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone picture')

  test('new product on a phone', async ({ page }) => {
    await signIn(page)
    await page.goto('/admin/products/new')
    await page.getByLabel('Name', { exact: true }).fill(`Lemon Tea ${stamp}`)
    await page.getByLabel('Cost price').fill('20')
    await page.getByLabel('Profit %').fill('30')
    await expect(page.getByLabel('Selling price')).toHaveValue('26.00')
    await card(page, 'Price').scrollIntoViewIfNeeded()
    await shot(page, '88-new-product-phone')
  })
})
