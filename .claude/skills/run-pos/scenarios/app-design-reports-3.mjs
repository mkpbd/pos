// Page builder on report pages (U6, third group): the overview of the reports, the page of one report
// and the financial statements. For each: its look as it was built, the same content on the canvas, the
// same look with the starting design live. Then designs that name, move and leave out groups, blocks and
// filters, and what these pages must keep doing: a search that finds every report, the sorting, the
// pages and the export of a report, its warnings, the statement's view and what is sent for its export.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-reports-3.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, mockAppDesigns } from '../app-design-mock.mjs'

const REPORTS = 'reports'
const REPORT = 'reports.report'
const STATEMENTS = 'accounting.statements'
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })

// The reports the server offers, as GET /reports lists them.
const dateFrom = { name: 'date_from', label: 'From', type: 'date', required: true }
const dateTo = { name: 'date_to', label: 'To', type: 'date', required: true }
const channel = { name: 'channel', label: 'Channel', type: 'enum', required: false, default: 'all', options: [{ value: 'all', label: 'All channels' }, { value: 'pos', label: 'POS' }, { value: 'online', label: 'Online' }] }
const text = (key, label, sortable = true) => ({ key, label, type: 'text', cost_sensitive: false, sortable })
const money = (key, label, cost = false, sortable = true) => ({ key, label, type: 'money', cost_sensitive: cost, sortable })
const report = (key, title, group, more = {}) => ({
  key, title, description: `${title}: what it shows.`, group, group_label: group, permission: group === 'finance' ? 'reports.financial' : 'reports.view',
  financial: group === 'finance', time_based: true, granularity: null, max_range_days: 1827, params: [dateFrom, dateTo], columns: [text('label', 'Line')], default_sort: null, totals: false, paginated: true, omitted_columns: [], ...more,
})
const REGISTRY = [
  report('sales_daily', 'Daily sales', 'sales', {
    granularity: 'day', max_range_days: 366, params: [dateFrom, dateTo, channel], default_sort: 'date', totals: true,
    columns: [{ key: 'date', label: 'Date', type: 'date', cost_sensitive: false, sortable: true }, { key: 'orders', label: 'Orders', type: 'number', cost_sensitive: false, sortable: true }, money('gross_sales', 'Gross sales'), money('net_sales', 'Net sales'), money('cost', 'Cost of goods', true), money('gross_profit', 'Gross profit', true)],
  }),
  report('sales_by_product', 'Sales by product', 'sales'),
  report('dead_stock', 'Dead stock', 'inventory', {
    time_based: false, max_range_days: null, default_sort: '-value',
    params: [{ name: 'days', label: 'Not sold for (days)', type: 'integer', required: false, default: 90, min: 1, max: 730 }],
    columns: [text('product', 'Product'), { key: 'on_hand', label: 'On hand', type: 'quantity', cost_sensitive: false, sortable: true }, money('value', 'Value', true), { key: 'last_sold_on', label: 'Last sold', type: 'date', cost_sensitive: false, sortable: true }],
  }),
  report('low_stock', 'Low stock', 'inventory', { time_based: false, max_range_days: null, params: [{ name: 'store_id', label: 'Store', type: 'entity', entity: 'store', required: true }] }),
  report('purchases', 'Purchases', 'purchasing'),
  report('profit_and_loss', 'Profit and loss', 'finance', {
    paginated: false,
    columns: [text('label', 'Line', false), money('amount', 'This period', false, false), money('previous_amount', 'Previous period', false, false), money('change', 'Change', false, false), { key: 'change_pct', label: 'Change %', type: 'percent', cost_sensitive: false, sortable: false }],
  }),
  report('trial_balance', 'Trial balance', 'finance', {
    time_based: false, max_range_days: null, paginated: false, totals: true, params: [{ name: 'as_of', label: 'As of', type: 'date', required: true }],
    columns: [text('account', 'Account', false), money('debit', 'Debit', false, false), money('credit', 'Credit', false, false)],
  }),
  report('customer_dues', 'Customer dues', 'customers', { time_based: false, max_range_days: null, params: [] }),
]
const DAILY = [
  { date: '2026-11-01', orders: 4, gross_sales: '1200.00', net_sales: '1100.00', cost: '700.00', gross_profit: '400.00' },
  { date: '2026-11-02', orders: 6, gross_sales: '2000.00', net_sales: '1850.50', cost: '1100.00', gross_profit: '750.50' },
  { date: '2026-11-03', orders: 2, gross_sales: '500.00', net_sales: '-120.00', cost: '0.00', gross_profit: '-120.00' },
]
const PNL = [
  { key: 'gross_sales', label: 'Gross sales', section: 'revenue', kind: 'line', level: 0, amount: '10500.00', previous_amount: '8200.00', change: '2300.00', change_pct: '28.05' },
  { key: 'net_sales', label: 'Net sales', section: 'revenue', kind: 'subtotal', level: 0, amount: '10000.00', previous_amount: '8000.00', change: '2000.00', change_pct: '25.00' },
  { key: 'net_profit', label: 'Net profit', section: 'result', kind: 'total', level: 0, amount: '2500.00', previous_amount: '1500.00', change: '1000.00', change_pct: '66.67' },
]
const paged = (rows, q) => ({ current_page: Number(q.get('page') ?? 1), per_page: Number(q.get('per_page') ?? 50), total: rows.length, last_page: 1 })
const runMeta = (q, more = {}) => ({ params: Object.fromEntries(q), generated_at: '2026-11-07T06:00:00Z', currency: 'BDT', omitted_columns: [], ...more })

