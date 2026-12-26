import { rememberRecord } from '@/features/app-designs/record-address'
import { appPage } from '@/features/app-designs/registry'
import { bn } from '@/i18n/bn'
import { en } from '@/i18n/en'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { designKey } from './app-design-context'
import { adminPageUrl, appPageOf, canvasUrlOf } from './app-document'
import { appPartName, newPartProps, openPage, partEntries, partsRefusal, partTiles, placedParts, setPartFieldHidden, stepPartField } from './app-parts-edit'
import { runPageCheck } from './page-check'
import { deleteNode, setHidden } from './tree'

/* U1 (pure): the parts of an admin page in its design, the page check's rules for them, and the editor's words for an admin page. */

const page = appPage('customers.list')!
const everyone = { desktop: true, tablet: true, mobile: true }
const common = { style: {}, visibility: everyone, hidden: false, schedule: null, translations: {} }
const part = (id: string, over: Record<string, unknown> = {}, elementId = `p_${id}`): Element =>
  ({ id: elementId, type: 'app_part', props: newPartProps(page, id) ?? { part: `${page.id}:${id}`, fields: [] }, ...common, ...over }) as unknown as Element
const heading = (id: string, level: number): Element => ({ id, type: 'heading', props: { text: 'Hello', level, align: null }, ...common }) as unknown as Element
const section = (elements: Element[], over: Record<string, unknown> = {}, id = 's_page'): Section =>
  ({ id, type: 'section', props: { layout: 'full-bleed', anchor: null }, ...common, ...over, columns: [{ id: `c_${id}`, type: 'column', width: { base: 100 }, style: {}, elements } as unknown as Column] }) as unknown as Section
const content = (...sections: Section[]): BuilderContent => ({ schema_version: 1, sections })
const whole = () => content(section(Object.keys(page.parts).filter((id) => id !== 'page').map((id) => part(id))))
const elementsOf = (design: BuilderContent) => (design.sections[0] as Section).columns[0]!.elements
const fieldsOf = (design: BuilderContent, id: string) => partEntries(elementsOf(design).find((element) => element.id === id)).map((entry) => `${entry.field.hidden ? '-' : ''}${entry.field.id}`)

