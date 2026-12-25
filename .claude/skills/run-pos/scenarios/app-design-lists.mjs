// Page builder on the admin's list pages (U4), here Suppliers: a design from before U4 (the page as
// a whole) still draws, is taken apart, and its columns, filters and buttons are designed one by one:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-lists.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, draftOrder, mockAppDesigns } from '../app-design-mock.mjs'

const NAMES = ['Pran Distribution Ltd', 'Local Mills Wholesale', 'City Sugar', 'Meghna Traders', 'Bay Fisheries', 'Square Foods', 'Akij Dairy']
const SUPPLIERS = NAMES.map((name, i) => ({ id: `s-${i + 1}`, code: `SUP-000${i + 1}`, name, contact_person: `Agent ${i + 1}`, email: null, phone: `0170000000${i + 1}`, address: null, tax_number: null, payment_terms_days: 15 + i, opening_balance: '0.00', notes: null, is_active: i !== 1, archived_at: null, created_at: '2026-12-25T01:06:10+00:00', updated_at: '2026-12-25T01:06:10+00:00' }))
const reply = (data, pagination) => ({ success: true, data, meta: { request_id: 'run', ...(pagination ? { pagination } : {}) } })
const asked = []
const ANSWERS = {
  'GET /suppliers': (q) => {
    asked.push(q.toString())
    const found = SUPPLIERS.filter((s) => s.name.toLowerCase().includes((q.get('search') ?? '').toLowerCase())), current = Number(q.get('page') ?? 1)
    return reply(found.slice((current - 1) * 5, current * 5), { current_page: current, per_page: 5, total: found.length, last_page: Math.max(1, Math.ceil(found.length / 5)) })
  },
  'GET /purchasing/supplier-balances': () => reply({ 's-1': '9637.50', 's-2': '0.00', 's-3': '120.00' }),
  'GET /suppliers/s-1': () => reply(SUPPLIERS[0]),
  'GET /purchasing/supplier-products': () => reply([], { current_page: 1, per_page: 25, total: 0, last_page: 1 }),
}

/** What the builder saved for this page before U4: one element, with words of its own. */
const VIS = { desktop: true, tablet: true, mobile: true }
const AS_A_WHOLE = { schema_version: 1, sections: [{ id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, style: {}, visibility: VIS, hidden: false, schedule: null, translations: {}, columns: [{ id: 'c_page', type: 'column', width: { base: 100 }, style: {}, elements: [{ id: 'p-page', type: 'app_part', props: { part: 'suppliers:page', fields: [{ id: 'title', label: 'Our suppliers', hidden: false, width: null }, { id: 'description', label: '', hidden: false, width: null }] }, style: {}, visibility: VIS, hidden: false, schedule: null, translations: { bn: { 'fields.title.label': 'আমাদের সরবরাহকারী' } } }] }] }] }

