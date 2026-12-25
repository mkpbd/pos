import { rememberRecord } from '@/features/app-designs/record-address'
import { appPage } from '@/features/app-designs/registry'
import { customersListPage } from '@/features/customers/pages/customers-page.design'
import { bn } from '@/i18n/bn'
import { en } from '@/i18n/en'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { designKey } from './app-design-context'
import { adminPageUrl, appPageOf, canvasUrlOf } from './app-document'
import { appPartName, newPartProps, partEntries, partsRefusal, partTiles, placedParts, setPartFieldHidden, stepPartField } from './app-parts-edit'
import { runPageCheck } from './page-check'
import { deleteNode, setHidden } from './tree'

/* U1 (pure): the parts of an admin page in its design, the page check's rules for them, and the editor's words for an admin page. */

const page = customersListPage
const everyone = { desktop: true, tablet: true, mobile: true }
const common = { style: {}, visibility: everyone, hidden: false, schedule: null, translations: {} }
const part = (id: string, over: Record<string, unknown> = {}, elementId = `p_${id}`): Element =>
  ({ id: elementId, type: 'app_part', props: newPartProps(page, id) ?? { part: `${page.id}:${id}`, fields: [] }, ...common, ...over }) as unknown as Element
const heading = (id: string, level: number): Element => ({ id, type: 'heading', props: { text: 'Hello', level, align: null }, ...common }) as unknown as Element
const section = (elements: Element[], over: Record<string, unknown> = {}, id = 's_page'): Section =>
  ({ id, type: 'section', props: { layout: 'full-bleed', anchor: null }, ...common, ...over, columns: [{ id: `c_${id}`, type: 'column', width: { base: 100 }, style: {}, elements } as unknown as Column] }) as unknown as Section
const content = (...sections: Section[]): BuilderContent => ({ schema_version: 1, sections })
const whole = () => content(section(Object.keys(page.parts).map((id) => part(id))))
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
    expect(fieldsOf(hidden, 'p_table')).toEqual(['customer', '-phone', 'group', 'credit_limit', 'balance', 'points', 'store_credit', 'status', 'actions'])
    // One that is left out is stepped over.
    expect(fieldsOf(stepPartField(hidden, 'p_table', 'group', -1), 'p_table').slice(0, 3)).toEqual(['group', 'customer', '-phone'])
    expect(stepPartField(design, 'p_table', 'customer', -1)).toBe(design)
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
