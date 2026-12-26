// Page builder on report pages (U6, second group): supplier performance, stock valuation and the
// ledger of an account. For each: its look as it was built, the same columns on the canvas, the same
// look with the starting design live. Then designs that change columns and a filter, and what a report
// must keep doing: its sorting, its row of totals, its opening and closing lines. Last, the page of one
// supplier, whose part Performance has the same period filters as the list.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-reports-2.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, mockAppDesigns } from '../app-design-mock.mjs'

const PERFORMANCE = 'purchasing.supplier-performance'
const VALUATION = 'inventory.valuation'
const LEDGER = 'accounting.ledger'
const SUPPLIER = 'suppliers.supplier'
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })

const SUPPLIERS = [['sup-1', 'SUP-000001', 'Local Mills'], ['sup-2', 'SUP-000002', 'Delta Traders'], ['sup-3', 'SUP-000003', 'Padma Foods']]
const PERFORMANCE_ROWS = SUPPLIERS.map(([id, code, name], i) => ({
  supplier: { id, code, name }, orders: 6 + i, spend: `${48_250 + i * 1000}.50`, on_time_rate: '83.33', fill_rate: '97.5', avg_lead_days: '3.25', return_rate: '1.2', quality_rate: '96.25',
  price_change_pct: '4.04', quote_response_rate: '100', quotes_won: 2 + i, score: `${88 - i * 10}.6`,
}))
const ONE_SUPPLIER = {
  id: 'sup-1', code: 'SUP-000001', name: 'Local Mills', contact_person: 'Agent 1', email: null, phone: '01700000001', address: null, tax_number: null, payment_terms_days: 15, opening_balance: '0.00', notes: null,
  is_active: true, archived_at: null, created_at: '2026-12-25T01:06:10+00:00', updated_at: '2026-12-25T01:06:10+00:00',
}
const { supplier: _ref, ...METRICS } = PERFORMANCE_ROWS[0]
const store = (id, name) => ({ id, code: id.toUpperCase(), name, branch_id: 'b-1', branch_name: 'Main Branch' })
const VALUATION_DATA = { stores: [{ store: store('s-1', 'Shop floor'), products: 3, value: '2400.00' }, { store: store('s-2', 'Back store'), products: 5, value: '7600.00' }], total: '10000.00' }
const account = (code, name, type, extra = {}) => ({ id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra })
const ACCOUNTS = [account('1010', 'Cash in hand', 'asset', { system_key: 'cash', is_system: true, is_money: true, balance: '1650.00' }), account('6010', 'Operating expenses', 'expense')]
const line = (n, date, memo, source, debit, credit, balance) => ({
  id: `l-${n}`, journal: { id: `j-${n}`, number: `JV-00000${n}`, kind: 'post' }, date, memo, description: null, source, branch_id: 'b-1', party: null, debit, credit, balance, reconciled: n === 1,
})
const LEDGER_DATA = {
  account: { id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset', system_key: 'cash' },
  date_from: '2026-11-01', date_to: '2026-11-28', opening_balance: '1000.00',
  lines: [line(1, '2026-11-02', 'Sale', { type: 'sale', id: 's-1', number: 'S-0001' }, '1150.00', '0.00', '2150.00'), line(2, '2026-11-03', 'Rent', { type: 'expense', id: 'e-1', number: 'EXP-000001' }, '0.00', '500.00', '1650.00')],
  total_debit: '1150.00', total_credit: '500.00', closing_balance: '1650.00',
}

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const sorts = []
  const periods = []
  const backend = await mockAppDesigns(page, {
    target: PERFORMANCE,
    also: [VALUATION, LEDGER, SUPPLIER],
    permissions: ['suppliers.view', 'purchases.view', 'inventory.view', 'products.view_cost', 'accounting.view', 'accounting.manage', 'branches.view'],
    answers: {
      'GET /purchasing/supplier-performance': (q) => {
        sorts.push(q.get('sort'))
        return envelope(PERFORMANCE_ROWS, { pagination: { current_page: 1, per_page: 25, total: PERFORMANCE_ROWS.length, last_page: 1 } })
      },
      'GET /inventory/valuation': (q) => envelope({ ...VALUATION_DATA, as_of: q.get('as_of') }),
      'GET /accounting/accounts': () => envelope(ACCOUNTS),
      'GET /accounting/ledger/a-1010': () => envelope(LEDGER_DATA),
      'GET /suppliers/sup-1': () => envelope(ONE_SUPPLIER),
      'GET /purchasing/supplier-balances': () => envelope({ 'sup-1': '0.00' }),
      'GET /purchasing/supplier-products': () => envelope([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
      // On the canvas every tab of the supplier's page shows, so the bills are asked for too.
      'GET /purchasing/supplier-bills': () => envelope([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
      'GET /purchasing/suppliers/sup-1/allocations': () => envelope([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
      'GET /purchasing/suppliers/sup-1/performance': (q) => {
        periods.push(q.toString())
        return envelope({ supplier: PERFORMANCE_ROWS[0].supplier, date_from: q.get('date_from'), date_to: q.get('date_to'), currency: 'BDT', metrics: METRICS, trend: [], problem_deliveries: [], rejections: [] })
      },
    },
  })
  const asked = []
  page.on('request', (request) => {
    const id = /\/api\/v1\/app-designs\/([^?]+)/.exec(request.url())?.[1]
    if (id) asked.push(id)
  })

  const failed = []
  const step = async (name, fn) => {
    try {
      await fn()
      console.log(`ok   ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`)
      await shot(`fail-${name.replace(/[^a-z0-9]+/gi, '-')}`).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const table = (where) => where.getByRole('table').first()
  // A heading that sorts also says how it is sorted, for a screen reader: only its first line is its name.
  const heads = async (where = page) => (await table(where).getByRole('columnheader').allInnerTexts()).map((s) => s.split('\n')[0].trim())
  const cellsOf = async (locator) => (await locator.locator('> td').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
  const row = (where, n) => cellsOf(table(where).locator('tbody > tr').nth(n))
  const column = (name) => table(canvas).getByRole('columnheader', { name: new RegExp(`^${name}`) })
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const remove = () => bar.getByRole('button', { name: /remove/i }).click()
  const at = async (locator) => Math.round((await locator.boundingBox()).x + (await locator.boundingBox()).width)
  /** Where the page's title, labels, inputs, buttons and cells stand, from the corner of the page's own area. */
  const lookOf = () =>
    page.locator('main').first().evaluate((box) => {
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      return [...box.querySelectorAll('h1, h1 + p, label, input, button, [role="combobox"], [role="tab"], a, th, td, caption')].filter((el) => el.getClientRects().length > 0).map((el) => {
        const r = el.getBoundingClientRect()
        return `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 20)} @${round(r.x - corner.x)},${round(r.y - corner.y)} ${round(r.width)}x${round(r.height)}`
      })
    })
  const same = (a, b, what) => {
    const differs = a.filter((piece, i) => piece !== b[i])
    if (a.length !== b.length || differs.length) throw new Error(`${what}: ${a.length} → ${b.length} pieces; first that differ: ${differs.slice(0, 3).join(' | ')} → ${b.filter((piece, i) => piece !== a[i]).slice(0, 3).join(' | ')}`)
  }
  const publish = async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
  }
  const design = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design this page' }).click()
  }
  const liveOf = (id) => (id === PERFORMANCE ? backend.liveVersion : (backend.others[id]?.liveVersion ?? 0))

  const PAGES = [
    { id: PERFORMANCE, at: '/admin/purchasing/supplier-performance', query: '', there: 'Local Mills', parts: 5 },
    { id: VALUATION, at: '/admin/inventory/valuation', query: '', there: 'Shop floor', parts: 4 },
    // The ledger is of one account: the address names it. On the canvas the first account stands in.
    { id: LEDGER, at: '/admin/accounting/ledger', query: '?account=a-1010', there: 'JV-000001', parts: 4 },
  ]
  const arrive = async (p, more = '') => {
    await page.goto(`${p.at}${p.query}${more ? (p.query ? '&' : '?') + more : ''}`)
    await expect(table(page).getByText(p.there).first()).toBeVisible({ timeout: 40_000 })
  }
  const onCanvas = async (p) => expect(table(canvas).getByText(p.there).first()).toBeVisible({ timeout: 40_000 })
  const editor = async (p) => {
    await arrive(p)
    await design()
    await onCanvas(p)
  }

  for (const p of PAGES) {
    const short = p.id.split('.').slice(1).join('-')
    let original, columns, first

    await step(`${short}: as it was built`, async () => {
      await arrive(p)
      await page.waitForTimeout(300)
      original = await lookOf()
      columns = await heads()
      first = await row(page, 0)
      console.log(`     ${short}: ${columns.join(' | ')}`)
      await shot(`${short}-1-original`)
      if (asked.includes(p.id)) throw new Error('a design was asked for, and there is none')
    })

    await step(`${short}: the canvas shows the same columns and rows`, async () => {
      await design()
      await onCanvas(p)
      await expect(canvas.locator('.b-app-part')).toHaveCount(p.parts)
      expect(await heads(canvas)).toEqual(columns)
      expect(await row(canvas, 0)).toEqual(first)
      await shot(`${short}-2-canvas`)
    })

    await step(`${short}: the starting design live looks the same`, async () => {
      await publish()
      await expect.poll(() => liveOf(p.id)).toBe(1)
      await arrive(p)
      await expect(page.locator('.b-app-part')).toHaveCount(p.parts)
      await page.waitForTimeout(300)
      await shot(`${short}-3-live`)
      same(original, await lookOf(), 'live')
    })

    await step(`${short}: on a tablet and a phone the page is not wider than the screen`, async () => {
      try {
        for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
          await page.setViewportSize({ width, height })
          await expect(table(page).getByText(p.there).first()).toBeVisible()
          await page.waitForTimeout(300)
          const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          await shot(`${short}-4-${name}`)
          if (wider > 0) throw new Error(`${name}: ${wider}px wider than the screen`)
        }
      } finally {
        await page.setViewportSize({ width: 1600, height: 1000 })
      }
    })
  }

  await step('supplier performance: a filter renamed, a column left out; the supplier stays; sorting goes on', async () => {
    const p = PAGES[0]
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await onCanvas(p)
    // An item picked before stays open in the list on the right: the words of the lowest one are those of the last pick.
    await pick(canvas.getByText('From', { exact: true }), 'From')
    await page.getByRole('textbox', { name: 'Words', exact: true }).last().fill('Start')
    await expect(canvas.getByText('Start', { exact: true })).toBeVisible()
    await pick(column('Orders'), 'Orders')
    await remove()
    await expect(column('Orders')).toHaveCount(0)
    await pick(column('Supplier'), 'Supplier')
    await remove()
    await expect(page.getByText(/needs Supplier, so it stays/).first()).toBeVisible()
    await page.waitForTimeout(300)
    await shot('supplier-performance-5-designed')
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(2)
    await arrive(p)
    const now = await heads()
    if (now.includes('Orders') || now[0] !== 'Supplier') throw new Error(`columns: ${now.join(' | ')}`)
    await expect(page.getByText('Start', { exact: true })).toBeVisible()
    const cells = await row(page, 0)
    if (cells.length !== now.length) throw new Error(`${now.length} columns, ${cells.length} cells in a row`)
    sorts.length = 0
    await table(page).getByRole('button', { name: /^Spend/ }).click()
    await expect.poll(() => sorts.at(-1)).toBe('-spend')
    await expect(table(page).getByRole('columnheader', { name: /^Spend/ })).toHaveAttribute('aria-sort', 'descending')
    await expect(page.getByRole('button', { name: /Export/ }).first()).toBeVisible()
    await shot('supplier-performance-6-live')
  })

  await step('valuation: a column left out leaves the row of totals too; dark, Bangla, a broken design and ?original=1', async () => {
    const p = PAGES[1]
    await editor(p)
    // Its one filter stands in its part with no row of items around it: named first, as the words on the right are those of the last pick.
    await pick(canvas.locator('label[for="as-of"]'), 'As of')
    await page.getByRole('textbox', { name: 'Words', exact: true }).last().fill('Day')
    await expect(canvas.locator('label[for="as-of"]')).toHaveText('Day')
    await pick(column('Products'), 'Products')
    await remove()
    await expect(column('Products')).toHaveCount(0)
    await publish()
    await expect.poll(() => liveOf(VALUATION)).toBe(2)
    await arrive(p)
    const now = await heads()
    const totals = await cellsOf(table(page).locator('tbody > tr').last())
    if (now.includes('Products') || totals.length !== now.length) throw new Error(`${now.join(' | ')} → totals ${totals.join(' | ')}`)
    await expect(page.locator('label[for="as-of"]')).toHaveText('Day')
    // The total stands under its own column.
    if ((await at(table(page).getByRole('columnheader').last())) !== (await at(page.getByTestId('valuation-total')))) throw new Error('the total stands under another column')
    await shot('valuation-5-live')
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('valuation-6-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    backend.locale = 'bn'
    try {
      await page.reload()
      await expect(table(page).getByText(p.there).first()).toBeVisible({ timeout: 40_000 })
      if ((await heads()).length !== now.length) throw new Error('Bangla: other columns')
      await shot('valuation-7-bangla')
    } finally {
      backend.locale = 'en'
    }
    for (const how of ['broken', 'original']) {
      backend.broken = how === 'broken'
      try {
        await arrive(p, how === 'original' ? 'original=1' : '')
        if (!(await heads()).includes('Products')) throw new Error(`${how}: ${(await heads()).join(' | ')}`)
        await expect(page.locator('label[for="as-of"]')).toHaveText('As of')
        if (await page.locator('.b-app-part').count()) throw new Error(`${how}: drawn by the design`)
      } finally {
        backend.broken = false
      }
    }
  })

  await step('ledger: a column left out; the opening and closing lines keep their figures under Balance; the account stays', async () => {
    const p = PAGES[2]
    await editor(p)
    await pick(column('Details'), 'Details')
    await remove()
    await expect(column('Details')).toHaveCount(0)
    await pick(canvas.getByRole('combobox', { name: 'Ledger account', exact: true }), 'Ledger account')
    await remove()
    await expect(page.getByText(/needs Ledger account, so it stays/).first()).toBeVisible()
    await shot('ledger-5-designed')
    await publish()
    await expect.poll(() => liveOf(LEDGER)).toBe(2)
    await arrive(p)
    const now = await heads()
    if (now.includes('Details') || now.length !== 6) throw new Error(`columns: ${now.join(' | ')}`)
    const balance = await at(table(page).getByRole('columnheader', { name: 'Balance', exact: true }))
    for (const id of ['ledger-opening', 'ledger-closing']) if ((await at(page.getByTestId(id))) !== balance) throw new Error(`${id} stands under another column`)
    if ((await at(page.getByTestId('ledger-total-debit'))) !== (await at(table(page).getByRole('columnheader', { name: 'Debit', exact: true })))) throw new Error('the total of debits stands under another column')
    await expect(page.getByTestId('ledger-opening')).toHaveText('1,000.00')
    await expect(page.getByRole('button', { name: /Transfer/ }).first()).toBeVisible()
    await shot('ledger-6-live')
  })

  await step('one supplier: the period of its performance can be named and left out; both days are still sent', async () => {
    const from = (where) => where.locator('label[for="performance-from"]')
    const to = (where) => where.locator('label[for="performance-to"]')
    await page.goto('/admin/suppliers/sup-1?tab=performance')
    await expect(from(page)).toHaveText('From', { timeout: 40_000 })
    await expect(to(page)).toHaveText('To')
    await expect(page.getByText('BDT 48,250.50').first()).toBeVisible()
    const day = await page.locator('#performance-from').inputValue()
    await shot('supplier-1-original')
    await design()
    await expect(from(canvas)).toHaveText('From', { timeout: 40_000 })
    await pick(from(canvas), 'From')
    await page.getByRole('textbox', { name: 'Words', exact: true }).last().fill('Since')
    await expect(from(canvas)).toHaveText('Since')
    await pick(to(canvas), 'To')
    await remove()
    await expect(to(canvas)).toHaveCount(0)
    await shot('supplier-2-designed')
    await publish()
    await expect.poll(() => liveOf(SUPPLIER)).toBe(1)
    periods.length = 0
    await page.goto('/admin/suppliers/sup-1?tab=performance')
    await expect(from(page)).toHaveText('Since', { timeout: 40_000 })
    await expect(to(page)).toHaveCount(0)
    await expect(page.getByText('BDT 48,250.50').first()).toBeVisible()
    if ((await page.locator('#performance-from').inputValue()) !== day) throw new Error('the first day changed')
    // What is sent is the same as before: the day a design leaves out keeps its value.
    const sent = new URLSearchParams(periods.at(-1) ?? '')
    if (sent.get('date_from') !== day || !sent.get('date_to')) throw new Error(`sent: ${periods.at(-1)}`)
    await shot('supplier-3-live')
  })

  const refused = [...new Set(backend.refused)]
  if (refused.length) console.log(`refused: ${refused.join(' | ')}`)
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