describe('the parts of an admin page (U1)', () => {
  it('names them and says which are on the page', () => {
    const design = deleteNode(whole(), 'p_tabs')
    expect(appPartName(part('table'))).toBe('Customer list')
    expect(appPartName(heading('h', 2))).toBeNull()
    expect(partTiles(design, page).map((tile) => [tile.id, tile.needed, tile.placed])).toEqual([
      ['header', true, 'p_header'], ['tabs', false, null], ['filters', false, 'p_filters'], ['table', true, 'p_table'], ['pagination', true, 'p_pagination'], ['groups', false, 'p_groups'],
    ])
    expect(partTiles(design, null)).toEqual([])
  })

  it('knows what is hidden or shown only sometimes by something around it', () => {
    const design = content(section([part('table')], { hidden: true }), section([part('tabs')], { visibility: { ...everyone, mobile: false } }, 's_two'))
    expect(placedParts(design).map(({ id, hidden, conditional }) => [id, hidden, conditional])).toEqual([['p_table', true, false], ['p_tabs', false, true]])
  })

  it('refuses what would break the page, and nothing else', () => {
    const design = whole()
    const refusal = (after: BuilderContent) => partsRefusal(design, after, page)
    expect(refusal(deleteNode(design, 'p_tabs'))).toBeNull()
    expect(refusal(setHidden(design, 'p_tabs', true))).toBeNull()
    expect(refusal(deleteNode(design, 'p_table'))).toBe('The page needs Customer list, so it cannot be deleted. It can be moved and styled.')
    expect(refusal(setHidden(design, 'p_table', true))).toContain('Customer list')
    // Nor what is around it.
    expect(refusal(content())).toMatch(/^The page needs/)
    expect(refusal(setHidden(design, 's_page', true))).toMatch(/^The page needs/)
    expect(refusal(content(...design.sections as Section[], section([part('tabs', {}, 'p_again')], {}, 's_two')))).toContain('Tabs')
    const stranger = part('table', { props: { part: 'sales.list:table', fields: [] } }, 'p_other')
    expect(refusal(content(...design.sections as Section[], section([stranger], {}, 's_two')))).not.toBeNull()
  })

  it('lets a design that is broken already be repaired step by step', () => {
    const twice = content(...whole().sections as Section[], section([part('tabs', {}, 'p_again')], {}, 's_two'))
    expect(partsRefusal(twice, setHidden(twice, 'p_filters', true), page)).toBeNull()
    expect(partsRefusal(twice, deleteNode(twice, 'p_again'), page)).toBeNull()
    const lost = deleteNode(whole(), 'p_table')
    expect(partsRefusal(lost, deleteNode(lost, 'p_tabs'), page)).toBeNull()
  })

  it('hides and moves a column, never one the page needs', () => {
    const design = whole()
    expect(setPartFieldHidden(design, 'p_table', 'customer', true)).toBe(design)
    expect(setPartFieldHidden(design, 'p_table', 'phone', false)).toBe(design)
    const hidden = setPartFieldHidden(design, 'p_table', 'phone', true)
    expect(fieldsOf(hidden, 'p_table')).toEqual(['select', 'customer', '-phone', 'group', 'credit_limit', 'balance', 'total_spent', 'orders', 'last_purchase', 'points', 'store_credit', 'status', 'actions'])
    // One that is left out is stepped over.
    expect(fieldsOf(stepPartField(hidden, 'p_table', 'group', -1), 'p_table').slice(1, 4)).toEqual(['group', 'customer', '-phone'])
    expect(stepPartField(design, 'p_table', 'select', -1)).toBe(design)
    // The title has its own place.
    expect(stepPartField(design, 'p_header', 'title', 1)).toBe(design)
    expect(stepPartField(design, 'p_header', 'export', -1)).toBe(design)
    expect(fieldsOf(stepPartField(design, 'p_header', 'export', 1), 'p_header')).toEqual(['title', 'description', 'import', 'export', 'create'])
  })

  it('knows the page, its address and its canvas from the document', () => {
    const doc = { kind: 'app', key: 'app:customers.list' }
    expect(appPageOf(doc)).toBe(page)
    expect(adminPageUrl(doc, 'org-1')).toBe('/admin/customers')
    expect(canvasUrlOf(doc, 'org-1')).toBe('/admin/app-canvas/customers.list')
    expect(appPageOf({ kind: 'app', key: 'app:gone.page' })).toBeNull()
    expect(appPageOf({ kind: 'page', key: 'home' })).toBeNull()
    expect(canvasUrlOf({ kind: 'page', key: 'home' }, 'org-1')).not.toContain('customers')
  })

  it('shows a page of one record with the record of this organization (U2)', () => {
    window.localStorage.clear()
    const doc = { kind: 'app', key: 'app:sales.sale' }
    expect(adminPageUrl(doc, 'org-1')).toBeNull()
    expect(canvasUrlOf(doc, 'org-1')).toBe('/admin/app-canvas/sales.sale')
    rememberRecord(appPage('sales.sale')!, 'org-1', '/sales/s-1')
    expect(adminPageUrl(doc, 'org-1')).toBe('/admin/sales/s-1')
    expect(canvasUrlOf(doc, 'org-1')).toBe('/admin/app-canvas/sales.sale?at=%2Fsales%2Fs-1')
    expect(adminPageUrl(doc, 'org-2')).toBeNull()
  })
})

