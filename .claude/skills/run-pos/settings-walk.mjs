// What the walks of the settings pages share (scenarios/app-design-settings*.mjs): the moves in the editor,
// how a page is measured, and the steps every page goes through.
import { partsOf } from './app-design-mock.mjs'

/**
 * `pages`: `id` of the design, `short` name, address `at`, number of `parts`, what is `there` once it shows,
 * the `work` a person does on it and what it `sends`. `slack`: how far to the side its columns may stand (they are parts of the row in %). The first is the `target` of mockAppDesigns.
 */
export function settingsWalk({ page, canvas, shot, expect, backend, state, sent, saved, pages }) {
  const start = structuredClone(saved)
  const asked = []
  page.on('request', (request) => {
    const id = /\/api\/v1\/app-designs\/([^?]+)/.exec(request.url())?.[1]
    if (id) asked.push(id)
  })

  const failed = []
  const only = process.env.ONLY
  const step = async (name, fn) => {
    if (only && !name.startsWith(only)) return
    try {
      await fn()
      console.log(`ok   ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`)
      await shot(`fail-${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}`).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
      await page.emulateMedia({ media: 'screen' }).catch(() => {})
      await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {})
    }
  }
  const bar = page.getByTestId('mini-toolbar')
  const words = page.getByRole('textbox', { name: 'Words', exact: true }).last()
  const panel = async (name) => {
    const button = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  }
  const layer = (part) => page.locator(`[data-layer-id="p-${part}"]`)
  // A click on the canvas reaches the editor by message: wait until its toolbar names what was picked.
  const pick = async (target, name) => {
    await target.click()
    await expect(bar.getByText(name, { exact: true })).toBeVisible()
  }
  const remove = () => bar.getByRole('button', { name: /remove/i }).click()
  const takeOff = async (part, name) => {
    await layer(part).click()
    await layer(part).press('Delete')
    await page.getByRole('alertdialog', { name: `Take “${name}” off the page?` }).getByRole('button', { name: 'Delete' }).click()
    await expect(canvas.locator(`[data-b="p-${part}"], #p-${part}`)).toHaveCount(0)
  }
  const cannotGo = async (part, name) => {
    await layer(part).click()
    await layer(part).press('Delete')
    await expect(page.getByText(`The page needs ${name}, so it cannot be deleted`).first()).toBeVisible()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  }
  /** Where the page's headings, labels, inputs, buttons, links and cells stand, from the corner of the page's own area (without the unseen input under a switch and list under a select, which are there inside a form only). */
  const lookOf = () =>
    page.locator('main').first().evaluate((box) => {
      const corner = box.getBoundingClientRect()
      const round = (n) => Math.round(n * 2) / 2
      return [...box.querySelectorAll('h1, h1 + p, h2, label, input:not([aria-hidden="true"]), button, [role="combobox"], [role="tab"], a, th, td, caption, dt, dd')].filter((el) => el.getClientRects().length > 0).map((el) => {
        const r = el.getBoundingClientRect()
        const own = el.cloneNode(true)
        for (const unseen of own.querySelectorAll('select[aria-hidden="true"]')) unseen.remove()
        return { name: `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') ?? own.textContent ?? '').trim().slice(0, 20)}`, x: round(r.x - corner.x), y: round(r.y - corner.y), w: round(r.width), h: round(r.height) }
      })
    })
  /** `slack`: how far to the side a piece may stand, and how much wider or narrower it may be. Never higher or lower. */
  const same = (a, b, what, slack = 0) => {
    const said = (p) => (p ? `${p.name} @${p.x},${p.y} ${p.w}x${p.h}` : 'nothing')
    const differs = a.map((p, i) => [p, b[i]]).filter(([p, q]) => !q || p.name !== q.name || Math.abs(p.x - q.x) > slack || Math.abs(p.w - q.w) > slack || p.y !== q.y || p.h !== q.h)
    if (a.length !== b.length || differs.length) throw new Error(`${what}: ${a.length} → ${b.length} pieces; first that differ: ${differs.slice(0, 3).map(([p, q]) => `${said(p)} → ${said(q)}`).join(' | ')}`)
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

  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const input = (name) => page.locator(`input[name="${name}"]`)
  const choose = async (box, option) => {
    await box.click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  const designOf = (p) => (p === pages[0] ? backend : backend.others[p.id])
  const liveOf = (p) => designOf(p)?.liveVersion ?? 0
  const field = (p, part, id) => partsOf(designOf(p).content).find((e) => e.props.part === `${p.id}:${part}`).props.fields.find((f) => f.id === id)
  const reset = () => {
    Object.assign(saved, structuredClone(start))
    state.wrong = null
    sent.length = 0
  }
  const arrive = async (p, more = '') => {
    await page.goto(`${p.at}${more}`)
    await expect(p.there(page).first()).toBeVisible({ timeout: 40_000 })
  }
  const onCanvas = async (p) => expect(p.there(canvas).first()).toBeVisible({ timeout: 40_000 })
  const edit = async (p) => {
    await page.goto(`/admin/storefront/builder/${designOf(p).id}`)
    await onCanvas(p)
  }
  /** The page's own work done on it, and what the server got: always the same, whatever its design. */
  const works = async (p) => {
    reset()
    await arrive(p)
    await p.work()
    await expect.poll(() => sent).toEqual(p.sends)
    reset()
  }
  const goLive = async (p) => {
    const before = liveOf(p)
    await publish()
    await expect.poll(() => liveOf(p)).toBe(before + 1)
  }
  /** The server refuses what is sent. */
  const refused = async (wrong, press) => {
    state.wrong = Object.fromEntries(Object.entries(wrong).map(([name, text]) => [name, [text]]))
    await press()
    for (const text of Object.values(wrong)) await expect(page.getByText(text).first()).toBeVisible()
  }
  const described = async (control, text) => expect(control).toHaveAccessibleDescription(new RegExp(text.replaceAll('.', '\\.')))

  /** Each page as it was built, on the canvas and with its starting design live. */
  const asBuilt = async () => {
    for (const p of pages) {
      await step(`${p.short}: as it was built, and what it sends`, async () => {
        reset()
        await arrive(p)
        await page.waitForTimeout(300)
        p.original = await lookOf()
        await shot(`${p.short}-1-original`)
        await works(p)
        if (asked.includes(p.id)) throw new Error('a design was asked for, and there is none')
      })

      await step(`${p.short}: the canvas shows the page; its starting design live looks and sends the same`, async () => {
        await arrive(p)
        await design()
        await onCanvas(p)
        await expect(canvas.locator('.b-app-part')).toHaveCount(p.parts)
        await shot(`${p.short}-2-canvas`)
        await goLive(p)
        await arrive(p)
        await expect(page.locator('.b-app-part')).toHaveCount(p.parts)
        await page.waitForTimeout(300)
        same(p.original, await lookOf(), 'live', p.slack)
        await works(p)
      })
    }
  }

  /** Each page, as designed by now, on other screens, in Bangla, and without its design. */
  const onScreens = async () => {
    for (const p of pages) {
      await step(`${p.short}: on a tablet and a phone not wider than the screen; dark and Bangla; a broken design and ?original=1`, async () => {
        try {
          for (const [name, width, height] of [['tablet', 820, 1100], ['phone', 390, 844]]) {
            await page.setViewportSize({ width, height })
            await arrive(p)
            await page.waitForTimeout(200)
            const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
            await shot(`${p.short}-8-${name}`)
            if (wider > 0) throw new Error(`${p.short} ${name}: ${wider}px wider than the screen`)
          }
        } finally {
          await page.setViewportSize({ width: 1600, height: 1000 })
        }
        backend.locale = 'bn'
        try {
          await page.goto(p.at)
          await expect(page.locator('.b-app-part')).toHaveCount(p.parts)
          await page.waitForTimeout(400)
          await page.evaluate(() => document.documentElement.classList.add('dark'))
          await expect(page.locator('main').getByRole('heading').filter({ hasText: /[\u0980-\u09ff]/ }).first()).toBeVisible()
          await shot(`${p.short}-9-dark-bangla`)
        } finally {
          backend.locale = 'en'
        }
        for (const how of ['broken', 'original']) {
          backend.broken = how === 'broken'
          try {
            await arrive(p, how === 'original' ? '?original=1' : '')
            await page.waitForTimeout(300)
            same(p.original, await lookOf(), `${p.short} ${how}`)
          } finally {
            backend.broken = false
          }
        }
      })
    }
  }

  const finish = () => {
    const denied = [...new Set(backend.refused)]
    if (denied.length) console.log(`refused: ${denied.join(' | ')}`)
    if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
  }
  return { step, bar, words, panel, layer, pick, remove, takeOff, cannotGo, publish, button, input, choose, designOf, liveOf, field, reset, arrive, edit, works, goLive, refused, described, asBuilt, onScreens, finish }
}
