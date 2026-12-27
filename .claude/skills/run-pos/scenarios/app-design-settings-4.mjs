// Page builder on the settings pages of the online store itself (U6, sixth group, second half): store
// settings and theme. For each: its look and what it sends as it was built, the same on the canvas and
// with the starting design live. Then designs that name, move and leave out inputs, buttons and cards,
// and what these pages must keep doing.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-settings-4.mjs
// ONLY=store (or theme) runs the steps of one page: both at a time are done sooner.
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { mockAppDesigns, partsOf } from '../app-design-mock.mjs'
import { SETTINGS_PERMISSIONS, settingsAnswers } from '../settings-4-mock.mjs'
import { settingsWalk } from '../settings-walk.mjs'

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const { state, sent, saved, answers } = settingsAnswers()
  const backend = await mockAppDesigns(page, { target: 'storefront', also: ['storefront.theme'], permissions: SETTINGS_PERMISSIONS, answers })
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const main = page.locator('main')
  const { settings } = structuredClone(saved.theme)
  const ROLE = { primary: 'Primary', canvas: 'Background', sale: 'Sale badge' }

  const PAGES = [
    {
      id: 'storefront', short: 'store', at: '/admin/storefront', parts: 13, there: (where) => where.getByLabel(/^(Return window \(days\)|Days to send it back)$/),
      work: async () => {
        await main.getByLabel('Store name', { exact: true }).fill('Green Shop')
        await button('Save details').click()
        await expect.poll(() => sent.length).toBe(1)
        await main.getByRole('switch', { name: 'Allow search engines to index the store' }).click()
        await expect.poll(() => sent.length).toBe(2)
        await main.getByLabel('Hours to pay').fill('12')
        await button('Save advance settings').click()
      },
      sends: [
        { to: 'PATCH /storefront/settings', body: { site_name: 'Green Shop', meta_description: 'Fresh food in Dhaka' } },
        { to: 'PATCH /storefront/settings', body: { allow_indexing: false } },
        { to: 'PATCH /storefront/settings', body: expect.objectContaining({ cod_advance_hold_hours: 12 }) },
      ],
    },
    {
      id: 'storefront.theme', short: 'theme', at: '/admin/storefront/theme', parts: 22, there: (where) => where.getByRole('button', { name: /^(Save draft|Keep the draft)$/ }),
      work: async () => {
        await main.getByLabel('Copyright line').fill('© Green Shop')
        await main.getByRole('button', { name: /^(Save draft|Keep the draft)$/ }).click()
      },
      sends: [{ to: 'PUT /storefront/theme/draft', body: { revision: 5, settings: { ...settings, footer: { ...settings.footer, copyright: '© Green Shop' } } } }],
    },
  ]
  const [STORE, THEME] = PAGES
  const { step, bar, words, panel, layer, pick, remove, takeOff, cannotGo, designOf, reset, arrive, edit, works, goLive, refused, asBuilt, onScreens, finish } = settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages: PAGES })
  const needs = async (target, name) => {
    await pick(target, name)
    await remove()
    await expect(page.getByText(`The page needs ${name}, so it stays.`).first()).toBeVisible()
  }
  const earlier = () => bar.getByRole('button', { name: /up|left|before/i }).first().click()

  await asBuilt()

  await step('store: settings named, moved and left out; the name of the store stays', async () => {
    const p = STORE
    await edit(p)
    await needs(canvas.getByText('Store name', { exact: true }), 'Store name')
    await pick(canvas.getByText('Return window (days)', { exact: true }), 'Return window (days)')
    await words.fill('Days to send it back')
    await pick(canvas.getByText('Bengali digits in Bangla', { exact: true }), 'Bengali digits in Bangla')
    await earlier()
    await pick(canvas.getByText('Postcode at checkout', { exact: true }), 'Postcode at checkout')
    await remove()
    await pick(canvas.getByText('Your own checkout fields', { exact: true }), 'Your own checkout fields')
    await remove()
    await pick(canvas.getByText('Floating WhatsApp chat button', { exact: true }), 'Floating WhatsApp chat button')
    await remove()
    await needs(canvas.getByText('Open', { exact: true }).first(), 'Open or closed')
    await panel('Layers')
    await cannotGo('domains', 'Domains')
    await shot('store-3-designed')
    await goLive(p)
    await arrive(p)
    await expect(main.getByText('Postcode at checkout')).toHaveCount(0)
    await expect(main.getByTestId('checkout-custom-fields-editor')).toHaveCount(0)
    await expect(main.getByRole('switch', { name: 'Floating WhatsApp chat button' })).toHaveCount(0)
    await shot('store-4-live')
    await works(p)
  })

  await step('store: what is left out shows when the server refuses it; a web address is added and taken off', async () => {
    const p = STORE
    reset()
    await arrive(p)
    await main.getByLabel('Days to send it back').fill('9')
    await refused({ return_window_days: 'Not so many days.' }, () => button('Save return window').click())
    await shot('store-5-refused')
    reset()
    await arrive(p)
    await main.getByPlaceholder('shop.example.com').fill('new.greenbasket.test')
    await button('Add domain').click()
    await expect.poll(() => sent.at(-1)).toEqual({ to: 'POST /storefront/domains', body: { host: 'new.greenbasket.test' } })
    await expect(main.getByText('new.greenbasket.test').first()).toBeVisible()
    reset()
  })

  await step('theme: colours and inputs named, moved and left out; cards left out; the footer first', async () => {
    const p = THEME
    await edit(p)
    await pick(canvas.getByTestId('role-primary').getByText(ROLE.primary, { exact: true }), 'Primary')
    await words.fill('Brand colour')
    await pick(canvas.getByTestId('role-canvas').getByText(ROLE.canvas, { exact: true }), 'Background')
    await earlier()
    await pick(canvas.getByTestId('role-sale').getByText(ROLE.sale, { exact: true }), 'Sale badge')
    await remove()
    await pick(canvas.getByText('About', { exact: true }), 'About')
    await words.fill('A few words about us')
    await panel('Layers')
    await takeOff('palettes', 'Colour palettes')
    await takeOff('store-palette', 'Store palette')
    await cannotGo('footer', 'Footer')
    await cannotGo('actions', 'Buttons of the draft')
    await layer('actions').click()
    await page.getByRole('button', { name: 'Save draft', exact: true }).last().click()
    await words.fill('Keep the draft')
    // The panel of this part has a button “Publish” too.
    await layer('footer').click()
    await shot('theme-3-designed')
    await goLive(p)
    p.parts = 20
    await arrive(p)
    await expect(main.getByTestId('role-primary')).toContainText('Brand colour')
    await expect(main.getByTestId('role-sale')).toHaveCount(0)
    await shot('theme-4-live')
    await works(p)
  })

  await step('theme: the menu of the page and the bar with Save stay in view; the menu names only the cards there are', async () => {
    await arrive(THEME)
    const menu = page.getByRole('navigation', { name: 'Parts of the theme' })
    await expect(menu.getByText('Colour palettes', { exact: true })).toHaveCount(0)
    await page.setViewportSize({ width: 1280, height: 700 })
    await button('Keep the draft').waitFor()
    await expect(button('Keep the draft')).toBeInViewport({ ratio: 1 })
    await main.getByLabel('Copyright line').scrollIntoViewIfNeeded()
    await expect(menu).toBeInViewport({ ratio: 1 })
    await expect(button('Keep the draft')).toBeInViewport({ ratio: 1 })
    await shot('theme-5-in-view')
    await menu.getByText('Footer', { exact: true }).click()
    await expect(main.getByLabel('Copyright line')).toBeInViewport()
    await page.setViewportSize({ width: 1600, height: 1000 })
  })

  await step('theme: a colour that is left out shows when the server refuses it, and stays while it is corrected', async () => {
    reset()
    await arrive(THEME)
    await main.getByLabel('Copyright line').fill('© 2027')
    await refused({ 'settings.colors.sale': 'Not this colour.', 'settings.footer.contact.email': 'Not this address.' }, () => button('Keep the draft').click())
    await expect(main.getByTestId('role-sale')).toBeVisible()
    await expect(button('Keep the draft')).toBeEnabled()
    await shot('theme-6-refused')
    state.wrong = null
    await main.getByTestId('role-sale').getByRole('button', { name: /Change colour/ }).click()
    await page.getByRole('textbox', { name: /hex/i }).first().fill('#aa0000')
    await page.keyboard.press('Escape')
    await expect(main.getByTestId('role-sale')).toBeVisible()
    reset()
  })

  await step('theme: publish, a preset and the CSS with the design live', async () => {
    reset()
    await arrive(THEME)
    await button('Publish').click()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
    await expect.poll(() => sent.at(-1)?.to).toBe('POST /storefront/theme/publish')
    await main.getByTestId('preset-grocery').click()
    await button('Apply preset').click()
    await page.getByRole('alertdialog').getByRole('button').last().click()
    await expect.poll(() => sent.at(-1)?.to).toBe('POST /storefront/theme/presets/grocery/apply')
    await main.getByLabel('CSS', { exact: true }).fill('.price { color: red; }')
    await button('Save CSS').click()
    await expect.poll(() => sent.at(-1)).toEqual({ to: 'PUT /storefront/theme/custom-css', body: { custom_css: '.price { color: red; }' } })
    reset()
  })

  await step('theme: on a phone the cards of the design still open and close', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    try {
      await arrive(THEME)
      const title = main.locator('#theme-footer [data-slot=card-title] [role=button]')
      const about = main.getByLabel('Copyright line')
      await expect(about).toBeHidden()
      await title.click()
      await expect(about).toBeVisible()
      await shot('theme-7-phone-open')
      await title.click()
      await expect(about).toBeHidden()
    } finally {
      await page.setViewportSize({ width: 1600, height: 1000 })
    }
  })

  await onScreens()
  void [partsOf, designOf]
  finish()
}
