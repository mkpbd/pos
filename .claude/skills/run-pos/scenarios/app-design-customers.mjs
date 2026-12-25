// Page builder on the admin's own pages (U1), pilot: Customers. Run before each change of the
// builder or of a page that can be designed:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-customers.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, draftOrder, mockAppDesigns } from '../app-design-mock.mjs'

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const backend = await mockAppDesigns(page)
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
  const bar = page.getByTestId('mini-toolbar')
  const panel = async (name) => {
    const button = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  }
  const layer = (id) => page.locator(`[data-layer-id="${id}"]`)
  const heads = (where) => where.getByRole('table').first().getByRole('columnheader').allTextContents()
  // A click on the canvas reaches the editor by message: wait until its toolbar names what was picked.
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const column = (name) => canvas.getByRole('table').first().getByRole('columnheader', { name, exact: true })
  const order = (expected) => expect.poll(() => draftOrder(backend).join(), { timeout: 8_000 }).toBe(expected)
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const list = page.getByText('Rina Akter')

  await page.goto('/admin/customers')
  await expect(list).toBeVisible({ timeout: 40_000 })
  await shot('01-original')
  const original = await heads(page)

  await step('design-this-page', async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design this page' }).click()
    await expect(canvas.getByText('Rina Akter')).toBeVisible({ timeout: 40_000 })
    if (backend.created[0]?.key !== 'app:customers.list' || backend.created[0]?.from !== 'starter') throw new Error(JSON.stringify(backend.created))
    await order('header,tabs,filters,table,pagination,groups')
  })

  await step('canvas-shows-the-page', async () => {
    // The customers table, then the groups panel (both tabs' content shows on the canvas).
    expect(await heads(canvas)).toEqual(original)
  })

  await step('clicks-select-and-do-nothing-else', async () => {
    const before = backend.writes.length
    await canvas.getByRole('row', { name: /Kamrul/ }).getByRole('button').last().click()
    await canvas.getByRole('tab', { name: 'Groups' }).click()
    await expect(canvas.getByRole('dialog')).toHaveCount(0)
    await expect(canvas.getByRole('tab', { name: 'Customers' })).toHaveAttribute('data-state', 'active')
    if (backend.writes.length !== before) throw new Error(backend.writes.slice(before).join())
  })

  await step('rename-and-widen-a-column', async () => {
    await pick(column('Phone'), 'Phone')
    await page.getByRole('textbox', { name: 'Words' }).fill('Mobile')
    await page.getByLabel('Column width').fill('220')
    await page.getByLabel('Column width').press('Tab')
    await expect(column('Mobile')).toHaveCSS('width', /^2[12]\d/)
    await shot('02-column')
  })

  await step('move-and-remove-columns', async () => {
    await pick(column('Mobile'), 'Mobile')
    await bar.getByRole('button', { name: /down/i }).click()
    await pick(column('Status'), 'Status')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect.poll(() => heads(canvas)).toEqual(['', 'Customer', 'Group', 'Mobile', 'Credit limit', 'Balance owed', 'Actions'])
    // One the page needs stays.
    await pick(column('Customer'), 'Customer')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText('The page needs Customer, so it stays.').first()).toBeVisible()
  })

  await step('rename-the-title', async () => {
    await pick(canvas.getByRole('heading', { name: 'Customers', exact: true }).locator('[data-builder-item]'), 'Title')
    await page.getByRole('textbox', { name: 'Words' }).fill('Our customers')
    await expect(canvas.getByRole('heading', { name: 'Our customers' })).toBeVisible()
  })

  await step('move-a-part', async () => {
    await panel('Layers')
    await layer('p-filters').click()
    await layer('p-filters').press('Alt+ArrowUp')
    await order('header,filters,tabs,table,pagination,groups')
  })

  await step('take-a-part-off-and-put-it-back', async () => {
    await layer('p-tabs').click()
    await layer('p-tabs').press('Delete')
    await page.getByRole('alertdialog', { name: 'Take “Tabs” off the page?' }).getByRole('button', { name: 'Delete' }).click()
    await order('header,filters,table,pagination,groups')
    await layer('p-header').click()
    await panel('Add')
    await expect(page.getByTestId('add-part-tabs')).toHaveAccessibleName(/^Add/)
    await page.getByTestId('add-part-tabs').click()
    await order('header,tabs,filters,table,pagination,groups')
    // Its tile now finds it.
    await expect(page.getByTestId('add-part-tabs')).toHaveAccessibleName('Show Tabs on the page')
  })

  await step('a-needed-part-stays', async () => {
    await panel('Layers')
    await layer('p-table').click()
    await layer('p-table').press('Delete')
    await expect(page.getByText(/The page needs Customer list, so it cannot be deleted/).first()).toBeVisible()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await order('header,tabs,filters,table,pagination,groups')
  })

  await step('add-more-around-the-parts', async () => {
    await layer('p-header').click()
    await panel('Add')
    await page.getByRole('button', { name: 'Add Notice', exact: true }).click()
    await order('header,notice,tabs,filters,table,pagination,groups')
    await shot('03-designed')
  })

  await step('survives-a-reload', async () => {
    await page.reload()
    await expect(canvas.getByRole('heading', { name: 'Our customers' })).toBeVisible({ timeout: 40_000 })
    expect(await heads(canvas)).toEqual(['', 'Customer', 'Group', 'Mobile', 'Credit limit', 'Balance owed', 'Actions'])
    await order('header,notice,tabs,filters,table,pagination,groups')
  })

  await step('tablet-and-phone-on-the-canvas', async () => {
    for (const device of ['Tablet', 'Mobile']) {
      await page.getByRole('button', { name: `${device} view` }).click()
      await expect(canvas.getByRole('heading', { name: 'Our customers' })).toBeVisible()
      await page.waitForTimeout(400)
      await shot(`04-canvas-${device.toLowerCase()}`)
    }
  })

  await step('page-check', async () => {
    await page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name: /Check/ }).click()
    await expect(page.getByTestId('check-panel')).toBeVisible()
    await expect(page.getByTestId('check-speed')).toHaveCount(0)
    await shot('05-check')
  })

  await step('others-see-the-original-until-published', async () => {
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible()
    expect(await heads(page)).toEqual(original)
  })

  await step('publish', async () => {
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(canvas.getByText('Rina Akter')).toBeVisible({ timeout: 40_000 })
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.waitForTimeout(400)
    await shot('06-publish')
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
    await expect.poll(() => backend.liveVersion).toBe(1)
  })

  await step('live-page-shows-the-design', async () => {
    await page.getByRole('button', { name: 'Back to page designs' }).or(page.getByRole('link', { name: 'Back to page designs' })).first().click()
    await expect(page.getByRole('heading', { name: 'Page designs' })).toBeVisible()
    await shot('07-page-designs')
    await page.getByRole('link', { name: 'Open the page Customers' }).click()
    await expect(page.getByRole('heading', { name: 'Our customers' })).toBeVisible()
    await expect(list).toBeVisible()
    expect(await heads(page)).toEqual(['', 'Customer', 'Group', 'Mobile', 'Credit limit', 'Balance owed', 'Actions'])
    await shot('08-live')
  })

  await step('live-page-works', async () => {
    await page.getByRole('textbox', { name: 'Search customers' }).fill('nusrat')
    await expect(list).toHaveCount(0)
    await expect(page.getByText('Nusrat Jahan')).toBeVisible()
    await page.getByRole('textbox', { name: 'Search customers' }).fill('')
    await expect(list).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.getByText('Habib Khan')).toBeVisible()
    await page.getByRole('tab', { name: 'Groups' }).click()
    await expect(page.getByText('Buys in bulk')).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Mobile' })).toHaveCount(0)
    await page.getByRole('tab', { name: 'Customers' }).click()
    await page.getByRole('button', { name: 'Previous page' }).click()
    await expect(list).toBeVisible()
    await page.getByRole('button', { name: /New customer/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
  })

  await step('live-widths', async () => {
    try {
      for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(400)
        await expect(page.getByRole('heading', { name: 'Our customers' })).toBeVisible()
        const over = await wide()
        await shot(`09-live-${name}`)
        if (over > 0) throw new Error(`${name}: the page scrolls sideways by ${over}px`)
      }
    } finally {
      await page.setViewportSize({ width: 1600, height: 1000 })
    }
  })

  await step('live-dark-and-bangla', async () => {
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('10-live-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    backend.locale = 'bn'
    try {
      await page.reload()
      await expect(list).toBeVisible()
      // Words without Bangla stay as written; the page's own follow the language.
      await expect(page.getByRole('columnheader', { name: 'কাস্টমার', exact: true })).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'Mobile', exact: true })).toBeVisible()
      await shot('11-live-bangla')
    } finally {
      backend.locale = 'en'
    }
  })

  await step('a-button-opens-an-admin-page', async () => {
    const elements = backend.live.sections[0].columns[0].elements
    elements.push({ ...elements.find((e) => e.type === 'notice'), id: 'e_go', type: 'button', translations: {}, props: { label: 'To the layaways', link: { url: '/layaways' }, variant: 'primary', size: 'md', full_width: false } })
    await page.reload()
    const loads = await page.evaluate(() => performance.timeOrigin)
    await page.getByRole('link', { name: 'To the layaways' }).click()
    await expect(page).toHaveURL(/\/admin\/layaways$/)
    // Inside the application: no new page load.
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(loads)
    elements.pop()
    await page.goto('/admin/customers')
  })

  await step('a-broken-design-shows-the-original', async () => {
    backend.broken = true
    try {
      await page.reload()
      await expect(list).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible()
      expect(await heads(page)).toEqual(original)
    } finally {
      backend.broken = false
    }
  })

  await step('original-on-request', async () => {
    await page.goto('/admin/customers?original=1')
    await expect(list).toBeVisible()
    expect(await heads(page)).toEqual(original)
  })

  await step('reset-to-original', async () => {
    await page.goto('/admin/page-designs')
    await page.getByRole('button', { name: 'Reset Customers to the original design' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset to original' }).click()
    await expect(page.getByText('“Customers” shows the original page again.')).toBeVisible()
    await page.getByRole('link', { name: 'Open the page Customers' }).click()
    await expect(list).toBeVisible()
    expect(await heads(page)).toEqual(original)
    // The draft is still there.
    await order('header,notice,tabs,filters,table,pagination,groups')
  })

  // Nothing was asked for that needs a right to the online store.
  const store = backend.refused.filter((call) => /storefront|cms|media/.test(call))
  await step('no-store-requests', async () => { if (store.length) throw new Error([...new Set(store)].join(' | ')) })
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