describe('a design that holds the page as a whole (U2, U4)', () => {
  const inOne = (over: Record<string, unknown> = {}) => content(section([heading('h_top', 2), part('page', over), heading('h_end', 2)]))
  const placedIds = (design: BuilderContent) => placedParts(design).map((entry) => entry.part?.id)
  const words = { title: 'Our customers', description: 'Everyone who buys from us' }
  const named = () => ({
    props: { part: `${page.id}:page`, fields: Object.entries(words).map(([id, label]) => ({ id, label, hidden: false, width: null })) },
    translations: { bn: { 'fields.title.label': 'আমাদের ক্রেতা' } },
  })

  it('takes it apart in its place, with the words and the space it had', () => {
    const opened = openPage(inOne(named()), page)!
    const elements = elementsOf(opened.content)
    expect(placedIds(opened.content)).toEqual(['header', 'tabs', 'filters', 'table', 'pagination', 'groups'])
    expect([elements[0]!.id, elements.at(-1)!.id]).toEqual(['h_top', 'h_end'])
    const header = elements[1]!
    expect(partEntries(header).slice(0, 2).map((entry) => entry.field.label)).toEqual([words.title, words.description])
    expect(header.translations).toEqual({ bn: { 'fields.title.label': 'আমাদের ক্রেতা' } })
    // As far apart as on the page, and each with an id of its own.
    for (const element of elements.slice(1, -1)) {
      const { gap } = page.parts[String((element.props as { part: string }).part).split(':')[1]!]!
      expect(element.style).toEqual(gap ? { base: { spacing: { margin: { bottom: `${gap}px` } } } } : {})
    }
    expect(new Set(elements.map((element) => element.id)).size).toBe(elements.length)
    expect(opened.id).toBe(header.id)
  })

  it('U6: keeps a part as narrow as it is on the page, and the others as wide', () => {
    const settings = appPage('purchasing.settings')!
    const opened = openPage(content(section([{ ...part('page'), props: newPartProps(settings, 'page') } as unknown as Element])), settings)!
    const styles = Object.fromEntries(elementsOf(opened.content).map((element) => [(element.props as { part: string }).part.split(':')[1], element.style]))
    expect(styles).toEqual({
      header: { base: { spacing: { margin: { bottom: '8px' } } } },
      tabs: { base: { spacing: { margin: { bottom: '8px' } } } },
      approval: { base: { size: { max_width: '48rem' }, spacing: { margin: { bottom: '8px' } } } },
      branch_limits: { base: { size: { max_width: '48rem' } } },
    })
  })

  it('selects the part that was asked for', () => {
    const opened = openPage(inOne(), page, 'table')!
    expect(appPartName(elementsOf(opened.content).find((element) => element.id === opened.id))).toBe('Customer list')
  })

  it('keeps the look the page had around its parts', () => {
    const style = { base: { background: { color: '#fafafa' } } }
    const [, row, ...others] = elementsOf(openPage(inOne({ style }), page)!.content) as unknown as { type: string; style: unknown; columns: { elements: Element[] }[] }[]
    expect(row).toMatchObject({ type: 'inner_row', style })
    expect(row!.columns[0]!.elements).toHaveLength(6)
    expect(others).toHaveLength(1)
  })

  it('has nothing to take apart in parts already, nor on a page that has none', () => {
    expect(openPage(whole(), page)).toBeNull()
    const alone = appPage('sales.sale.return')!
    const design = content(section([{ ...part('page'), props: newPartProps(alone, 'page') } as unknown as Element]))
    expect(partTiles(design, alone).map((tile) => [tile.id, tile.needed])).toEqual([['page', true]])
    expect(openPage(design, alone)).toBeNull()
  })

  it('is offered either as a whole or in parts', () => {
    const tiles = partTiles(inOne(), page)
    expect(tiles.filter((tile) => tile.inside).map((tile) => tile.id)).toEqual(['header', 'tabs', 'filters', 'table', 'pagination', 'groups'])
    expect(tiles.find((tile) => tile.id === 'page')).toMatchObject({ placed: 'p_page', inside: false, needed: true })
    expect(partTiles(whole(), page).some((tile) => tile.id === 'page' || tile.inside)).toBe(false)
    // An empty design may start either way.
    expect(partTiles(content(), page).map((tile) => tile.id)).toContain('page')
  })

  it('stands there once, by itself, and stays', () => {
    const design = inOne()
    const refusal = (after: BuilderContent) => partsRefusal(design, after, page)
    const opened = openPage(design, page, 'table')!
    expect(refusal(opened.content)).toBeNull()
    // In parts, those the page needs have to be all there.
    expect(refusal(deleteNode(opened.content, opened.id))).toBe('The page needs Customer list, so it cannot be deleted. It can be moved and styled.')
    expect(refusal(deleteNode(design, 'h_top'))).toBeNull()
    expect(refusal(deleteNode(design, 'p_page'))).toBe('The page needs The page itself, so it cannot be deleted. It can be moved and styled.')
    expect(refusal(setHidden(design, 'p_page', true))).toContain('cannot be hidden')
    expect(refusal(content(...design.sections as Section[], section([part('tabs')], {}, 's_two')))).toContain('Tabs is on the page already')
    // And back again (Undo).
    expect(partsRefusal(opened.content, design, page)).toBeNull()
  })
})

