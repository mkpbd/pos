// Page builder on the admin's form pages (U5), here "New page" of the store's content: a design
// starts with the page's own two columns; an input gets words, a help text and a width of its own;
// one the form needs stays; the form still sends the same and shows the server's errors:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-forms.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, mockAppDesigns, partsOf, starter } from '../app-design-mock.mjs'

const PAGE = 'content.pages.new'
const sent = []
let wrong = null
const ANSWERS = {
  'POST /cms/pages': (_q, body) => {
    sent.push(body)
    return { status: 422, json: { success: false, error: { code: 'VALIDATION_FAILED', message: 'The given data was invalid.', details: wrong ?? {} }, meta: { request_id: 'run' } } }
  },
}

export default async ({ page, canvas, shot, expect, mod }) => {
  page.setDefaultTimeout(8_000)
  const backend = await mockAppDesigns(page, { target: PAGE, also: ['content.pages'], answers: ANSWERS, permissions: ['cms.manage', 'media.manage', 'storefront.custom_css'], content: starter(PAGE) })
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
  const layer = (part) => page.locator(`[data-layer-id="${partsOf(backend.content).find((e) => e.props.part === `${PAGE}:${part}`).id}"]`)
  const order = (expected) => expect.poll(() => partsOf(backend.content).map((e) => e.props.part.split(':')[1]).join(), { timeout: 8_000 }).toBe(expected)
  const field = (part, id) => partsOf(backend.content).find((e) => e.props.part === `${PAGE}:${part}`)?.props.fields.find((f) => f.id === id)
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const label = (where, name) => where.locator('main label, #canvas label, label').filter({ hasText: name }).first()
  /** Where each input stands: the words of its label with the column it is in. */
  const places = (where) => where.locator('body').evaluate((body) => Array.from((body.querySelector('main') ?? body).querySelectorAll('label'), (one) => { const r = one.getBoundingClientRect(); return [one.textContent.trim(), Math.round(r.x), Math.round(r.y + scrollY), Math.round(one.parentElement.getBoundingClientRect().width)] }).filter(([, , , width]) => width > 0))
  const type = async (where, name) => {
    await where.getByRole('textbox', { name: /^Title/ }).first().fill('Delivery times')
    await where.getByRole('textbox', { name }).fill('Delivery times in Dhaka')
  }

  let original = []
  let body = null
  await step('the-page-as-it-was-built', async () => {
    await page.goto('/admin/content/pages/new?original=1')
    await expect(page.getByRole('button', { name: 'Create page' })).toBeVisible({ timeout: 40_000 })
    original = await places(page)
    await shot('01-original')
    await type(page, 'SEO title')
    await page.getByRole('button', { name: 'Create page' }).click()
    await expect.poll(() => sent.length).toBe(1)
    body = sent.pop()
  })

  await step('a-design-starts-with-its-columns', async () => {
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(canvas.getByText('Create page', { exact: true })).toBeVisible({ timeout: 40_000 })
    const now = await places(canvas)
    expect(now.map(([words]) => words)).toEqual(original.map(([words]) => words))
    // The cards of the side column stand beside the text, as on the page.
    const at = (list, words) => list.find(([one]) => one.startsWith(words))
    expect(at(now, 'SEO title')[1]).toBeGreaterThan(at(now, 'Title')[1] + 300)
    await shot('02-canvas')
  })

  await step('an-input-gets-words-a-help-text-and-a-width', async () => {
    await pick(label(canvas, 'SEO title'), 'SEO title')
    await page.getByRole('textbox', { name: 'Words', exact: true }).last().fill('Title in Google')
    await page.getByRole('textbox', { name: 'Help text', exact: true }).last().fill('At most 60 letters')
    await expect(label(canvas, 'Title in Google')).toBeVisible()
    await expect(canvas.getByText('At most 60 letters')).toBeVisible()
    await pick(label(canvas, 'Address'), /Address/)
    await page.getByRole('combobox', { name: 'Width' }).last().click()
    await page.getByRole('option', { name: /half/i }).click()
    await expect.poll(() => field('text', 'slug')?.span).toBe('half')
    const wide = await places(canvas)
    const [title, slug] = ['Title', 'Address'].map((words) => wide.find(([one]) => one.startsWith(words)))
    expect(slug[3]).toBeLessThan(title[3] * 0.6)
    await shot('03-designed-input')
  })

  await step('one-the-form-needs-stays', async () => {
    await pick(label(canvas, 'Address'), /Address/)
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText(/^The page needs .*Address.*, so it stays\.$/).first()).toBeVisible()
    expect(field('text', 'slug').hidden).toBe(false)
  })

  await step('one-it-can-do-without-goes', async () => {
    await pick(label(canvas, 'Meta description'), /Meta description/)
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(canvas.getByText('Meta description')).toHaveCount(0)
    await expect.poll(() => field('seo', 'seo_description')?.hidden).toBe(true)
  })

  await step('a-card-moves-and-one-goes', async () => {
    await order('header,starters,text,publishing,seo,css,design')
    await panel('Layers')
    await layer('seo').click()
    await layer('seo').press('Alt+ArrowUp')
    await order('header,starters,text,seo,publishing,css,design')
    await layer('css').click()
    await layer('css').press('Delete')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
    await order('header,starters,text,seo,publishing,design')
    // The one with the text cannot go.
    await layer('text').click()
    await layer('text').press('Delete')
    await expect(page.getByText(/^The page needs Text, so it cannot be deleted/).first()).toBeVisible()
    await shot('04-designed')
  })

  await step('publish', async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
    await expect.poll(() => backend.liveVersion).toBe(1)
  })

  await step('the-form-sends-the-same', async () => {
    await page.goto('/admin/content/pages/new')
    await expect(page.getByText('At most 60 letters')).toBeVisible()
    await expect(page.getByText('Meta description')).toHaveCount(0)
    await shot('05-live')
    await type(page, 'Title in Google')
    await page.getByRole('button', { name: 'Create page' }).click()
    await expect.poll(() => sent.length).toBe(1)
    expect(sent.pop()).toEqual(body)
    // Enter in an input of the side column sends it too.
    await page.getByRole('textbox', { name: 'Title in Google' }).press('Enter')
    await expect.poll(() => sent.length).toBe(1)
    expect(sent.pop()).toEqual(body)
  })

  await step('errors-show-at-their-input', async () => {
    // Also at one the design leaves out, and at one whose whole card it leaves out.
    wrong = { slug: ['This address is taken.'], seo_title: ['Too long for Google.'], seo_description: ['Write less.'], custom_css: ['This is no CSS.'] }
    await page.getByRole('button', { name: 'Create page' }).click()
    for (const [name, text] of [[/^Address/, 'This address is taken.'], ['Title in Google', 'Too long for Google.'], [/^Meta description/, 'Write less.'], ['CSS for this page', 'This is no CSS.']]) {
      await expect(page.getByRole('textbox', { name })).toHaveAccessibleDescription(new RegExp(text.replaceAll('.', '\\.')))
    }
    await shot('06-errors')
    wrong = null
    sent.length = 0
  })

  await step('tablet-and-phone', async () => {
    try {
      for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
        await page.setViewportSize({ width, height })
        await page.goto('/admin/content/pages/new')
        await expect(page.getByText('At most 60 letters')).toBeVisible()
        await shot(`07-live-${name}`)
        const now = await places(page)
        // One column: every card starts at the same edge.
        const [title, seo] = ['Title', 'Title in Google'].map((words) => now.find(([one]) => one.startsWith(words)))
        expect(Math.abs(title[1] - seo[1])).toBeLessThanOrEqual(2)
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
      await expect(page.getByRole('textbox', { name: 'Title in Google' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'পেজ তৈরি করুন' })).toBeVisible()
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
      await expect(page.getByRole('textbox', { name: 'SEO title' })).toBeVisible()
      expect((await places(page)).map(([words]) => words)).toEqual(original.map(([words]) => words))
    } finally {
      backend.broken = false
    }
  })

  void mod
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
