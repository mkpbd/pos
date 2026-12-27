// Page builder on settings pages (U6, fourth group): purchasing, inventory and accounting settings and
// the account mapping. For each: its look and what it sends as it was built, the same on the canvas and
// with the starting design live. Then designs that name, move and leave out inputs, rows and cards, and
// what these pages must keep doing: a setting that is left out is sent as it was saved, an error of the
// server shows at its input (also at one that is left out), the bar with the buttons stays in view.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-settings.mjs
// ONLY=purchasing (or inventory, accounting, mapping) runs the steps of one page: four at a time are done sooner.
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { mockAppDesigns, partsOf } from '../app-design-mock.mjs'
import { settingsWalk } from '../settings-walk.mjs'

const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refuse = (details, status = 422, code = 'VALIDATION_FAILED', message = 'The given data was invalid.') => ({ status, json: { success: false, error: { code, message, details }, meta: { request_id: 'run' } } })
const paged = (items) => envelope(items, { pagination: { current_page: 1, per_page: 100, total: items.length, last_page: 1 } })

const PERMISSIONS = [
  'branches.view', 'purchases.view', 'purchases.settings', 'purchases.approve', 'inventory.view', 'inventory.manage', 'inventory.approve_write_off', 'inventory.stocktake',
  'products.view', 'products.view_cost', 'accounting.view', 'accounting.manage', 'reports.view', 'reports.financial', 'expenses.view', 'settings.manage',
]
const branch = (id, code, name, stores) => ({ id, code, name, email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: false, created_at: '2026-10-01T00:00:00Z', stores })
const BRANCHES = [
  branch('b-1', 'MAIN', 'Main Branch', [{ id: 's-1', code: 'FLOOR', name: 'Shop floor', is_active: true }, { id: 's-2', code: 'WH', name: 'Warehouse', is_active: true }]),
  branch('b-2', 'NORTH', 'North', [{ id: 's-3', code: 'NF', name: 'North floor', is_active: true }]),
]
const account = (code, name, type, extra = {}) => ({ id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra })
const system = (code, name, type, key, extra = {}) => account(code, name, type, { system_key: key, is_system: true, ...extra })
const PURPOSES = [
  ['cash', '1010', 'Cash in hand', 'asset', true], ['card', '1020', 'Card settlements', 'asset', true], ['mobile', '1030', 'Mobile banking', 'asset', true],
  ['mobile_bkash', null, 'bKash', 'asset', true, 'mobile'], ['mobile_nagad', null, 'Nagad', 'asset', true, 'mobile'], ['bank', '1040', 'Bank', 'asset', true], ['cash_transfers', '1045', 'Cash transfers', 'asset', true],
  ['sales', '4010', 'Sales', 'income'], ['sales_returns', '4020', 'Sales returns', 'income'], ['delivery_income', '4030', 'Delivery income', 'income'], ['other_income', '4040', 'Other income', 'income'], ['cash_over_short', '6090', 'Cash over / short', 'expense'],
  ['inventory', '1300', 'Inventory', 'asset'], ['cogs', '5010', 'Cost of goods sold', 'expense'], ['inventory_adjustments', '5020', 'Inventory adjustments', 'expense'], ['payables', '2010', 'Trade payables', 'liability'], ['vat_input', '1400', 'VAT input', 'asset'],
  ['receivables', '1100', 'Trade receivables', 'asset'], ['courier_receivables', '1110', 'Courier receivables', 'asset'], ['courier_charges', '6030', 'Courier charges', 'expense'], ['vat_output', '2100', 'VAT payable', 'liability'], ['store_credit', '2200', 'Store credit', 'liability'], ['gift_cards', '2210', 'Gift cards', 'liability'],
  ['salaries', '6020', 'Salaries', 'expense'], ['salaries_payable', '2300', 'Salaries payable', 'liability'], ['tds_payable', '2310', 'Tax deducted', 'liability'], ['pf_payable', '2320', 'Provident fund', 'liability'], ['employee_advances', '1500', 'Employee advances', 'asset'],
  ['expenses', '6010', 'Operating expenses', 'expense'],
]
const CHART = [
  ...PURPOSES.filter(([, code]) => code).map(([key, code, name, type, money]) => system(code, name, type, key, { is_money: money === true })),
  account('1012', 'Cash drawer North', 'asset', { is_money: true }), account('4011', 'Counter sales', 'income'), account('6011', 'Shop rent', 'expense'),
]
const purposes = [
  ...PURPOSES.map(([purpose, code, , type, money, fallback]) => ({ purpose, type, money: money === true, name: null, is_active: true, default_account_id: code ? `a-${code}` : 'a-1030', ...(fallback && { fallback }) })),
  { purpose: 'expense_category:c-1', type: 'expense', money: false, name: 'Shop rent', is_active: true, default_account_id: null },
  { purpose: 'expense_category:c-2', type: 'expense', money: false, name: 'Old signboard', is_active: false, default_account_id: null },
]

