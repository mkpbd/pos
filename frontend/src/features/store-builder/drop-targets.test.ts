import type { Rect } from '@/storefront/builder/canvas/protocol'
import { cloneSample } from '@/storefront/builder/test-payload'
import { computeDropTarget, layerDropTarget, SECTION_EDGE } from './drop-targets'

/*
 * Rects of the sample document on a 1000 px wide canvas: hero 0–400; story 400–800 with two
 * columns (text 100–500 holding heading / text / button, media 500–900 holding the image);
 * features 800–1000 with an inner row of three columns; products 1000–1400; the hidden section
 * is not drawn (no rect).
 */
const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })
const rects: Record<string, Rect> = {
  s_hero: r(0, 0, 1000, 400),
  c_hero: r(0, 0, 1000, 400),
  e_slider: r(0, 0, 1000, 400),
  s_story: r(0, 400, 1000, 400),
  c_story_text: r(100, 450, 400, 300),
  e_heading: r(100, 450, 400, 60),
  e_text: r(100, 520, 400, 100),
  e_button: r(100, 640, 200, 50),
  c_story_media: r(500, 450, 400, 300),
  e_image: r(500, 450, 400, 300),
  s_features: r(0, 800, 1000, 200),
  c_features: r(100, 820, 800, 160),
  e_row: r(100, 820, 800, 160),
  c_feat_a: r(100, 820, 260, 160),
  e_feat_a: r(100, 830, 260, 40),
  c_feat_b: r(370, 820, 260, 160),
  e_spacer: r(370, 830, 260, 48),
  e_divider: r(370, 890, 260, 2),
  c_feat_c: r(640, 820, 260, 160),
  s_products: r(0, 1000, 1000, 400),
  c_products: r(0, 1000, 1000, 400),
  e_grid: r(0, 1000, 1000, 400),
}

const heading = { kind: 'new', type: 'heading' } as const

