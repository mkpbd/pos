// Page builder on settings pages (U6, fifth group): HR, loyalty, tracking, product feeds and text messages,
// and the window of a leave type. For each: its look and what it sends as it was built, the same on the
// canvas and with the starting design live. Then designs that name, move and leave out inputs, columns and
// cards, and what these pages must keep doing: a setting that is left out keeps what is saved, and an
// error of the server shows at its input, also at one that is left out.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-settings-2.mjs
// ONLY=hr (or loyalty, tracking, feeds, sms) runs the steps of one page: several at a time are done sooner.
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { mockAppDesigns, partsOf } from '../app-design-mock.mjs'
import { SETTINGS_PERMISSIONS, settingsAnswers } from '../settings-2-mock.mjs'
import { settingsWalk } from '../settings-walk.mjs'

const WINDOW = 'window.hr.leave-type'

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const { state, sent, saved, answers } = settingsAnswers()
  const backend = await mockAppDesigns(page, { target: 'hr.settings', also: ['loyalty', 'marketing.tracking', 'marketing.feeds', 'settings.sms', WINDOW], permissions: SETTINGS_PERMISSIONS, answers })
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  // By label, also as the designs below call them.
  const LABELS = {
    late_after_minutes: /^(Late after \(minutes of grace\)|Minutes of grace)$/, overtime_hours_basis: 'Hours in a month for the hourly rate', points_per_spend: '…the customer earns (points)', tier_bonus_percent: 'Bonus %',
    expiry_months: 'Points expire after (months)', tiktok_pixel_id: 'TikTok pixel ID', meta_pixel_id: 'Pixel ID', ga4_measurement_id: /^(Measurement|Analytics) ID$/, monthly_limit: 'Monthly limit (messages)', success_contains: 'Success text',
  }
  const input = (name) => page.locator('main').getByLabel(LABELS[name], { exact: true })
  const toast = (text) => expect(page.getByText(text, { exact: true }).first()).toBeVisible()
  const { absence_basis, half_day_counts, late_days_per_absence, unmarked_as, overtime_multiplier, pf_employee_percent, pf_employer_percent, round_net_to, festival_bonus_percent, festival_bonus_min_service_months, festival_bonus_prorate } = saved.hr
  const { templates } = structuredClone(saved.sms)

  const PAGES = [
    {
      id: 'hr.settings', short: 'hr', at: '/admin/hr/settings', parts: 6, there: (where) => button('New leave type', where),
      work: async () => {
        await input('late_after_minutes').fill('20')
        await button('Save settings').click()
        await toast('HR settings saved.')
        await input('overtime_hours_basis').fill('200')
        await page.locator('#payroll-second-approver').click()
        await button('Save payroll settings').click()
        await toast('Payroll settings saved.')
        await page.locator('#own-b-1').click()
        await button('Save weekly off days of Main Branch').click()
      },
      sends: [
        { to: 'PUT /hr/settings', body: { weekly_off_days: [5], work_starts_at: '10:00', work_hours_per_day: '8.00', late_after_minutes: 20, half_day_after_minutes: 120, earned_leave_days_per: 18 } },
        { to: 'PUT /hr/settings', body: { absence_basis, half_day_counts, late_days_per_absence, unmarked_as, overtime_multiplier, overtime_hours_basis: 200, pf_employee_percent, pf_employer_percent, round_net_to, festival_bonus_percent, festival_bonus_min_service_months, festival_bonus_prorate, payroll_second_approver: true } },
        { to: 'PUT /hr/settings/branches/b-1', body: { weekly_off_days: [5] } },
      ],
    },
    {
      id: 'loyalty', short: 'loyalty', at: '/admin/loyalty', parts: 5, there: (where) => button('Add tier', where),
      work: async () => {
        await input('points_per_spend').fill('2')
        await input('tier_bonus_percent').nth(1).fill('12')
        await button('Save').click()
      },
      sends: [{ to: 'PUT /loyalty/settings', body: { ...structuredClone(saved.loyalty), points_per_spend: 2, tiers: [{ name: 'Silver', min_points: 500, bonus_percent: 5 }, { name: 'Gold', min_points: 2000, bonus_percent: 12 }] } }],
    },
    {
      id: 'marketing.tracking', short: 'tracking', at: '/admin/marketing/tracking', parts: 8, there: (where) => button('Save tracking settings', where),
      work: async () => {
        await input('tiktok_pixel_id').fill('D4A1B2C3D4E5F6G7H8I9')
        await page.getByLabel('Code before </body>').fill('<script>/* chat */</script>')
        await button('Save tracking settings').click()
        await toast('Tracking settings saved.')
        await button('Send test event').click()
        await expect(page.getByTestId('capi-test-result')).toHaveText('Test event sent. Check Test events in Meta Events Manager.')
      },
      sends: [
        { to: 'PATCH /marketing/tracking', body: { tiktok_pixel_id: 'D4A1B2C3D4E5F6G7H8I9', body_code: '<script>/* chat */</script>' } },
        { to: 'POST /marketing/tracking/test', body: null },
      ],
    },
    {
      id: 'marketing.feeds', short: 'feeds', at: '/admin/marketing/feeds', parts: 6, there: (where) => where.getByRole('button', { name: 'Copy the TikTok feed address' }),
      work: async () => {
        await page.getByTestId('feed-tiktok').getByRole('switch').click()
        await expect(page.getByTestId('feed-tiktok').getByText('1,240')).toBeVisible()
        await page.getByTestId('feed-meta').getByRole('button', { name: /^(Make a new address|Renew the address)$/ }).click()
        await page.getByRole('alertdialog').getByRole('button', { name: 'Make new address' }).click()
        await expect(page.getByTestId('feed-meta').getByRole('textbox')).toHaveValue('https://shop.example.com/feeds/meta/new.xml')
      },
      sends: [{ to: 'PATCH /social/feeds/tiktok', body: { enabled: true } }, { to: 'POST /social/feeds/meta/rotate', body: null }],
    },
    {
      id: 'settings.sms', short: 'sms', at: '/admin/settings/sms', parts: 6, there: (where) => button('Save gateway settings', where),
      work: async () => {
        await input('monthly_limit').fill('6000')
        await button('Save gateway settings').click()
        await toast('SMS settings saved.')
        await page.getByTestId('template-order_shipped').getByRole('switch').click()
        await button('Save templates').click()
        await toast('Message templates saved.')
        await page.getByRole('form', { name: 'Send a test SMS' }).getByRole('textbox', { name: 'Mobile number' }).fill('01712345678')
        await button('Send test SMS').click()
        await expect(page.getByText('OK 1701')).toBeVisible()
      },
      sends: [
        { to: 'PATCH /sms/settings', body: { monthly_limit: 6000 } },
        { to: 'PATCH /sms/settings', body: { templates: { ...templates, order_shipped: { ...templates.order_shipped, enabled: false } } } },
        { to: 'POST /sms/test', body: { phone: '01712345678' } },
      ],
    },
  ]
  const [HR, LOYALTY, TRACKING, FEEDS, SMS] = PAGES
  const { step, bar, words, panel, layer, pick, remove, takeOff, cannotGo, publish, designOf, field, reset, arrive, edit, works, goLive, refused, described, asBuilt, onScreens, finish } = settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages: PAGES })
  const label = (name) => canvas.locator('label').filter({ hasText: new RegExp(`^${name.replace(/[()?]/g, '\\$&')}$`) }).first()
  const needs = async (target, name) => {
    await pick(target, name)
    await remove()
    await expect(page.getByText(`The page needs ${name}, so it stays.`).first()).toBeVisible()
  }
  const help = (text) => page.getByRole('textbox', { name: 'Help text', exact: true }).last().fill(text)
  const order = (p) => partsOf(designOf(p).content).map((e) => e.props.part.split(':')[1]).join()

  await asBuilt()

  await step('hr: an input named and moved, the off days and a column left out, payroll first; what is needed stays', async () => {
    const p = HR
    await edit(p)
    await pick(label('Late after (minutes of grace)'), 'Late after (minutes of grace)')
    await words.fill('Minutes of grace')
    await help('Ask the owner before you change it')
    await expect(canvas.getByText('Ask the owner before you change it')).toBeVisible()
    await bar.getByRole('button', { name: /up|left|before/i }).first().click()
    await pick(canvas.getByText('Weekly off days', { exact: true }), 'Weekly off days')
    await remove()
    await expect(canvas.getByText('Weekly off days', { exact: true })).toHaveCount(0)
    await pick(canvas.getByRole('columnheader', { name: 'Carry forward (max days)' }), 'Carry forward (max days)')
    await remove()
    await needs(label('Provident fund: employee (% of basic)'), 'Provident fund: employee (% of basic)')
    await panel('Layers')
    for (const [part, name] of [['general', 'Working rules'], ['branches', 'Weekly off per branch'], ['leave-types', 'Leave types'], ['payroll', 'Payroll']]) await cannotGo(part, name)
    await layer('payroll').click()
    for (const next of ['payroll,leave_types', 'payroll,branches,leave_types', 'payroll,general,branches,leave_types']) {
      await layer('payroll').press('Alt+ArrowUp')
      await expect.poll(() => order(p)).toContain(next)
    }
    await goLive(p)
    await arrive(p)
    await expect(page.getByText('Ask the owner before you change it')).toBeVisible()
    await expect(page.getByText('Weekly off days', { exact: true })).toHaveCount(0)
    expect((await page.getByRole('columnheader').allInnerTexts()).map((s) => s.trim())).toEqual(['Name', 'Days per year', 'Status', 'Actions'])
    await shot('hr-6-live')
    await works(p)
  })

  await step('hr: errors show at their inputs, also at the off days that are left out', async () => {
    const p = HR
    await arrive(p)
    await input('late_after_minutes').fill('601')
    await button('Save settings').click()
    await described(page.getByRole('textbox', { name: 'Minutes of grace' }), 'A whole number from 0 to 600.')
    expect(sent).toEqual([])
    await input('late_after_minutes').fill('10')
    await refused({ weekly_off_days: 'Too many days.', late_after_minutes: 'Too short.' }, () => button('Save settings').click())
    await expect(page.getByText('Weekly off days', { exact: true })).toBeVisible()
    await refused({ payroll_second_approver: 'There is only one approver.', festival_bonus_min_service_months: 'Too long.' }, () => button('Save payroll settings').click())
    await shot('hr-7-errors')
    reset()
  })

  await step('hr: the window of a leave type: the same with its starting design, then a switch left out', async () => {
    const dialog = (where = page) => where.getByRole('dialog')
    const open = async () => {
      await arrive(HR)
      await button('Edit Casual leave').click()
      await expect(dialog().getByRole('textbox', { name: 'Code' })).toHaveValue('CL')
      await page.waitForTimeout(300)
    }
    const lookOfWindow = () =>
      dialog().evaluate(async (box) => {
        await Promise.all(box.getAnimations().map((animation) => animation.finished.catch(() => null)))
        const corner = box.getBoundingClientRect()
        const round = (n) => Math.round(n * 2) / 2
        const all = [...box.querySelectorAll('h2, p, label, input:not([aria-hidden="true"]), button, [role="combobox"]')].filter((el) => el.getClientRects().length > 0)
        return [`${round(corner.width)}x${round(corner.height)}`, ...all.map((el) => {
          const r = el.getBoundingClientRect()
          return `${el.tagName} ${(el.textContent ?? '').trim().slice(0, 24)} @${round(r.x - corner.x)},${round(r.y - corner.y)} ${round(r.width)}x${round(r.height)}`
        })]
      })
    reset()
    await open()
    const original = await lookOfWindow()
    await shot('hr-window-1-original')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design a window of this page' }).click()
    await page.getByRole('menuitem', { name: 'Leave type: new and edit' }).click()
    await expect(dialog(canvas).getByRole('textbox', { name: 'Code' })).toBeVisible({ timeout: 40_000 })
    const design = backend.others[WINDOW]
    await publish()
    await expect.poll(() => design.liveVersion).toBe(1)
    await open()
    await expect(dialog().locator('.b-app-part')).toHaveCount(3)
    expect(await lookOfWindow()).toEqual(original)

    await page.goto(`/admin/storefront/builder/${design.id}`)
    await expect(dialog(canvas).getByRole('textbox', { name: 'Code' })).toBeVisible({ timeout: 40_000 })
    await pick(label('Name'), 'Name')
    await words.fill('What staff call it')
    await expect(dialog(canvas).getByRole('textbox', { name: 'What staff call it' })).toBeVisible()
    await needs(label('Code'), 'Code')
    await pick(label('Needs a document'), 'Needs a document')
    await remove()
    await publish()
    await expect.poll(() => design.liveVersion).toBe(2)
    await open()
    await expect(dialog().getByRole('switch')).toHaveCount(2)
    await shot('hr-window-6-live')
    await dialog().getByRole('textbox', { name: 'What staff call it' }).fill('Casual')
    await refused({ requires_document: 'Not for this type.' }, () => button('Save', dialog()).click())
    await expect(dialog().getByRole('switch')).toHaveCount(3)
    await shot('hr-window-7-errors')
    state.wrong = null
    await button('Save', dialog()).click()
    await expect(dialog()).toHaveCount(0)
    const body = { name: 'Casual', code: 'CL', paid: true, days_per_year: '10.0', accrual: 'fixed', carry_forward_max: null, requires_document: false, is_active: true }
    expect(sent).toEqual([{ to: 'PUT /hr/leave-types/lt-1', body }, { to: 'PUT /hr/leave-types/lt-1', body }])
    reset()
  })

  await step('loyalty: the tiers first, an input named and one left out; a tier keeps its three', async () => {
    const p = LOYALTY
    await edit(p)
    await pick(label('Minimum points per redemption'), 'Minimum points per redemption')
    await words.fill('Smallest redemption (points)')
    await expect(canvas.getByRole('textbox', { name: 'Smallest redemption (points)' })).toBeVisible()
    await pick(label('Points expire after (months)'), 'Points expire after (months)')
    await remove()
    await expect(label('Points expire after (months)')).toHaveCount(0)
    await pick(label('Tier name'), 'Tier name')
    await words.fill('Level')
    await expect(canvas.getByRole('textbox', { name: 'Level' })).toHaveCount(2)
    await needs(label('Bonus %'), 'Bonus %')
    await panel('Layers')
    for (const [part, name] of [['rules', 'Program rules'], ['tiers', 'Tiers'], ['actions', 'Buttons']]) await cannotGo(part, name)
    await layer('tiers').click()
    await layer('tiers').press('Alt+ArrowUp')
    await expect.poll(() => order(p)).toBe('header,tiers,rules,actions,note')
    await goLive(p)
    await arrive(p)
    await expect(input('expiry_months')).toHaveCount(0)
    await shot('loyalty-6-live')
    await works(p)
    await arrive(p)
    await refused({ expiry_months: 'Too long.', is_enabled: 'Set up the accounts first.', 'tiers.1.name': 'This name is taken.' }, () => button('Save').click())
    await described(input('expiry_months'), 'Too long.')
    await described(page.getByRole('textbox', { name: 'Level' }).nth(1), 'This name is taken.')
    await shot('loyalty-7-errors')
    reset()
  })

  await step('tracking: the pixel and the code in <head> left out, one ID named, the code before the rest', async () => {
    const p = TRACKING
    await edit(p)
    for (const name of ['Pixel ID', 'Code in <head>']) {
      await pick(label(name), name)
      await remove()
      await expect(label(name)).toHaveCount(0)
    }
    await pick(label('Measurement ID'), 'Measurement ID')
    await words.fill('Analytics ID')
    await help('It starts with G-')
    await expect(canvas.getByText('It starts with G-')).toBeVisible()
    // Nothing has changed, so it cannot be pressed; it can be picked all the same.
    await button('Save tracking settings', canvas).click({ force: true })
    await expect(bar.getByText('Save tracking settings', { exact: true })).toBeVisible()
    await remove()
    await expect(page.getByText('The page needs Save tracking settings, so it stays.').first()).toBeVisible()
    await panel('Layers')
    for (const [part, name] of [['meta', 'Meta (Facebook and Instagram) pixel'], ['code', 'Your own tracking code'], ['actions', 'Buttons']]) await cannotGo(part, name)
    await takeOff('note', 'Note')
    p.parts -= 1
    await layer('code').click()
    await layer('code').press('Alt+ArrowUp')
    await expect.poll(() => order(p).indexOf('code') < order(p).indexOf('ga4')).toBe(true)
    await goLive(p)
    await arrive(p)
    await expect(input('meta_pixel_id')).toHaveCount(0)
    await expect(page.getByText('It starts with G-')).toBeVisible()
    await shot('tracking-6-live')
    await works(p)
    await arrive(p)
    await input('ga4_measurement_id').fill('wrong')
    await button('Save tracking settings').click()
    await described(page.getByRole('textbox', { name: 'Analytics ID' }), 'Starts with G-')
    expect(sent).toEqual([])
    await input('ga4_measurement_id').fill('G-ZZZZ123456')
    await refused({ meta_pixel_id: 'No such pixel.', head_code: 'This code is not allowed.', ga4_measurement_id: 'No such stream.' }, () => button('Save tracking settings').click())
    await described(input('meta_pixel_id'), 'No such pixel.')
    await described(page.getByLabel('Code in <head>'), 'This code is not allowed.')
    await shot('tracking-7-errors')
    reset()
  })

  await step('feeds: a button and a switch named, steps and versions left out, one channel first', async () => {
    const p = FEEDS
    await edit(p)
    const card = (channel) => canvas.getByTestId(`feed-${channel}`)
    await pick(button('Make a new address', card('meta')), 'Make a new address')
    await words.fill('Renew the address')
    await expect(button('Renew the address', card('meta'))).toBeVisible()
    await pick(card('tiktok').locator('label').first(), 'Switch of the feed')
    await words.fill('Let TikTok read my products')
    await expect(card('tiktok').getByRole('switch', { name: 'Let TikTok read my products' })).toBeVisible()
    await pick(card('tiktok').getByText(/^Where to paste this/), 'Where to paste the address')
    await remove()
    await expect(card('tiktok').getByText(/^Where to paste this/)).toHaveCount(0)
    await pick(card('pinterest').getByText('Other versions of this address'), 'Other versions of this address')
    await remove()
    await expect.poll(() => [field(p, 'tiktok', 'steps').hidden, field(p, 'pinterest', 'other_versions').hidden]).toEqual([true, true])
    await panel('Layers')
    await cannotGo('tiktok', 'TikTok catalog')
    await layer('tiktok').click()
    await layer('tiktok').press('Alt+ArrowUp')
    await expect.poll(() => order(p)).toBe('header,tabs,note,tiktok,meta,pinterest')
    await goLive(p)
    await arrive(p)
    // Without its steps a feed has the width of its card.
    const width = async (channel) => (await page.getByTestId(`feed-${channel}`).getByRole('textbox').first().boundingBox()).width
    expect(await width('tiktok')).toBeGreaterThan((await width('meta')) * 1.7)
    await shot('feeds-6-live')
    await works(p)
  })

  await step('sms: a text and settings left out, one text named, a filter and a column gone', async () => {
    const p = SMS
    await edit(p)
    await pick(label('Success text'), 'Success text')
    await remove()
    await pick(label('API key'), 'API key')
    await remove()
    await needs(label('Gateway address'), 'Gateway address')
    await pick(canvas.getByRole('heading', { name: 'Payment received' }), 'Payment received')
    await remove()
    await expect(canvas.getByTestId('template-order_confirmed')).toHaveCount(0)
    await pick(canvas.getByRole('heading', { name: 'Order shipped' }), 'Order shipped')
    await words.fill('Parcel on its way')
    await expect(canvas.getByRole('heading', { name: 'Parcel on its way' })).toBeVisible()
    await pick(canvas.getByRole('columnheader', { name: 'Parts' }), 'Parts')
    await remove()
    await panel('Layers')
    for (const [part, name] of [['gateway', 'Gateway'], ['templates', 'Message templates']]) await cannotGo(part, name)
    await takeOff('usage', 'Messages of this month')
    p.parts -= 1
    await goLive(p)
    await arrive(p)
    await expect(page.getByTestId('template-order_confirmed')).toHaveCount(0)
    expect((await page.getByRole('columnheader').allInnerTexts()).map((s) => s.trim())).toEqual(['When', 'To', 'Type', 'Message', 'Status'])
    await shot('sms-6-live')
    await works(p)
  })

  await step('sms: errors show at the setting and at the text that are left out', async () => {
    const p = SMS
    await arrive(p)
    await page.getByTestId('template-order_shipped').getByRole('switch').click()
    await refused({ 'templates.order_confirmed.en': 'Write a text.' }, () => button('Save templates').click())
    await expect(page.getByTestId('template-order_confirmed').getByText('Write a text.')).toBeVisible()
    await input('monthly_limit').fill('7')
    await refused({ success_contains: 'Too short.', api_key: 'The key is wrong.' }, () => button('Save gateway settings').click())
    await described(input('success_contains'), 'Too short.')
    await described(page.getByLabel('API key', { exact: true }), 'The key is wrong.')
    await shot('sms-7-errors')
    reset()
  })

  await onScreens()
  finish()
}
