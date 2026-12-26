// Page builder on report pages (U6, first group): the attendance summary, late and absence, and
// commission of HR. For each: its look as it was built, the same columns on the canvas, the same look
// with the starting design live. Then designs that change columns and a filter, and what a report must
// keep doing: its download, its rows that open, its row of totals.
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-reports.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { readFileSync } from 'node:fs'
import { APP_DOC_ID, mockAppDesigns } from '../app-design-mock.mjs'

const SUMMARY = 'hr.attendance.summary'
const LATE = 'hr.attendance.late'
const COMMISSION = 'hr.commission'
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })

const PEOPLE = [['e-1', 'EMP-001', 'Rahim Uddin'], ['e-2', 'EMP-002', 'Salma Khatun'], ['e-3', 'EMP-003', 'Tanvir Hasan']]
const SUMMARY_ROWS = PEOPLE.map(([employee_id, code, name], i) => ({
  employee_id, code, name, days_in_month: 31, employment_days: 31, present: 22 - i, late: i, half_day: 1, absent: i, leave_paid: '1.0', leave_unpaid: '0.0', holidays: 2, weekly_off: 4,
  unmarked: 0, worked_minutes: 10_560, worked_hours: `${176 - i * 8}.00`, overtime_minutes: 120, overtime_hours: '2.00', late_minutes: i * 15, early_leave: i, early_minutes: i * 10,
}))
const LATE_ROWS = PEOPLE.map(([employee_id, code, name], i) => ({
  employee_id, code, name, late: i + 1, late_minutes: (i + 1) * 12, early_leave: i, early_minutes: i * 10, half_day: 0, absent: i, unmarked: 0,
  days: [{ date: '2026-12-03', status: 'late', shift: 'DAY', clock_in_at: '2026-12-03T03:12:00+00:00', clock_out_at: '2026-12-03T11:00:00+00:00', late_minutes: 12, early_minutes: 0 }],
}))
const COMMISSION_ROWS = PEOPLE.map(([employee_id, code, name], i) => ({ employee_id, code, name, user_id: `u-${i + 2}`, percent: '2.00', sale_count: 40 + i, sales: `${50_000 + i * 1000}.00`, returns: '1000.00', net: `${49_000 + i * 1000}.00`, commission: `${980 + i * 20}.00` }))
const TOTALS = { sales: '153000.00', returns: '3000.00', net: '150000.00', commission: '3000.00' }

