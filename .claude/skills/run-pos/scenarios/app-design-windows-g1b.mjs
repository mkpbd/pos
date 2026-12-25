// Page builder on the windows for what the store shows of one category or brand, and on the window for
// the usage limit of a coupon code (U5b, group 1b). For each: its look as it was built, the same on the
// canvas, the same with the starting design live, the same data sent. Then one design that changes the
// category's window, and what cannot be left out of the coupon's.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-windows-g1b.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, mockAppDesigns } from '../app-design-mock.mjs'
import { COUPONS, PROMOTION, promotionAnswers } from '../promotion-mock.mjs'

const CATEGORY = 'window.storefront.category'
const BRAND = 'window.storefront.brand'
const LIMIT = 'window.promotions.coupon-limit'
const envelope = (data) => ({ success: true, data, meta: { request_id: 'run' } })

const CATEGORIES = [
  { id: 'c-1', name: 'Drinks', parent_id: null, depth: 0, is_active: true, listing: { slug: 'drinks', is_visible: true } },
  { id: 'c-2', name: 'Juices', parent_id: 'c-1', depth: 1, is_active: true, listing: null },
]
const DRINKS = { category: { id: 'c-1', name: 'Drinks', parent_id: null, is_active: true }, listing: { exists: true, slug: 'drinks', is_visible: true, image_media_id: null, banner_media_id: null, description_html: '<p>Cold and hot drinks.</p>', seo_title: null, seo_description: null, translations: {} }, url: '/category/drinks' }
const BRANDS = [{ id: 'b-1', name: 'Pran', is_active: true, listing: null }]
const PRAN = { brand: { id: 'b-1', name: 'Pran', is_active: true }, listing: { exists: false, slug: 'pran', is_visible: true, logo_media_id: null, description: null, seo_title: null, seo_description: null, translations: {} }, url: '/brand/pran' }

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const sent = []
  const keep = (reply) => (_q, body) => {
    sent.push(body)
    return envelope(reply)
  }
  const backend = await mockAppDesigns(page, {
    target: CATEGORY,
    also: ['storefront.categories', 'storefront.brands', BRAND, 'promotions.promotion', LIMIT],
    permissions: ['online_catalog.view', 'online_catalog.manage', 'promotions.view', 'promotions.manage'],
    answers: {
      'GET /online-catalog/categories': () => envelope(CATEGORIES),
      'GET /online-catalog/categories/c-1': () => envelope(DRINKS),
      'PUT /online-catalog/categories/c-1': keep(DRINKS),
      'GET /online-catalog/brands': () => envelope(BRANDS),
      'GET /online-catalog/brands/b-1': () => envelope(PRAN),
      'PUT /online-catalog/brands/b-1': keep(PRAN),
      ...promotionAnswers(sent),
    },
  })
  // The AI writer is drawn only where AI is on.
  backend.ai = true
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
  /**
   * Where everything in the open window is, from the window's own corner, and how big the window is.
   * The height is that of everything in it: a window taller than the screen is cut to the screen, and the
   * canvas is a taller screen.
   */
  const lookOf = (where = page) =>
    dialog(where).evaluate(async (box) => {
      await Promise.all(box.getAnimations().map((animation) => animation.finished.catch(() => null)))
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      const all = [...box.querySelectorAll('h2, p, label, legend, input, textarea, button, [role="combobox"], [role="switch"], [contenteditable]')].filter((el) => el.getClientRects().length > 0)
      return {
        size: [round(corner.width), box.scrollHeight],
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
  const liveOf = (id) => (id === CATEGORY ? backend.liveVersion : (backend.others[id]?.liveVersion ?? 0))

  const WINDOWS = [
    { id: CATEGORY, name: 'Category on the store', at: '/admin/storefront/categories', there: 'Juices', edit: 'Edit web listing of Drinks' },
    { id: BRAND, name: 'Brand on the store', at: '/admin/storefront/brands', there: 'Pran', edit: 'Edit web listing of Pran' },
    // Opened from the list of codes on the page of one promotion; the canvas opens that tab by itself.
    // It is not on its page before it opens (`late`): its design is fetched when it opens.
    { id: LIMIT, name: 'Usage limit of a coupon code', at: `/admin/promotions/${PROMOTION.id}?tab=coupons`, there: COUPONS[1].code, edit: `Edit limit of ${COUPONS[0].code}`, input: /^Uses allowed/, value: '25', late: true },
  ]
  const TITLE = /^(SEO title|Mobile title)/
  const arrive = async (w, query = '') => {
    await page.goto(`${w.at}${query}`)
    await expect(page.getByText(w.there).first()).toBeVisible({ timeout: 40_000 })
  }
  // The record is loaded inside the window: it is there when its inputs are.
  const open = async (w, where = page) => {
    if (where === page) await page.getByRole('button', { name: w.edit }).click()
    await expect(dialog(where).getByRole('textbox', { name: w.input ?? TITLE })).toBeVisible({ timeout: 40_000 })
  }
  const save = async (w) => {
    const before = sent.length
    await dialog().getByRole('textbox', { name: w.input ?? TITLE }).fill(w.value ?? 'Fresh every day')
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
      await page.waitForTimeout(400)
      original = await lookOf()
      console.log(`     ${short}: ${(await labels()).join(' | ')}`)
      await shot(`${short}-1-original`)
      plain = await save(w)
      if (asked.includes(w.id)) throw new Error('a design was asked for, and there is none')
    })

    await step(`${short}: the canvas shows it the same`, async () => {
      await arrive(w)
      await designWindow(w.name)
      await open(w, canvas)
      await expect(dialog(canvas).locator('.b-app-part')).toHaveCount(3)
      await page.waitForTimeout(600)
      await shot(`${short}-2-canvas`)
      same(original, await lookOf(canvas), 'canvas')
    })

    await step(`${short}: the starting design live is the same, and stands by`, async () => {
      await publish()
      await expect.poll(() => liveOf(w.id)).toBe(1)
      asked.length = 0
      await arrive(w)
      // Fetched while the page is open, before anyone opens the window.
      if (!w.late) await expect.poll(() => asked.filter((id) => id === w.id).length).toBeGreaterThan(0)
      await page.waitForLoadState('networkidle')
      const before = asked.filter((id) => id === w.id).length
      await open(w)
      await expect(dialog().locator('.b-app-part')).toHaveCount(3)
      await page.waitForTimeout(400)
      await shot(`${short}-3-live`)
      same(original, await lookOf(), 'live')
      const designed = await save(w)
      if (designed !== plain) throw new Error(`sent ${designed}, without a design ${plain}`)
      const after = asked.filter((id) => id === w.id).length
      if (w.late ? after === 0 : after !== before) throw new Error(`its design was asked for ${before} times before it opened, ${after} in all`)
    })

    await step(`${short}: on a tablet and a phone`, async () => {
      try {
        for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
          await page.setViewportSize({ width, height })
          await open(w)
          await page.waitForTimeout(400)
          const size = await dialog().boundingBox()
          const inside = await dialog().evaluate((el) => el.scrollWidth - el.clientWidth)
          await shot(`${short}-4-${name}`)
          if (size.x < 0 || size.x + size.width > width || inside > 0) throw new Error(`${name}: wider than the screen (${size.x}, ${size.width}, ${inside})`)
          await page.keyboard.press('Escape')
          await expect(dialog()).toHaveCount(0)
        }
      } finally {
        await page.setViewportSize({ width: 1600, height: 1000 })
      }
    })
  }

  await step('category: another name, the AI writer left out, what the server asks for stays; the same is sent', async () => {
    const w = WINDOWS[0]
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await open(w, canvas)
    await pick(item('seo_title'), 'SEO title')
    await page.getByRole('textbox', { name: 'Words' }).fill('Mobile title')
    await expect(dialog(canvas).getByRole('textbox', { name: /^Mobile title/ })).toBeVisible()
    await pick(item('ai_writer'), 'Write with AI')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(dialog(canvas).getByRole('button', { name: 'Write with AI' })).toHaveCount(0)
    await pick(item('is_visible'), 'Visible on the store')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText(/needs Visible on the store, so it stays/).first()).toBeVisible()
    await page.waitForTimeout(400)
    await shot('category-5-designed')
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(2)
    await arrive(w)
    await open(w)
    await expect(dialog().getByRole('button', { name: 'Write with AI' })).toHaveCount(0)
    await expect(dialog().getByRole('switch')).toBeVisible()
    await shot('category-6-live')
    const designed = await save(w)
    if (designed !== JSON.stringify(sent[0])) throw new Error(`sent ${designed}, without a design ${JSON.stringify(sent[0])}`)
  })

  await step('category: dark, Bangla, a broken design and ?original=1', async () => {
    const w = WINDOWS[0]
    await arrive(w)
    await open(w)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('category-7-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    await page.keyboard.press('Escape')
    backend.locale = 'bn'
    try {
      await page.reload()
      await expect(page.getByText(w.there).first()).toBeVisible({ timeout: 40_000 })
      await page.getByRole('button', { name: /Drinks/ }).click()
      // Words without Bangla stay as written; the window's own follow the language.
      await expect(dialog().getByText('Mobile title')).toBeVisible({ timeout: 40_000 })
      await shot('category-8-bangla')
    } finally {
      backend.locale = 'en'
    }
    backend.broken = true
    try {
      await arrive(w)
      await page.getByRole('button', { name: w.edit }).click()
      await expect(dialog().getByRole('button', { name: 'Write with AI' })).toBeVisible({ timeout: 40_000 })
      if (await dialog().locator('.b-app-part').count()) throw new Error('a broken design was drawn')
      await page.keyboard.press('Escape')
    } finally {
      backend.broken = false
    }
    await arrive(w, '?original=1')
    await page.getByRole('button', { name: w.edit }).click()
    await expect(dialog().getByRole('button', { name: 'Write with AI' })).toBeVisible({ timeout: 40_000 })
    if (await dialog().locator('.b-app-part').count()) throw new Error('?original=1 was drawn by the design')
    await page.keyboard.press('Escape')
  })

  await step('coupon limit: its one input and its saving button stay; an error stands at the input', async () => {
    const w = WINDOWS[2]
    await arrive(w)
    await designWindow(w.name)
    await open(w, canvas)
    await pick(item('usage_limit'), 'Uses allowed')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText(/needs Uses allowed, so it stays/).first()).toBeVisible()
    await expect(dialog(canvas).getByRole('textbox', { name: w.input })).toBeVisible()
    await shot('coupon-limit-5-canvas')
    // Its design is live since the steps before: a limit the page refuses is said below the input.
    await arrive(w)
    await open(w)
    await dialog().getByRole('textbox', { name: w.input }).fill('0')
    await dialog().locator('button[type="submit"]').click()
    await expect(dialog().locator('p.text-destructive')).toBeVisible()
    const input = await dialog().getByRole('textbox', { name: w.input }).boundingBox()
    const error = await dialog().locator('p.text-destructive').boundingBox()
    if (error.y < input.y + input.height || error.y > input.y + input.height + 12) throw new Error(`the error stands at ${error.y}, the input ends at ${input.y + input.height}`)
    await shot('coupon-limit-6-error')
    await page.keyboard.press('Escape')
  })

  // The pages are part of the online store; what they asked for and were refused is listed, not judged.
  const refused = [...new Set(backend.refused)]
  if (refused.length) console.log(`refused: ${refused.join(' | ')}`)
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
