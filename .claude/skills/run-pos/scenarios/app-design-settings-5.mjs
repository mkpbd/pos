// Page builder on the settings with protected content (U6, last group): organization, profile, webhooks,
// tills and payment methods. For each: its look and what it sends as it was built, the same on the canvas
// and with the starting design live. Then designs that name and move what is there; nothing can go.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-settings-5.mjs
// ONLY=org (or profile, webhooks, tills, pay) runs the steps of one page: all five at a time are done sooner.
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { mockAppDesigns } from '../app-design-mock.mjs'
import { SETTINGS_PERMISSIONS, settingsAnswers } from '../settings-5-mock.mjs'
import { settingsWalk } from '../settings-walk.mjs'

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const { state, sent, saved, answers } = settingsAnswers()
  const backend = await mockAppDesigns(page, { target: 'organization', also: ['profile', 'settings.webhooks', 'settings.tills', 'storefront.payments'], permissions: SETTINGS_PERMISSIONS, answers })
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const main = page.locator('main')
  const agree = (name) => page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click()
  const { organization, alerts } = structuredClone(saved)

  const PAGES = [
    {
      id: 'organization', short: 'org', at: '/admin/organization', parts: 8, there: (where) => button('Save AI settings', where),
      work: async () => {
        await main.getByLabel('Legal name').fill('Green Basket Limited')
        await button('Save settings').click()
        await expect.poll(() => sent.length).toBe(1)
        await main.getByRole('combobox', { name: 'Two-factor sign-in' }).click()
        await page.getByRole('option', { name: 'Required for everyone' }).click()
        await button('Save security settings').click()
        await agree('Require it')
        await expect.poll(() => sent.length).toBe(2)
        await main.getByLabel('Expiry alert (days ahead)').fill('10')
        await button('Save alerts').click()
        await expect.poll(() => sent.length).toBe(3)
        await main.getByRole('textbox', { name: 'Monthly token budget' }).fill('9000')
        await button('Save AI settings').click()
      },
      sends: [
        {
          to: 'PATCH /organization',
          body: {
            ...Object.fromEntries(['name', 'tax_number', 'email', 'phone', 'address', 'timezone', 'tax_mode'].map((key) => [key, organization[key]])),
            legal_name: 'Green Basket Limited',
            settings: Object.fromEntries(Object.entries(organization.settings).filter(([key]) => key !== 'two_factor_policy')),
          },
        },
        { to: 'PATCH /organization', body: { settings: { two_factor_policy: 'everyone' } } },
        { to: 'PATCH /settings/alerts', body: { ...alerts, expiry_alert_days: 10 } },
        { to: 'PATCH /ai/settings', body: { enabled: true, monthly_token_budget: 9000 } },
      ],
    },
    {
      // Its columns are parts of the row in %, 16 px apart where the page has 24.
      id: 'profile', short: 'profile', at: '/admin/profile', parts: 7, slack: 8, there: (where) => button('Revoke', where),
      work: async () => {
        for (const [i, text] of ['Old-pass-123', 'New-pass-12345', 'New-pass-12345'].entries()) await main.locator('input[type=password]').nth(i).fill(text)
        await main.locator('button[type=submit]').click()
        await expect.poll(() => sent.length).toBe(1)
        await button('Revoke').last().click()
      },
      sends: [
        { to: 'PUT /auth/password', body: { current_password: 'Old-pass-123', password: 'New-pass-12345', password_confirmation: 'New-pass-12345' } },
        { to: 'DELETE /auth/tokens/2', body: null },
      ],
    },
    {
      id: 'settings.webhooks', short: 'webhooks', at: '/admin/settings/webhooks', parts: 4, there: (where) => button('View', where),
      work: async () => {
        await main.getByRole('button', { name: /^(Send test|Try it)$/ }).first().click()
        await expect(main.getByTestId('webhook-test-result')).toBeVisible()
        await button('Send again').click()
        await expect.poll(() => sent.length).toBe(2)
        await button('New secret').first().click()
        await agree('New secret')
        await expect(page.getByTestId('webhook-secret')).toHaveText('whsec_new')
        await page.getByRole('dialog').getByRole('button', { name: "I've saved it" }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await button('Delete').last().click()
        await agree('Delete')
      },
      sends: ['POST /webhooks/w-1/test', 'POST /webhooks/deliveries/d-2/retry', 'POST /webhooks/w-1/secret', 'DELETE /webhooks/w-2'].map((to) => ({ to, body: null })),
    },
    {
      id: 'settings.tills', short: 'tills', at: '/admin/settings/tills', parts: 3, there: (where) => where.getByRole('table', { name: 'Tills' }),
      work: async () => {
        await main.getByRole('button', { name: 'Revoke Till 2' }).click()
        await agree('Revoke till')
        await expect.poll(() => sent.length).toBe(1)
        await main.getByRole('button', { name: /^(Set up again|Change this till)$/ }).click()
        await main.getByRole('combobox', { name: 'Store' }).click()
        await page.getByRole('option').filter({ hasText: 'Main store' }).click()
        await main.getByLabel(/^(Till name|Name on the counter)$/).fill('Till 4')
        await button('Set up this device as a till').click()
      },
      sends: [{ to: 'DELETE /pos/terminals/t-2', body: null }, { to: 'POST /pos/terminals', body: { store_id: 's-1', name: 'Till 4' } }],
    },
    {
      id: 'storefront.payments', short: 'pay', at: '/admin/storefront/payments', parts: 4, there: (where) => button('Save bKash (Send Money)', where),
      work: async () => {
        await main.getByRole('form', { name: /^bKash/ }).getByPlaceholder('01XXXXXXXXX').fill('01812345678')
        await button('Save bKash (Send Money)').click()
        await expect.poll(() => sent.length).toBe(1)
        await main.getByRole('switch', { name: 'Offer cash on delivery at checkout' }).click()
        await button('Save cash on delivery').click()
      },
      sends: [
        { to: 'PUT /payment-gateways/bkash_manual', body: expect.objectContaining({ is_enabled: true, display_name: 'bKash', settings: { hold_hours: 24, account_number: '01812345678', account_type: 'personal' } }) },
        { to: 'PUT /payment-gateways/cod', body: expect.objectContaining({ is_enabled: false, display_name: 'Cash on delivery', settings: { max_order_total: '5000.00' } }) },
      ],
    },
  ]
  const [ORG, PROFILE, HOOKS, TILLS, PAY] = PAGES
  const { step, bar, words, panel, layer, pick, remove, cannotGo, reset, arrive, edit, works, goLive, refused, described, asBuilt, onScreens, finish } = settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages: PAGES })
  const help = (text) => page.getByRole('textbox', { name: 'Help text', exact: true }).last().fill(text)
  const needs = async (target, name) => {
    await pick(target, name)
    await remove()
    await expect(page.getByText(`The page needs ${name}, so it stays.`).first()).toBeVisible()
  }
  const earlier = () => bar.getByRole('button', { name: /up|left|before/i }).first().click()
  /** An item that cannot be clicked on the canvas (a button that is off, an input that is not there now): from the list of its part. */
  const inList = async (part, name) => {
    await panel('Layers')
    await layer(part).click()
    await page.getByRole('button', { name, exact: true }).last().click()
  }
  const text = (name) => canvas.getByText(name, { exact: true }).first()
  /** No part can go or be hidden on a device, however it is asked. */
  const allStay = async (parts) => {
    await panel('Layers')
    for (const [part, name] of Object.entries(parts)) await cannotGo(part, name)
    await page.getByRole('tab', { name: 'Advanced' }).click()
    await expect(page.getByText('The page needs this part, so it always shows.')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Devices' })).toHaveCount(0)
    // What it said lies over the Publish button for a moment.
    const said = page.locator('[data-sonner-toast]')
    for (let n = await said.count(); n > 0; n = await said.count()) {
      await said.locator('[data-close-button]').first().click({ timeout: 1_000 }).catch(() => {})
      await page.waitForTimeout(250)
    }
  }

  await asBuilt()

  await step('org: settings named and moved, with a help text; no card and no setting can go', async () => {
    await edit(ORG)
    await pick(text('Phone'), 'Phone')
    await words.fill('Shop phone')
    await help('As printed on every receipt')
    await earlier()
    await needs(text('Trading name'), 'Trading name')
    await needs(text('Cash rounding at the till'), 'Cash rounding at the till')
    await needs(text('Overdue purchase orders'), 'Overdue purchase orders')
    await needs(text('Enable AI for this organization'), 'Enable AI for this organization')
    await inList('actions', 'Discard')
    await words.fill('Undo my changes')
    await allStay({ pricing: 'Pricing & tax', security: 'Security', alerts: 'Alerts & reminders', ai: 'AI assistant' })
    await shot('org-3-designed')
    await goLive(ORG)
    await arrive(ORG)
    await described(main.getByLabel('Shop phone'), 'As printed on every receipt')
    await expect(button('Undo my changes')).toHaveCount(1)
    await shot('org-4-live')
    await works(ORG)
  })

  await step('org: what the server refuses is said beside the input', async () => {
    reset()
    await arrive(ORG)
    await main.getByLabel('Shop phone').fill('12')
    await refused({ phone: 'Not a phone number.' }, () => button('Save settings').click())
    await described(main.getByLabel('Shop phone'), 'Not a phone number.')
    await shot('org-5-refused')
    reset()
  })

  await step('profile: the ways in named and moved; none can go', async () => {
    await edit(PROFILE)
    await pick(text('Current password'), 'Current password')
    await words.fill('Password you have now')
    await needs(text('New password'), 'New password')
    await needs(text('Set PIN'), 'Set PIN')
    await needs(text('Set up'), 'Set up')
    await needs(text('Revoke'), 'Revoke')
    await pick(text('Result'), 'Result')
    await words.fill('Outcome')
    await allStay({ password: 'Change password', 'two-factor': 'Two-factor sign-in', 'till-pin': 'Till PIN', devices: 'Devices', activity: 'Recent sign-in activity' })
    await shot('profile-3-designed')
    await goLive(PROFILE)
    await arrive(PROFILE)
    await expect(main.getByLabel('Password you have now')).toBeVisible()
    await expect(main.getByRole('columnheader', { name: 'Outcome' })).toBeVisible()
    await shot('profile-4-live')
    await works(PROFILE)
    await arrive(PROFILE)
    await main.getByLabel('Password you have now').fill('Old-pass-123')
    for (const i of [1, 2]) await main.locator('input[type=password]').nth(i).fill('New-pass-12345')
    await refused({ current_password: 'That is not your password.' }, () => main.locator('button[type=submit]').click())
    await button('Set PIN').click()
    await expect(page.getByRole('dialog').getByLabel('Current password')).toBeVisible()
    reset()
  })

  await step('webhooks: columns and buttons named and moved; none can go', async () => {
    await edit(HOOKS)
    await pick(text('Events'), 'Events')
    await words.fill('Sent when')
    await earlier()
    await pick(text('Send test'), 'Send test')
    await words.fill('Try it')
    await needs(text('New secret'), 'New secret')
    await needs(text('Add endpoint'), 'Add endpoint')
    await allStay({ endpoints: 'Endpoints', deliveries: 'Deliveries', signature: 'Checking a delivery' })
    await shot('webhooks-3-designed')
    await goLive(HOOKS)
    await arrive(HOOKS)
    await expect(main.getByRole('table', { name: 'Endpoints' }).getByRole('columnheader').first()).toHaveText('Sent when')
    await shot('webhooks-4-live')
    await works(HOOKS)
  })

  await step('tills: buttons and columns named; none can go', async () => {
    await edit(TILLS)
    await pick(text('Set up again'), 'Set up again')
    await words.fill('Change this till')
    await inList('this-device', 'Till name')
    await words.fill('Name on the counter')
    await needs(text('Last used'), 'Last used')
    await needs(text('Revoke'), 'Revoke')
    await allStay({ 'this-device': 'This device', tills: 'All tills' })
    await shot('tills-3-designed')
    await goLive(TILLS)
    await arrive(TILLS)
    await shot('tills-4-live')
    await works(TILLS)
    await arrive(TILLS)
    await button('Change this till').click()
    await main.getByRole('combobox', { name: 'Store' }).click()
    await page.getByRole('option').filter({ hasText: 'Main store' }).click()
    await main.getByLabel('Name on the counter').fill('Till 1')
    await refused({ name: 'This name is taken.' }, () => button('Set up this device as a till').click())
    await described(main.getByLabel('Name on the counter'), 'This name is taken.')
    reset()
  })

  await step('pay: one design for all methods; no setting can go', async () => {
    await edit(PAY)
    await pick(text('Name at checkout'), 'Name at checkout')
    await words.fill('What shoppers read')
    await needs(text('Receiving number'), 'Receiving number')
    await pick(text('Hold unpaid orders for (hours)'), 'Hold unpaid orders for (hours)')
    await earlier()
    await allStay({ methods: 'Payment methods', intro: 'Note' })
    await shot('pay-3-designed')
    await goLive(PAY)
    await arrive(PAY)
    await expect(main.getByLabel('What shoppers read')).toHaveCount(2)
    await shot('pay-4-live')
    await works(PAY)
    await arrive(PAY)
    await main.getByRole('form', { name: /^bKash/ }).getByPlaceholder('01XXXXXXXXX').fill('01912345678')
    await refused({ 'settings.account_number': 'Not a bKash number.' }, () => button('Save bKash (Send Money)').click())
    await shot('pay-5-refused')
    reset()
  })

  await onScreens()
  finish()
}
