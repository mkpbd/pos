// Universal page builder U3 (editor items): names, locks, ungroup, reset style, find a setting,
// the laptop width and the pressed look, in a real browser. Run before each page-builder commit:
//   node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/builder-u3.mjs
// Every step runs even if an earlier one failed; the scenario fails at the end with the list.
import { DOC_ID, elementTypes, mockBuilder } from '../builder-mock.mjs'

export default async ({ page, canvas, shot, expect, mod }) => {
  const backend = await mockBuilder(page)
  page.setDefaultTimeout(8_000)
  const failed = []
  const step = async (name, fn) => {
    try {
      await fn()
      console.log(`ok   ${name}`)
    } catch (e) {
      failed.push(name)
      console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ')}`)
      await shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  const node = (id) => backend.content.sections.flatMap((s) => [s, ...s.columns.flatMap((c) => [c, ...c.elements])]).find((n) => n.id === id)
  const saved = (read, value) => expect.poll(() => read(), { timeout: 8000 }).toEqual(value)
  const item = (id) => canvas.locator(`[data-b="${id}"]`).first()
  const layer = (id) => page.getByTestId(`layer-${id}`)
  const menuItem = (name) => page.getByRole('menuitem', { name })
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const width = (name) => page.getByRole('group', { name: 'Canvas width' }).getByRole('button', { name, exact: true })
  const fontSize = (id) => item(id).evaluate((el) => getComputedStyle(el.matches('h1,h2,h3') ? el : (el.querySelector('h1,h2,h3') ?? el)).fontSize)
  // A click on the page selects through a message to the editor: wait until its panel shows the item.
  const pick = async (id, name) => {
    await item(id).click()
    await expect(page.locator('aside').getByRole('heading', { name, exact: true })).toBeVisible()
  }
  // Nothing in `box` sticks out of the panel around it (12 px of padding), and no text is cut (a jsdom test can't see this).
  const fits = async (box, what) => {
    const over = await box.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [...el.querySelectorAll('*')].filter((c) => { const k = c.getBoundingClientRect(); return k.width > 0 && (k.right > r.right + 12 || k.left < r.left - 12) }).map((c) => c.textContent || c.tagName)
    })
    if (over.length > 0) throw new Error(`${what}: ${over.slice(0, 3).join(', ')} sticks out`)
    const cut = await box.locator('[data-testid="style-device-banner"] p').evaluateAll((all) => all.filter((p) => p.scrollWidth > p.clientWidth).map((p) => p.textContent))
    if (cut.length > 0) throw new Error(`${what}: ${cut.join(', ')} is cut`)
  }

  await page.goto(`/admin/storefront/builder/${DOC_ID}`)
  await expect(item('e_title')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('toolbar', { name: 'Panels' }).getByRole('button', { name: 'Layers', exact: true }).click()

  await step('name: F2 on the page names the item, Layers and the side panel show it, the page does not', async () => {
    await pick('e_title', 'Heading')
    await page.keyboard.press('F2')
    const dialog = page.getByRole('dialog', { name: 'Name this item' })
    await dialog.getByLabel('Name', { exact: true }).fill('Main title')
    await shot('u3-01-name')
    await page.keyboard.press('Enter')
    await expect(layer('e_title')).toContainText('Main title')
    await expect(page.getByRole('heading', { name: 'Main title · Heading' })).toBeVisible()
    await saved(() => node('e_title').name, 'Main title')
    await expect(canvas.getByText('Main title')).toHaveCount(0)
  })

  await step('lock: no typing, no delete, the panel is off; the message unlocks', async () => {
    await item('e_story').click({ button: 'right' })
    await menuItem('Lock').click()
    await expect(page.getByTestId('layer-lock-e_story')).toBeVisible()
    await item('e_story').click()
    await expect(page.getByTestId('inspector-locked')).toBeVisible()
    await shot('u3-02-locked')
    await item('e_story').dblclick()
    await page.keyboard.type('XX')
    await page.keyboard.press('Delete')
    await expect(item('e_story')).toHaveText('Baked by hand since 1998.')
    await saved(() => node('e_story').locked, true)
    await page.keyboard.press('Escape')
    await item('e_story').click()
    await page.getByTestId('inspector-locked').getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByTestId('layer-lock-e_story')).toHaveCount(0)
    await saved(() => node('e_story').locked, undefined)
  })

  await step('ungroup: the reverse of wrapping in an inner row', async () => {
    await item('e_title').click()
    await item('e_story').click({ modifiers: [mod] })
    await expect(page.getByTestId('group-toolbar')).toBeVisible()
    await item('e_story').click({ button: 'right' })
    await menuItem('Wrap in an inner row').click()
    await saved(() => elementTypes(backend), ['inner_row', 'button'])
    const row = backend.content.sections[0].columns[0].elements[0].id
    await layer(row).click({ button: 'right' })
    await menuItem('Ungroup').click()
    await saved(() => elementTypes(backend), ['heading', 'text', 'button'])
  })

  await step('find a setting: "margin" opens the Style tab at Spacing', async () => {
    await item('e_title').click()
    await tab('Content').click()
    await page.getByRole('button', { name: 'Find a setting' }).click()
    await page.getByRole('combobox', { name: 'Find a setting' }).fill('margin')
    await expect(page.getByRole('option').first()).toBeVisible()
    await fits(page.getByTestId('setting-search'), 'search box')
    await shot('u3-03-find')
    await page.getByRole('option', { name: /^Spacing/ }).first().click()
    await expect(tab('Style')).toHaveAttribute('aria-selected', 'true')
    const group = page.getByTestId('style-group-spacing')
    await expect(group).toBeInViewport()
    await expect(group.getByText('Margin').first()).toBeVisible()
  })

  await step('laptop: the page is drawn 1152 px wide; its text size shows there and below, not on the computer', async () => {
    const before = await fontSize('e_title')
    await width('Laptop view').click()
    await expect.poll(() => canvas.locator('html').evaluate(() => window.innerWidth)).toBe(1152)
    const banner = page.getByTestId('style-device-banner')
    await expect(banner).toContainText('Styling for Laptop')
    await fits(page.getByTestId('style-tab'), 'Style tab')
    const typography = page.getByTestId('style-group-typography')
    if ((await typography.getByRole('textbox', { name: 'Text size' }).count()) === 0) await typography.getByRole('button').first().click()
    await typography.getByRole('textbox', { name: 'Text size' }).fill('31')
    await page.keyboard.press('Enter')
    await expect.poll(() => fontSize('e_title')).toBe('31px')
    await shot('u3-04-laptop')
    await saved(() => node('e_title').style, { laptop: { typography: { size: '31px' } } })
    await width('Tablet view').click()
    await expect.poll(() => fontSize('e_title')).toBe('31px')
    await width('Desktop view').click()
    await expect.poll(() => canvas.locator('html').evaluate(() => window.innerWidth)).toBeGreaterThanOrEqual(1280)
    await expect.poll(() => fontSize('e_title')).toBe(before)
  })

  await step('laptop: the size menu offers other laptop widths', async () => {
    await width('Laptop view').click()
    await page.getByTestId('preview-size-button').click()
    await expect(page.getByRole('menuitemradio', { name: /1024/ })).toBeVisible()
    await page.waitForTimeout(250) // the menu fades in
    await shot('u3-05-laptop-sizes')
    await page.getByRole('menuitemradio', { name: /1024/ }).click()
    await expect.poll(() => canvas.locator('html').evaluate(() => window.innerWidth)).toBe(1024)
    await expect.poll(() => fontSize('e_title')).toBe('31px')
    await width('Desktop view').click()
  })

  await step('reset: the menu takes the style away, undo brings it back', async () => {
    await item('e_title').click({ button: 'right' })
    await menuItem(/^Reset style/).click()
    await saved(() => node('e_title').style, {})
    await page.keyboard.press(`${mod}+z`)
    await saved(() => node('e_title').style, { laptop: { typography: { size: '31px' } } })
  })

  await step('pressed: the button looks different while the mouse holds it down', async () => {
    await width('Desktop view').click()
    await item('e_buy').click()
    await tab('Style').click()
    const group = page.getByTestId('style-group-pressed')
    if ((await group.getByRole('radio', { name: 'Down' }).count()) === 0) await group.getByRole('button').first().click()
    await group.getByRole('radio', { name: 'Down' }).click()
    await saved(() => node('e_buy').style, { base: { effects: { pressed: { transform: 'down' } } } })
    await group.scrollIntoViewIfNeeded()
    await fits(page.getByTestId('style-tab'), 'Style tab')
    await shot('u3-06-pressed')
    const moved = () => item('e_buy').evaluate((el) => { const a = el.matches('a') ? el : el.querySelector('a'); const s = getComputedStyle(a); return `${s.transform} ${s.translate}` })
    const still = await moved()
    const box = await item('e_buy').locator('xpath=descendant-or-self::a').first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await expect.poll(moved).not.toBe(still)
    await page.mouse.up()
    await expect.poll(moved).toBe(still)
  })

  await step('Bangla: the four device buttons and the search fit the side panel', async () => {
    await page.evaluate(() => localStorage.setItem('pos-locale', 'bn'))
    await page.reload()
    await item('e_title').click({ timeout: 30_000 })
    await page.locator('[role="tab"]').nth(1).waitFor()
    await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent))
    const style = page.locator('[data-setting-tab="style"]')
    if (!(await style.isVisible())) await page.getByRole('tab', { name: 'স্টাইল' }).click()
    await fits(page.getByTestId('style-tab'), 'Style tab in Bangla')
    await shot('u3-07-bangla')
  })

  if (failed.length > 0) throw new Error(`${failed.length} step(s) failed: ${failed.join('; ')}`)
}