function settingsAnswers() {
  const state = { broken: null, wrong: null, failures: true, permissions: [...PERMISSIONS] }
  const sent = []
  const saved = {
    approval: { auto_approve_limit: '10000.00', manager_limit: '100000.00', require_po_approval: true, price_tolerance_percent: '2.50', inspection_required: true, currency: 'BDT', branch_limits: [{ branch_id: 'b-2', branch_name: 'North', auto_approve_limit: '3000.00', manager_limit: '40000.00' }] },
    stock: { source_store_id: 's-2', source_store: { id: 's-2', name: 'Warehouse' }, coverage_days: 21, velocity_days: 45, safety_days: 5, forecast_method: 'recent', trend_min: '0.60', trend_max: '2.50', write_off_approval_limit: '7500.00' },
    books: { fiscal_year_start_month: 7, posting_enabled: true, posted_from: '2026-07-01', current_fiscal_year_start: '2026-07-01', locked_through: '2026-10-31' },
    mappings: [{ purpose: 'sales', branch_id: null, account_id: 'a-4011' }, { purpose: 'cash', branch_id: 'b-2', account_id: 'a-1012' }],
  }
  const get = (name, data) => () => (state.broken === name ? refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.') : envelope(data()))
  /** Kept in `sent`; refused while `wrong` is set, else answered with what is kept from now on. */
  const put = (method, path, keep) => (_q, body) => {
    sent.push({ to: `${method} ${path}`, body })
    if (state.wrong) return refuse(state.wrong)
    return envelope(keep(body))
  }
  const answers = {
    'GET /branches': () => paged(BRANCHES),
    'GET /purchasing/approval-settings': get('approval', () => saved.approval),
    'PATCH /purchasing/approval-settings': put('PATCH', '/purchasing/approval-settings', (body) => Object.assign(saved.approval, body)),
    'PUT /purchasing/approval-settings/branches/b-1': put('PUT', '/purchasing/approval-settings/branches/b-1', (body) => ({ ...saved.approval, branch_limits: [...saved.approval.branch_limits, { branch_id: 'b-1', branch_name: 'Main Branch', ...body }] })),
    'GET /inventory/replenishment-settings': get('stock', () => saved.stock),
    'PATCH /inventory/replenishment-settings': put('PATCH', '/inventory/replenishment-settings', (body) => Object.assign(saved.stock, body)),
    'GET /accounting/settings': get('books', () => saved.books),
    'PATCH /accounting/settings': put('PATCH', '/accounting/settings', (body) => Object.assign(saved.books, body)),
    'GET /accounting/posting-status': get('posting', () => ({
      failures: state.failures ? [{ source_type: 'sale', source_id: 'x-1', error: 'No account for card payments.', attempts: 3, last_attempt_at: '2026-12-20T09:00:00Z' }, { source_type: 'expense', source_id: 'x-2', error: 'The period is locked.', attempts: 1, last_attempt_at: null }] : [],
      unposted_counts: state.failures ? { sale: 2, expense: 1 } : { sale: 0 },
      posted_from: '2026-07-01',
    })),
    'POST /accounting/repost': put('POST', '/accounting/repost', () => ({ queued: true })),
    'GET /accounting/accounts': () => envelope(CHART),
    'GET /accounting/mappings': get('mappings', () => ({ purposes, mappings: saved.mappings })),
    'PUT /accounting/mappings': put('PUT', '/accounting/mappings', (body) => { saved.mappings = body.mappings; return { purposes, mappings: body.mappings } }),
  }
  return { state, sent, saved, answers }
}

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const { state, sent, saved, answers } = settingsAnswers()
  const backend = await mockAppDesigns(page, { target: 'purchasing.settings', also: ['inventory.settings', 'accounting.settings', 'accounting.mapping'], permissions: PERMISSIONS, answers, branches: BRANCHES })
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const input = (name) => page.locator(`input[name="${name}"]`)
  const choose = async (box, option) => {
    await box.click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  const PAGES = [
    {
      id: 'purchasing.settings', short: 'purchasing', at: '/admin/purchasing/settings', parts: 4, there: (where) => button('Edit limits of North', where),
      work: async () => {
        await input('auto_approve_limit').fill('12000.50')
        await input('price_tolerance_percent').fill('3')
        await page.locator('#require-po-approval').click()
        await button('Save limits').click()
        await expect(page.getByText('Approval limits saved.')).toBeVisible()
        await button('Edit limits of Main Branch').click()
        await page.getByRole('textbox', { name: 'Manager limit of Main Branch' }).fill('90000')
        await button('Save limits of Main Branch').click()
      },
      sends: [
        { to: 'PATCH /purchasing/approval-settings', body: { auto_approve_limit: '12000.50', manager_limit: '100000', require_po_approval: false, price_tolerance_percent: '3', inspection_required: true } },
        { to: 'PUT /purchasing/approval-settings/branches/b-1', body: { auto_approve_limit: '12000.5', manager_limit: '90000' } },
      ],
    },
    {
      id: 'inventory.settings', short: 'inventory', at: '/admin/inventory/settings', parts: 4, there: (where) => button('Save limit', where),
      work: async () => {
        await input('coverage_days').fill('30')
        await input('trend_max').fill('3')
        await button('Save settings').click()
        await expect(page.getByText('Replenishment settings saved.')).toBeVisible()
        await input('write_off_approval_limit').fill('2500.50')
        await button('Save limit').click()
      },
      sends: [
        { to: 'PATCH /inventory/replenishment-settings', body: { source_store_id: 's-2', coverage_days: 30, velocity_days: 45, safety_days: 5, forecast_method: 'recent', trend_min: '0.6', trend_max: '3' } },
        { to: 'PATCH /inventory/replenishment-settings', body: { write_off_approval_limit: '2500.50' } },
      ],
    },
    {
      id: 'accounting.settings', short: 'accounting', at: '/admin/accounting/settings', parts: 5, there: (where) => where.getByText('No account for card payments.'),
      work: async () => {
        await choose(page.getByRole('combobox', { name: 'Financial year starts in' }), 'January')
        await page.locator('#posting-enabled').click()
        await button('Save settings').click()
        await expect(page.getByText('Accounting settings saved.')).toBeVisible()
        await page.getByLabel('Books locked through', { exact: true }).fill('2026-11-30')
        await button('Lock').click()
        await expect(page.getByTestId('locked-through')).toHaveText('2026-11-30')
        await button('Clear').click()
        await expect(page.getByText('The books are open: no period is locked.')).toBeVisible()
        await page.getByLabel('Re-post from (optional)').fill('2026-10-01')
        await button('Re-post').click()
      },
      sends: [
        { to: 'PATCH /accounting/settings', body: { fiscal_year_start_month: 1, posting_enabled: false, posted_from: '2026-07-01' } },
        { to: 'PATCH /accounting/settings', body: { locked_through: '2026-11-30' } },
        { to: 'PATCH /accounting/settings', body: { locked_through: null } },
        { to: 'POST /accounting/repost', body: { from: '2026-10-01' } },
      ],
    },
    {
      id: 'accounting.mapping', short: 'mapping', at: '/admin/accounting/mapping', parts: 9, there: (where) => where.getByRole('combobox', { name: 'Shop rent' }),
      work: async () => {
        await choose(page.getByRole('combobox', { name: 'Shop rent' }), '6011 Shop rent')
        await button('Save mapping').click()
        await expect(page.getByText('Account mapping saved.')).toBeVisible()
      },
      sends: [{ to: 'PUT /accounting/mappings', body: { mappings: [{ purpose: 'sales', branch_id: null, account_id: 'a-4011' }, { purpose: 'cash', branch_id: 'b-2', account_id: 'a-1012' }, { purpose: 'expense_category:c-1', branch_id: null, account_id: 'a-6011' }] } }],
    },
  ]
  const [PURCHASING, INVENTORY, ACCOUNTING, MAPPING] = PAGES
  const { step, bar, words, panel, layer, pick, remove, cannotGo, designOf, field, reset, arrive, edit, works, goLive, refused, described, asBuilt, onScreens, finish } = settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages: PAGES })

  await asBuilt()

  await step('purchasing: an input named, given a help text and a width; one moved, a switch left out; what is needed stays', async () => {
    const p = PURCHASING
    await edit(p)
    await pick(canvas.getByText('Price tolerance (%)', { exact: true }), 'Price tolerance (%)')
    await words.fill('Allowed difference (%)')
    await page.getByRole('textbox', { name: 'Help text', exact: true }).last().fill('Ask the owner before you change it')
    await page.getByRole('combobox', { name: 'Width' }).last().click()
    await page.getByRole('option', { name: 'Whole row' }).click()
    await expect(canvas.getByText('Ask the owner before you change it')).toBeVisible()
    await bar.getByRole('button', { name: /up|left|before/i }).first().click()
    await pick(canvas.getByText('Inspect deliveries before adding stock'), 'Inspect deliveries before adding stock')
    await remove()
    await expect(canvas.getByText('Inspect deliveries before adding stock')).toHaveCount(0)
    // A limit the form cannot do without.
    await pick(canvas.getByText('Auto-approve up to (BDT)'), 'Auto-approve up to')
    await remove()
    await expect(page.getByText('The page needs Auto-approve up to, so it stays.').first()).toBeVisible()
    await panel('Layers')
    await cannotGo('approval', 'Approval limits')
    await cannotGo('branch-limits', 'Branch limits')
    await layer('branch-limits').click()
    await layer('branch-limits').press('Alt+ArrowUp')
    await expect.poll(() => partsOf(backend.content).map((e) => e.props.part.split(':')[1]).join()).toBe('header,tabs,branch_limits,approval')
    await shot('purchasing-5-designed')
    await goLive(p)
  })

  await step('purchasing: live so; it sends the same, and errors show at their inputs, also at the one left out', async () => {
    const p = PURCHASING
    await arrive(p)
    await expect(page.getByText('Ask the owner before you change it')).toBeVisible()
    await expect(page.getByText('Inspect deliveries before adding stock')).toHaveCount(0)
    const wide = async (name) => (await input(name).boundingBox()).width
    expect(await wide('price_tolerance_percent')).toBeGreaterThan((await wide('manager_limit')) * 1.8)
    await shot('purchasing-6-live')
    await works(p)
    await arrive(p)
    // The form's own check, then the server's.
    await input('auto_approve_limit').fill('200000')
    await button('Save limits').click()
    await described(input('manager_limit'), 'Must be at least the auto-approve limit.')
    expect(sent).toEqual([])
    await input('auto_approve_limit').fill('100')
    await refused({ price_tolerance_percent: 'Too far apart.', inspection_required: 'Inspection is busy.', require_po_approval: 'Approval is busy.' }, () => button('Save limits').click())
    await described(page.getByRole('textbox', { name: 'Allowed difference (%)' }), 'Too far apart.')
    await expect(page.getByRole('switch', { name: /Inspect deliveries.*Inspection is busy/ })).toBeVisible()
    await expect(page.getByRole('switch', { name: /Purchase orders need approval.*Approval is busy/ })).toBeVisible()
    await shot('purchasing-7-errors')
    reset()
  })

  await step('inventory: lists left out keep what is saved, and come back with an error', async () => {
    const p = INVENTORY
    await edit(p)
    await pick(canvas.getByText('Coverage (days)', { exact: true }), 'Coverage (days)')
    await words.fill('Days to cover')
    await expect(canvas.getByRole('textbox', { name: 'Days to cover' })).toBeVisible()
    await pick(canvas.getByText('Central store', { exact: true }), 'Central store')
    await remove()
    await pick(canvas.getByText('Forecast method', { exact: true }), 'Forecast method')
    await remove()
    await expect(canvas.getByRole('combobox')).toHaveCount(0)
    await goLive(p)
    await arrive(p)
    await expect(page.locator('main').getByRole('combobox')).toHaveCount(0)
    await shot('inventory-6-live')
    await works(p)
    await arrive(p)
    await input('coverage_days').fill('31')
    await refused({ coverage_days: 'Too many days.', source_store_id: 'This store is closed.', forecast_method: 'No such method.' }, () => button('Save settings').click())
    await described(page.getByRole('textbox', { name: 'Days to cover' }), 'Too many days.')
    await expect(page.getByRole('combobox', { name: 'Central store' })).toHaveText(/Warehouse/)
    await expect(page.getByRole('combobox', { name: 'Forecast method' })).toHaveText(/Recent sales/)
    await shot('inventory-7-errors')
    reset()
  })

  await step('accounting: the lock first and wider, a date and a column left out', async () => {
    const p = ACCOUNTING
    await edit(p)
    await pick(canvas.getByText('Post journals automatically'), 'Post journals automatically')
    await words.fill('Post by itself')
    await expect(canvas.getByRole('switch', { name: 'Post by itself' })).toBeVisible()
    await pick(canvas.getByText('Post documents dated from', { exact: true }), 'Post documents dated from')
    await remove()
    await pick(canvas.getByRole('columnheader', { name: 'Attempts' }), 'Attempts')
    await remove()
    await pick(button('Clear', canvas), 'Clear')
    await remove()
    await expect(page.getByText('The page needs Clear, so it stays.').first()).toBeVisible()
    await panel('Layers')
    for (const [part, name] of [['books', 'Books'], ['lock', 'Period lock'], ['posting', 'Posting status']]) await cannotGo(part, name)
    await layer('lock').click()
    await layer('lock').press('Alt+ArrowUp')
    await expect.poll(() => partsOf(designOf(p).content).map((e) => e.props.part.split(':')[1]).join()).toBe('header,tabs,lock,books,posting')
    await goLive(p)
    await arrive(p)
    expect((await page.getByRole('columnheader').allInnerTexts()).map((s) => s.trim())).toEqual(['Document', 'Error', 'Last attempt'])
    await expect(page.getByText('Post documents dated from')).toHaveCount(0)
    await shot('accounting-6-live')
    await works(p)
    await arrive(p)
    await refused({ posted_from: 'Not this date.', fiscal_year_start_month: 'Not this month.' }, () => button('Save settings').click())
    await described(page.getByLabel('Post documents dated from'), 'Not this date.')
    await refused({ locked_through: 'A day that is over.' }, () => button('Clear').click())
    await described(page.getByLabel('Books locked through', { exact: true }), 'A day that is over.')
    await shot('accounting-7-errors')
    reset()
  })

  await step('mapping: a purpose named, one moved, two left out; a card moved', async () => {
    const p = MAPPING
    await edit(p)
    await pick(canvas.getByText('Cash in hand', { exact: true }), 'Cash in hand')
    await words.fill('Till money')
    await expect(canvas.getByRole('combobox', { name: 'Till money', exact: true })).toBeVisible()
    await expect(canvas.getByRole('combobox', { name: 'Till money — North' })).toBeVisible()
    await pick(canvas.getByText('Card settlements', { exact: true }), 'Card settlements')
    await bar.getByRole('button', { name: /down/i }).click()
    await expect.poll(() => partsOf(designOf(p).content).find((e) => e.props.part.endsWith(':money')).props.fields.map((f) => f.id).slice(2, 5).join()).toBe('cash,mobile,card')
    for (const name of ['Bank', 'Sales']) {
      await pick(canvas.locator('label').filter({ hasText: new RegExp(`^${name}$`) }), name)
      await remove()
      await expect(canvas.getByRole('combobox', { name, exact: true })).toHaveCount(0)
    }
    await expect.poll(() => [field(p, 'money', 'bank').hidden, field(p, 'sales', 'sales').hidden]).toEqual([true, true])
    await panel('Layers')
    await cannotGo('actions', 'Buttons')
    await layer('sales').click()
    await layer('sales').press('Alt+ArrowUp')
    await expect.poll(() => partsOf(designOf(p).content).map((e) => e.props.part.split(':')[1]).slice(2, 4).join()).toBe('sales,money')
    await goLive(p)
  })

  await step('mapping: live so; the bar stays in view, a mapping of a purpose left out is sent, its error shows', async () => {
    const p = MAPPING
    await arrive(p)
    await expect(page.getByRole('combobox', { name: 'Sales', exact: true })).toHaveCount(0)
    // At the foot of the window from the top of the page to its end.
    for (const y of [0, 600]) {
      await page.evaluate((top) => scrollTo(0, top), y)
      await page.waitForTimeout(150)
      const at = await button('Save mapping').boundingBox()
      if (at.y < 900 || at.y + at.height > 1000) throw new Error(`scrolled by ${y}: the button stands at ${Math.round(at.y)}`)
    }
    await shot('mapping-6-live')
    await works(p)
    await arrive(p)
    await choose(page.getByRole('combobox', { name: 'Till money', exact: true }), '1012 Cash drawer North')
    await refused({ 'mappings.0.account_id': 'This account is closed.' }, () => button('Save mapping').click())
    await expect(page.getByRole('combobox', { name: 'Sales', exact: true })).toHaveText(/4011 Counter sales/)
    await expect(page.getByRole('combobox', { name: 'Sales', exact: true })).toHaveAttribute('aria-invalid', 'true')
    await shot('mapping-7-errors')
    // Leaving with changes that are not saved asks first.
    await page.getByRole('navigation', { name: 'Accounting sections' }).getByRole('link', { name: 'Settings' }).click()
    await expect(page.getByRole('alertdialog')).toBeVisible()
    reset()
  })

  await onScreens()
  finish()
}