export default async ({ page, canvas, shot, expect }) => {
  page.setDefaultTimeout(8_000)
  const backend = await mockAppDesigns(page, {
    target: SUMMARY,
    also: [LATE, COMMISSION],
    permissions: ['hr.view', 'attendance.view', 'payroll.view'],
    answers: {
      'GET /hr/attendance/summary': () => envelope(SUMMARY_ROWS),
      'GET /hr/reports/late-absence': () => envelope(LATE_ROWS),
      'GET /hr/commission': () => envelope(COMMISSION_ROWS, { totals: TOTALS }),
    },
  })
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
      await shot(`fail-${name.replace(/[^a-z0-9]+/gi, '-')}`).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const table = (where) => where.getByRole('table').first()
  const heads = (where = page) => table(where).getByRole('columnheader').allTextContents()
  const row = async (where, n) => (await table(where).locator('tbody > tr').nth(n).locator('> td').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
  const column = (name) => table(canvas).getByRole('columnheader', { name, exact: true })
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  /** Where the page's title, labels, inputs, buttons and cells stand, from the corner of the page's own area. */
  const lookOf = () =>
    page.locator('main').first().evaluate((box) => {
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      return [...box.querySelectorAll('h1, h1 + p, label, input, button, [role="combobox"], [role="tab"], a, th, td')].filter((el) => el.getClientRects().length > 0).map((el) => {
        const r = el.getBoundingClientRect()
        return `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 20)} @${round(r.x - corner.x)},${round(r.y - corner.y)} ${round(r.width)}x${round(r.height)}`
      })
    })
  const same = (a, b, what) => {
    const differs = a.filter((piece, i) => piece !== b[i])
    if (a.length !== b.length || differs.length) throw new Error(`${what}: ${a.length} → ${b.length} pieces; first that differ: ${differs.slice(0, 3).join(' | ')} → ${b.filter((piece, i) => piece !== a[i]).slice(0, 3).join(' | ')}`)
  }
  const publish = async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: /^Publish/ }).last().click()
  }
  const design = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Design this page' }).click()
  }
  const liveOf = (id) => (id === SUMMARY ? backend.liveVersion : (backend.others[id]?.liveVersion ?? 0))

  const PAGES = [
    { id: SUMMARY, at: '/admin/hr/attendance/summary', there: 'Rahim Uddin' },
    { id: LATE, at: '/admin/hr/attendance/late', there: 'Rahim Uddin' },
    { id: COMMISSION, at: '/admin/hr/commission', there: 'Rahim Uddin' },
  ]
  const arrive = async (p, query = '') => {
    await page.goto(`${p.at}${query}`)
    await expect(table(page).getByText(p.there).first()).toBeVisible({ timeout: 40_000 })
  }
  const onCanvas = async (p) => expect(table(canvas).getByText(p.there).first()).toBeVisible({ timeout: 40_000 })

  for (const p of PAGES) {
    const short = p.id.split('.').slice(1).join('-')
    let original, columns, first

    await step(`${short}: as it was built`, async () => {
      await arrive(p)
      await page.waitForTimeout(300)
      original = await lookOf()
      columns = await heads()
      first = await row(page, 0)
      console.log(`     ${short}: ${columns.join(' | ')}`)
      await shot(`${short}-1-original`)
      if (asked.includes(p.id)) throw new Error('a design was asked for, and there is none')
    })

    await step(`${short}: the canvas shows the same columns and rows`, async () => {
      await design()
      await onCanvas(p)
      await expect(canvas.locator('.b-app-part')).toHaveCount(4)
      expect(await heads(canvas)).toEqual(columns)
      expect(await row(canvas, 0)).toEqual(first)
      await shot(`${short}-2-canvas`)
    })

    await step(`${short}: the starting design live looks the same`, async () => {
      await publish()
      await expect.poll(() => liveOf(p.id)).toBe(1)
      await arrive(p)
      await expect(page.locator('.b-app-part')).toHaveCount(4)
      await page.waitForTimeout(300)
      await shot(`${short}-3-live`)
      same(original, await lookOf(), 'live')
    })

    await step(`${short}: on a tablet and a phone the page is not wider than the screen`, async () => {
      try {
        for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
          await page.setViewportSize({ width, height })
          await expect(table(page).getByText(p.there).first()).toBeVisible()
          await page.waitForTimeout(300)
          const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          await shot(`${short}-4-${name}`)
          if (wider > 0) throw new Error(`${name}: ${wider}px wider than the screen`)
        }
      } finally {
        await page.setViewportSize({ width: 1600, height: 1000 })
      }
    })
  }

  await step('summary: a column left out and one renamed; the employee stays; the download holds every column', async () => {
    const p = PAGES[0]
    await page.goto(`/admin/storefront/builder/${APP_DOC_ID}`)
    await onCanvas(p)
    // An item picked before stays open in the list on the right: the words of the lowest one are those of the last pick.
    await pick(column('Present'), 'Present')
    await page.getByRole('textbox', { name: 'Words', exact: true }).last().fill('Days in')
    await expect(column('Days in')).toBeVisible()
    await pick(column('Absent'), 'Absent')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(column('Absent')).toHaveCount(0)
    await pick(column('Employee'), 'Employee')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(page.getByText(/needs Employee, so it stays/).first()).toBeVisible()
    await page.waitForTimeout(300)
    await shot('summary-5-designed')
    await publish()
    await expect.poll(() => backend.liveVersion).toBe(2)
    await arrive(p)
    const now = await heads()
    if (now.includes('Absent') || !now.includes('Days in') || now[0] !== 'Employee') throw new Error(`columns: ${now.join(' | ')}`)
    const cells = await row(page, 0)
    if (cells.length !== now.length) throw new Error(`${now.length} columns, ${cells.length} cells in a row`)
    await shot('summary-6-live')
    // The file is the report's data, not its look: every column, under its own name.
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download/ }).click()])
    const csv = readFileSync(await download.path(), 'utf8')
    const header = csv.split('\r\n')[0]
    if (!header.includes('Absent') || !header.includes('Present') || csv.split('\r\n').filter(Boolean).length !== PEOPLE.length + 1) throw new Error(`download: ${header}`)
  })

  await step('summary: dark, Bangla, a broken design and ?original=1', async () => {
    const p = PAGES[0]
    await arrive(p)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.waitForTimeout(300)
    await shot('summary-7-dark')
    await page.evaluate(() => document.documentElement.classList.remove('dark'))
    backend.locale = 'bn'
    try {
      await page.reload()
      // Words without Bangla stay as written; the page's own follow the language.
      await expect(page.getByRole('columnheader', { name: 'Days in', exact: true })).toBeVisible({ timeout: 40_000 })
      await shot('summary-8-bangla')
    } finally {
      backend.locale = 'en'
    }
    for (const how of ['broken', 'original']) {
      backend.broken = how === 'broken'
      try {
        await arrive(p, how === 'original' ? '?original=1' : '')
        const now = await heads()
        if (!now.includes('Absent') || !now.includes('Present')) throw new Error(`${how}: ${now.join(' | ')}`)
        if (await page.locator('.b-app-part').count()) throw new Error(`${how}: drawn by the design`)
      } finally {
        backend.broken = false
      }
    }
  })

  await step('late: with a design live a row still opens to its days', async () => {
    const p = PAGES[1]
    await arrive(p)
    await page.getByRole('button', { name: /Rahim Uddin/ }).first().click()
    await expect(page.getByRole('table', { name: 'Rahim Uddin' })).toBeVisible()
    await expect(page.getByRole('table', { name: 'Rahim Uddin' }).getByRole('columnheader')).toHaveCount(5)
    await shot('late-5-open')
  })

  await step('commission: a column left out leaves the row of totals too', async () => {
    const p = PAGES[2]
    await arrive(p)
    await design()
    await onCanvas(p)
    await pick(column('Returned'), 'Returned')
    await bar.getByRole('button', { name: /remove/i }).click()
    await expect(column('Returned')).toHaveCount(0)
    await publish()
    await expect.poll(() => liveOf(COMMISSION)).toBe(2)
    await arrive(p)
    const now = await heads()
    const totals = (await page.getByTestId('commission-totals').locator('> td').allInnerTexts()).map((s) => s.trim())
    await shot('commission-5-live')
    if (now.includes('Returned') || totals.length !== now.length) throw new Error(`${now.join(' | ')} → totals ${totals.join(' | ')}`)
    // Each total stands under its own column.
    const at = async (locator) => Math.round((await locator.boundingBox()).x)
    const net = now.indexOf('Net')
    if ((await at(page.getByRole('columnheader').nth(net))) !== (await at(page.getByTestId('commission-totals').locator('> td').nth(net)))) throw new Error('a total stands under another column')
  })

  const refused = [...new Set(backend.refused)]
  if (refused.length) console.log(`refused: ${refused.join(' | ')}`)
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