export default async ({ page, canvas, shot, expect, mod }) => {
  page.setDefaultTimeout(8_000)
  const backend = await mockAppDesigns(page, { target: 'suppliers', also: ['suppliers.supplier', 'customers.list'], answers: ANSWERS, permissions: ['suppliers.view', 'suppliers.manage', 'purchases.view', 'reports.export', 'imports.manage'], content: structuredClone(AS_A_WHOLE) })
  backend.live = structuredClone(AS_A_WHOLE)
  backend.liveVersion = 1
  const failed = []
  const step = async (name, fn) => {
    try {
      await fn()
      console.log(`ok   ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`)
      await shot(`fail-${name}`).catch(() => {})
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const panel = async (name) => {
    const button = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  }
  // The parts got ids of their own when the page was taken apart.
  const layer = (part) => page.locator(`[data-layer-id="${backend.content.sections[0].columns[0].elements.find((e) => e.props.part === `suppliers:${part}`).id}"]`)
  const table = (where) => where.getByRole('table').first()
  const heads = (where) => table(where).getByRole('columnheader').allTextContents()
  const firstRow = async (where) => (await table(where).getByRole('row').nth(1).getByRole('cell').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
  // A click on the canvas reaches the editor by message: wait until its toolbar names what was picked.
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const column = (name) => table(canvas).getByRole('columnheader', { name, exact: true })
  const order = (expected) => expect.poll(() => draftOrder(backend).join(), { timeout: 8_000 }).toBe(expected)
  // An item picked before stays open in the list on the right: the words of the lowest one.
  const words = page.getByRole('textbox', { name: 'Words', exact: true }).last()
  const title = (where, name) => where.getByRole('heading', { name, level: 1 })

  let original = []
  let cells = []
  await step('a-design-from-before-still-draws', async () => {
    await page.goto('/admin/suppliers?original=1')
    await expect(page.getByText('Pran Distribution Ltd')).toBeVisible({ timeout: 40_000 })
    original = await heads(page)
    cells = await firstRow(page)
    await shot('01-original')
    await page.goto('/admin/suppliers')
    await expect(title(page, 'Our suppliers')).toBeVisible()
    await expect(page.getByText('Pran Distribution Ltd')).toBeVisible()
    expect(await heads(page)).toEqual(original)
  })

  await step('take-it-apart', async () => {
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(title(canvas, 'Our suppliers')).toBeVisible({ timeout: 40_000 })
    // Picked first: the page as one. Its own words lie under that click.
    await table(canvas).getByRole('row').nth(1).click()
    await expect(bar.getByText('The page itself', { exact: true })).toBeVisible()
    await shot('02-as-a-whole')
    await page.getByTestId('split-parts').click()
    await order('header,filters,table,pagination')
    // The title keeps the words it was given.
    await expect(title(canvas, 'Our suppliers')).toBeVisible()
    expect(await heads(canvas)).toEqual(original)
    expect(await firstRow(canvas)).toEqual(cells)
    await shot('03-in-parts')
  })

  await step('undo-makes-it-one-again', async () => {
    await page.keyboard.press(`${mod}+z`)
    await order('page')
    await page.keyboard.press(`${mod}+Shift+z`)
    await order('header,filters,table,pagination')
  })

  await step('columns-move-with-their-cells', async () => {
    // Code off, Contact named "Agent" and two places to the right.
    await pick(column('Code'), 'Code')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(column('Code')).toHaveCount(0)
    await pick(column('Contact'), 'Contact')
    await words.fill('Agent')
    await expect(column('Agent')).toBeVisible()
    await pick(column('Agent'), 'Agent')
    await bar.getByRole('button', { name: /down/i }).click()
    await bar.getByRole('button', { name: /down/i }).click()
    const now = await heads(canvas)
    expect(now.indexOf('Agent')).toBe(original.indexOf('Contact') + 1)
    // Each cell still stands under its own heading.
    const row = await firstRow(canvas)
    for (const [i, name] of now.entries()) expect(row[i]).toBe(cells[original.indexOf(name === 'Agent' ? 'Contact' : name)])
    await shot('04-columns')
  })

  await step('one-the-page-needs-stays', async () => {
    await pick(column('Name'), 'Name')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText('The page needs Name, so it stays.').first()).toBeVisible()
    await expect(column('Name')).toBeVisible()
  })

  await step('buttons-and-filters', async () => {
    await pick(canvas.getByRole('button', { name: 'New supplier' }), 'New supplier')
    await words.fill('Add a supplier')
    await expect(canvas.getByRole('button', { name: 'Add a supplier' })).toBeVisible()
    await pick(canvas.getByRole('button', { name: 'Import suppliers' }).or(canvas.getByRole('link', { name: 'Import suppliers' })), /^Import/)
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(canvas.getByText('Import suppliers')).toHaveCount(0)
    // The switch before the search box.
    await pick(canvas.getByText('Archived', { exact: true }), 'Archived')
    await bar.getByRole('button', { name: /up/i }).click()
    await expect.poll(async () => (await canvas.getByText('Archived', { exact: true }).boundingBox()).x < (await canvas.getByRole('textbox').first().boundingBox()).x).toBe(true)
  })

  await step('page-numbers-above-the-list', async () => {
    await panel('Layers')
    await layer('pagination').click()
    await layer('pagination').press('Alt+ArrowUp')
    await order('header,filters,pagination,table')
    await layer('pagination').press('Delete')
    await expect(page.getByText(/The page needs Page numbers, so it cannot be deleted/).first()).toBeVisible()
    await shot('05-designed')
  })

  await step('publish', async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
    await expect.poll(() => backend.liveVersion).toBe(2)
  })

  await step('on-to-another-page', async () => {
    const picker = page.getByRole('button', { name: 'Go to another page' })
    await picker.click()
    const option = (name) => page.getByRole('option', { name })
    await expect(option(/^Suppliers/)).toHaveAttribute('aria-current', 'page')
    await expect(option(/^One supplier/)).toHaveAttribute('aria-disabled', 'true')
    await page.waitForTimeout(300)
    await shot('06-other-pages')
    // It has no design yet: the first one is made from the page as it is.
    await page.keyboard.type('custom')
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(title(canvas, 'Customers')).toBeVisible({ timeout: 40_000 })
    await expect(canvas.getByText('Rina Akter')).toBeVisible()
    expect(backend.created.map((made) => made.key)).toEqual(['app:customers.list'])
    await shot('06-another-page')
    // Back through the command box.
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('suppliers')
    await page.getByTestId('command-page:suppliers').click()
    await expect(title(canvas, 'Our suppliers')).toBeVisible({ timeout: 40_000 })
    await expect(page).toHaveURL(new RegExp(`${APP_DOC_ID}$`))
  })

  await step('the-live-page-has-it', async () => {
    await page.goto('/admin/suppliers')
    await expect(title(page, 'Our suppliers')).toBeVisible()
    await expect(page.getByText('Pran Distribution Ltd')).toBeVisible()
    const now = await heads(page)
    expect(now).not.toContain('Code')
    expect(now.indexOf('Agent')).toBe(original.indexOf('Contact') + 1)
    const row = await firstRow(page)
    for (const [i, name] of now.entries()) expect(row[i]).toBe(cells[original.indexOf(name === 'Agent' ? 'Contact' : name)])
    const pages = await page.getByRole('navigation', { name: 'Pagination' }).boundingBox()
    if (pages.y > (await table(page).boundingBox()).y) throw new Error('the page numbers are not above the list')
    await expect(page.getByText('Import suppliers')).toHaveCount(0)
    await shot('06-live')
  })

  await step('and-works', async () => {
    asked.length = 0
    await page.getByRole('main').getByRole('textbox').first().fill('mills')
    await expect(page.getByText('Pran Distribution Ltd')).toHaveCount(0)
    await expect(page.getByText('Local Mills Wholesale')).toBeVisible()
    if (!asked.some((q) => q.includes('search=mills'))) throw new Error(asked.join(' | '))
    await page.getByRole('main').getByRole('textbox').first().fill('')
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.getByText('Akij Dairy')).toBeVisible()
    await page.getByRole('switch', { name: 'Archived' }).click()
    await expect.poll(() => asked.at(-1)).toMatch(/archived/)
    await page.getByRole('button', { name: 'Add a supplier' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.goto('/admin/suppliers')
    await page.getByRole('link', { name: 'Pran Distribution Ltd' }).click()
    await expect(page).toHaveURL(/\/admin\/suppliers\/s-1$/)
  })

  await step('tablet-and-phone', async () => {
    await page.goto('/admin/suppliers')
    try {
      for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(300)
        await expect(title(page, 'Our suppliers')).toBeVisible()
        await shot(`07-live-${name}`)
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        if (over > 0) throw new Error(`${name}: the page scrolls sideways by ${over}px`)
      }
    } finally {
      await page.setViewportSize({ width: 1600, height: 1000 })
    }
  })

  await step('dark-and-bangla', async () => {
    backend.locale = 'bn'
    try {
      await page.reload()
      // Its own words in Bangla, the page's in Bangla too; "Agent" has none and stays as written.
      await expect(title(page, 'আমাদের সরবরাহকারী')).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'নাম', exact: true })).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'Agent', exact: true })).toBeVisible()
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      await page.waitForTimeout(300)
      await shot('08-live-dark-bangla')
    } finally {
      backend.locale = 'en'
    }
  })

  await step('if-the-design-fails-the-original-stands', async () => {
    backend.broken = true
    try {
      await page.reload()
      await expect(title(page, 'Suppliers')).toBeVisible()
      expect(await heads(page)).toEqual(original)
    } finally {
      backend.broken = false
    }
  })

  const store = backend.refused.filter((call) => /storefront|cms|media/.test(call))
  await step('no-store-requests', async () => { if (store.length) throw new Error([...new Set(store)].join(' | ')) })
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
