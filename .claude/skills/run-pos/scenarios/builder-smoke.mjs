// Store builder smoke (R2): the round-2 audit walk plus the layout checks jsdom can't see.
// Run before each page-builder commit:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/builder-smoke.mjs
// Every step runs even if an earlier one failed; failed steps get a `fail-<step>.png` and the
// scenario fails at the end with the list.
import { DOC_ID, MEDIA, elementTypes, mockBuilder } from '../builder-mock.mjs'

const HEADING = 'Fresh sweets every morning'
const TEXT = 'Baked by hand since 1998.'
const BUTTON = 'Order now'

// Every element type in the saved draft, all sections (elementTypes reads the first one only).
const allNodes = (b) => b.content.sections.flatMap((s) => s.columns.flatMap((c) => c.elements))
const allTypes = (b) => allNodes(b).map((e) => e.type)

const overlaps = (a, b) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1

export default async ({ page, canvas, shot, expect, mod }) => {
  const backend = await mockBuilder(page)
  // R14: when the command box's code was first fetched (the editor fetches it while idle, before any Ctrl+K).
  let commandBoxFetched = false
  page.on('request', (r) => { if (/command-box/.test(r.url())) commandBoxFetched = true })
  const failed = []
  const step = async (name, fn) => {
    try {
      await fn()
      console.log(`ok   ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`)
      await shot(`fail-${name}`).catch(() => {})
    }
    await page.keyboard.press('Escape').catch(() => {})
  }
  const panel = async (name) => {
    const b = page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name, exact: true })
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click()
  }
  const heading = () => canvas.getByRole('heading', { name: HEADING }).first()
  const text = () => canvas.getByText(TEXT).first()
  const button = () => canvas.getByText(BUTTON).first()
  // The floating toolbar must not sit on any of `others` (page coordinates; boxes of the canvas
  // items as drawn, scale included).
  const toolbarClearOf = async (others) => {
    await page.waitForTimeout(400) // the toolbar follows the canvas' next rects report
    const bar = await page.locator('[data-testid="mini-toolbar"], [data-testid="group-toolbar"]').first().boundingBox()
    if (!bar) throw new Error('no toolbar')
    for (const [name, locator] of Object.entries(others)) {
      const box = await locator.boundingBox()
      if (box && overlaps(bar, box)) throw new Error(`toolbar (${Math.round(bar.x)},${Math.round(bar.y)} ${Math.round(bar.width)}×${Math.round(bar.height)}) covers ${name}`)
    }
  }
  // Every item (node with no node inside) of the page's nth section, as `toolbarClearOf` takes them.
  // Where an item's words are drawn (a button: its whole box), in page pixels.
  const wordsOf = async (locator) => {
    const box = await locator.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      const k = el.tagName === 'A' || el.querySelector('a') ? el.getBoundingClientRect() : r.getBoundingClientRect()
      return { x: k.x, y: k.y, width: k.width, height: k.height }
    })
    const frame = await page.getByTestId('builder-canvas').boundingBox()
    const scale = frame.width / (await canvas.locator('html').evaluate(() => window.innerWidth))
    return { x: frame.x + box.x * scale, y: frame.y + box.y * scale, width: box.width * scale, height: box.height * scale }
  }
  const itemsOfSection = async (n) => {
    const items = canvas.locator('[data-b^="s_"]').nth(n).locator('[data-b]:not(:has([data-b]))')
    const count = await items.count()
    if (count === 0) throw new Error(`section ${n} has no items`)
    return Object.fromEntries(Array.from({ length: count }, (_, i) => [`item ${i + 1} of section ${n + 1}`, items.nth(i)]))
  }
  // Every item (node with no node inside) on the page but the one with this id.
  const itemsBut = async (id) => {
    const items = canvas.locator(`[data-b]:not(:has([data-b])):not([data-b="${id}"])`)
    const count = await items.count()
    return Object.fromEntries(await Promise.all(Array.from({ length: count }, async (_, i) => [`item ${await items.nth(i).getAttribute('data-b')}`, items.nth(i)])))
  }
  // R20 (G28): every item's own words fit on one line (hints under an item and shortcuts are left out).
  const menuOneLine = async (menu, label) => {
    const wrapped = await menu.evaluate((m) =>
      [...m.querySelectorAll('[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]')]
        .filter((item) => {
          const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent.trim() || n.parentElement.closest('[data-slot="dropdown-menu-shortcut"], .text-muted-foreground, .text-xs')) continue
            const r = document.createRange()
            r.selectNodeContents(n)
            if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) return true
          }
          return false
        })
        .map((item) => item.innerText.replace(/\s+/g, ' ')),
    )
    if (wrapped.length) throw new Error(`${label}: items on more than one line: ${wrapped.join(' | ')}`)
  }
  // An open menu shows every item in full: nothing cut off on the right (G9).
  const menuNotClipped = async (menu) => {
    const clipped = await menu.evaluate((m) => [...m.querySelectorAll('[role="menuitem"]')].filter((i) => i.scrollWidth > i.clientWidth + 1).map((i) => i.textContent))
    if (clipped.length) throw new Error(`menu items cut off: ${clipped.join(' | ')}`)
  }

  await page.goto(`/admin/storefront/builder/${DOC_ID}`)
  await expect(heading()).toBeVisible({ timeout: 30_000 })
  await shot('smoke-01-editor')

  // Toolbar placement (G10, G11, R1, R5).
  await step('toolbar-heading', async () => {
    await heading().click()
    await toolbarClearOf({ text: text(), button: button() })
  })
  await step('toolbar-text', async () => {
    await text().click()
    await toolbarClearOf({ heading: heading(), button: button() })
  })
  await step('toolbar-button', async () => {
    await button().click()
    await toolbarClearOf({ heading: heading(), text: text() })
  })
  await step('laptop-window', async () => {
    // R18 (G26): on a 1366 × 768 laptop the toolbar of each item of the first section (the first heading
    // included: no room above it) keeps off the other items' words, so a click on them selects them.
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.reload()
    await expect(canvas.getByRole('heading').first()).toBeVisible({ timeout: 30_000 })
    const items = Object.values(await itemsOfSection(0))
    // Each item's words: its text nodes only (a button: its whole box), in page pixels.
    const frame = await page.getByTestId('builder-canvas').boundingBox()
    const scale = frame.width / (await canvas.locator('html').evaluate(() => window.innerWidth))
    const inkOf = async (item) => {
      const rects = await item.evaluate((el) => {
        if (el.tagName === 'A' || el.querySelector('a')) { const k = (el.querySelector('a') ?? el).getBoundingClientRect(); return [{ x: k.x, y: k.y, w: k.width, h: k.height }] }
        const out = []
        const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.data.trim()) continue
          const r = el.ownerDocument.createRange()
          r.selectNodeContents(n)
          for (const k of r.getClientRects()) out.push({ x: k.x, y: k.y, w: k.width, h: k.height })
        }
        return out
      })
      return rects.map((k) => ({ x: frame.x + k.x * scale, y: frame.y + k.y * scale, width: k.w * scale, height: k.h * scale }))
    }
    await items[0].click({ position: { x: 4, y: 4 } })
    for (let i = 0; i < items.length; i++) {
      await page.waitForTimeout(400)
      const bar = await page.getByTestId('mini-toolbar').boundingBox()
      if (!bar) throw new Error(`no toolbar for item ${i + 1}`)
      for (let j = 0; j < items.length; j++) {
        if (j !== i && (await inkOf(items[j])).some((words) => overlaps(bar, words))) throw new Error(`toolbar of item ${i + 1} (${Math.round(bar.x)},${Math.round(bar.y)}) covers the words of item ${j + 1}`)
      }
      if (i === 0) await shot('smoke-12-laptop-heading')
      await page.keyboard.press('ArrowDown')
    }
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.reload()
    await expect(heading()).toBeVisible({ timeout: 30_000 })
  })
  // R7 (G14): the top heading's words fill its top row (narrower frame, or a long heading).
  for (const device of ['Tablet', 'Mobile']) {
    await step(`toolbar-heading-${device.toLowerCase()}`, async () => {
      await page.getByRole('button', { name: new RegExp(device) }).first().click()
      await page.waitForTimeout(600)
      await heading().click()
      await toolbarClearOf({ text: text(), button: button() })
    })
  }
  await page.getByRole('button', { name: /Desktop/ }).first().click()
  await step('toolbar-long-heading', async () => {
    await heading().click()
    const field = page.getByRole('textbox', { name: 'Heading text' }).first()
    await field.fill(`${HEADING}, baked by hand with ghee, jaggery and cardamom from our own kitchen in Old Dhaka since nineteen ninety-eight`)
    await toolbarClearOf({ text: text(), button: button() })
    await field.fill(HEADING)
    await expect(canvas.getByRole('heading', { name: HEADING, exact: true })).toBeVisible()
  })

  await step('format-bar', async () => {
    await text().dblclick()
    await expect(canvas.locator('[contenteditable="true"]')).toHaveCount(1)
    // R10 (G18): the format bar sits clear of the heading's words and the button.
    await page.waitForTimeout(300)
    const fbar = await canvas.getByTestId('canvas-format-bar').boundingBox()
    if (!fbar) throw new Error('no format bar')
    for (const [name, locator] of Object.entries({ heading: heading(), button: button() })) {
      if (overlaps(fbar, await wordsOf(locator))) throw new Error(`format bar (${Math.round(fbar.x)},${Math.round(fbar.y)}) covers ${name}`)
    }
    await page.keyboard.press('Escape') // nothing typed: no change
  })
  await step('link-key', async () => {
    // R16 (G24): Ctrl+K in the text being edited opens the link box, as the format bar's Link button does.
    const savedHtml = () => backend.content.sections[0].columns[0].elements.find((e) => e.type === 'text')?.props?.html ?? ''
    const before = savedHtml()
    await text().dblclick()
    const editable = canvas.locator('[contenteditable="true"]')
    await expect(editable).toHaveCount(1)
    await editable.evaluate((el) => {
      const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = n.data.indexOf('hand')
        if (i < 0) continue
        const range = el.ownerDocument.createRange()
        range.setStart(n, i)
        range.setEnd(n, i + 4)
        el.ownerDocument.getSelection().removeAllRanges()
        el.ownerDocument.getSelection().addRange(range)
        return
      }
    })
    await page.keyboard.press(`${mod}+k`)
    // The box takes the focus about 70 ms after Ctrl+K (its code is fetched while the editor is idle); keys
    // pressed before that are held off, so the selected words stay as they are.
    await expect(page.getByRole('textbox', { name: 'Link address' })).toBeFocused({ timeout: 1000 })
    await expect(editable).toHaveJSProperty('innerHTML', '<p>Baked by hand since 1998.</p>')
    await page.keyboard.type('/shop', { delay: 40 })
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(editable).toHaveJSProperty('innerHTML', '<p>Baked by <a href="/shop">hand</a> since 1998.</p>')
    await page.keyboard.press('Escape')
    await expect.poll(savedHtml, { timeout: 10_000 }).toContain('<a href="/shop">hand</a>')
    await shot('smoke-11-link-key')
    await page.keyboard.press(`${mod}+z`)
    await expect.poll(savedHtml, { timeout: 10_000 }).toBe(before)
  })

  // Right-click menus (PB3, PB9) and Duplicate all.
  await step('menu-single', async () => {
    await text().click({ button: 'right' })
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await menuNotClipped(menu)
  })
  // R20 (G28): the ⋯ menus opened from small icon buttons are as wide as their items.
  await step('menus-one-line', async () => {
    const open = async (trigger, label) => {
      await trigger.click()
      const menu = page.getByRole('menu').last()
      await expect(menu).toBeVisible()
      await menuOneLine(menu, label)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
    }
    await heading().click()
    await open(page.getByTestId('mini-toolbar').getByRole('button', { name: /More actions/ }), 'toolbar ⋯')
    await button().click({ modifiers: [mod] })
    await expect(page.getByTestId('group-toolbar').getByTestId('selected-count')).toHaveText('2 selected')
    await open(page.getByTestId('group-toolbar').getByRole('button', { name: /More/ }), 'group toolbar ⋯')
    await panel('Layers')
    await open(page.getByTestId(/^layer-e_/).first().getByRole('button', { name: /More actions/ }), 'Layers item ⋯')
    await open(page.getByTestId(/^layer-s_/).first().getByRole('button', { name: /More actions/ }), 'Layers section ⋯')
    await open(page.getByRole('button', { name: 'More page actions', exact: true }), 'top bar More')
    await panel('Add')
  })
  // R21 (G29): the Link field searches by any word; Enter picks the first match; Ctrl+Z takes it back.
  await step('link-search', async () => {
    const link = () => allNodes(backend).find((e) => e.type === 'button')?.props?.link?.url
    await button().click({ position: { x: 8, y: 6 } })
    const opens = page.getByTestId('inspector-panel').getByRole('combobox', { name: 'Opens' })
    await expect(opens).toHaveText(/All products/)
    await opens.click()
    const search = page.getByRole('combobox', { name: 'Search pages, categories, posts…' })
    await expect(search).toBeFocused()
    await page.keyboard.type('chat') // a word inside "WhatsApp chat", and the group "Chat or call"
    await expect(page.getByRole('listbox').getByRole('option')).toHaveText([/WhatsApp chat/, /Messenger chat/, /Call us/])
    await search.fill('checkout')
    await page.keyboard.press('Enter')
    await expect(opens).toHaveText(/Checkout/)
    await expect.poll(link, { timeout: 10_000 }).toBe('/checkout')
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press(`${mod}+z`)
    await expect.poll(link, { timeout: 10_000 }).toBe('/shop')
  })
  // R22 (G30): Paste style that can't be used says why, under its name (one item, and the group's).
  await step('paste-style-reason', async () => {
    await button().click({ button: 'right' })
    await page.getByRole('menu').getByRole('menuitem', { name: 'Copy style', exact: true }).click()
    await heading().click()
    await page.getByTestId('mini-toolbar').getByRole('button', { name: /More actions/ }).click()
    let menu = page.getByRole('menu').last()
    const paste = menu.getByRole('menuitem', { name: /^Paste style/ })
    await expect(paste).toBeDisabled()
    await expect(paste).toContainText('The copied style is from a button, so it can’t go on a heading.')
    await menuOneLine(menu, 'toolbar ⋯ with a reason')
    await shot('smoke-paste-style-reason')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await text().click({ modifiers: [mod], position: { x: 12, y: 4 } })
    await expect(page.getByTestId('group-toolbar').getByTestId('selected-count')).toHaveText('2 selected')
    await page.getByTestId('group-toolbar').getByRole('button', { name: /More/ }).click()
    menu = page.getByRole('menu').last()
    const all = menu.getByRole('menuitem', { name: /^Paste style to all/ })
    await expect(all).toBeDisabled()
    await expect(all).toContainText('The copied style is from a button, so it doesn’t fit any of the selected items.')
  })
  await step('menu-group-duplicate', async () => {
    await button().click()
    await heading().click({ modifiers: [mod] })
    await expect(page.getByTestId('group-toolbar').getByTestId('selected-count')).toHaveText('2 selected')
    await button().click({ button: 'right' })
    const menu = page.getByRole('menu', { name: '2 selected items: actions' })
    await expect(menu).toBeVisible()
    await menuNotClipped(menu)
    await menu.getByRole('menuitem', { name: /^Duplicate all/ }).click()
    await expect.poll(() => elementTypes(backend).length, { timeout: 10_000 }).toBe(5)
    await toolbarClearOf({ 'the original heading': heading(), 'the original button': button(), text: text() })
    await shot('smoke-02-after-duplicate')
  })

  // The audit walk.
  await step('add-search', async () => {
    await panel('Add')
    await page.getByPlaceholder('Search elements').fill('div')
    await expect(page.getByRole('button', { name: 'Add Divider' })).toBeVisible()
    // R17 (G25): the command box's words too — a Bangla name, an everyday word.
    await page.getByPlaceholder('Search elements').fill('ছবি')
    await expect(page.getByRole('button', { name: 'Add Image' }).first()).toBeVisible()
    await page.getByPlaceholder('Search elements').fill('separator')
    await expect(page.getByRole('button', { name: 'Add Divider' }).first()).toBeVisible()
    await page.getByPlaceholder('Search elements').fill('')
  })
  await step('add-by-click', async () => {
    await heading().click()
    await panel('Add')
    await page.getByRole('button', { name: 'Add Divider' }).first().click()
    await expect.poll(() => elementTypes(backend).join(','), { timeout: 10_000 }).toContain('divider')
    // R12 (G20): the thin Divider's toolbar stays above but clear of the heading's words (and the text below).
    await page.waitForTimeout(500)
    const bar = await page.getByTestId('mini-toolbar').boundingBox()
    if (!bar) throw new Error('no toolbar on the new Divider')
    for (const [name, locator] of Object.entries({ heading: heading(), text: text() })) {
      if (overlaps(bar, await wordsOf(locator))) throw new Error(`Divider toolbar (${Math.round(bar.x)},${Math.round(bar.y)}) covers the ${name}'s words`)
    }
  })
  await step('add-by-drag', async () => {
    await panel('Add')
    const from = await page.getByRole('button', { name: 'Add Spacer' }).first().boundingBox()
    const to = await page.getByTestId('builder-canvas').boundingBox()
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y + 20, { steps: 5 })
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 100, { steps: 15 })
    await page.mouse.up()
    await expect.poll(() => allTypes(backend).join(','), { timeout: 10_000 }).toContain('spacer')
  })
  await step('inspector-edit', async () => {
    await heading().click()
    await page.getByRole('textbox', { name: 'Heading text' }).first().fill('Fresh sweets, every single morning')
    await expect(canvas.getByRole('heading', { name: 'Fresh sweets, every single morning' }).first()).toBeVisible()
  })
  await step('undo-redo', async () => {
    await page.keyboard.press(`${mod}+z`)
    await expect(canvas.getByRole('heading', { name: 'Fresh sweets, every single morning' })).toHaveCount(0)
    await page.keyboard.press(`${mod}+Shift+z`)
    await expect(canvas.getByRole('heading', { name: 'Fresh sweets, every single morning' }).first()).toBeVisible()
  })
  // R9 (G17): Esc finishes editing on the page and keeps the typing; Ctrl+Z takes it back.
  await step('edit-on-page-esc', async () => {
    const story = () => allNodes(backend).find((e) => e.type === 'text' && e.props.html.includes('1998'))?.props.html
    await text().dblclick()
    await expect(canvas.locator('[contenteditable="true"]')).toHaveCount(1)
    await page.keyboard.press('End')
    await page.keyboard.type(' Fresh daily.')
    await page.keyboard.press('Escape')
    await expect.poll(story, { timeout: 10_000 }).toContain('Fresh daily.')
    await expect(canvas.locator('[contenteditable="true"]')).toHaveCount(0)
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press(`${mod}+z`)
    await expect.poll(story, { timeout: 10_000 }).not.toContain('Fresh daily.')
  })
  // R19 (G27): Alt+↑ / Alt+↓ on the page move the selected item one place (focus on the page); Ctrl+Z takes it back.
  await step('alt-move', async () => {
    const t = await text().evaluate((el) => el.closest('[data-b]').dataset.b)
    // The text's place among the items of its column (earlier steps added some above it).
    const place = () => canvas.locator(`[data-b="${t}"]`).evaluate((el) => [...el.parentElement.closest('[data-b]').querySelectorAll('[data-b]')].filter((n) => n.parentElement.closest('[data-b]') === el.parentElement.closest('[data-b]')).findIndex((n) => n === el))
    const before = await place()
    if (before < 1) throw new Error(`the text is item ${before} of its column; it needs one above it`)
    // A click on the text selected already would start editing it (the step above left it selected).
    // Then on the text's first words: the heading's toolbar sits over the middle of the text's row.
    await canvas.getByRole('heading').first().click()
    await text().click({ position: { x: 12, y: 4 } })
    await expect(page.getByTestId('mini-toolbar')).toContainText('Text') // the canvas reports the click by message
    await page.keyboard.press('Alt+ArrowUp')
    await expect.poll(place, { timeout: 10_000 }).toBe(before - 1)
    if ((await page.getByTestId('mini-toolbar').getByText(/^Text/).count()) === 0) throw new Error('the moved text is no longer selected')
    await page.keyboard.press('ArrowDown') // a plain arrow selects, it does not move
    await page.waitForTimeout(300)
    if ((await place()) !== before - 1) throw new Error('a plain ↓ moved the text')
    await page.keyboard.press(`${mod}+z`)
    await expect.poll(place, { timeout: 10_000 }).toBe(before)
  })
  await step('style-tab', async () => {
    await canvas.getByRole('heading').first().click()
    await page.getByRole('tab', { name: 'Style' }).click()
    await expect(page.getByRole('tab', { name: 'Style' })).toHaveAttribute('aria-selected', 'true')
  })
  await step('devices', async () => {
    const width = async () => (await page.getByTestId('builder-canvas').boundingBox()).width
    const desktop = await width()
    await page.getByRole('button', { name: /Tablet/ }).first().click()
    await expect.poll(width).toBeLessThan(desktop)
    await page.getByRole('button', { name: /Mobile/ }).first().click()
    await expect.poll(width).toBeLessThan(desktop * 0.6)
    await page.getByRole('button', { name: /Desktop/ }).first().click()
    await expect.poll(width).toBe(desktop)
  })
  await step('device-hidden', async () => {
    // R15: an item set not to show on phones stays on the canvas in Mobile view, faded and tagged.
    const text = canvas.getByText('Baked by hand since 1998.').first()
    const opacity = () => text.evaluate((e) => Number(getComputedStyle(e.closest('[data-b]')).opacity))
    await text.click()
    await page.getByRole('tab', { name: 'Advanced' }).click()
    const showOnMobile = page.getByRole('button', { name: /Show on mobile/ })
    await showOnMobile.click()
    await expect.poll(() => backend.content.sections[0].columns[0].elements.find((e) => e.type === 'text')?.visibility?.mobile, { timeout: 10_000 }).toBe(false)
    await expect(page.locator('[data-testid^="device-hidden-"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Mobile view' }).click()
    await expect(text).toBeVisible()
    await expect.poll(opacity).toBeLessThan(0.5)
    await expect(page.locator('[data-testid^="device-hidden-"]')).toHaveText(['Not on phones'])
    await shot('smoke-10-device-hidden')
    await showOnMobile.click()
    await expect(page.locator('[data-testid^="device-hidden-"]')).toHaveCount(0)
    await expect.poll(opacity).toBe(1)
    await page.getByRole('button', { name: 'Desktop view' }).click()
  })
  await step('layers-section-duplicate', async () => {
    await panel('Layers')
    const before = backend.content.sections.length
    await page.getByRole('tree').getByRole('treeitem', { name: /^Section/ }).first().click()
    await page.keyboard.press(`${mod}+d`)
    await expect.poll(() => backend.content.sections.length, { timeout: 10_000 }).toBe(before + 1)
    // The copy goes right after the original (the first section), and is selected.
    await toolbarClearOf(await itemsOfSection(0))
    await shot('smoke-03-section-duplicate')
  })
  // R25 (G34): a press and drag on Layers rows off their grips (here from a row's left edge, outside its
  // buttons, where the browser would start a text selection) selects no words and moves nothing.
  await step('layers-no-text-select', async () => {
    await panel('Layers')
    const rows = page.getByRole('tree').locator('[role="treeitem"][aria-level="2"] > div.group')
    const from = await rows.nth(2).boundingBox()
    const to = await rows.nth(0).boundingBox()
    const order = allTypes(backend).join()
    await page.mouse.move(from.x + 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 12 })
    await page.mouse.up()
    expect(await page.evaluate(() => window.getSelection().toString()), 'words selected in Layers').toBe('')
    await page.waitForTimeout(600)
    expect(allTypes(backend).join(), 'a drag off the grip moved an item').toBe(order)
  })
  await step('command-box', async () => {
    // R14 (G22): its code is already here, so the first Ctrl+K opens it at once and fast typing lands in it.
    if (!commandBoxFetched) throw new Error('the command box code was not fetched before the first Ctrl+K')
    await page.waitForTimeout(500) // the canvas click of the step before has reached the editor
    await page.keyboard.press(`${mod}+k`)
    await page.keyboard.type('spacer', { delay: 30 })
    await expect(page.getByTestId('command-box')).toBeVisible()
    await expect(page.getByTestId('command-box').getByRole('combobox')).toHaveValue('spacer')
  })
  await step('shortcut-sheet', async () => {
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('?')
    await expect(page.getByTestId('shortcut-sheet')).toBeVisible()
  })
  // R3: the panels that need more of the backend (templates, media library, page list).
  await step('template-insert', async () => {
    await panel('Templates')
    await page.getByTestId('templates-panel').getByRole('button', { name: 'Insert Welcome hero' }).click()
    await expect(canvas.getByRole('heading', { name: 'Welcome to our kitchen' })).toBeVisible()
    await expect.poll(() => backend.instantiated).toContain('neutral-hero')
  })
  await step('image-from-media-library', async () => {
    await heading().click()
    await page.getByTestId('inspector-panel').getByRole('tab', { name: 'Style' }).click()
    await panel('Add')
    await page.getByPlaceholder('Search elements').fill('image')
    await page.getByRole('button', { name: 'Add Image' }).first().click()
    await expect.poll(() => allNodes(backend).some((e) => e.type === 'image'), { timeout: 10_000 }).toBe(true)
    const image = allNodes(backend).find((e) => e.type === 'image').id
    // G13 / R6: the new (empty) Image's toolbar stays off the heading above and the button below.
    await toolbarClearOf(await itemsBut(image))
    // R23 (G31): the new Image opens on its Content tab although the heading was on Style.
    await expect(page.getByTestId('inspector-panel').getByRole('tab', { name: 'Content' })).toHaveAttribute('aria-selected', 'true')
    // R24 (G32): the empty Image says "Choose a picture" on the page; a click on it opens the picker.
    const hint = canvas.locator(`[data-b="${image}"] [data-b-choose-image]`)
    await expect(hint).toHaveText('Choose a picture')
    await hint.click()
    const choose = page.getByRole('dialog', { name: 'Choose a picture' })
    await expect(choose).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(choose).toBeHidden()
    await page.getByRole('button', { name: 'Choose image' }).first().click()
    const picker = page.getByRole('dialog', { name: 'Choose an image' })
    await expect(picker.locator('img')).toHaveCount(MEDIA.length)
    await picker.getByRole('combobox').selectOption({ label: 'Shop front' })
    await expect(picker.locator('img')).toHaveCount(1)
    await picker.getByRole('button', { name: /Summer look/ }).click()
    await picker.getByRole('button', { name: 'Use image' }).click()
    await expect(canvas.locator('img[src="/favicon.svg"]')).toHaveCount(1)
    await expect.poll(() => allNodes(backend).find((e) => e.type === 'image')?.props.media_id).toBe(MEDIA[0].id)
    await toolbarClearOf(await itemsBut(image)) // now a tall picture: no room below
    await page.getByPlaceholder('Search elements').fill('')
    await shot('smoke-04-image')
  })
  // R24 (G33): an empty column says how to fill it (the new Inner row's columns); undo takes the row off again.
  await step('empty-column-hint', async () => {
    const before = allNodes(backend).length
    await panel('Add')
    await page.getByPlaceholder('Search elements').fill('inner')
    await page.getByRole('button', { name: 'Add Inner row' }).first().click()
    await expect.poll(() => allNodes(backend).some((e) => e.type === 'inner_row'), { timeout: 10_000 }).toBe(true)
    const row = allNodes(backend).find((e) => e.type === 'inner_row').id
    const column = canvas.locator(`[data-b="${row}"] .b-col:empty`).first()
    await expect.poll(() => column.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"Drag an element here, or click one in Add"')
    await shot('smoke-04b-empty-column')
    await page.keyboard.press(`${mod}+z`)
    await expect.poll(() => allNodes(backend).length, { timeout: 10_000 }).toBe(before)
    await page.getByPlaceholder('Search elements').fill('')
  })
  // R11 (G19): the mock page has no address — Preview and the phone preview say why, and Tab never
  // stops on something without a name in the editor's top bar.
  await step('disabled-buttons-named', async () => {
    const bar = page.getByRole('banner', { name: 'Editor toolbar' })
    for (const name of ['Preview draft', 'Preview on your phone']) {
      const b = bar.getByRole('button', { name, exact: true })
      await expect(b).toHaveAttribute('aria-disabled', 'true')
      await expect(b).toHaveAccessibleDescription(/store address/)
    }
    const unnamed = await bar.evaluate((el) =>
      [...el.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((x) => !x.hasAttribute('disabled') && x.offsetParent)
        // A tab stop must be a control (button, link, field or an element with a role) and have a name.
        .filter((x) => !(['BUTTON', 'A', 'INPUT'].includes(x.tagName) || x.hasAttribute('role')) || !(x.getAttribute('aria-label') || x.textContent.trim()))
        .map((x) => x.outerHTML.slice(0, 80)),
    )
    if (unnamed.length) throw new Error(`tab stops without a name: ${unnamed.join(' | ')}`)
  })
  // R8: version history on the mocked versions — list, a named copy, compare, restore.
  await step('version-history', async () => {
    await page.getByRole('banner', { name: 'Editor toolbar' }).getByRole('button', { name: 'More page actions' }).click()
    await page.getByRole('menuitem', { name: 'Version history' }).click()
    const history = page.getByRole('dialog', { name: 'Version history' })
    await expect(history.getByTestId('version-2')).toContainText('Eid sale')
    await expect(history.getByTestId('version-2')).toContainText('Live')
    await expect(history.getByTestId('checkpoint-cp-1')).toContainText('Before the Eid changes')
    await history.getByLabel('Save a named copy of your draft').fill('Smoke copy')
    await history.getByRole('button', { name: 'Save a named copy' }).click()
    await expect(history.getByText('Smoke copy')).toBeVisible()
    await shot('smoke-07-history')
    // Compare version 2 with the draft: its canvas shows version 2, the change list names the heading.
    await history.getByRole('button', { name: 'Compare version 2 with your draft' }).click()
    const compare = page.getByTestId('compare-dialog')
    await expect(page.frameLocator('iframe[title^="Before:"]').getByText('Sweets for Eid', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(compare.getByTestId('change-list')).toContainText('Sweets for Eid')
    await shot('smoke-08-compare')
    await compare.getByRole('button', { name: 'Close compare' }).click()
    await expect(compare).toBeHidden()
    // Restore version 2: the draft becomes it.
    await history.getByTestId('version-2').getByRole('button', { name: /^Restore/ }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restore', exact: true }).click()
    await expect(canvas.getByRole('heading', { name: 'Sweets for Eid' })).toBeVisible()
    await expect(canvas.getByText('Shop the Eid box')).toBeVisible()
    if (!backend.restored.includes('v-2')) throw new Error(`restore not sent: ${backend.restored.join(',') || 'none'}`)
  })
  await step('publish-dialog', async () => {
    await page.getByRole('button', { name: 'Publish' }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await shot('smoke-05-publish')
  })
  await step('tablet-window', async () => {
    // R13 (G21): a tablet-sized window opens with the left panel closed, so the canvas keeps a usable size.
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 820, height: 1180 })
    await page.reload()
    await expect(canvas.getByRole('heading').first()).toBeVisible({ timeout: 30_000 }) // version 2's heading, after the restore above
    await expect(page.getByTestId('left-panel')).toBeHidden()
    const width = (await page.getByTestId('builder-canvas').boundingBox()).width
    if (width < 380) throw new Error(`canvas only ${Math.round(width)} px wide at 820 px`)
    await page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name: 'Layers', exact: true }).click()
    await expect(page.getByTestId('left-panel')).toBeVisible()
    await shot('smoke-09-tablet-window')
    await page.setViewportSize({ width: 1600, height: 1000 })
  })
  await step('page-list', async () => {
    await page.keyboard.press('Escape')
    await page.goto('/admin/storefront/pages')
    await expect(page.getByRole('heading', { name: 'Page builder' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Sweets').first()).toBeVisible()
    await expect(page.getByText('Eid offers').first()).toBeVisible()
    await shot('smoke-06-page-list')
  })

  console.log('saved draft:', backend.content.sections.length, 'sections |', allTypes(backend).join(', '))
  console.log('answered by the catch-all (empty list):', [...new Set(backend.unmocked)].join(' | ') || 'none')
  if (failed.length) throw new Error(`${failed.length} step(s) failed: ${failed.join(', ')}`)
}