describe('a page with columns side by side (U5)', () => {
  const editor = appPage('content.pages.page')!
  const sale = appPage('sales.sale')!
  const apart = { spacing: { margin: { bottom: '8px' } } }
  const inOne = (of: typeof page, over: Record<string, unknown> = {}, ...others: Element[]) =>
    content(section([{ ...part('page', over), props: newPartProps(of, 'page') } as unknown as Element, ...others]))
  type Row = Element & { columns: Column[] }
  const partsOf = (elements: readonly Element[]) => elements.map((element) => String((element.props as { part?: string }).part).split(':')[1])
  const columnOf = (design: BuilderContent) => (design.sections[0] as Section).columns[0]!

  // The server's starter design is the same: AppPageDesignsU5Test.
  it('is taken apart into those columns, as wide as the page', () => {
    const opened = openPage(inOne(sale), sale)!
    const column = columnOf(opened.content)
    expect(column.style).toEqual({ base: { size: { max_width: '64rem' }, spacing: { margin: { left: 'auto', right: 'auto' } } } })
    expect(column.elements.map((element) => element.type)).toEqual(['app_part', 'app_part', 'app_part', 'inner_row', 'app_part', 'app_part', 'app_part', 'app_part'])
    const row = column.elements[3] as Row
    expect(row.style).toEqual({ base: apart })
    expect(row.columns.map((side) => [side.width, partsOf(side.elements), side.elements.map((element) => element.style)])).toEqual([[{ base: 50 }, ['payments'], [{}]], [{ base: 50 }, ['totals'], [{}]]])
    expect(partsOf(column.elements.filter((element) => element.type === 'app_part'))).toEqual(['header', 'details', 'lines', 'offers', 'deliveries', 'exchange', 'returns'])
  })

  it('keeps the space between the parts of a column, and has one below the other on a tablet where the page does', () => {
    const [header, row] = columnOf(openPage(inOne(editor), editor)!.content).elements as [Element, Row]
    expect(header.style).toEqual({ base: apart })
    expect(row.columns.map((side) => side.width)).toEqual([{ base: 70, tablet: 100 }, { base: 30, tablet: 100 }])
    expect(row.columns[1]!.elements.map((element) => [partsOf([element])[0], element.style])).toEqual([
      ['publishing', { base: apart }], ['seo', { base: apart }], ['css', { base: apart }], ['design', { base: apart }], ['delete', {}],
    ])
    expect(columnOf(openPage(inOne(editor), editor)!.content).style).toEqual({})
  })

  it('keeps the look and the width a design had given the page', () => {
    const frame = { base: { background: { color: '#fafafa' }, size: { max_width: '50rem' } } }
    // Its frame goes to the column it is alone in: rows do not nest.
    const alone = columnOf(openPage(inOne(sale, { style: frame }), sale)!.content)
    expect(alone.style).toEqual(frame)
    expect(alone.elements.filter((element) => element.type === 'inner_row')).toHaveLength(1)
    // With something beside it, its parts stand below each other inside the frame.
    const [framed, below] = columnOf(openPage(inOne(sale, { style: frame }, heading('h_end', 2)), sale)!.content).elements as [Row, Element]
    expect([framed.type, framed.style, below.id]).toEqual(['inner_row', frame, 'h_end'])
    expect(partsOf(framed.columns[0]!.elements)).toEqual(['header', 'details', 'lines', 'payments', 'totals', 'offers', 'deliveries', 'exchange', 'returns'])
    // Without a frame each part is as wide as the page, and what stands beside it is left as it was.
    const elements = columnOf(openPage(inOne(sale, {}, heading('h_end', 2)), sale)!.content).elements
    expect(elements.at(-1)).toEqual(heading('h_end', 2))
    for (const element of elements.slice(0, -1)) expect(element.style.base).toMatchObject({ size: { max_width: '64rem' }, spacing: { margin: { left: 'auto', right: 'auto' } } })
  })

  it('may stand apart as it starts: nothing it needs is missing', () => {
    for (const of of [editor, sale]) {
      const { content: design } = openPage(inOne(of), of)!
      expect(partsRefusal(inOne(of), design, of)).toBeNull()
      expect(runPageCheck({ content: design, document: { kind: 'app', key: `app:${of.id}` }, theme: null, media: {} } as Parameters<typeof runPageCheck>[0])).toEqual([])
    }
  })
})

