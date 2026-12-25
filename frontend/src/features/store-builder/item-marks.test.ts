import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent, Section } from '@/storefront/builder/types'
import { checkDocument } from './check'
import { canUngroup, ungroup, ungroupKind } from './group-ops'
import { isLocked, keepLocked, lockOf, lockRefusal, NAME_MAX, ownName, setLocked, setName } from './item-marks'
import { toRenderTree } from './render-tree'
import { createEditorStore } from './store'
import { detail } from './test-helpers'
import { cloneWithFreshIds, collectIds, deleteNode, findNode, moveNode, setHidden, setNode, setProps } from './tree'

/* U3: names, locks and ungroup, as tree edits and through the store. */

const node = (content: BuilderContent, id: string) => findNode(content, id)!.node

describe('item names', () => {
  it('names a section, a column and an element, and an empty name goes back to the automatic one', () => {
    let content = cloneSample()
    for (const id of ['s_story', 'c_story_text', 'e_heading']) content = setName(content, id, `  My ${id} `)
    expect(['s_story', 'c_story_text', 'e_heading'].map((id) => ownName(node(content, id)))).toEqual(['My s_story', 'My c_story_text', 'My e_heading'])
    expect(checkDocument(content)).toEqual([])
    content = setName(content, 'e_heading', '   ')
    expect('name' in node(content, 'e_heading')).toBe(false)
  })

  it('cuts a long name at whole characters', () => {
    const content = setName(cloneSample(), 'e_heading', '🍬'.repeat(NAME_MAX + 5))
    expect(ownName(node(content, 'e_heading'))).toBe('🍬'.repeat(NAME_MAX))
    expect(checkDocument(content)).toEqual([])
  })

  it('is refused by the document check when the server would change it', () => {
    const content = cloneSample()
    ;(content.sections[0] as Section).name = ' x '
    ;(content.sections[1] as unknown as { locked: unknown }).locked = false
    expect(checkDocument(content)).toEqual(['sections.0.name', 'sections.1.locked'])
  })

  it('stays out of what the page draws', () => {
    const content = setLocked(setName(setName(cloneSample(), 's_story', 'Story'), 'c_story_text', 'Words'), ['s_story', 'c_story_text', 'e_heading'], true)
    const drawn = JSON.stringify(toRenderTree(content, { locale: 'en', now: Date.now() }))
    expect(drawn).toContain('e_heading')
    expect(drawn).not.toMatch(/"locked"|"name":"(Story|Words)"/)
  })
})