// A statement, as GET /accounting/statements/{kind} gives it.
const line = (key, kind, extra = {}) => ({ key, kind, label_key: null, label: key, depth: 0, account: null, amount: null, compare_amount: null, change: null, change_percent: null, ...extra })
const acc = (code, name, amount, compare, depth = 0) => line(`account:a-${code}`, 'account', { label: name, depth, account: { id: `a-${code}`, code, name, system_key: null }, amount, compare_amount: compare, change: '0.00', change_percent: null })
const figures = (amount, compare) => ({ amount, compare_amount: compare, change: '500.00', change_percent: '50.0' })
const BOOKS = {
  branch_id: null, fiscal_year_start: '2026-07-01',
  organization: { name: 'Green Basket', legal_name: 'Green Basket Ltd', address: 'Dhaka', phone: '01700000000', email: null, tax_number: '123456789', logo_url: null },
}
const POSITION = (q) => ({
  ...BOOKS, statement: 'financial_position', period: { as_of: q.get('as_of') }, compare: q.get('compare') === 'none' ? null : { as_of: q.get('compare_as_of') || '2025-12-26' },
  rows: [
    line('section:assets', 'section', { label_key: 'assets' }),
    line('head:current_assets', 'head', { label_key: 'current_assets', ...figures('1500.00', '1000.00') }),
    acc('1010', 'Cash in hand', '1500.00', '1000.00'),
    acc('1011', 'Petty cash', '0.00', '0.00', 1),
    line('head_total:current_assets', 'head_total', { label_key: 'current_assets', ...figures('1500.00', '1000.00') }),
    line('total:total_assets', 'total', { label_key: 'total_assets', ...figures('1500.00', '1000.00') }),
    line('grand_total:total_equity_and_liabilities', 'grand_total', { label_key: 'total_equity_and_liabilities', ...figures('1500.00', '1000.00') }),
  ],
  checks: [{ key: 'balanced', ok: true, difference: '0.00' }, { key: 'suspense', ok: true, amount: '0.00', account_id: 'a-1900' }, { key: 'posting_enabled', ok: true }],
})
const PROFIT = (q) => ({
  ...BOOKS, statement: 'profit_and_loss', period: { date_from: q.get('date_from') || '2026-07-01', date_to: q.get('date_to') }, compare: null,
  rows: [line('head:income', 'head', { label_key: 'income', amount: '900.00' }), acc('4010', 'Sales', '900.00', null), line('grand_total:net_profit', 'grand_total', { label_key: 'net_profit', amount: '300.00' })],
  checks: [{ key: 'posting_enabled', ok: true }],
})
const journalLine = (n, date, debit, credit, balance) => ({ id: `l-${n}`, date, journal: { id: `j-${n}`, number: `JV-00000${n}` }, memo: 'Sale', description: null, source: null, debit, credit, balance })
const GENERAL_LEDGER = (q) => ({
  ...BOOKS, statement: 'general_ledger', period: { date_from: q.get('date_from') || '2026-07-01', date_to: q.get('date_to') }, compare: null, checks: [{ key: 'posting_enabled', ok: true }],
  accounts: [{
    account: { id: 'a-1010', code: '1010', name: 'Cash in hand', system_key: null, type: 'asset' }, opening_balance: '1000.00',
    lines: [journalLine(1, '2026-11-02', '1150.00', '0.00', '2150.00'), journalLine(2, '2026-11-03', '0.00', '500.00', '1650.00')], total_debit: '1150.00', total_credit: '500.00', closing_balance: '1650.00',
  }],
  total_debit: '1150.00', total_credit: '500.00',
})

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  // Every query a report was run with and a statement was asked with, by its key.
  const runs = {}
  const state = { unbalanced: false }
  const ran = (key, q) => void (runs[key] ??= []).push(q.toString())
  const backend = await mockAppDesigns(page, {
    target: REPORTS,
    also: [REPORT, STATEMENTS],
    permissions: ['reports.view', 'reports.financial', 'accounting.view', 'accounting.manage', 'branches.view', 'products.view', 'products.view_cost', 'inventory.view'],
    answers: {
      'GET /reports': () => envelope(REGISTRY),
      'GET /reports/sales_daily': (q) => {
        ran('sales_daily', q)
        const rows = q.get('sort') === '-net_sales' ? [DAILY[1], DAILY[0], DAILY[2]] : DAILY
        return envelope(rows, runMeta(q, { pagination: paged(rows, q), totals: { orders: 12, gross_sales: '3700.00', net_sales: '2830.50', cost: '1800.00', gross_profit: '1030.50' } }))
      },
      'GET /reports/dead_stock': (q) => {
        const rows = [{ product: 'Old lamp', on_hand: '4.000', value: '1200.00', last_sold_on: '2026-06-01' }, { product: 'Blue vase', on_hand: '2.000', value: '300.00', last_sold_on: null }]
        return envelope(rows, runMeta(q, { pagination: paged(rows, q), aging: [{ key: 'days_0_30', items: 0, value: '0.00' }, { key: 'days_31_60', items: 1, value: '300.00' }, { key: 'days_61_90', items: 0, value: '0.00' }, { key: 'days_91_180', items: 1, value: '1200.00' }, { key: 'days_over_180', items: 0, value: '0.00' }] }))
      },
      'GET /reports/trial_balance': (q) => {
        const credit = state.unbalanced ? '1600.00' : '1650.00'
        return envelope([{ account: '1010 Cash in hand', debit: '1650.00', credit: '0.00' }, { account: '4010 Sales', debit: '0.00', credit }], runMeta(q, { totals: { debit: '1650.00', credit }, balanced: !state.unbalanced }))
      },
      'GET /reports/profit_and_loss': (q) => envelope(PNL, runMeta(q)),
      'GET /reports/customer_dues': (q) => envelope([], runMeta(q, { pagination: { current_page: 1, per_page: 50, total: 0, last_page: 1 } })),
      'GET /branches': () => envelope([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
      'GET /accounting/accounts': () => envelope([{ id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset', parent_id: null, system_key: 'cash', is_system: true, is_active: true, is_money: true, balance: '1650.00', children: [] }]),
      'GET /accounting/statements/financial_position': (q) => (ran('financial_position', q), envelope(POSITION(q))),
      'GET /accounting/statements/profit_and_loss': (q) => (ran('profit_and_loss', q), envelope(PROFIT(q))),
      'GET /accounting/statements/general_ledger': (q) => (ran('general_ledger', q), envelope(GENERAL_LEDGER(q))),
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
      await shot(`fail-${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
      await page.emulateMedia({ media: 'screen' }).catch(() => {})
      await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {})
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const words = page.getByRole('textbox', { name: 'Words', exact: true }).last()
  const panel = async (name) => {
    const button = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  }
  const layer = (part) => page.locator(`[data-layer-id="p-${part}"]`)
  // A click on the canvas reaches the editor by message: wait until its toolbar names what was picked.
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const remove = () => bar.getByRole('button', { name: /remove/i }).click()
  const takeOff = async (part, name) => {
    await layer(part).click()
    await layer(part).press('Delete')
    await page.getByRole('alertdialog', { name: `Take “${name}” off the page?` }).getByRole('button', { name: 'Delete' }).click()
    await expect(canvas.locator(`[data-b="p-${part}"], #p-${part}`)).toHaveCount(0)
  }
  const cannotGo = async (part, name) => {
    await layer(part).click()
    await layer(part).press('Delete')
    await expect(page.getByText(new RegExp(`The page needs ${name}, so it cannot be deleted`)).first()).toBeVisible()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  }
  /** Where the page's headings, labels, inputs, buttons, links and cells stand, from the corner of the page's own area. */
  const lookOf = () =>
    page.locator('main').first().evaluate((box) => {
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      return [...box.querySelectorAll('h1, h1 + p, h2, label, input, button, [role="combobox"], [role="tab"], a, th, td, caption, dt, dd')].filter((el) => el.getClientRects().length > 0).map((el) => {
        const r = el.getBoundingClientRect()
        return { name: `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 20)}`, x: round(r.x - corner.x), y: round(r.y - corner.y), w: round(r.width), h: round(r.height) }
      })
    })
  /** `slack`: how far to the side a piece may stand, and how much wider or narrower it may be. Never higher or lower. */
  const same = (a, b, what, slack = 0) => {
    const said = (p) => (p ? `${p.name} @${p.x},${p.y} ${p.w}x${p.h}` : 'nothing')
    const differs = a.map((p, i) => [p, b[i]]).filter(([p, q]) => !q || p.name !== q.name || Math.abs(p.x - q.x) > slack || Math.abs(p.w - q.w) > slack || p.y !== q.y || p.h !== q.h)
    if (a.length !== b.length || differs.length) throw new Error(`${what}: ${a.length} → ${b.length} pieces; first that differ: ${differs.slice(0, 3).map(([p, q]) => `${said(p)} → ${said(q)}`).join(' | ')}`)
  }
  const furthest = (a, b) => Math.max(0, ...a.map((p, i) => Math.max(Math.abs(p.x - (b[i]?.x ?? p.x)), Math.abs(p.w - (b[i]?.w ?? p.w)))))
  const publish = async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
  }
  const design = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design this page' }).click()
  }
  const liveOf = (id) => (id === REPORTS ? backend.liveVersion : (backend.others[id]?.liveVersion ?? 0))
  const texts = async (locator) => (await locator.allTextContents()).map((s) => s.replace(/\s+/g, ' ').trim())
  // The report's own table: its chart has one too, for a screen reader.
  const figures = (where) => where.getByRole('table', { name: 'Daily sales', exact: true })
  const heads = async (where) => (await figures(where).getByRole('columnheader').allInnerTexts()).map((s) => s.split('\n')[0].trim())
  const sent = (key) => new URLSearchParams(runs[key]?.at(-1) ?? '')
  /** What the server is asked for a download: the page's own query and the format. */
  const exported = async (key) => {
    const before = runs[key]?.length ?? 0
    await page.getByRole('button', { name: /^Export/ }).first().click()
    await page.getByRole('menuitem', { name: 'CSV (.csv)' }).click()
    await expect.poll(() => runs[key]?.length ?? 0).toBeGreaterThan(before)
    if (sent(key).get('export') !== 'csv') throw new Error(`export: ${runs[key].at(-1)}`)
    return [...sent(key)].map(([k, v]) => `${k}=${v}`).sort().join('&')
  }
  /** The statement on paper: where its sheet stands when the page is printed. */
  const onPaper = async () => {
    await page.emulateMedia({ media: 'print' })
    try {
      return await page.evaluate(() => {
        const sheet = document.querySelector('.statement-sheet')
        const r = sheet?.getBoundingClientRect()
        return sheet && sheet.getClientRects().length > 0 ? [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 2) / 2).join(',') : 'not on paper'
      })
    } finally {
      await page.emulateMedia({ media: 'screen' })
    }
  }

  const PAGES = [
    { id: REPORTS, short: 'reports', at: '/admin/reports', there: (where) => where.getByRole('link', { name: /Daily sales/ }), parts: 3, names: (where) => texts(where.getByRole('heading', { level: 2 })) },
    // The page of one report: the address names it. The canvas shows the report the designer came from.
    { id: REPORT, short: 'report', at: '/admin/reports/sales_daily?date_from=2026-11-01&date_to=2026-11-07', there: (where) => where.getByTestId('report-totals'), parts: 9, names: heads, exports: 'sales_daily' },
    // The list of statements stands in a column a quarter of the page wide: as wide as the page has it at 1280 px.
    { id: STATEMENTS, short: 'statements', at: '/admin/accounting/statements?as_of=2026-12-26', there: (where) => where.getByTestId('letterhead-name'), parts: 6, names: (where) => texts(where.getByRole('navigation', { name: 'Statements' }).getByRole('button')), exports: 'financial_position', measured: [1280, 900], slack: 5 },
  ]
  const arrive = async (p, more = '') => {
    await page.goto(`${p.at}${more ? (p.at.includes('?') ? '&' : '?') + more : ''}`)
    await expect(p.there(page).first()).toBeVisible({ timeout: 40_000 })
  }
  const onCanvas = async (p) => expect(p.there(canvas).first()).toBeVisible({ timeout: 40_000 })
  const editor = async (p) => {
    await arrive(p)
    await design()
    await onCanvas(p)
  }
  /** The page's look, measured at the window size the page is compared at. */
  const measure = async (p) => {
    if (!p.measured) return lookOf()
    try {
      await page.setViewportSize({ width: p.measured[0], height: p.measured[1] })
      await page.waitForTimeout(300)
      return await lookOf()
    } finally {
      await page.setViewportSize({ width: 1600, height: 1000 })
      await page.waitForTimeout(200)
    }
  }

  for (const p of PAGES) {
    await step(`${p.short}: as it was built`, async () => {
      await arrive(p)
      await page.waitForTimeout(300)
      p.wide = await lookOf()
      p.original = await measure(p)
      p.content = await p.names(page)
      console.log(`     ${p.short}: ${p.content.join(' | ')}`)
      await shot(`${p.short}-1-original`)
      if (p.exports) p.exported = await exported(p.exports)
      if (p.id === STATEMENTS) p.paper = await onPaper()
      if (asked.includes(p.id)) throw new Error('a design was asked for, and there is none')
    })

    await step(`${p.short}: the canvas shows the same content`, async () => {
      await design()
      await onCanvas(p)
      await expect(canvas.locator('.b-app-part')).toHaveCount(p.parts)
      expect(await p.names(canvas)).toEqual(p.content)
      await shot(`${p.short}-2-canvas`)
    })

    await step(`${p.short}: the starting design live looks the same`, async () => {
      await publish()
      await expect.poll(() => liveOf(p.id)).toBe(1)
      await arrive(p)
      await expect(page.locator('.b-app-part')).toHaveCount(p.parts)
      await page.waitForTimeout(300)
      await shot(`${p.short}-3-live`)
      same(p.original, await measure(p), `live${p.measured ? ` at ${p.measured[0]} px` : ''}`, p.slack ?? 0)
      // A column of a design is a share of the page, the page's own list a fixed width: how far that goes on a wide window.
      if (p.measured) console.log(`     ${p.short}: at 1600 px a piece stands up to ${furthest(p.wide, await lookOf())} px from where the page has it`)
      if (p.exports && (await exported(p.exports)) !== p.exported) throw new Error(`another export: ${runs[p.exports].at(-1)} (was ${p.exported})`)
    })

    await step(`${p.short}: on a tablet and a phone the page is not wider than the screen`, async () => {
      try {
        for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
          await page.setViewportSize({ width, height })
          await expect(p.there(page).first()).toBeVisible()
          await page.waitForTimeout(300)
          const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          await shot(`${p.short}-4-${name}`)
          if (wider > 0) throw new Error(`${name}: ${wider}px wider than the screen`)
        }
      } finally {
        await page.setViewportSize({ width: 1600, height: 1000 })
      }
    })
  }

  await step('reports: a group named, one moved, one left out; the search box named', async () => {
    const p = PAGES[0]
    const group = (name) => canvas.getByRole('heading', { name, exact: true, level: 2 })
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await onCanvas(p)
    await pick(group('Sales'), 'Sales')
    await words.fill('Selling')
    await expect(group('Selling')).toBeVisible()
    await pick(group('Inventory'), 'Inventory')
    await bar.getByRole('button', { name: /down/i }).click()
    await expect.poll(() => p.names(canvas)).toEqual(['Selling', 'Purchasing', 'Inventory', 'Finance', 'Customers'])
    await pick(group('Purchasing'), 'Purchasing')
    await remove()
    await expect(group('Purchasing')).toHaveCount(0)
    await pick(canvas.getByRole('searchbox'), 'Search')
    await words.fill('Look up a report')
    await expect(canvas.getByRole('searchbox', { name: 'Look up a report' })).toBeVisible()
    // The list of reports is what the page is for.
    await panel('Layers')
    await cannotGo('groups', 'Reports')
    await shot('reports-5-designed')
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(2)
  })

  await step('reports: live so; a search finds a report in the group left out; dark, Bangla, a broken design and ?original=1', async () => {
    const p = PAGES[0]
    await arrive(p)
    expect(await p.names(page)).toEqual(['Selling', 'Inventory', 'Finance', 'Customers'])
    await expect(page.getByRole('link', { name: /Purchases/ })).toHaveCount(0)
    const box = page.getByRole('searchbox', { name: 'Look up a report' })
    await expect(box).toHaveAttribute('placeholder', 'Look up a report')
    await shot('reports-6-live')
    await box.fill('purch')
    await expect(page.getByRole('link', { name: /Purchases/ })).toBeVisible()
    expect(await p.names(page)).toEqual(['Purchasing'])
    await shot('reports-7-found')
    await box.fill('zzz')
    await expect(page.getByText('No report matches “zzz”')).toBeVisible()
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(page.getByRole('link', { name: /Daily sales/ })).toBeVisible()
    expect(await p.names(page)).toEqual(['Selling', 'Inventory', 'Finance', 'Customers'])
    await page.getByRole('link', { name: /Daily sales/ }).click()
    await expect(page).toHaveURL(/\/admin\/reports\/sales_daily/)
    await arrive(p)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('reports-8-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    backend.locale = 'bn'
    try {
      await page.reload()
      // The names of the reports are in Bangla too.
      await expect(page.getByRole('heading', { level: 2 })).toHaveCount(4, { timeout: 40_000 })
      // Words typed for one group are its name in every language; the others are the page's own Bangla.
      const bangla = await p.names(page)
      if (bangla.length !== 4 || bangla[0] !== 'Selling' || bangla.includes('Inventory')) throw new Error(`Bangla: ${bangla.join(' | ')}`)
      await shot('reports-9-bangla')
    } finally {
      backend.locale = 'en'
    }
    for (const how of ['broken', 'original']) {
      backend.broken = how === 'broken'
      try {
        await arrive(p, how === 'original' ? 'original=1' : '')
        expect(await p.names(page)).toEqual(p.content)
        await expect(page.getByRole('searchbox', { name: 'Find a report' })).toBeVisible()
        if (await page.locator('.b-app-part').count()) throw new Error(`${how}: drawn by the design`)
      } finally {
        backend.broken = false
      }
    }
  })

  await step('one report: the way back named, rows per page named, the chart taken off; what the page needs cannot go', async () => {
    const p = PAGES[1]
    await editor(p)
    await pick(canvas.getByRole('link', { name: 'All reports' }), 'All reports')
    await words.fill('Back to the reports')
    await expect(canvas.getByRole('link', { name: 'Back to the reports' })).toBeVisible()
    await pick(canvas.locator('label[for="report-per-page"]'), 'Rows per page')
    await words.fill('Rows')
    await expect(canvas.locator('label[for="report-per-page"]')).toHaveText('Rows')
    await panel('Layers')
    await expect(canvas.locator('#report-chart-title')).toBeVisible()
    await takeOff('chart', 'Chart')
    await expect(canvas.locator('#report-chart-title')).toHaveCount(0)
    // A report can ask for a choice, warn that the books are out of balance, and its figures are the page.
    for (const [part, name] of [['filters', 'Search and filters'], ['check', 'Balance check'], ['table', 'Figures of the report'], ['pagination', 'Page numbers']]) await cannotGo(part, name)
    await shot('report-5-designed')
    await publish()
    await expect.poll(() => liveOf(REPORT)).toBe(2)
  })

  await step('one report: live so; sorting, rows per page and the export go on as before', async () => {
    const p = PAGES[1]
    await arrive(p)
    await expect(page.getByRole('link', { name: 'Back to the reports' })).toBeVisible()
    await expect(page.locator('#report-chart-title')).toHaveCount(0)
    expect(await heads(page)).toEqual(p.content)
    await expect(page.locator('label[for="report-per-page"]')).toHaveText('Rows')
    await figures(page).getByRole('button', { name: /^Net sales/ }).click()
    await expect.poll(() => sent('sales_daily').get('sort')).toBe('-net_sales')
    await expect(figures(page).getByRole('columnheader', { name: /^Net sales/ })).toHaveAttribute('aria-sort', 'descending')
    await expect(figures(page).locator('tbody > tr').first()).toContainText('1,850.50')
    await page.locator('#report-per-page').click()
    await page.getByRole('option', { name: '100', exact: true }).click()
    await expect.poll(() => sent('sales_daily').get('per_page')).toBe('100')
    // The download asks for what the page shows: the same days, the same order.
    const now = new URLSearchParams(await exported('sales_daily'))
    if (now.get('date_from') !== '2026-11-01' || now.get('date_to') !== '2026-11-07' || now.get('sort') !== '-net_sales') throw new Error(`export: ${now}`)
    await shot('report-6-live')
    await page.getByRole('link', { name: 'Back to the reports' }).click()
    await expect(page).toHaveURL(/\/admin\/reports$/)
    await arrive(p, 'original=1')
    await expect(page.locator('#report-chart-title')).toBeVisible()
    await expect(page.getByRole('link', { name: 'All reports' })).toBeVisible()
  })

  await step('one report: every report has this design: a warning shows, a choice is asked for, the other blocks come and go', async () => {
    const back = page.getByRole('link', { name: 'Back to the reports' })
    state.unbalanced = true
    try {
      await page.goto('/admin/reports/trial_balance?as_of=2026-11-07')
      await expect(page.getByTestId('balance-check')).toContainText('Out of balance', { timeout: 40_000 })
      await expect(back).toBeVisible()
      await shot('report-7-out-of-balance')
    } finally {
      state.unbalanced = false
    }
    await page.goto('/admin/reports/low_stock')
    await expect(page.getByRole('alert').filter({ hasText: 'Choose' })).toBeVisible({ timeout: 40_000 })
    await expect(page.getByRole('group', { name: 'Report filters' }).getByText('Store', { exact: true })).toBeVisible()
    await shot('report-8-a-choice')
    await page.goto('/admin/reports/dead_stock')
    await expect(page.getByTestId('aging-days_31_60')).toBeVisible({ timeout: 40_000 })
    await expect(page.getByRole('table').first().getByText('Old lamp')).toBeVisible()
    await page.goto('/admin/reports/profit_and_loss?date_from=2026-11-01&date_to=2026-11-07')
    await expect(page.getByText('Net profit').first()).toBeVisible({ timeout: 40_000 })
    await page.goto('/admin/reports/customer_dues')
    await expect(page.getByText('Nothing to report')).toBeVisible({ timeout: 40_000 })
    await page.goto('/admin/reports/nope')
    await expect(page.getByText('Report not found')).toBeVisible({ timeout: 40_000 })
    await expect(back).toBeVisible()
  })

  await step('statements: one left out of the list, a date and a button named; what the page needs stays', async () => {
    const p = PAGES[2]
    const kind = (name) => canvas.getByRole('navigation', { name: 'Statements' }).getByRole('button', { name, exact: true })
    await editor(p)
    await pick(kind('Day book'), 'Day book')
    await remove()
    await expect(kind('Day book')).toHaveCount(0)
    // The page opens with it.
    await pick(kind('Statement of financial position'), 'Statement of financial position')
    await remove()
    await expect(page.getByText(/needs Statement of financial position, so it stays/).first()).toBeVisible()
    await pick(canvas.locator('label[for="statement-as-of"]'), 'As of')
    await words.fill('On the day')
    await expect(canvas.locator('label[for="statement-as-of"]')).toHaveText('On the day')
    await pick(canvas.getByRole('button', { name: 'Print', exact: true }), 'Print')
    await words.fill('Print it')
    await expect(canvas.getByRole('button', { name: 'Print it', exact: true })).toBeVisible()
    await panel('Layers')
    for (const [part, name] of [['sheet', 'The statement'], ['filters', 'Search and filters']]) await cannotGo(part, name)
    await shot('statements-5-designed')
    await publish()
    await expect.poll(() => liveOf(STATEMENTS)).toBe(2)
  })

  await step('statements: live so; the view, another statement and the export go on; on paper as before', async () => {
    const p = PAGES[2]
    const list = page.getByRole('navigation', { name: 'Statements' })
    await arrive(p)
    expect(await p.names(page)).toEqual(p.content.filter((name) => name !== 'Day book'))
    await expect(page.locator('label[for="statement-as-of"]')).toHaveText('On the day')
    await expect(page.getByRole('button', { name: 'Print it', exact: true })).toBeVisible()
    const sheet = page.locator('.statement-sheet')
    await expect(sheet.getByText('1010 Cash in hand')).toBeVisible()
    // The view is the page's own: nothing of it is asked of the server.
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Summary', exact: true }).click()
    await expect(sheet.getByText('1010 Cash in hand')).toHaveCount(0)
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'With sub-accounts', exact: true }).click()
    await expect(sheet.getByText('1010 Cash in hand')).toBeVisible()
    await expect(sheet.getByText('1011 Petty cash')).toHaveCount(0)
    await page.getByRole('switch', { name: 'Hide zero accounts' }).click()
    await expect(sheet.getByText('1011 Petty cash')).toBeVisible()
    // The download asks for the view too, as it did.
    const now = new URLSearchParams(await exported('financial_position'))
    const before = new URLSearchParams(p.exported)
    if (now.get('level') !== 'detailed' || now.get('hide_zero') !== '0' || now.get('as_of') !== before.get('as_of') || now.get('compare') !== before.get('compare')) throw new Error(`export: ${now} (was ${before})`)
    await shot('statements-6-live')
    const paper = await onPaper()
    if (paper !== p.paper) throw new Error(`on paper: ${p.paper} → ${paper}`)
    console.log(`     statements: on paper ${paper}, as without a design`)
    await list.getByRole('button', { name: 'General ledger', exact: true }).click()
    await expect(page.getByTestId('ledger-account-1010')).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Ledger account' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'View' })).toHaveCount(0)
    await shot('statements-7-ledger')
    // Dates of a comparison the person asks for: the page waits for them, so their boxes cannot be left out.
    await page.goto('/admin/accounting/statements?statement=profit_and_loss&compare=custom&to=2026-12-26')
    await expect(page.getByText('Choose the comparison dates to run the statement.')).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('#statement-compare-from')).toBeVisible()
    await expect(page.locator('#statement-compare-to')).toBeVisible()
    await arrive(p, 'original=1')
    expect(await p.names(page)).toEqual(p.content)
    await expect(page.locator('label[for="statement-as-of"]')).toHaveText('As of')
    if (await page.locator('.b-app-part').count()) throw new Error('?original=1: drawn by the design')
  })

  const refused = [...new Set(backend.refused)]
  if (refused.length) console.log(`refused: ${refused.join(' | ')}`)
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
