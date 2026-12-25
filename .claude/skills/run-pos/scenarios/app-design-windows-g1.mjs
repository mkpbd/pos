// Page builder on the windows of suppliers, the catalog and reviews (U5b, first group after the pilot).
// For each window: its look as it was built, the same on the canvas, the same with the starting
// design live, and the same data sent with and without a design. Then one design that changes things.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-windows-g1.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, mockAppDesigns } from '../app-design-mock.mjs'

const SUPPLIER = 'window.suppliers.supplier'
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const paged = (items) => envelope(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const SUPPLIERS = ['Zenith Traders', 'Meghna Foods'].map((name, i) => ({ id: `s-${i + 1}`, code: `SUP-0000${i + 1}`, name, contact_person: null, phone: null, email: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }))
const CATEGORIES = [{ id: 'c-1', name: 'Food', parent_id: null, sort_order: 0, description: null, is_active: true }]
const BRANDS = [{ id: 'b-1', name: 'Acme', description: null, is_active: true }]
const UNITS = [{ id: 'u-1', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]
const RATES = [{ id: 't-1', name: 'Standard VAT', rate: '15.0000', is_active: true }]
const ATTRIBUTES = [{ id: 'a-1', name: 'Colour', slug: 'colour', display: 'swatch', is_filterable: true, sort_order: 0, values: [{ id: 'av-1', value: 'Red', swatch_hex: '#ff0000', sort_order: 0 }] }]
const REVIEWS = [{ id: 'rv-1', product: { id: 'p-1', name: 'Mango juice 1L' }, customer: { id: 'c-1', name: 'Ayesha Rahman', email: null }, rating: 2, title: 'Too sweet', body: 'Far too much sugar for my taste.', status: 'pending', created_at: '2026-12-20T08:00:00Z', moderated_at: null, moderated_by_name: null, rejection_reason: null }]

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const sent = []
  const keep = (reply) => (_q, body) => {
    sent.push(body)
    return envelope(reply(body))
  }
  const backend = await mockAppDesigns(page, {
    target: SUPPLIER,
    also: ['suppliers', 'catalog', 'reviews', 'window.catalog.category', 'window.catalog.brand', 'window.catalog.unit', 'window.catalog.tax', 'window.catalog.attribute', 'window.reviews.reject'],
    permissions: ['suppliers.view', 'suppliers.manage', 'products.view', 'categories.manage', 'brands.manage', 'units.manage', 'taxes.manage', 'attributes.read', 'attributes.manage', 'reviews.view', 'reviews.moderate'],
    answers: {
      'GET /suppliers': () => paged(SUPPLIERS),
      'GET /categories': () => envelope(CATEGORIES),
      'GET /brands': () => envelope(BRANDS),
      'GET /units': () => envelope(UNITS),
      'GET /tax-rates': () => envelope(RATES),
      'GET /attributes': () => envelope(ATTRIBUTES),
      'GET /products/catalog-usage': () => envelope({ categories: {}, brands: {}, units: {}, tax_rates: {}, attributes: {} }),
      'GET /reviews': () => paged(REVIEWS),
      'POST /suppliers': keep((body) => ({ ...SUPPLIERS[0], id: 's-9', ...body })),
      'POST /categories': keep((body) => ({ id: 'c-9', sort_order: 0, ...body })),
      'POST /brands': keep((body) => ({ id: 'b-9', ...body })),
      'POST /units': keep((body) => ({ id: 'u-9', ...body })),
      'POST /tax-rates': keep((body) => ({ id: 't-9', ...body })),
      'POST /attributes': keep((body) => ({ id: 'a-9', sort_order: 1, ...body })),
      'POST /reviews/rv-1/reject': keep((body) => ({ ...REVIEWS[0], status: 'rejected', rejection_reason: body?.reason ?? null })),
    },
  })
  // Each design a page or a window asks for, to see that one standing by is fetched before it opens.
  // (The dev server runs React's strict mode: a first request is given up and made again.)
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
      await shot(`fail-${name}`).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const dialog = (where = page) => where.getByRole('dialog')
  const item = (id) => canvas.locator(`[data-builder-item="${id}"]`).first()
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  /** Where everything in the open window is, from the window's own corner, and how big the window is. */
  const lookOf = (where = page) =>
    dialog(where).evaluate(async (box) => {
      await Promise.all(box.getAnimations().map((animation) => animation.finished.catch(() => null)))
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      const all = [...box.querySelectorAll('h2, p, label, legend, input, textarea, button, [role="combobox"], [role="switch"]')].filter((el) => el.getClientRects().length > 0)
      return {
        size: [round(corner.width), round(corner.height)],
        pieces: all.map((el) => {
          const r = el.getBoundingClientRect()
          return `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)} @${round(r.x - corner.x)},${round(r.y - corner.y)} ${round(r.width)}x${round(r.height)}`
        }),
      }
    })
  const same = (a, b, what) => {
    const differs = a.pieces.filter((piece, i) => piece !== b.pieces[i])
    if (a.size.join() !== b.size.join() || a.pieces.length !== b.pieces.length || differs.length) {
      throw new Error(`${what}: size ${a.size} → ${b.size}; ${a.pieces.length} → ${b.pieces.length} pieces; first that differ: ${differs.slice(0, 4).join(' | ')} → ${b.pieces.filter((piece, i) => piece !== a.pieces[i]).slice(0, 4).join(' | ')}`)
    }
  }
  const labels = (where = page) => dialog(where).locator('label').allTextContents()
  const publish = async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
  }
  const designWindow = async (name) => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design a window of this page' }).click()
    await page.getByRole('menuitem', { name }).click()
  }
  const liveOf = (id) => (id === SUPPLIER ? backend.liveVersion : (backend.others[id]?.liveVersion ?? 0))
  const box = (name) => dialog().getByRole('textbox', { name })
  const tab = (name) => async () => {
    await page.getByRole('tab', { name, exact: true }).click()
  }
  const press = (name) => async () => {
    await page.getByRole('button', { name, exact: true }).first().click()
  }

  /** `open`: what a person does on the page to get the window; `fill`: what they type before saving. */
  const WINDOWS = [
    { id: SUPPLIER, name: 'Supplier: new and edit', at: '/admin/suppliers', there: 'Zenith Traders', open: [press('New supplier')], fill: async () => box(/^Name/).fill('Padma Agro') },
    { id: 'window.catalog.category', name: 'Category: new and edit', at: '/admin/catalog', there: 'Food', open: [press('New category')], fill: async () => box(/^Name/).fill('Drinks') },
    { id: 'window.catalog.brand', name: 'Brand: new and edit', at: '/admin/catalog', there: 'Food', open: [tab('Brands'), press('New brand')], fill: async () => box(/^Name/).fill('Pran') },
    {
      id: 'window.catalog.unit', name: 'Unit: new and edit', at: '/admin/catalog', there: 'Food', open: [tab('Units'), press('New unit')],
      fill: async () => {
        await box(/^Name/).fill('Dozen')
        await box(/^(Code|Short)/).fill('dz')
      },
    },
    {
      id: 'window.catalog.tax', name: 'Tax rate: new and edit', at: '/admin/catalog', there: 'Food', open: [tab('Tax rates'), press('New tax rate')],
      fill: async () => {
        await box(/^Name/).fill('Reduced VAT')
        await dialog().getByLabel(/^Rate/).fill('7.5')
      },
    },
    {
      id: 'window.catalog.attribute', name: 'Attribute: new and edit', at: '/admin/catalog', there: 'Food', open: [tab('Attributes'), press('New attribute')],
      fill: async () => {
        await box(/^Name/).fill('Size')
        await dialog().getByRole('button', { name: 'Add value' }).click()
        await dialog().getByRole('textbox', { name: /^Value 1/ }).fill('Large')
      },
    },
    { id: 'window.reviews.reject', name: 'Reject a review', at: '/admin/reviews', there: 'Ayesha Rahman', open: [press('Reject')], fill: async () => dialog().getByRole('textbox').first().fill('Not about the product') },
  ]

  const arrive = async (w) => {
    await page.goto(w.at)
    await expect(page.getByText(w.there).first()).toBeVisible({ timeout: 40_000 })
  }
  const open = async (w) => {
    for (const act of w.open) await act()
    await expect(dialog()).toBeVisible()
  }
  const save = async (w) => {
    const before = sent.length
    await w.fill()
    await dialog().locator('button[type="submit"]').click()
    await expect.poll(() => sent.length).toBe(before + 1)
    await expect(dialog()).toHaveCount(0)
    return JSON.stringify(sent.at(-1))
  }

  for (const w of WINDOWS) {
    const short = w.id.split('.').slice(1).join('-')
    let original, plain

    await step(`${short}: as it was built`, async () => {
      await arrive(w)
      await open(w)
      await page.waitForTimeout(300)
      original = await lookOf()
      console.log(`     ${short}: ${(await labels()).join(' | ')}`)
      await shot(`${short}-1-original`)
      plain = await save(w)
      if (asked.includes(w.id)) throw new Error('a design was asked for, and there is none')
    })

    await step(`${short}: the canvas shows it the same`, async () => {
      await arrive(w)
      await designWindow(w.name)
      await expect(dialog(canvas)).toBeVisible({ timeout: 40_000 })
      await expect(dialog(canvas).locator('.b-app-part')).toHaveCount(3)
      await page.waitForTimeout(500)
      await shot(`${short}-2-canvas`)
      same(original, await lookOf(canvas), 'canvas')
    })

    await step(`${short}: the starting design live is the same, and stands by`, async () => {
      await publish()
      await expect.poll(() => liveOf(w.id)).toBe(1)
      asked.length = 0
      await arrive(w)
      // Its tab first: a window is on the page once the tab it belongs to is open.
      for (const act of w.open.slice(0, -1)) await act()
      // Fetched while the page is open, before anyone opens the window.
      const waits = w.id !== 'window.reviews.reject'
      if (waits) await expect.poll(() => asked.filter((id) => id === w.id).length).toBeGreaterThan(0)
      await page.waitForLoadState('networkidle')
      const before = asked.filter((id) => id === w.id).length
      await w.open.at(-1)()
      // One that stood by opens with its parts: no grey lines first.
      if (waits) {
        const drawn = await dialog().locator('.b-app-part').count()
        if (drawn !== 3) throw new Error(`opened with ${drawn} parts drawn`)
      }
      await expect(dialog().locator('.b-app-part')).toHaveCount(3)
      await page.waitForTimeout(300)
      await shot(`${short}-3-live`)
      same(original, await lookOf(), 'live')
      const designed = await save(w)
      if (designed !== plain) throw new Error(`sent ${designed}, without a design ${plain}`)
      // Opening it asked for nothing more. (The window of a review is not on the page before it opens.)
      const after = asked.filter((id) => id === w.id).length
      if (waits ? after !== before : after === 0) throw new Error(`its design was asked for ${before} times before it opened, ${after} in all`)
    })

    await step(`${short}: on a phone`, async () => {
      try {
        await page.setViewportSize({ width: 390, height: 844 })
        await open(w)
        await expect(dialog().locator('.b-app-part')).toHaveCount(3)
        await page.waitForTimeout(400)
        const size = await dialog().boundingBox()
        const inside = await dialog().evaluate((el) => el.scrollWidth - el.clientWidth)
        await shot(`${short}-4-phone`)
        if (size.x < 0 || size.x + size.width > 390 || inside > 0) throw new Error(`wider than the screen (${size.x}, ${size.width}, ${inside})`)
        await page.keyboard.press('Escape')
        await expect(dialog()).toHaveCount(0)
      } finally {
        await page.setViewportSize({ width: 1600, height: 1000 })
      }
    })
  }

  await step('supplier: another name, a help text, one input left out; the same is sent', async () => {
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(dialog(canvas).getByRole('textbox', { name: /^Name/ })).toBeVisible({ timeout: 40_000 })
    await pick(item('phone'), 'Phone')
    await page.getByRole('textbox', { name: 'Words' }).fill('Mobile number')
    await page.getByRole('textbox', { name: 'Help text' }).fill('With the country code')
    await expect(dialog(canvas).getByText('With the country code')).toBeVisible()
    await pick(item('notes'), 'Notes')
    await bar.getByRole('button', { name: /remove/i }).click()
    // What the form needs stays.
    await pick(item('name'), 'Name')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText(/needs Name, so it stays/).first()).toBeVisible()
    await page.waitForTimeout(400)
    await shot('supplier-5-designed')
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(2)
    const w = WINDOWS[0]
    await arrive(w)
    await open(w)
    await expect(dialog().getByText('With the country code')).toBeVisible()
    const now = await labels()
    if (!now.includes('Mobile number') || now.some((label) => /^Notes/.test(label))) throw new Error(now.join(' | '))
    await shot('supplier-6-live')
    const designed = await save(w)
    const plain = JSON.stringify(sent.find((body) => body?.name === 'Padma Agro'))
    if (designed !== plain) throw new Error(`sent ${designed}, without a design ${plain}`)
  })

  await step('attribute: its values and what the server asks for cannot be left out', async () => {
    const id = backend.others['window.catalog.attribute'].id
    await page.goto(`/admin/storefront/builder/${id}`)
    await expect(dialog(canvas).getByRole('textbox', { name: /^Name/ })).toBeVisible({ timeout: 40_000 })
    for (const [field, name] of [['values', 'Values, in display order'], ['display', 'Shown as']]) {
      await pick(item(field), name)
      await bar.getByRole('button', { name: /remove/i }).click()
      await expect(page.getByText(new RegExp(`needs ${name}, so it stays`)).first()).toBeVisible()
    }
    await shot('attribute-5-needed')
  })

  await step('supplier: dark, Bangla, a broken design and ?original=1', async () => {
    const w = WINDOWS[0]
    await arrive(w)
    await open(w)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('supplier-7-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    await page.keyboard.press('Escape')
    backend.locale = 'bn'
    try {
      await page.reload()
      await expect(page.getByText(w.there).first()).toBeVisible({ timeout: 40_000 })
      await page.getByRole('button', { name: /নতুন/ }).first().click()
      // Words without Bangla stay as written; the window's own follow the language.
      await expect(dialog().getByText('Mobile number')).toBeVisible()
      await shot('supplier-8-bangla')
    } finally {
      backend.locale = 'en'
    }
    backend.broken = true
    try {
      await arrive(w)
      await open(w)
      await expect(box(/^Notes/)).toBeVisible()
      if (await dialog().locator('.b-app-part').count()) throw new Error('a broken design was drawn')
      await page.keyboard.press('Escape')
    } finally {
      backend.broken = false
    }
    await page.goto(`${w.at}?original=1`)
    await expect(page.getByText(w.there).first()).toBeVisible({ timeout: 40_000 })
    await open(w)
    await expect(box(/^Notes/)).toBeVisible()
    if (await dialog().locator('.b-app-part').count()) throw new Error('?original=1 was drawn by the design')
    await page.keyboard.press('Escape')
  })

  // Nothing was asked for that needs a right to the online store.
  const store = backend.refused.filter((call) => /storefront|cms|media/.test(call))
  await step('no-store-requests', async () => { if (store.length) throw new Error([...new Set(store)].join(' | ')) })
  const refused = [...new Set(backend.refused)]
  if (refused.length) console.log(`refused: ${refused.join(' | ')}`)
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
