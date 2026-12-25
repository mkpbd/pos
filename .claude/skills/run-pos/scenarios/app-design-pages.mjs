// Page builder on the admin's own pages (U2): a page designed as a whole. A page of one record
// ("One supplier"), the list of pages, and the till on the canvas. Run with app-design-customers.mjs:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-pages.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, draftOrder, mockAppDesigns } from '../app-design-mock.mjs'

const reply = (data, pagination) => () => ({ success: true, data, meta: { request_id: 'run', ...(pagination ? { pagination: { current_page: 1, per_page: 25, total: data.length, last_page: 1 } } : {}) } })
const supplier = (id, code, name) => ({ id, code, name, contact_person: 'Kamal Hossain', email: null, phone: '01700000001', address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null, created_at: '2026-12-25T01:06:10+00:00', updated_at: '2026-12-25T01:06:10+00:00' })
const PRAN = supplier('s-1', 'SUP-0001', 'Pran Distribution Ltd')
const MILLS = supplier('s-2', 'SUP-0002', 'Local Mills Wholesale')
const ANSWERS = {
  'GET /suppliers': reply([PRAN, MILLS], true),
  'GET /suppliers/s-1': reply(PRAN),
  'GET /suppliers/s-2': reply(MILLS),
  'GET /purchasing/supplier-balances': reply({ 's-1': '9637.50', 's-2': '0.00' }),
  'GET /purchasing/supplier-products': reply([], true),
  'GET /branches': reply([{ id: 'b-1', code: 'MAIN', name: 'Main Branch', email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: false, settings: {}, stores: [{ id: 'st-1', code: 'MAIN', name: 'Main Store', is_active: true, is_default: true }] }], true),
}
const PERMISSIONS = ['suppliers.view', 'suppliers.manage', 'purchases.view', 'pos.sell']

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const backend = await mockAppDesigns(page, { target: 'suppliers.supplier', also: ['suppliers', 'sales', 'sales.sale', 'pos'], answers: ANSWERS, permissions: PERMISSIONS })
  const failed = []
  const step = async (name, fn) => {
    try {
      await fn()
      console.log(`ok   ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 2).join(' ')}`)
      await shot(`fail-${name}`).catch(() => {})
    }
  }
  const heading = (where, name) => where.getByRole('heading', { name, level: 1 })

  await page.goto('/admin/page-designs')
  await expect(page.getByRole('heading', { name: 'Page designs' })).toBeVisible({ timeout: 40_000 })

  await step('list-finds-a-page', async () => {
    await expect(page.getByTestId(/^page-design-/)).toHaveCount(5)
    await page.getByRole('searchbox').fill('supplier')
    await expect(page.getByTestId(/^page-design-/)).toHaveCount(2)
    await shot('01-list')
  })

  await step('a-page-of-one-record-asks-for-one', async () => {
    const row = page.getByTestId('page-design-suppliers.supplier')
    await expect(row.getByRole('button', { name: /Design/ })).toHaveCount(0)
    await row.getByRole('link', { name: /Find a record/ }).click()
    await expect(heading(page, 'Suppliers')).toBeVisible()
    await page.getByRole('link', { name: 'Pran Distribution Ltd' }).click()
    await expect(heading(page, 'Pran Distribution Ltd')).toBeVisible()
    await shot('02-original')
  })

  await step('design-this-page', async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design this page' }).click()
    await expect(heading(canvas, 'Pran Distribution Ltd')).toBeVisible({ timeout: 40_000 })
    if (backend.created[0]?.key !== 'app:suppliers.supplier') throw new Error(JSON.stringify(backend.created))
    await expect(page.getByRole('link', { name: 'Open the page' })).toHaveAttribute('href', '/admin/suppliers/s-1')
  })

  await step('a-click-picks-the-page-itself', async () => {
    await heading(canvas, 'Pran Distribution Ltd').click()
    await expect(page.getByTestId('mini-toolbar').getByText('The page itself', { exact: true })).toBeVisible()
    await page.keyboard.press('Delete')
    await expect(page.getByText(/The page needs The page itself, so it cannot be deleted/).first()).toBeVisible()
  })

  await step('narrow-the-page', async () => {
    await page.getByRole('tab', { name: 'Style' }).click()
    await page.getByRole('button', { name: 'Size', exact: true }).click()
    await page.getByRole('textbox', { name: 'Maximum width' }).or(page.getByRole('spinbutton', { name: 'Maximum width' })).fill('700')
    await page.keyboard.press('Tab')
    await expect(canvas.locator('.b-app-part')).toHaveCSS('width', '700px')
  })

  await step('a-laptop-width-of-its-own', async () => {
    const devices = page.getByRole('group', { name: 'Canvas width' })
    await devices.getByRole('button', { name: 'Laptop view' }).click()
    await expect.poll(() => canvas.locator('html').evaluate(() => window.innerWidth)).toBe(1152)
    await page.getByRole('textbox', { name: 'Maximum width' }).or(page.getByRole('spinbutton', { name: 'Maximum width' })).fill('600')
    await page.keyboard.press('Tab')
    await expect(canvas.locator('.b-app-part')).toHaveCSS('width', '600px')
    await devices.getByRole('button', { name: 'Desktop view' }).click()
    await expect(canvas.locator('.b-app-part')).toHaveCSS('width', '700px')
  })

  await step('add-around-it', async () => {
    await page.getByRole('button', { name: 'Add Notice', exact: true }).click()
    await expect.poll(() => draftOrder(backend).join()).toBe('page,notice')
    await shot('03-designed')
  })

  await step('without-a-record-the-rest-can-be-edited', async () => {
    const kept = await page.evaluate(() => localStorage.getItem('pos.page-designs.records'))
    await page.evaluate(() => localStorage.removeItem('pos.page-designs.records'))
    await page.reload()
    await expect(canvas.getByText(/This page shows one record at a time/)).toBeVisible({ timeout: 40_000 })
    await expect(page.getByRole('link', { name: 'Open the page' })).toHaveCount(0)
    await shot('04-no-record')
    await page.evaluate((value) => localStorage.setItem('pos.page-designs.records', value), kept)
    await page.reload()
    await expect(heading(canvas, 'Pran Distribution Ltd')).toBeVisible({ timeout: 40_000 })
  })

  await step('publish', async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
    await expect.poll(() => backend.liveVersion).toBe(1)
  })

  await step('live-on-every-record', async () => {
    for (const { id, name } of [PRAN, MILLS]) {
      await page.goto(`/admin/suppliers/${id}`)
      await expect(heading(page, name)).toBeVisible()
      await expect(page.locator('.app-design .b-app-part')).toHaveCSS('width', '700px')
    }
    await shot('05-live')
    // The laptop's own width, on the real page.
    const wide = page.viewportSize()
    await page.setViewportSize({ width: 1200, height: 900 })
    await expect(page.locator('.app-design .b-app-part')).toHaveCSS('width', '600px')
    await page.setViewportSize(wide)
    await page.goto('/admin/suppliers')
    await expect(heading(page, 'Suppliers')).toBeVisible()
    await expect(page.locator('.app-design')).toHaveCount(0)
  })

  await step('typed-text-stays-when-the-design-changes', async () => {
    await page.goto('/admin/suppliers/s-1')
    await page.getByRole('button', { name: /Edit/ }).first().click()
    await page.getByRole('dialog').getByLabel(/^Name/).fill('Pran Foods')
    backend.live = null
    // The signed-in user is asked for again when the window comes back into view.
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await page.waitForTimeout(500)
    await expect(page.getByRole('dialog').getByLabel(/^Name/)).toHaveValue('Pran Foods')
    await page.keyboard.press('Escape')
  })

  await step('the-till-on-the-canvas-leaves-the-real-cart', async () => {
    // No store chosen yet: the till picks one as soon as it is drawn, and keeps its cart in the browser.
    const cart = JSON.stringify({ state: { carts: { 'b-1': { storeId: null, customer: null, soldBy: null, lines: [], notes: 'a sale in another tab', heldSaleId: null, pendingCheckout: null } } }, version: 0 })
    const till = await mockAppDesigns(page, { target: 'pos', answers: ANSWERS, permissions: PERMISSIONS })
    till.content = { ...backend.content, sections: JSON.parse(JSON.stringify(backend.content.sections).replaceAll('suppliers.supplier:page', 'pos:page')) }
    await page.evaluate((value) => localStorage.setItem('pos-carts', value), cart)
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(canvas.locator('.b-app-part').getByText('Main Store').first()).toBeVisible({ timeout: 40_000 })
    await page.waitForTimeout(500)
    await shot('06-till')
    expect(await page.evaluate(() => localStorage.getItem('pos-carts'))).toBe(cart)
    const changes = till.writes.filter((call) => !call.includes('/storefront/builder/'))
    if (changes.length) throw new Error(changes.join())
  })

  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
