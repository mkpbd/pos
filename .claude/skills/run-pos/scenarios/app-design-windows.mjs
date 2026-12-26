// Page builder on the windows opened from an admin page (U5b), pilot: the two windows of Customers.
// Run before each change of the builder, of the shared dialog, or of a window that can be designed:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-windows.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { APP_DOC_ID, draftOrder, mockAppDesigns, partsOf } from '../app-design-mock.mjs'

const WINDOW = 'window.customers.customer'
const GROUP = 'window.customers.group'
const envelope = (data) => ({ success: true, data, meta: { request_id: 'run' } })

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const sent = []
  let refuse = null
  const backend = await mockAppDesigns(page, {
    target: WINDOW,
    also: ['customers.list', GROUP],
    answers: {
      'POST /customers': (_q, body) => {
        sent.push(body)
        if (refuse) return { status: 422, json: { success: false, error: { code: 'VALIDATION_FAILED', message: 'The given data was invalid.', details: refuse }, meta: { request_id: 'run' } } }
        return envelope({ id: 'c-99', code: 'CUS-00099', group: null, archived_at: null, ...body })
      },
      'POST /customer-groups': (_q, body) => {
        sent.push(body)
        return envelope({ id: 'g-9', customers_count: 0, ...body })
      },
    },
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
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const panel = async (name) => {
    const button = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  }
  const layer = (id) => page.locator(`[data-layer-id="${id}"]`)
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const order = (expected) => expect.poll(() => draftOrder(backend).join(), { timeout: 8_000 }).toBe(expected)
  const list = page.getByText('Rina Akter')
  const dialog = (where = page) => where.getByRole('dialog')
  const item = (id) => canvas.locator(`[data-builder-item="${id}"]`).first()
  /** Where everything in the open window is, from the window's own corner, and how big the window is. */
  const lookOf = (where = page) =>
    dialog(where).evaluate(async (box) => {
      // Opened with a short zoom: measured when it stands.
      await Promise.all(box.getAnimations().map((animation) => animation.finished.catch(() => null)))
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      // Without the unseen input under a switch: it gets its exact size a frame after the switch itself.
      const all = [...box.querySelectorAll('h2, p, label, input:not([aria-hidden="true"]), textarea, button, [role="combobox"], [role="switch"]')].filter((el) => el.getClientRects().length > 0)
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
  const openCustomer = async () => {
    await page.getByRole('button', { name: /New customer/ }).click()
    await expect(dialog().getByRole('textbox', { name: /^(Name|Full name)/ })).toBeVisible()
  }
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

  await page.goto('/admin/customers')
  await expect(list).toBeVisible({ timeout: 40_000 })
  await openCustomer()
  await page.waitForTimeout(300)
  await shot('01-original')
  const original = await lookOf()
  const originalLabels = await labels()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Groups' }).click()
  await page.getByRole('button', { name: /New group/ }).click()
  await expect(dialog()).toBeVisible()
  await page.waitForTimeout(300)
  const originalGroup = await lookOf()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Customers' }).click()

  await step('design-a-window-of-this-page', async () => {
    await designWindow('Customer: new and edit')
    await expect(dialog(canvas).getByRole('textbox', { name: 'Name' })).toBeVisible({ timeout: 40_000 })
    if (backend.created[0]?.key !== `app:${WINDOW}` || backend.created[0]?.from !== 'starter') throw new Error(JSON.stringify(backend.created))
    await order('header,form,footer')
    await page.waitForTimeout(400)
    await shot('02-canvas')
  })

  await step('the-canvas-shows-the-window-as-it-is', async () => {
    same(original, await lookOf(canvas), 'canvas')
  })

  await step('clicks-select-and-do-nothing-else', async () => {
    const before = backend.writes.length
    await dialog(canvas).getByRole('button', { name: 'Create customer' }).click()
    await dialog(canvas).getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog(canvas)).toBeVisible()
    if (backend.writes.length !== before || sent.length) throw new Error(backend.writes.slice(before).join())
  })

  await step('starting-design-looks-the-same-live', async () => {
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(1)
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await openCustomer()
    await expect(dialog().locator('.b-app-part')).toHaveCount(3)
    await page.waitForTimeout(300)
    await shot('03-live-starting')
    same(original, await lookOf(), 'live')
    // The first input has the focus, as without a design.
    await expect(dialog().getByRole('textbox', { name: 'Name' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog()).toHaveCount(0)
  })

  await step('rename-help-move-and-leave-out', async () => {
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(dialog(canvas).getByRole('textbox', { name: 'Name' })).toBeVisible({ timeout: 40_000 })
    await pick(item('phone'), 'Phone')
    await page.getByRole('textbox', { name: 'Words' }).fill('Mobile number')
    await page.getByRole('textbox', { name: 'Help text' }).fill('With the country code')
    await expect(dialog(canvas).getByText('With the country code')).toBeVisible()
    // Before the name.
    await bar.getByRole('button', { name: /up/i }).click()
    await pick(item('tax_number'), 'BIN')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(dialog(canvas).getByText('BIN', { exact: true })).toHaveCount(0)
    await expect.poll(() => labels(canvas)).toEqual(['Mobile number', 'Name', 'E-mail', 'Date of birth', 'Address', 'Customer group', 'Credit limit (BDT)', 'Opening balance (owed to you)', 'Active', 'Notes'])
    // One the form needs stays.
    await pick(item('name'), 'Name')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText(/needs Name, so it stays/).first()).toBeVisible()
    await shot('04-fields')
  })

  await step('title-description-and-buttons', async () => {
    await pick(dialog(canvas).getByText('The phone number is used to find the customer at the till.'), 'Description')
    await page.getByRole('textbox', { name: 'Words' }).fill('Ask for the phone number first.')
    await expect(dialog(canvas).getByText('Ask for the phone number first.')).toBeVisible()
    await pick(dialog(canvas).getByRole('button', { name: 'Cancel' }), 'Cancel button')
    await page.getByRole('textbox', { name: 'Words' }).fill('Close')
    await expect(dialog(canvas).getByRole('button', { name: 'Close', exact: true }).first()).toBeVisible()
    // The title says a name when a customer is edited: it has no words of the design.
    await pick(dialog(canvas).getByRole('heading', { name: 'New customer' }), 'Title')
    await expect(page.getByText('It has no words of its own to change.').first()).toBeVisible()
  })

  await step('a-needed-part-stays-and-a-note-goes-between', async () => {
    await panel('Layers')
    await layer('p-form').click()
    await layer('p-form').press('Delete')
    await expect(page.getByText(/needs Form, so it cannot be deleted/).first()).toBeVisible()
    await layer('p-header').click()
    await panel('Add')
    await page.getByRole('button', { name: 'Add Notice', exact: true }).click()
    await order('header,notice,form,footer')
    await page.waitForTimeout(400)
    await shot('05-designed')
  })

  await step('survives-a-reload', async () => {
    await page.reload()
    await expect(dialog(canvas).getByText('Ask for the phone number first.')).toBeVisible({ timeout: 40_000 })
    expect((await labels(canvas)).slice(0, 3)).toEqual(['Mobile number', 'Name', 'E-mail'])
    await order('header,notice,form,footer')
  })

  await step('tablet-and-phone-on-the-canvas', async () => {
    for (const device of ['Tablet', 'Mobile']) {
      await page.getByRole('button', { name: `${device} view` }).click()
      await expect(dialog(canvas).getByText('Ask for the phone number first.')).toBeVisible()
      await page.waitForTimeout(400)
      await shot(`06-canvas-${device.toLowerCase()}`)
    }
    await page.getByRole('button', { name: 'Desktop view' }).click()
  })

  await step('others-see-the-published-one-until-the-next-publish', async () => {
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await openCustomer()
    expect(await labels()).toEqual(originalLabels)
    await page.keyboard.press('Escape')
  })

  await step('publish-and-use-it', async () => {
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await expect(dialog(canvas).getByText('Ask for the phone number first.')).toBeVisible({ timeout: 40_000 })
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(2)
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await openCustomer()
    expect(await labels()).toEqual(['Mobile number', 'Name', 'E-mail', 'Date of birth', 'Address', 'Customer group', 'Credit limit (BDT)', 'Opening balance (owed to you)', 'Active', 'Notes'])
    await expect(dialog().getByText('With the country code')).toBeVisible()
    await expect(dialog().getByText('Ask for the phone number first.')).toBeVisible()
    await shot('07-live')
    await dialog().getByRole('textbox', { name: 'Name' }).fill('Salma Begum')
    await dialog().getByRole('textbox', { name: 'Mobile number' }).fill('01711000000')
    await dialog().getByRole('button', { name: 'Create customer' }).click()
    await expect(dialog()).toHaveCount(0)
    // What is sent is what the window sends without a design: the input that is left out goes as empty.
    const wanted = { name: 'Salma Begum', phone: '01711000000', email: null, address: null, tax_number: null, date_of_birth: null, notes: null, customer_group_id: null, credit_limit: '0', opening_balance: '0', is_active: true }
    if (JSON.stringify(sent.at(-1)) !== JSON.stringify(wanted)) throw new Error(JSON.stringify(sent.at(-1)))
  })

  await step('an-error-shows-at-its-input-also-one-left-out', async () => {
    await openCustomer()
    await dialog().getByRole('textbox', { name: 'Name' }).fill('Salma Begum')
    refuse = { phone: ['This phone number is already in use.'], tax_number: ['The BIN is not valid.'] }
    try {
      await dialog().getByRole('button', { name: 'Create customer' }).click()
      await expect(dialog().getByText('This phone number is already in use.')).toBeVisible()
      await expect(dialog().getByText('The BIN is not valid.')).toBeVisible()
      await expect(dialog().getByRole('textbox', { name: 'BIN' })).toHaveAttribute('aria-invalid', 'true')
      await shot('08-live-error')
      // Its own check, too: at the input.
      await dialog().getByRole('textbox', { name: 'Name' }).fill('')
      await dialog().getByRole('button', { name: 'Create customer' }).click()
      await expect(dialog().getByRole('textbox', { name: 'Name' })).toHaveAttribute('aria-invalid', 'true')
    } finally {
      refuse = null
    }
    await dialog().getByRole('button', { name: 'Close', exact: true }).first().click()
    await expect(dialog()).toHaveCount(0)
  })

  await step('live-widths', async () => {
    try {
      for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
        await page.setViewportSize({ width, height })
        await openCustomer()
        await page.waitForTimeout(400)
        const box = await dialog().boundingBox()
        const inside = await dialog().evaluate((el) => el.scrollWidth - el.clientWidth)
        await shot(`09-live-${name}`)
        if (box.x < 0 || box.x + box.width > width || inside > 0) throw new Error(`${name}: the window is wider than the screen (${box.x}, ${box.width}, ${inside})`)
        await page.keyboard.press('Escape')
        await expect(dialog()).toHaveCount(0)
      }
    } finally {
      await page.setViewportSize({ width: 1600, height: 1000 })
    }
  })

  await step('live-dark-and-bangla', async () => {
    await openCustomer()
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('10-live-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    backend.locale = 'bn'
    try {
      await page.reload()
      await expect(list).toBeVisible()
      await page.getByRole('button', { name: /নতুন কাস্টমার/ }).click()
      // Words without Bangla stay as written; the window's own follow the language.
      await expect(dialog().locator('label').first()).toHaveText('Mobile number')
      await expect(dialog().getByText('ই-মেইল', { exact: true })).toBeVisible()
      await shot('11-live-bangla')
    } finally {
      backend.locale = 'en'
    }
  })

  await step('a-broken-design-shows-the-original', async () => {
    backend.broken = true
    try {
      await page.reload()
      await expect(list).toBeVisible()
      await openCustomer()
      same(original, await lookOf(), 'broken')
    } finally {
      backend.broken = false
    }
  })

  await step('original-on-request', async () => {
    await page.goto('/admin/customers?original=1')
    await expect(list).toBeVisible()
    await openCustomer()
    same(original, await lookOf(), 'original=1')
    await page.keyboard.press('Escape')
  })

  await step('the-window-of-a-tab', async () => {
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await designWindow('Customer group: new and edit')
    // The canvas opens the tab the window belongs to, and the window on it.
    await expect(dialog(canvas).getByRole('textbox', { name: 'Name' })).toBeVisible({ timeout: 40_000 })
    await expect(canvas.getByRole('tab', { name: 'Groups' })).toHaveAttribute('data-state', 'active')
    same(originalGroup, await lookOf(canvas), 'group on the canvas')
    await shot('12-group-canvas')
    await publish()
    await expect.poll(() => backend.others[GROUP]?.liveVersion).toBe(1)
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await page.getByRole('tab', { name: 'Groups' }).click()
    await page.getByRole('button', { name: /New group/ }).click()
    await expect(dialog().locator('.b-app-part')).toHaveCount(3)
    await page.waitForTimeout(300)
    same(originalGroup, await lookOf(), 'group live')
    await dialog().getByRole('textbox', { name: 'Name' }).fill('Regulars')
    await dialog().getByRole('button', { name: 'Create group' }).click()
    await expect(dialog()).toHaveCount(0)
    if (JSON.stringify(sent.at(-1)) !== JSON.stringify({ name: 'Regulars', description: null, discount_percent: '0', price_level: 'retail' })) throw new Error(JSON.stringify(sent.at(-1)))
  })

  await step('the-list-of-page-designs', async () => {
    await page.goto('/admin/page-designs')
    await expect(page.getByTestId(`page-design-${WINDOW}`)).toContainText('Window of the page “Customers”')
    await shot('13-page-designs')
    await page.getByRole('button', { name: 'Reset Customer: new and edit to the original design' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset to original' }).click()
    await expect(page.getByText('“Customer: new and edit” shows the original page again.')).toBeVisible()
    await page.goto('/admin/customers')
    await expect(list).toBeVisible()
    await openCustomer()
    same(original, await lookOf(), 'after the reset')
    // The draft is still there.
    await order('header,notice,form,footer')
  })

  // Nothing was asked for that needs a right to the online store.
  const store = backend.refused.filter((call) => /storefront|cms|media/.test(call))
  await step('no-store-requests', async () => { if (store.length) throw new Error([...new Set(store)].join(' | ')) })
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
  void partsOf
}
