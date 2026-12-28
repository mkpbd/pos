// The styles of the whole admin (U7): chosen and tried on, saved, published, worn on every page in light
// and dark and on the builder's canvas, left out of ?original=1 and of paper, colours nobody can read,
// and back to the look as built.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-styles.mjs
// ONLY=choose (or worn, looks) runs one part: all three at a time are done sooner.
import { mockAppDesigns } from '../app-design-mock.mjs'
import { SETTINGS_PERMISSIONS, settingsAnswers } from '../settings-5-mock.mjs'

const none = { primary: null, topbar: null, menu: null, canvas: null, surface: null, heading: null, text: null, border: null }
const BUILT = { light: none, dark: none, radius: null, font: null, button: { look: 'solid', shape: 'corners' }, field: { look: 'outline' }, card: { look: 'shadow', title: 'caps' }, table: { rows: 'lines', density: 'standard', head: 'tinted' } }
const GREEN = { ...BUILT, light: { ...none, primary: '#0f766e', menu: '#0f2e2b', canvas: '#eef7f5' }, dark: { ...none, canvas: '#0b1220', surface: '#111a2e' }, radius: 12, font: 'poppins', button: { look: 'solid', shape: 'pill' }, field: { look: 'filled' }, card: { look: 'border', title: 'plain' }, table: { rows: 'striped', density: 'roomy', head: 'plain' } }
const LINES = { ...BUILT, light: { ...none, primary: '#ffd400', topbar: '#ffffff' }, radius: 0, button: { look: 'outline', shape: 'square' }, field: { look: 'line' }, card: { look: 'flat', title: 'caps' }, table: { rows: 'grid', density: 'compact', head: 'tinted' } }

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(10_000)
  const only = process.env.ONLY
  const state = { settings: BUILT, draft_revision: 0, has_unpublished_changes: false, draft_updated_at: null, published: null }
  const sent = []
  const envelope = (data) => ({ success: true, data, meta: { request_id: 'run' } })
  const did = (name, change) => (_q, body) => {
    sent.push([name, body?.revision])
    change(body)
    return envelope(state)
  }
  const { answers } = settingsAnswers()
  const backend = await mockAppDesigns(page, {
    target: 'customers.list', permissions: [...SETTINGS_PERMISSIONS, 'pos.sell'],
    answers: {
      ...answers,
      'GET /app-styles': () => envelope(state),
      'GET /app-styles/versions': () => envelope([{ id: 'v-1', number: 1, published_at: '2026-12-28T08:00:00Z', created_by: { id: 'u-1', name: 'Nadia Karim' } }]),
      'PUT /app-styles/draft': did('save', ({ settings }) => Object.assign(state, { settings, draft_revision: state.draft_revision + 1, has_unpublished_changes: true })),
      'POST /app-styles/publish': did('publish', () => { backend.styles = state.settings; Object.assign(state, { has_unpublished_changes: false, published: { number: 1, published_at: '2026-12-28T08:00:00Z' } }) }),
    },
  })
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const css = (locator, name) => locator.first().evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), name)
  const theme = (value) => page.evaluate((value) => localStorage.setItem('pos-theme', JSON.stringify({ state: { theme: value }, version: 0 })), value)
  const still = () => page.addStyleTag({ content: '*{transition:none!important}' })

  let steps = 0
  const failed = []
  const step = async (name, run) => {
    steps++
    try { await run(); console.log(`ok   ${name}`) } catch (error) {
      failed.push(name); console.log(`FAIL ${name}: ${String(error.message).split('\n').slice(0, 6).join(' | ')}`); await shot(`fail-${steps}`)
    }
  }

  if (!only || only === 'choose') {
    await step('the styles screen is reached from the page designs', async () => {
      await page.goto('/admin/page-designs')
      await page.getByRole('link', { name: 'Admin styles' }).click()
      await expect(button('Save draft')).toBeDisabled()
      await still()
      await shot('styles-as-built')
    })
    await step('a choice shows at once: colour, corners, font, looks', async () => {
      const publish = button('Drop changes')
      await expect(publish).toHaveCount(0)
      await page.getByRole('button', { name: /^Main colour: / }).click()
      await page.getByLabel('Main colour hex value').fill('#0f766e')
      await page.keyboard.press('Escape')
      await expect.poll(() => css(page.locator('header.sticky'), 'background-color')).toBe('rgb(15, 118, 110)')
      await page.getByLabel('Corners', { exact: true }).selectOption({ label: '12 px' })
      await page.getByLabel('Font', { exact: true }).selectOption({ label: 'Poppins' })
      await page.getByRole('radio', { name: 'Round', exact: true }).click()
      await page.getByRole('radio', { name: 'Striped' }).click()
      await expect.poll(() => css(page.locator('body'), 'font-family')).toContain('Poppins')
      expect(await css(button('Save draft'), 'border-radius')).toBe('9999px')
      const stripes = page.locator('[inert] tbody tr')
      expect(await css(stripes.nth(0), 'background-color')).toBe('rgba(0, 0, 0, 0)')
      expect(await css(stripes.nth(1), 'background-color')).not.toBe('rgba(0, 0, 0, 0)')
      await shot('styles-chosen')
    })
    await step('the dark look in this window; the person’s own theme stays', async () => {
      await page.getByRole('radio', { name: 'Dark look' }).click()
      await expect(page.locator('html')).toHaveClass(/dark/)
      await shot('styles-chosen-dark')
      await page.getByRole('radio', { name: 'Light look' }).click()
      await expect(page.locator('html')).not.toHaveClass(/dark/)
      expect(await page.evaluate(() => localStorage.getItem('pos-theme') ?? '')).not.toContain('dark"')
    })
    await step('a colour nobody can read is named, not shown, not published', async () => {
      await page.getByRole('button', { name: /^Text: / }).click()
      await page.getByLabel('Text hex value').fill('#f0f0f0')
      await page.keyboard.press('Escape')
      await expect(page.getByText(/Too weak to read/)).toBeVisible()
      await expect(button('Publish')).toBeDisabled()
      expect(await css(page.locator('main'), 'color')).toBe('rgb(66, 78, 90)')
      await shot('styles-unreadable')
      await button('Clear Text').click()
      await expect(button('Publish')).toBeEnabled()
    })
    await step('saved, then published to everyone', async () => {
      await button('Save draft').click()
      await expect(page.getByText('Draft not published')).toBeVisible()
      await button('Publish').click()
      await button('Publish', page.getByRole('alertdialog')).click()
      await expect(page.getByText('Published · version 1')).toBeVisible()
      expect(sent).toEqual([['save', 0], ['publish', 1]])
      await page.goto('/admin/customers')
      await expect(page.getByText('Rina Akter')).toBeVisible()
      expect(await css(page.locator('header.sticky'), 'background-color')).toBe('rgb(15, 118, 110)')
    })
    await step('on a phone nothing is wider than the window', async () => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/admin/page-designs/styles')
      await expect(button('Save draft')).toBeVisible()
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      await page.evaluate(() => document.fonts.ready)
      await shot('styles-phone')
      await page.setViewportSize({ width: 1600, height: 1000 })
    })
  }

  if (!only || only === 'worn') {
    backend.styles = state.settings = GREEN
    await step('worn on a list, a form and settings, in light and dark', async () => {
      for (const look of ['light', 'dark']) {
        await page.goto('/admin/customers'); await theme(look)
        for (const [name, at] of [['customers', '/admin/customers'], ['organization', '/admin/organization'], ['tills', '/admin/settings/tills']]) {
          await page.goto(at)
          await page.locator('main h1').waitFor()
          await page.waitForLoadState('networkidle').catch(() => {})
          if (name !== 'customers') expect(await css(page.locator('main [data-slot=card]'), 'background-color')).toBe(look === 'light' ? 'rgb(255, 255, 255)' : 'rgb(17, 26, 46)')
          await shot(`worn-${name}-${look}`)
        }
      }
      await theme('light')
    })
    await step('?original=1 shows the admin as it was built', async () => {
      await page.goto('/admin/customers?original=1')
      await expect(page.getByText('Rina Akter')).toBeVisible()
      expect(await css(page.locator('header.sticky'), 'background-color')).toBe('rgb(102, 63, 250)')
      expect(await css(page.locator('body'), 'font-family')).not.toContain('Poppins')
    })
    await step('paper is as it was built', async () => {
      await page.goto('/admin/customers')
      await expect(page.getByText('Rina Akter')).toBeVisible()
      await page.emulateMedia({ media: 'print' })
      expect(await css(page.locator('header.sticky'), 'background-color')).toBe('rgb(102, 63, 250)')
      expect(await css(page.locator('main'), 'font-family')).not.toContain('Poppins')
      await page.emulateMedia({ media: null })
    })
    await step('in Bangla, with Bengali letters in a font that has them', async () => {
      backend.locale = 'bn'
      await page.goto('/admin/page-designs/styles')
      await expect(page.getByRole('heading', { name: 'অ্যাডমিনের স্টাইল' })).toBeVisible()
      expect(await css(page.locator('main'), 'font-family')).toMatch(/Poppins.*Hind Siliguri/)
      await shot('worn-bangla')
      backend.locale = 'en'
    })
    await step('the canvas of a page design wears them, the editor around it too', async () => {
      await page.goto('/admin/customers')
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Design this page' }).click()
      await expect(canvas.getByText('Rina Akter')).toBeVisible({ timeout: 30_000 })
      expect(await css(canvas.locator('main [data-slot=button], [data-slot=button]').filter({ hasText: /customer/i }), 'border-radius')).toBe('9999px')
      await shot('worn-canvas')
    })
  }

  if (!only || only === 'looks') {
    await step('the other looks: outlined, line below, flat, grid, a light top bar', async () => {
      backend.styles = LINES
      for (const [name, at] of [['customers', '/admin/customers'], ['organization', '/admin/organization']]) {
        await page.goto(at); await page.locator('main h1').waitFor(); await page.waitForLoadState('networkidle').catch(() => {})
        await shot(`lines-${name}`)
      }
      const field = page.locator('main [data-slot=input]')
      expect([await css(field, 'border-top-color'), await css(field, 'border-top-left-radius')]).toEqual(['rgba(0, 0, 0, 0)', '0px'])
      expect(await css(field, 'border-bottom-color')).toBe('rgb(216, 223, 231)')
      await theme('dark'); await page.goto('/admin/organization'); await page.locator('main h1').waitFor(); await page.waitForLoadState('networkidle').catch(() => {})
      await shot('lines-organization-dark'); await theme('light')
    })
    await step('a window, a menu and the point of sale wear them', async () => {
      await page.goto('/admin/customers')
      await page.getByRole('button', { name: /New customer|Add customer/ }).first().click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await still(); await page.waitForTimeout(300)
      await shot('lines-window')
      await page.goto('/admin/pos'); await page.locator('main').waitFor(); await page.waitForLoadState('networkidle').catch(() => {})
      await shot('lines-pos')
    })
  }

  console.log(`${steps - failed.length} of ${steps} steps passed`)
  if (backend.refused.length) console.log('refused:', backend.refused.slice(0, 5).join(', '))
  if (failed.length) throw new Error(`failed: ${failed.join('; ')}`)
}