describe('locks', () => {
  const locked = setLocked(cloneSample(), ['s_story'], true)

  it('holds an item and everything in it', () => {
    expect(lockOf(locked, 'e_heading')).toBe('s_story')
    expect(lockOf(locked, 's_story')).toBe('s_story')
    expect(lockOf(locked, 's_hero')).toBeNull()
    expect(checkDocument(locked)).toEqual([])
  })

  it.each([
    ['text', (c: BuilderContent) => setProps(c, 'e_heading', { text: 'New' })],
    ['style', (c: BuilderContent) => setNode(c, { ...(node(c, 's_story') as Section), style: { base: { color: '#111111' } } } as Section)],
    ['hiding', (c: BuilderContent) => setHidden(c, 's_story', true)],
    ['its name', (c: BuilderContent) => setName(c, 's_story', 'Other')],
    ['deleting it', (c: BuilderContent) => deleteNode(c, 's_story')],
    ['deleting in it', (c: BuilderContent) => deleteNode(c, 'e_text')],
    ['moving something in', (c: BuilderContent) => moveNode(c, 'e_grid', { kind: 'column', columnId: 'c_story_text', index: 0 })],
    ['the phone order in it', (c: BuilderContent) => ({ ...c, device_order: { mobile: { c_story_text: ['e_text', 'e_heading', 'e_button'] } } })],
  ])('refuses %s', (_what, edit) => {
    expect(lockRefusal(locked, edit(locked))).toBe('s_story')
    const store = createEditorStore(detail(locked))
    expect(store.getState().apply(edit)).toBe(false)
    expect(store.getState().content).toBe(locked)
    expect(store.getState().lockedEdit).toEqual({ id: 's_story' })
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('leaves the rest of the page free, and the item itself can be unlocked', () => {
    const store = createEditorStore(detail(locked))
    expect(store.getState().apply((c) => setProps(c, 'e_hidden_text', { html: '<p>x</p>' }))).toBe(true)
    // A section beside it moves: the locked one is where it was.
    expect(store.getState().apply((c) => ({ ...c, sections: [...c.sections].reverse() }))).toBe(true)
    expect(store.getState().apply((c) => setLocked(c, ['s_story'], false))).toBe(true)
    expect(isLocked(node(store.getState().content, 's_story'))).toBe(false)
    expect(store.getState().apply((c) => setProps(c, 'e_heading', { text: 'New' }))).toBe(true)
  })

  it('an item in a locked one does not come free by its own lock', () => {
    const both = setLocked(locked, ['e_heading'], true)
    expect(lockRefusal(both, setLocked(both, ['e_heading'], false))).toBe('s_story')
  })

  it('an edit of the whole page keeps the locked items, or puts a whole draft back', () => {
    const edit = (c: BuilderContent) => setProps(setProps(c, 'e_heading', { text: 'New' }), 'e_hidden_text', { html: '<p>x</p>' })
    expect(node(keepLocked(locked, edit(locked)), 's_story')).toEqual(node(locked, 's_story'))
    const store = createEditorStore(detail(locked))
    expect(store.getState().apply(edit, { locks: 'keep' })).toBe(true)
    expect(node(store.getState().content, 'e_hidden_text').type === 'text' && JSON.stringify(node(store.getState().content, 'e_hidden_text'))).toContain('<p>x</p>')
    expect(node(store.getState().content, 's_story')).toEqual(node(locked, 's_story'))
    const other = cloneSample()
    expect(store.getState().apply(() => other, { locks: 'ignore' })).toBe(true)
    expect(store.getState().content).toBe(other)
  })

  it('undo and redo go through a lock', () => {
    const store = createEditorStore(detail())
    store.getState().apply((c) => setProps(c, 'e_heading', { text: 'New' }))
    store.getState().apply((c) => setLocked(c, ['e_heading'], true))
    store.getState().undo()
    store.getState().undo()
    expect(node(store.getState().content, 'e_heading')).toEqual(node(cloneSample(), 'e_heading'))
  })

  it('a copy keeps its name and is open', () => {
    const named = setName(cloneSample(), 's_story', 'Story')
    const copy = cloneWithFreshIds(node(setLocked(named, ['s_story', 'e_heading'], true), 's_story') as Section, collectIds(named))
    expect(copy.name).toBe('Story')
    expect(JSON.stringify(copy)).not.toContain('locked')
  })
})

/** The sample without the products section's schedule. */
const always = () => {
  const content = cloneSample()
  return setNode(content, { ...(node(content, 's_products') as Section), schedule: null })
}

describe('ungroup', () => {
  it('puts the elements of an inner row where it stood, column after column', () => {
    const content = cloneSample()
    expect(ungroupKind(content, 'e_row')).toBe('row')
    const out = ungroup(content, 'e_row', false)
    expect(out.ids).toEqual(['e_feat_a', 'e_spacer', 'e_divider'])
    expect((out.content.sections[2] as Section).columns[0]!.elements.map((e) => e.id)).toEqual(['e_feat_a', 'e_spacer', 'e_divider'])
    expect(checkDocument(out.content)).toEqual([])
  })

  it('joins a one-column section with the section above', () => {
    const base = always()
    const content = { ...base, sections: base.sections.filter((s) => s.id !== 's_features') }
    expect(ungroupKind(content, 's_products')).toBe('section')
    const out = ungroup(content, 's_products', false)
    expect(out.content.sections.map((s) => s.id)).toEqual(['s_hero', 's_story', 's_hidden'])
    expect((out.content.sections[1] as Section).columns.map((c) => c.elements.map((e) => e.id))).toEqual([['e_heading', 'e_text', 'e_button'], ['e_image', 'e_grid']])
    expect(checkDocument(out.content)).toEqual([])
  })

  it('says why not: hidden, scheduled, linked to, nothing in it, a hidden section above, more columns, the first section', () => {
    const content = always()
    expect(canUngroup(cloneSample(), 's_products', false)).toMatch(/hidden, scheduled or shown to some/)
    expect(ungroupKind(content, 's_hero')).toBeNull()
    expect(ungroupKind(content, 's_story')).toBeNull()
    expect(ungroupKind(content, 'e_heading')).toBeNull()
    expect(canUngroup(content, 's_hidden', false)).toMatch(/hidden, scheduled or shown to some/)
    expect(canUngroup(setHidden(content, 'e_row', true), 'e_row', false)).toMatch(/hidden, scheduled or shown to some/)
    expect(canUngroup(setHidden(content, 's_story', true), 's_features', false)).toMatch(/^The section above/)
    const products = node(content, 's_products') as Section
    const linked = { ...content, sections: content.sections.map((s) => (s === products ? { ...products, props: { ...products.props, anchor: 'deals' } } : s)) }
    expect(canUngroup(linked, 's_products', false)).toMatch(/anchor “deals”/)
    expect(canUngroup(deleteNode(content, 'e_grid'), 's_products', false)).toMatch(/empty/)
    // A design that is one section stays one.
    expect(canUngroup(content, 's_products', true)).toMatch(/nothing to ungroup/)
    expect(ungroup(content, 's_hidden', false)).toEqual({ content, ids: [] })
  })
})