describe('drop targets from canvas rects', () => {
  const doc = cloneSample()

  it('between two elements, by their midpoints', () => {
    const result = computeDropTarget(doc, rects, { x: 200, y: 540 }, heading, 1000)
    expect(result?.target).toEqual({ kind: 'column', columnId: 'c_story_text', index: 1 })
    expect(result?.indicator).toEqual({ kind: 'line', rect: { x: 100, y: 520, w: 400, h: 0 } })
    expect(computeDropTarget(doc, rects, { x: 200, y: 740 }, heading, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_story_text', index: 3 })
  })

  it('into an empty column (a box indicator) and into inner-row columns', () => {
    const empty = computeDropTarget(doc, rects, { x: 700, y: 900 }, heading, 1000)
    expect(empty?.target).toEqual({ kind: 'column', columnId: 'c_feat_c', index: 0 })
    expect(empty?.indicator.kind).toBe('box')
    expect(computeDropTarget(doc, rects, { x: 400, y: 880 }, heading, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_feat_b', index: 1 })
  })

  it('an inner row never lands in an inner row: it goes into the section column instead', () => {
    const row = { kind: 'new', type: 'inner_row' } as const
    expect(computeDropTarget(doc, rects, { x: 700, y: 900 }, row, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_features', index: 1 })
  })

  it('a new section near a section edge', () => {
    const top = computeDropTarget(doc, rects, { x: 500, y: 800 + SECTION_EDGE - 4 }, heading, 1000)
    expect(top?.target).toEqual({ kind: 'new-section', index: 2 })
    expect(top?.indicator).toEqual({ kind: 'line', rect: { x: 0, y: 800, w: 1000, h: 0 } })
    expect(computeDropTarget(doc, rects, { x: 500, y: 798 }, heading, 1000)?.target).toEqual({ kind: 'new-section', index: 2 })
  })

  it('below the last drawn section: a new section at the end of what is drawn', () => {
    expect(computeDropTarget(doc, rects, { x: 500, y: 1500 }, heading, 1000)?.target).toEqual({ kind: 'new-section', index: 4 })
  })

  it('sections only move between sections', () => {
    const section = { kind: 'node', id: 's_hero', type: 'section' } as const
    expect(computeDropTarget(doc, rects, { x: 300, y: 1300 }, section, 1000)?.target).toEqual({ kind: 'new-section', index: 4 })
    expect(computeDropTarget(doc, rects, { x: 300, y: 450 }, section, 1000)?.target).toEqual({ kind: 'new-section', index: 1 })
  })

  it('an empty page: a first section', () => {
    expect(computeDropTarget({ schema_version: 1, sections: [] }, {}, { x: 10, y: 10 }, heading, 375)?.target).toEqual({ kind: 'new-section', index: 0 })
  })
})

describe('drop targets in the layers tree', () => {
  const doc = cloneSample()
  const button = { kind: 'node', id: 'e_button', type: 'button' } as const

  it('before / after an element row, at the end of a column row', () => {
    expect(layerDropTarget(doc, 'e_heading', 'top', button)).toEqual({ target: { kind: 'column', columnId: 'c_story_text', index: 0 }, position: 'before', rowId: 'e_heading' })
    expect(layerDropTarget(doc, 'e_image', 'bottom', button)?.target).toEqual({ kind: 'column', columnId: 'c_story_media', index: 1 })
    expect(layerDropTarget(doc, 'c_feat_c', 'top', button)).toEqual({ target: { kind: 'column', columnId: 'c_feat_c', index: 0 }, position: 'inside', rowId: 'c_feat_c' })
  })

  it('sections before / after sections; never onto itself or into its own columns', () => {
    const section = { kind: 'node', id: 's_hero', type: 'section' } as const
    expect(layerDropTarget(doc, 's_products', 'bottom', section)?.target).toEqual({ kind: 'new-section', index: 4 })
    expect(layerDropTarget(doc, 's_hero', 'top', section)).toBeNull()
    const row = { kind: 'node', id: 'e_row', type: 'inner_row' } as const
    expect(layerDropTarget(doc, 'c_feat_a', 'top', row)).toBeNull()
    expect(layerDropTarget(doc, 'e_spacer', 'top', row)).toBeNull()
  })
})

describe('beside a column (header rows)', () => {
  const common = { visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
  const el = (id: string) => ({ id, type: 'heading', props: { text: id, level: 2, link: null }, style: {}, ...common })
  const col = (id: string, base: number, elements: ReturnType<typeof el>[]) => ({ id, type: 'column', width: { base }, style: {}, elements })
  /** Logo, search, account, wishlist, cart; 100 px high, side by side on a 1000 px canvas. */
  const header = (extra: ReturnType<typeof col>[] = []) =>
    ({
      schema_version: 1,
      sections: [{ id: 's_head', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, ...common, columns: [col('c_logo', 20, [el('e_logo')]), col('c_search', 50, [el('e_search')]), col('c_account', 10, [el('e_account')]), col('c_wish', 10, [el('e_wish')]), col('c_cart', 10, [el('e_cart')]), ...extra] }],
    }) as unknown as Parameters<typeof computeDropTarget>[0]
  const at: Record<string, Rect> = {
    s_head: r(0, 0, 1000, 100),
    c_logo: r(0, 0, 200, 100), e_logo: r(0, 30, 200, 40),
    c_search: r(200, 0, 500, 100), e_search: r(200, 30, 500, 40),
    c_account: r(700, 0, 100, 100), e_account: r(700, 30, 100, 40),
    c_wish: r(800, 0, 100, 100), e_wish: r(800, 30, 100, 40),
    c_cart: r(900, 0, 100, 100), e_cart: r(900, 30, 100, 40),
  }
  const account = { kind: 'node', id: 'e_account', type: 'heading' } as const

  it('moves a lone element\'s column to the left or right third of another column', () => {
    expect(computeDropTarget(header(), at, { x: 980, y: 50 }, account, 1000)).toEqual({ target: { kind: 'beside', rowId: 's_head', index: 5 }, indicator: { kind: 'vline', rect: r(1000, 0, 0, 100) } })
    expect(computeDropTarget(header(), at, { x: 205, y: 50 }, account, 1000)?.target).toEqual({ kind: 'beside', rowId: 's_head', index: 1 })
    // The middle third drops into the column, under its element.
    expect(computeDropTarget(header(), at, { x: 950, y: 75 }, account, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_cart', index: 1 })
  })

  it('puts anything else beside a column only near its edges, while the row has room', () => {
    expect(computeDropTarget(header(), at, { x: 995, y: 50 }, heading, 1000)?.target).toEqual({ kind: 'beside', rowId: 's_head', index: 5 })
    expect(computeDropTarget(header(), at, { x: 930, y: 50 }, heading, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_cart', index: 1 })
    const full = header([col('c_more', 0.01, [el('e_more')])])
    expect(computeDropTarget(full, at, { x: 995, y: 50 }, heading, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_cart', index: 1 })
  })

  it('orders elements left to right in a column that sets them side by side', () => {
    // Logo, search, and one icons column (account, wishlist, cart in a line) at 700–1000.
    const icons = () =>
      ({
        schema_version: 1,
        sections: [{ id: 's_head', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, ...common, columns: [col('c_logo', 20, [el('e_logo')]), col('c_search', 50, [el('e_search')]), col('c_icons', 30, [el('e_account'), el('e_wish'), el('e_cart')])] }],
      }) as unknown as Parameters<typeof computeDropTarget>[0]
    const rects: Record<string, Rect> = {
      s_head: r(0, 0, 1000, 100),
      c_logo: r(0, 0, 200, 100), e_logo: r(0, 30, 200, 40),
      c_search: r(200, 0, 500, 100), e_search: r(200, 30, 500, 40),
      c_icons: r(700, 0, 300, 100), e_account: r(720, 30, 60, 40), e_wish: r(800, 30, 60, 40), e_cart: r(880, 30, 60, 40),
    }
    const wish = { kind: 'node', id: 'e_wish', type: 'heading' } as const
    // Right of the cart's middle: last, with an upright line after it.
    expect(computeDropTarget(icons(), rects, { x: 930, y: 50 }, wish, 1000)).toEqual({ target: { kind: 'column', columnId: 'c_icons', index: 3 }, indicator: { kind: 'vline', rect: r(940, 30, 0, 40) } })
    // Left of the account's middle, even right at the column's edge: first (never split off into a new column).
    expect(computeDropTarget(icons(), rects, { x: 705, y: 50 }, wish, 1000)).toEqual({ target: { kind: 'column', columnId: 'c_icons', index: 0 }, indicator: { kind: 'vline', rect: r(720, 30, 0, 40) } })
    // The logo dragged near the icons column's edge still gets a column beside it.
    const logo = { kind: 'node', id: 'e_logo', type: 'heading' } as const
    expect(computeDropTarget(icons(), rects, { x: 990, y: 50 }, logo, 1000)?.target).toEqual({ kind: 'beside', rowId: 's_head', index: 3 })
    // ...and between the icons when dropped in the middle.
    expect(computeDropTarget(icons(), rects, { x: 850, y: 50 }, logo, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_icons', index: 2 })
  })

  it('places a column dragged from Layers before or after a column of its own row', () => {
    const cart = { kind: 'node', id: 'c_cart', type: 'column' } as const
    // Layers rows: above or below a sibling column; nowhere else.
    expect(layerDropTarget(header(), 'c_logo', 'top', cart)).toEqual({ target: { kind: 'beside', rowId: 's_head', index: 0 }, position: 'before', rowId: 'c_logo' })
    expect(layerDropTarget(header(), 'c_search', 'bottom', cart)?.target).toEqual({ kind: 'beside', rowId: 's_head', index: 2 })
    expect(layerDropTarget(header(), 'e_logo', 'top', cart)).toBeNull()
    expect(layerDropTarget(header(), 's_head', 'top', cart)).toBeNull()
    // Over the canvas: the left or right half of a column of the row.
    expect(computeDropTarget(header(), at, { x: 50, y: 50 }, cart, 1000)).toEqual({ target: { kind: 'beside', rowId: 's_head', index: 0 }, indicator: { kind: 'vline', rect: r(0, 0, 0, 100) } })
    expect(computeDropTarget(header(), at, { x: 650, y: 50 }, cart, 1000)?.target).toEqual({ kind: 'beside', rowId: 's_head', index: 2 })
    expect(computeDropTarget(header(), at, { x: 500, y: 500 }, cart, 1000)).toBeNull()
  })

  it('is not offered where the columns stack (tablet, phone)', () => {
    const stacked: Record<string, Rect> = { s_head: r(0, 0, 1000, 500) }
    ;['c_logo', 'c_search', 'c_account', 'c_wish', 'c_cart'].forEach((id, i) => {
      stacked[id] = r(0, i * 100, 1000, 100)
      stacked[id.replace('c_', 'e_')] = r(0, i * 100 + 30, 1000, 40)
    })
    expect(computeDropTarget(header(), stacked, { x: 990, y: 450 }, account, 1000)?.target).toEqual({ kind: 'column', columnId: 'c_cart', index: 1 })
  })
})