describe('the page check of an admin page (U1)', () => {
  const check = (design: BuilderContent, bangla: 'extra' | 'main' | null = null) => runPageCheck({ content: design, document: { kind: 'app', key: `app:${page.id}` }, theme: null, media: {}, bangla } as Parameters<typeof runPageCheck>[0])
  const codes = (design: BuilderContent) => check(design).map((issue) => `${issue.code}:${issue.node_id ?? issue.field ?? ''}`)

  it('has nothing to say about the page as it was built', () => {
    expect(codes(whole())).toEqual([])
  })

  it('names a needed part that is missing, hidden, sometimes shown or there twice', () => {
    const missing = check(deleteNode(whole(), 'p_table'))
    expect(missing).toEqual([expect.objectContaining({ code: 'APP_PART_MISSING', severity: 'error', fix: expect.objectContaining({ kind: 'insert', type: 'app_part', part: 'table' }) })])
    // What the page can do without may go.
    expect(codes(deleteNode(whole(), 'p_tabs'))).toEqual([])
    expect(codes(setHidden(whole(), 'p_table', true))).toEqual(['APP_PART_HIDDEN:p_table'])
    expect(codes(content(section([part('header'), part('table', { visibility: { ...everyone, mobile: false } }), part('pagination')])))).toContain('APP_PART_CONDITIONAL:p_table')
    expect(codes(content(...whole().sections as Section[], section([part('tabs', {}, 'p_again')], {}, 's_two')))).toEqual(['APP_PART_DUPLICATE:p_again'])
  })

  it('takes the page as a whole for all of its parts (U2)', () => {
    const single = content(section([part('page')]))
    expect(codes(single)).toEqual([])
    expect(codes(setHidden(single, 'p_page', true))).toEqual(['APP_PART_HIDDEN:p_page'])
    expect(codes(content(section([part('page'), part('tabs')])))).toEqual(['APP_PART_DUPLICATE:p_tabs'])
  })

  it('names what the page does not have any more', () => {
    const gone = part('table', { props: { part: `${page.id}:charts`, fields: [] } }, 'p_gone')
    expect(codes(content(section([...elementsOf(whole()), gone])))).toEqual(['APP_PART_GONE:p_gone'])
    const table = part('table')
    ;(table.props as unknown as { fields: unknown[] }).fields.push({ id: 'fax', label: 'Fax', hidden: false, width: null })
    const [tip] = check(content(section(elementsOf(whole()).map((element) => (element.id === 'p_table' ? table : element)))))
    expect(tip).toMatchObject({ code: 'APP_FIELD_GONE', severity: 'tip', node_id: 'p_table' })
    expect(tip!.message).toContain('Fax')
  })

  it('wants no second main heading under the page’s title, and does not speak of shoppers', () => {
    const design = content(section([...elementsOf(whole()), heading('h_one', 1)]))
    const issue = check(design).find((entry) => entry.code === 'extra_h1')!
    expect(issue.message).toBe(en['builderChecks.issue.extraH1App'])
    const english = check(design, 'extra').find((entry) => entry.code === 'bangla_missing')!
    expect(english.message).toBe('1 text on this page has no Bangla yet. People reading Bangla see it in English.')
  })
})

describe('the editor’s words for an admin page (U1)', () => {
  const said = Object.keys(en).filter((key) => key.startsWith('appDesigns.say.')) as (keyof typeof en)[]
  const usual = (key: string) => key.slice('appDesigns.say.'.length) as keyof typeof en
  const holes = (text: unknown) => [...new Set(JSON.stringify(text).match(/\{\w+\}/g) ?? [])].sort()

  it('each stands for a text that exists, with the same blanks', () => {
    expect(said.length).toBeGreaterThan(30)
    for (const key of said) {
      expect(Object.hasOwn(en, usual(key)), key).toBe(true)
      expect(holes(en[key]), key).toEqual(holes(en[usual(key)]))
      expect(holes(bn[key as keyof typeof bn]), `bn ${key}`).toEqual(holes(en[key]))
    }
  })

  it('speaks neither of a store nor of its visitors', () => {
    for (const key of said) expect(JSON.stringify(en[key]), key).not.toMatch(/\b(stores?|shops?|shoppers?|visitors?)\b/i)
  })

  it('is used only for an admin page', () => {
    expect(designKey('builderPanels.publish.nowHint', true)).toBe('appDesigns.say.builderPanels.publish.nowHint')
    expect(designKey('builderPanels.publish.nowHint', false)).toBe('builderPanels.publish.nowHint')
    expect(designKey('builderEditor.save.showProblem', true)).toBe('builderEditor.save.showProblem')
  })
})
