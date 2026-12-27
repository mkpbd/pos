// Page builder on settings pages of the online store (U6, sixth group): shipping zones, menus, homepage
// and assistant. For each: its look and what it sends as it was built, the same on the canvas and with the
// starting design live. Then designs that name, move and leave out inputs, columns, buttons and cards,
// and what these pages must keep doing.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-settings-3.mjs
// ONLY=shipping (or menus, homepage, assistant) runs the steps of one page: several at a time are done sooner.
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { mockAppDesigns, partsOf } from '../app-design-mock.mjs'
import { SETTINGS_PERMISSIONS, settingsAnswers } from '../settings-3-mock.mjs'
import { settingsWalk } from '../settings-walk.mjs'

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const { state, sent, saved, answers } = settingsAnswers()
  const backend = await mockAppDesigns(page, { target: 'storefront.shipping', also: ['storefront.menus', 'storefront.homepage', 'storefront.assistant'], permissions: SETTINGS_PERMISSIONS, answers })
  backend.ai = true
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const toast = (text) => expect(page.getByText(text, { exact: true }).first()).toBeVisible()
  const main = page.locator('main')
  const { assistant } = structuredClone(saved.store)
  const item = (label, url, children = []) => expect.objectContaining({ label, url, children })

  const PAGES = [
    {
      id: 'storefront.shipping', short: 'shipping', at: '/admin/storefront/shipping', parts: 4, there: (where) => where.getByRole('button', { name: 'Add method' }).or(where.getByRole('button', { name: 'Edit Courier' })),
      work: async () => {
        await button('Edit Courier').click()
        await page.getByRole('dialog').getByLabel('Delivery fee (BDT)', { exact: true }).fill('140')
        await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click()
        await expect(main.getByText(/140\.00/).first()).toBeVisible()
      },
      sends: [{ to: 'PATCH /shipping/methods/sm-3', body: expect.objectContaining({ name: 'Courier', fee: '140', cod_fee: '20.00' }) }],
    },
    {
      id: 'storefront.menus', short: 'menus', at: '/admin/storefront/menus', parts: 4, slack: 48, there: (where) => where.getByLabel('Item 1 label'),
      work: async () => {
        await main.getByLabel('Item 2 label').fill('Deals')
        await main.getByRole('button', { name: /^(Save items|Keep the menu)$/ }).click()
        await toast('Menu items saved.')
        await page.locator('#menu-active').click()
        await expect(main.getByText('Hidden', { exact: true })).toBeVisible()
      },
      sends: [
        { to: 'PUT /storefront/menus/m-1/items', body: { items: [item('Fruit', '/fruit', [item('Mango', '/fruit/mango')]), item('Deals', '/offers')] } },
        { to: 'PATCH /storefront/menus/m-1', body: { is_active: false } },
      ],
    },
    {
      id: 'storefront.homepage', short: 'homepage', at: '/admin/storefront/homepage', parts: 3, there: (where) => where.getByRole('switch', { name: 'Show Join us' }),
      work: async () => {
        await button('Move Join us up').click()
        await expect(main.getByRole('listitem').nth(1)).toContainText('Join us')
        await page.getByRole('switch', { name: 'Show Join us' }).click()
        await expect(page.getByRole('switch', { name: 'Show Join us' })).toBeChecked()
        await button('Edit Join us').click()
        await expect(page.getByRole('dialog')).toBeVisible()
        await page.keyboard.press('Escape')
      },
      sends: [
        { to: 'PUT /storefront/homepage-sections/order', body: { ids: ['s-1', 's-3', 's-2'] } },
        { to: 'PATCH /storefront/homepage-sections/s-3', body: { is_enabled: true } },
      ],
    },
    {
      id: 'storefront.assistant', short: 'assistant', at: '/admin/storefront/assistant', parts: 7, there: (where) => where.getByLabel(/^(New chats per day|Chats a day)$/),
      work: async () => {
        await main.getByLabel(/^(New chats per day|Chats a day)$/).fill('150')
        await button('Save assistant settings').click()
        await expect.poll(() => sent.length).toBe(1)
        await expect(button('Save assistant settings')).toBeDisabled()
      },
      sends: [{ to: 'PATCH /storefront/settings', body: { assistant: { ...assistant, daily_conversation_limit: 150 } } }],
    },
  ]
  const [SHIPPING, MENUS, HOMEPAGE, ASSISTANT] = PAGES
  const { step, bar, words, panel, layer, pick, remove, takeOff, cannotGo, designOf, field, reset, arrive, edit, works, goLive, refused, asBuilt, onScreens, finish } = settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages: PAGES })
  const needs = async (target, name) => {
    await pick(target, name)
    await remove()
    await expect(page.getByText(`The page needs ${name}, so it stays.`).first()).toBeVisible()
  }
  const earlier = () => bar.getByRole('button', { name: /up|left|before/i }).first().click()
  const order = (p) => partsOf(designOf(p).content).map((e) => e.props.part.split(':')[1]).join()

  await asBuilt()

  await step('shipping: a column and the buttons of a zone named, moved and left out; the note on districts without delivery stays', async () => {
    const p = SHIPPING
    await edit(p)
    await needs(canvas.getByRole('note'), 'Note about districts without delivery')
    await pick(canvas.getByRole('columnheader', { name: 'Cash on delivery' }).first(), 'Cash on delivery')
    await remove()
    await pick(canvas.getByRole('columnheader', { name: 'Delivery time' }).first(), 'Delivery time')
    await words.fill('Arrives in')
    await earlier()
    await pick(canvas.getByRole('button', { name: 'Edit zone' }).first(), 'Edit zone')
    await words.fill('Change')
    await pick(canvas.getByRole('button', { name: 'Areas of Islands' }), 'Areas')
    await earlier()
    await pick(canvas.getByRole('button', { name: 'Delete Islands' }), 'Delete button of a zone')
    await remove()
    await needs(canvas.getByRole('columnheader', { name: 'Fee' }).first(), 'Fee')
    await panel('Layers')
    await cannotGo('zones', 'Delivery zones')
    await shot('shipping-3-designed')
    await goLive(p)
    await arrive(p)
    await expect(main.getByRole('table').first().getByRole('columnheader')).toHaveText(['Method', 'Arrives in', 'Fee', 'Status', 'Actions'])
    await expect(main.getByRole('button', { name: /^(Areas of|Change)/ }).first()).toHaveAccessibleName('Areas of Inside Dhaka')
    await expect(button('Delete Islands')).toHaveCount(0)
    await expect(main.getByRole('note')).toContainText('2 districts cannot order')
    await shot('shipping-4-live')
    await works(p)
  })

  await step('menus: the buttons of a menu named and left out, the places on the right; the bar with Save stays in view', async () => {
    const p = MENUS
    await edit(p)
    await pick(canvas.getByRole('button', { name: 'Delete menu' }), 'Delete menu')
    await remove()
    // Nothing is changed on the canvas, so these are switched off and take no click: they are picked in the list of the part.
    await panel('Layers')
    await layer('menu').click()
    await page.getByRole('button', { name: 'Remove Undo' }).click()
    await expect(canvas.getByRole('button', { name: 'Undo' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Remove Save items' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Save items', exact: true }).click()
    await words.fill('Keep the menu')
    await expect(canvas.getByRole('button', { name: 'Keep the menu' })).toBeVisible()
    await needs(canvas.getByText('Menu name', { exact: true }), 'Menu name')
    await cannotGo('locations', 'Menu locations')
    await shot('menus-3-designed')
    await goLive(p)
    await arrive(p)
    await expect(button('Delete menu')).toHaveCount(0)
    await expect(button('Undo')).toHaveCount(0)
    await page.setViewportSize({ width: 1280, height: 620 })
    await expect(button('Keep the menu')).toBeInViewport({ ratio: 1 })
    await shot('menus-4-live')
    await page.setViewportSize({ width: 1600, height: 1000 })
    // Unsaved items are asked about, also from the places in their own part.
    await main.getByLabel('Item 1 label').fill('Fruits')
    await main.getByRole('button', { name: /^Help/ }).click()
    await page.getByRole('alertdialog').getByRole('button').last().click()
    await expect(main.getByLabel('Item 1 label')).toHaveValue('Contact')
    await works(p)
  })

  await step('menus: with the design live, a page is dragged into the menu from the list beside it, and sent', async () => {
    const p = MENUS
    reset()
    await arrive(p)
    const [from, to] = [await main.getByRole('button', { name: 'Drag About us into the menu' }).boundingBox(), await main.locator('[data-menu-card]').first().boundingBox()]
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + 40, to.y + 4, { steps: 12 })
    await expect(page.getByTestId('menu-drag-preview')).toBeVisible()
    await shot('menus-5-dragged')
    await page.mouse.move(to.x + 40, to.y + 6, { steps: 3 })
    await page.mouse.up()
    await expect(main.getByLabel('Item 1 label')).toHaveValue('About us')
    await main.getByRole('button', { name: /^(Save items|Keep the menu)$/ }).click()
    await expect.poll(() => sent.map((one) => one.body.items.map((entry) => entry.label))).toEqual([['About us', 'Fruit', 'Offers']])
    reset()
  })

  await step('menus: on a small desktop and a laptop the names of the places stay on one line', async () => {
    try {
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 800 })
        await arrive(MENUS)
        await page.waitForTimeout(200)
        const { height } = await main.getByText('Footer column 2', { exact: true }).boundingBox()
        await shot(`menus-6-${width}`)
        if (height > 24) throw new Error(`${width}: the name is ${height}px high`)
      }
    } finally {
      await page.setViewportSize({ width: 1600, height: 1000 })
    }
  })

  await step('homepage: the buttons of a section moved and left out, the heading named; the state and Edit stay', async () => {
    const p = HOMEPAGE
    await edit(p)
    await pick(canvas.getByText('Homepage sections', { exact: true }), 'Heading of the card')
    await words.fill('What shoppers see first')
    await pick(canvas.getByRole('button', { name: 'Duplicate Join us' }), 'Copy button of a section')
    await remove()
    await pick(canvas.getByRole('button', { name: 'Edit Join us' }), 'Edit button of a section')
    await earlier()
    await needs(canvas.getByRole('button', { name: 'Edit Join us' }), 'Edit button of a section')
    await needs(canvas.getByText('Hidden', { exact: true }), 'What the store shows now')
    await pick(canvas.getByRole('button', { name: 'Add section' }), 'Add section')
    await words.fill('Add a block')
    await panel('Layers')
    await cannotGo('sections', 'Homepage sections')
    await shot('homepage-3-designed')
    await goLive(p)
    await arrive(p)
    await expect(main.getByText('What shoppers see first')).toBeVisible()
    await expect(button('Duplicate Join us')).toHaveCount(0)
    await expect(main.getByRole('listitem').first().getByRole('button')).toHaveCount(4)
    await expect(main.getByRole('listitem').first().getByRole('button').first()).toHaveAccessibleName('Edit Fresh this week')
    await button('Add a block').click()
    await expect(page.getByRole('dialog').getByRole('button', { name: /Text block/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await shot('homepage-4-live')
    await works(p)
  })

  await step('assistant: inputs named, moved and left out, a figure and a column left out, the chats first', async () => {
    const p = ASSISTANT
    await edit(p)
    await pick(canvas.getByText('New chats per day', { exact: true }), 'New chats per day')
    await words.fill('Chats a day')
    await page.getByRole('textbox', { name: 'Help text', exact: true }).last().fill('Ask the owner first')
    await expect(canvas.getByText('Ask the owner first')).toBeVisible()
    await earlier()
    await pick(canvas.getByText('Greeting in Bangla', { exact: true }), 'Greeting in Bangla')
    await remove()
    await pick(canvas.getByText('When the assistant cannot help', { exact: true }), 'When the assistant cannot help')
    await remove()
    await needs(canvas.getByText('Assistant name', { exact: true }), 'Assistant name')
    await pick(canvas.getByText('Standard replies', { exact: true }), 'Standard replies')
    await remove()
    await pick(canvas.getByRole('columnheader', { name: 'Language' }), 'Language')
    await remove()
    await panel('Layers')
    await takeOff('intro', 'About the assistant')
    await cannotGo('settings', 'Settings')
    await shot('assistant-3-designed')
    await goLive(p)
    p.parts = 6
    await arrive(p)
    await expect(main.locator('form label')).toHaveText(['Show the assistant on my store', 'Chats a day', 'Assistant name', 'Greeting'])
    await expect(main.getByText('Standard replies')).toHaveCount(0)
    await expect(main.getByRole('columnheader', { name: 'Language' })).toHaveCount(0)
    await shot('assistant-4-live')
    await works(p)
  })

  await step('assistant: what is left out shows when the server refuses it; the days and the filter still reach the chats', async () => {
    const p = ASSISTANT
    reset()
    await arrive(p)
    await main.getByLabel('Chats a day').fill('10')
    await refused({ 'assistant.translations.bn.greeting': 'Too long in Bangla.', 'assistant.handoff': 'Not without a number.' }, () => button('Save assistant settings').click())
    await main.getByLabel('Greeting in Bangla').fill('হ্যালো')
    await expect(main.getByText('Too long in Bangla.')).toHaveCount(0)
    await expect(main.getByLabel('Greeting in Bangla')).toHaveValue('হ্যালো')
    await shot('assistant-5-refused')
    reset()
    await arrive(p)
    const asked = page.waitForRequest((r) => r.url().includes('/assistant/conversations') && r.url().includes('2026-12-01'))
    await main.getByLabel('From', { exact: true }).fill('2026-12-01')
    await asked
    await main.getByRole('combobox', { name: 'Filter by hand-off' }).click()
    await page.getByRole('option', { name: 'Handed off', exact: true }).click()
    await expect(main.getByTestId(/^chat-/)).toHaveCount(1)
    await main.getByRole('button', { name: 'Last 30 days' }).click()
    await expect(main.getByRole('button', { name: 'Last 30 days' })).toHaveCount(0)
  })

  await step('assistant: with AI off the page says so in its design', async () => {
    backend.ai = false
    try {
      await page.goto(ASSISTANT.at)
      await expect(main.getByRole('note')).toBeVisible()
      await expect(main.locator('form')).toHaveCount(0)
      await shot('assistant-6-ai-off')
    } finally {
      backend.ai = true
    }
  })

  await onScreens()
  void [layer, panel, field, order]
  finish()
}
