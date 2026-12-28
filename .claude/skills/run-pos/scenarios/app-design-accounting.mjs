// Page builder on what posts to the ledger (U8, accounting): a new journal, opening balances, one bank
// reconciliation, and the windows for an account, a transfer and a reversal. For each: its look and what
// it sends as it was built, the same on the canvas and with the starting design live. Then designs that
// name and move what is there; nothing can go.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-accounting.mjs
// ONLY=journal (or opening, rec, account, transfer, reverse) runs the steps of one of them: all six at a time are done sooner.
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { ACCOUNTING_PERMISSIONS, accountingAnswers, VIEW_PERMISSIONS } from '../accounting-mock.mjs'
import { mockAppDesigns } from '../app-design-mock.mjs'
import { settingsWalk } from '../settings-walk.mjs'

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  await page.clock.setFixedTime(new Date('2026-12-27T06:00:00Z'))
  const { state, sent, saved, answers } = accountingAnswers()
  const permissions = [...ACCOUNTING_PERMISSIONS]
  const windows = ['window.accounting.account', 'window.accounting.transfer', 'window.accounting.reverse-journal']
  const backend = await mockAppDesigns(page, { target: 'accounting.journals.new', also: ['accounting.opening-balances', 'accounting.reconciliations.reconciliation', 'accounting', 'accounting.journals.journal', ...windows], permissions, answers })
  const main = page.locator('main')
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const choose = async (box, option) => {
    await box.click()
    await page.getByRole('option', { name: option }).first().click()
  }
  const line = async (n, account, side, amount) => {
    await choose(main.getByRole('combobox', { name: `Account of line ${n}` }), account)
    await main.getByLabel(`${side} of line ${n}`).fill(amount)
  }
  const fill = async () => {
    await main.getByLabel(/^(Memo|What happened)/).fill('Rent')
    await line(1, /Rent/, 'Debit', '2500')
    await line(2, /Cash in hand/, 'Credit', '2500')
  }

  const PAGES = [
    {
      id: 'accounting.journals.new', short: 'journal', at: '/admin/accounting/journals/new', parts: 7, there: (where) => where.getByLabel('Credit of line 2'),
      work: async () => {
        await fill()
        await main.locator('button[type=submit]').click()
        await expect(page).toHaveURL(/journals\/j-9$/)
      },
      sends: [{ to: 'POST /accounting/journals', body: { date: '2026-12-27', memo: 'Rent', branch_id: 'b-1', lines: [{ account_id: 'a-6011', debit: '2500', description: null }, { account_id: 'a-1010', credit: '2500', description: null }] } }],
    },
    {
      id: 'accounting.opening-balances', short: 'opening', at: '/admin/accounting/opening-balances', parts: 7, there: (where) => where.getByLabel('1010 debit'),
      work: async () => {
        await main.getByLabel('1010 debit').fill('16000')
        await main.locator('button[type=submit]').click()
        await expect(page).toHaveURL(/journals\/j-9$/)
      },
      sends: [{ to: 'POST /accounting/opening-balances', body: { date: '2026-07-01', branch_id: null, lines: [{ account_id: 'a-1010', debit: '16000', description: null }] } }],
    },
    {
      id: 'accounting.reconciliations.reconciliation', short: 'rec', at: '/admin/accounting/reconciliations/r-1', parts: 8, there: (where) => where.getByText('JV-000013').first(),
      work: async () => {
        await main.getByRole('checkbox').nth(0).click()
        await main.getByRole('checkbox').nth(1).click()
        await main.getByRole('button', { name: /^(Finish|Close the month)/ }).click()
        await expect.poll(() => sent.length).toBe(2)
      },
      sends: [{ to: 'PUT /accounting/reconciliations/r-1/lines', body: { journal_line_ids: ['l-1', 'l-2'] } }, { to: 'POST /accounting/reconciliations/r-1/finish', body: expect.anything() }],
    },
  ]
  const [JOURNAL, OPENING, REC] = PAGES
  const { step, bar, words, panel, layer, pick, remove, cannotGo, publish, liveOf, reset, arrive, edit, works, goLive, refused, described, asBuilt, onScreens, finish } = settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages: PAGES })
  const help = (text) => page.getByRole('textbox', { name: 'Help text', exact: true }).last().fill(text)
  const earlier = () => bar.getByRole('button', { name: /up|left|before/i }).first().click()
  const text = (name, where = canvas) => where.getByText(name, { exact: true }).first()
  const item = (id) => canvas.locator(`[data-builder-item="${id}"]`).first()
  const needs = async (target, name) => {
    await pick(target, name)
    await remove()
    await expect(page.getByText(`The page needs ${name}, so it stays.`).first()).toBeVisible()
  }
  /** An item that cannot be clicked on the canvas: from the list of its part. */
  const inList = async (part, name) => {
    await panel('Layers')
    await layer(part).click()
    const row = page.getByRole('button', { name, exact: true }).last()
    // The only item of a part is open already.
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  }
  /** What was said lies over the Publish button for a moment. */
  const quiet = async () => {
    const said = page.locator('[data-sonner-toast]')
    for (let n = await said.count(); n > 0; n = await said.count()) {
      await said.locator('[data-close-button]').first().click({ timeout: 1_000 }).catch(() => {})
      await page.waitForTimeout(250)
    }
  }
  /** No part can go or be hidden on a device, however it is asked. */
  const allStay = async (parts) => {
    await panel('Layers')
    for (const [part, name] of Object.entries(parts)) await cannotGo(part, name)
    await page.getByRole('tab', { name: 'Advanced' }).click()
    await expect(page.getByText('The page needs this part, so it always shows.')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Devices' })).toHaveCount(0)
    await quiet()
  }

  await asBuilt()

  await step('journal: inputs, columns and buttons named and moved; nothing can go', async () => {
    await edit(JOURNAL)
    await pick(text('Memo'), 'Memo')
    await words.fill('What happened')
    await help('One line is enough')
    await earlier()
    await pick(text('Credit'), 'Credit')
    await words.fill('Goes out')
    await needs(text('Debit'), 'Debit')
    await needs(text('Add line'), 'Add line')
    await inList('actions', 'Post journal')
    await words.fill('Write it in the books')
    await allStay({ lines: 'Journal lines', actions: 'Buttons' })
    await shot('journal-3-designed')
    await goLive(JOURNAL)
    await arrive(JOURNAL)
    await described(main.getByLabel('What happened'), 'One line is enough')
    await expect(button('Write it in the books')).toBeDisabled()
    await fill()
    await main.getByLabel('Credit of line 2').fill('2499.50')
    await expect(main.getByRole('status')).toContainText('Out of balance by 0.50')
    await expect(button('Write it in the books')).toBeDisabled()
    await shot('journal-4-live')
    await works(JOURNAL)
  })

  await step('journal: what the server refuses is said where it belongs', async () => {
    reset()
    await arrive(JOURNAL)
    await fill()
    await refused({ memo: 'Say more.', lines: 'An account is not active.' }, () => button('Write it in the books').click())
    await described(main.getByLabel('What happened'), 'Say more.')
    await shot('journal-5-refused')
    reset()
  })

  await step('opening: the date, the columns and the button named; nothing can go', async () => {
    await edit(OPENING)
    await pick(text('Type'), 'Type')
    await words.fill('Kind of account')
    await needs(text('Debit'), 'Debit')
    await inList('actions', 'Post opening balances')
    await words.fill('Start the books')
    await allStay({ 'in-force': 'Opening balances in force', details: 'Details', balance: 'Balancing preview' })
    await shot('opening-3-designed')
    await goLive(OPENING)
    await arrive(OPENING)
    await expect(main.getByRole('columnheader', { name: 'Kind of account' })).toBeVisible()
    await expect(main.getByTestId('opening-current')).toContainText('JV-000004')
    await shot('opening-4-live')
    await works(OPENING)
    await arrive(OPENING)
    await refused({ date: 'That month is locked.' }, () => button('Start the books').click())
    await shot('opening-5-refused')
    reset()
  })

  await step('rec: buttons, figures and columns named and moved; nothing can go; only a difference of zero can be finished', async () => {
    await edit(REC)
    await pick(item('difference'), 'Difference')
    await words.fill('Still missing')
    await pick(text('Money out'), 'Money out')
    await earlier()
    await needs(text('Delete draft'), 'Delete draft')
    await needs(text('Tick all'), 'Tick all')
    await inList('header', 'Finish')
    await words.fill('Close the month')
    await allStay({ figures: 'Reconciliation figures', lines: 'Statement lines' })
    await shot('rec-3-designed')
    await goLive(REC)
    await arrive(REC)
    await expect(button('Close the month')).toBeDisabled()
    await expect(main.getByTestId('finish-blocked')).toBeVisible()
    await shot('rec-4-live')
    await works(REC)
    await page.goto('/admin/accounting/reconciliations/r-2')
    await expect(main.getByText('Still missing')).toBeVisible()
    await expect(main.getByRole('checkbox')).toHaveCount(0)
    await expect(button('Close the month')).toHaveCount(0)
    await shot('rec-5-finished')
    permissions.splice(0, permissions.length, ...VIEW_PERMISSIONS)
    try {
      await arrive(REC)
      await expect(main.getByRole('checkbox')).toHaveCount(0)
      await expect(button('Close the month')).toHaveCount(0)
    } finally {
      permissions.splice(0, permissions.length, ...ACCOUNTING_PERMISSIONS)
    }
  })

  await onScreens()

  // ---- the windows
  const dialog = (where = page) => where.getByRole('dialog')
  const [ACCOUNT, TRANSFER, REVERSE] = windows
  const WINDOWS = [
    {
      id: ACCOUNT, short: 'account', name: 'Account: new and edit', at: '/admin/accounting', open: 'New account', there: /^(Name|We call it)/, rename: ['Name', 'We call it'], stays: ['code', 'Code'],
      work: async (box) => {
        await box.getByRole('textbox', { name: /^Code/ }).fill('6012')
        await box.getByRole('textbox', { name: /^(Name|We call it)/ }).fill('Fuel')
      },
      wrong: { name: 'This name is taken.' },
    },
    {
      id: TRANSFER, short: 'transfer', name: 'Transfer money', at: '/admin/accounting', open: 'Transfer money', there: /^(Memo|What for)/, rename: ['Memo', 'What for'], stays: ['amount', 'Amount'],
      work: async (box) => {
        await choose(box.getByRole('combobox', { name: 'From account' }), /Cash in hand/)
        await choose(box.getByRole('combobox', { name: 'To account' }), /City Bank/)
        await box.getByRole('textbox', { name: /^Amount/ }).fill('5000')
        await box.getByRole('textbox', { name: /^(Memo|What for)/ }).fill('Deposit')
      },
      wrong: { memo: 'Say more.' },
    },
    { id: REVERSE, short: 'reverse', name: 'Reverse a journal', at: '/admin/accounting/journals/j-2', open: 'Reverse', there: /^(Reversal date|Reverse on)/, rename: [null, 'Reverse on'], stays: ['cancel', 'Cancel button'], work: async () => {}, wrong: { date: 'That month is locked.' } },
  ]
  const lookOf = (where = page) =>
    dialog(where).evaluate(async (box) => {
      await Promise.all(box.getAnimations().map((animation) => animation.finished.catch(() => null)))
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      const all = [...box.querySelectorAll('h2, p, label, input:not([aria-hidden="true"]), button, [role="combobox"], [role="switch"]')].filter((el) => el.getClientRects().length > 0)
      return [`size ${round(corner.width)}x${box.scrollHeight}`, ...all.map((el) => {
        const r = el.getBoundingClientRect()
        return `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)} @${round(r.x - corner.x)},${round(r.y - corner.y)} ${round(r.width)}x${round(r.height)}`
      })]
    })
  const same = (a, b, what) => {
    const differs = a.map((piece, i) => [piece, b[i]]).filter(([p, q]) => p !== q)
    if (a.length !== b.length || differs.length) throw new Error(`${what}: ${a.length} → ${b.length} pieces; first that differ: ${differs.slice(0, 4).map(([p, q]) => `${p} → ${q}`).join(' | ')}`)
  }
  const inputOf = (w, where = page) => dialog(where).getByLabel(w.there).first()
  const open = async (w, query = '') => {
    await page.goto(`${w.at}${query}`)
    await button(w.open).click({ timeout: 40_000 })
    await expect(inputOf(w)).toBeVisible({ timeout: 40_000 })
    await page.waitForTimeout(400)
  }
  const save = async (w) => {
    reset()
    await w.work(dialog())
    await dialog().locator('button[type=submit]').click()
    await expect.poll(() => sent.length).toBe(1)
    await expect(dialog()).toHaveCount(0)
    return JSON.stringify(sent[0])
  }

  for (const w of WINDOWS) {
    await step(`${w.short}: as it was built, on the canvas, and with its starting design live`, async () => {
      await open(w)
      w.original = await lookOf()
      await shot(`${w.short}-1-original`)
      w.plain = await save(w)
      console.log(`     ${w.plain}`)
      await page.goto(w.at)
      await expect(button(w.open)).toBeVisible({ timeout: 40_000 })
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Design a window of this page' }).click()
      await page.getByRole('menuitem', { name: w.name }).click()
      await expect(inputOf(w, canvas)).toBeVisible({ timeout: 40_000 })
      await expect(dialog(canvas).locator('.b-app-part')).toHaveCount(3)
      await page.waitForTimeout(600)
      await shot(`${w.short}-2-canvas`)
      same(w.original, await lookOf(canvas), 'canvas')
      await publish()
      await expect.poll(() => liveOf(w)).toBe(1)
      await open(w)
      await expect(dialog().locator('.b-app-part')).toHaveCount(3)
      same(w.original, await lookOf(), 'live')
      const designed = await save(w)
      if (designed !== w.plain) throw new Error(`sent ${designed}, without a design ${w.plain}`)
    })

    await step(`${w.short}: an input named, with a help text; nothing can go; the same is sent, and refused at its input`, async () => {
      await page.goto(`/admin/storefront/builder/${backend.others[w.id].id}`)
      await expect(inputOf(w, canvas)).toBeVisible({ timeout: 40_000 })
      const [from, to] = w.rename
      const label = from ? text(from, dialog(canvas)) : dialog(canvas).locator('label').first()
      await label.click()
      await expect(words).toBeVisible()
      await words.fill(to)
      await help('Our own help')
      await needs(item(w.stays[0]), w.stays[1])
      await panel('Layers')
      await cannotGo('form', 'Form')
      await cannotGo('footer', 'Buttons')
      await quiet()
      await shot(`${w.short}-3-designed`)
      await publish()
      await expect.poll(() => liveOf(w)).toBe(2)
      await open(w)
      await described(inputOf(w), 'Our own help')
      await expect(dialog().getByText(to, { exact: true }).first()).toBeVisible()
      await shot(`${w.short}-4-live`)
      const designed = await save(w)
      if (designed !== w.plain) throw new Error(`sent ${designed}, without a design ${w.plain}`)
      reset()
      await open(w)
      await w.work(dialog())
      await refused(w.wrong, () => dialog().locator('button[type=submit]').click())
      await described(inputOf(w), Object.values(w.wrong)[0])
      await shot(`${w.short}-5-refused`)
      reset()
    })

    await step(`${w.short}: on a tablet and a phone; dark and Bangla; a broken design and ?original=1`, async () => {
      try {
        for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
          await page.setViewportSize({ width, height })
          await open(w)
          const size = await dialog().boundingBox()
          const inside = await dialog().evaluate((el) => el.scrollWidth - el.clientWidth)
          await shot(`${w.short}-6-${name}`)
          if (size.x < 0 || size.x + size.width > width || inside > 0) throw new Error(`${name}: wider than the screen (${size.x}, ${size.width}, ${inside})`)
        }
      } finally {
        await page.setViewportSize({ width: 1600, height: 1000 })
      }
      backend.broken = true
      try {
        await open(w)
        same(w.original, await lookOf(), 'broken')
      } finally {
        backend.broken = false
      }
      await open(w, '?original=1')
      same(w.original, await lookOf(), 'original')
      await page.evaluate(() => document.documentElement.classList.add('dark'))
      await shot(`${w.short}-7-dark`)
      backend.locale = 'bn'
      try {
        await page.goto(w.at)
        await main.getByRole('button', { name: { account: 'নতুন হিসাব', transfer: 'টাকা ট্রান্সফার', reverse: 'উল্টে দিন' }[w.short] }).first().click({ timeout: 40_000 })
        await expect(dialog().locator('.b-app-part')).toHaveCount(3)
        await expect(dialog().getByRole('heading')).toHaveText(/[\u0980-\u09ff]/)
        await page.waitForTimeout(400)
        await shot(`${w.short}-8-bangla`)
      } finally {
        backend.locale = 'en'
      }
    })
  }

  finish()
}
