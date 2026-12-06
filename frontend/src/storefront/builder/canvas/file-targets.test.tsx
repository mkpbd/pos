import { act, createEvent, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { bootstrapFixture } from '../../test-fixtures'
import { documentOf, elementNode, IMAGE_MEDIA_ID, payloadOf } from '../test-payload'
import { CanvasApp } from './canvas-app'
import { dropTargetOf, fileTargetAt, galleryListOf } from './file-targets'
import { envelope, PAGE_DROP_ID, readCanvasMessage, type ParentMessage } from './protocol'
import { createCanvasQueryClient } from './query-client'
import type { TreeNode } from './text-fields'
import { useCanvasEditing } from './use-canvas-editing'
import type { RenderPageSection } from '../types'

/* B21: picture files dragged from the computer onto the canvas — where they land, and what the canvas tells the editor. */

const ORIGIN = window.location.origin

function box(el: Element, x: number, y: number, w: number, h: number) {
  el.getBoundingClientRect = () => ({ x, y, width: w, height: h, top: y, left: x, right: x + w, bottom: y + h, toJSON: () => ({}) }) as DOMRect
}

/**
 * s_1 (0–600): column c_1 (heading 20–60, image 80–280, gallery 300–500) and an empty column
 * c_2; s_bg has a column with a background picture; a global section.
 */
function page() {
  document.body.innerHTML = `
    <section data-b="s_1">
      <div data-b="c_1"><h2 data-b="e_head">Hello</h2><figure data-b="e_img"><img alt=""></figure><div data-b="e_gal"><img alt=""></div></div>
      <div data-b="c_2"></div>
    </section>
    <section data-b="s_bg"><div data-b="c_bg"><p data-b="e_text">Text</p></div></section>
    <section data-b="s_glob" data-b-global><div data-b="c_glob"><p data-b="e_glob">Global</p></div></section>`
  const q = (id: string) => document.querySelector(`[data-b="${id}"]`)!
  box(q('s_1'), 0, 0, 1000, 600)
  box(q('c_1'), 0, 0, 500, 600)
  box(q('e_head'), 0, 20, 500, 40)
  box(q('e_img'), 0, 80, 500, 200)
  box(q('e_gal'), 0, 300, 500, 200)
  box(q('c_2'), 500, 0, 500, 600)
  box(q('s_bg'), 0, 600, 1000, 300)
  box(q('c_bg'), 0, 600, 1000, 300)
  box(q('e_text'), 0, 650, 1000, 200)
  const nodes = new Map<string, TreeNode>([
    ['s_1', { id: 's_1', type: 'section', style: {} }],
    ['c_1', { id: 'c_1', type: 'column', style: {} }],
    ['e_head', { id: 'e_head', type: 'heading' }],
    ['e_img', { id: 'e_img', type: 'image' }],
    ['e_gal', { id: 'e_gal', type: 'gallery', props: { images: [] } }],
    ['c_2', { id: 'c_2', type: 'column', style: {} }],
    ['s_bg', { id: 's_bg', type: 'section', style: {} }],
    ['c_bg', { id: 'c_bg', type: 'column', style: { base: { background: { type: 'image', image: { media_id: 'm' } } } } }],
    ['e_text', { id: 'e_text', type: 'text' }],
    ['s_glob', { id: 's_glob', type: 'section', global: true }],
    ['c_glob', { id: 'c_glob', type: 'column', global: true }],
    ['e_glob', { id: 'e_glob', type: 'text', global: true }],
  ])
  return { q, nodes }
}

describe('B21 file drop targets', () => {
  it('a picture is replaced, a gallery takes items (not a product gallery)', () => {
    const { q, nodes } = page()
    expect(fileTargetAt(q('e_img').querySelector('img'), { x: 10, y: 100 }, nodes)).toMatchObject({ node_id: 'e_img', kind: 'replace', rect: { y: 80, h: 200 } })
    expect(fileTargetAt(q('e_gal').querySelector('img'), { x: 10, y: 400 }, nodes)).toMatchObject({ node_id: 'e_gal', kind: 'insert', into: 'items' })
    expect(galleryListOf('horizontal_gallery', { source: 'products' })).toBeNull()
    expect(galleryListOf('horizontal_gallery', { source: 'images' })).toBe('items')
    expect(galleryListOf('logo_carousel', {})).toBe('logos')
    expect(galleryListOf('heading', {})).toBeNull()
  })

  it('an element’s top or bottom edge adds pictures beside it (a line), its middle is the section background', () => {
    const { q, nodes } = page()
    expect(fileTargetAt(q('e_head'), { x: 10, y: 22 }, nodes)).toEqual({ node_id: 'c_1', kind: 'insert', into: 'column', index: 0, before: 'e_head', rect: { x: 0, y: 20, w: 500, h: 0 }, line: true })
    expect(fileTargetAt(q('e_head'), { x: 10, y: 58 }, nodes)).toMatchObject({ node_id: 'c_1', kind: 'insert', index: 1, before: 'e_img', rect: { y: 80 }, line: true })
    expect(fileTargetAt(q('e_head'), { x: 10, y: 40 }, nodes)).toMatchObject({ node_id: 's_1', kind: 'background', rect: { y: 0, h: 600 } })
    // In the column between elements: by the midpoints; after the last one = the end.
    expect(fileTargetAt(q('c_1'), { x: 10, y: 290 }, nodes)).toMatchObject({ node_id: 'c_1', kind: 'insert', index: 2, before: 'e_gal' })
    expect(fileTargetAt(q('c_1'), { x: 10, y: 590 }, nodes)).toMatchObject({ node_id: 'c_1', kind: 'insert', index: 3, before: null, rect: { y: 500 } })
    // An empty column: its box.
    expect(fileTargetAt(q('c_2'), { x: 600, y: 300 }, nodes)).toEqual({ node_id: 'c_2', kind: 'insert', into: 'column', index: 0, before: null, rect: { x: 500, y: 0, w: 500, h: 600 } })
    // The section's own area.
    expect(fileTargetAt(q('s_1'), { x: 5, y: 5 }, nodes)).toMatchObject({ node_id: 's_1', kind: 'background' })
  })

  it('a column that already has a background picture keeps taking it (B10); Shift picks the background; global sections take nothing', () => {
    const { q, nodes } = page()
    expect(fileTargetAt(q('e_text'), { x: 10, y: 750 }, nodes)).toMatchObject({ node_id: 'c_bg', kind: 'background' })
    expect(fileTargetAt(q('e_img'), { x: 10, y: 100 }, nodes, { background: true })).toMatchObject({ node_id: 's_1', kind: 'background' })
    expect(fileTargetAt(q('e_glob'), { x: 10, y: 10 }, nodes)).toBeNull()
    expect(fileTargetAt(null, { x: 0, y: 0 }, nodes)).toBeNull()
    expect(dropTargetOf({ node_id: 'c_1', kind: 'insert', into: 'column', index: 1, before: 'e_img', rect: { x: 0, y: 0, w: 1, h: 0 }, line: true })).toEqual({ node_id: 'c_1', kind: 'insert', into: 'column', index: 1, before: 'e_img' })
  })

  it('B22a: the empty canvas is a new-section target; an empty section’s own area adds to its column', () => {
    document.body.innerHTML = `
      <div data-b-empty-page=""><p>Empty</p></div>
      <section data-b="s_e"><div data-b="c_e1"></div><div data-b="c_e2"></div></section>
      <section data-b="s_bgpic"><div data-b="c_x"></div></section>`
    const q = (id: string) => document.querySelector(`[data-b="${id}"]`)!
    box(document.querySelector('[data-b-empty-page]')!, 0, 0, 1000, 500)
    box(q('s_e'), 0, 500, 1000, 300)
    box(q('c_e1'), 0, 520, 500, 260)
    box(q('c_e2'), 500, 520, 500, 260)
    box(q('s_bgpic'), 0, 800, 1000, 200)
    box(q('c_x'), 0, 820, 1000, 160)
    const nodes = new Map<string, TreeNode>([
      ['s_e', { id: 's_e', type: 'section', style: {} }],
      ['c_e1', { id: 'c_e1', type: 'column', style: {} }],
      ['c_e2', { id: 'c_e2', type: 'column', style: {} }],
      ['s_bgpic', { id: 's_bgpic', type: 'section', style: { base: { background: { type: 'image', image: { media_id: 'm' } } } } }],
      ['c_x', { id: 'c_x', type: 'column', style: {} }],
    ])
    expect(fileTargetAt(document.querySelector('[data-b-empty-page] p'), { x: 10, y: 10 }, nodes)).toEqual({ node_id: PAGE_DROP_ID, kind: 'insert', into: 'page', index: 0, before: null, rect: { x: 0, y: 0, w: 1000, h: 500 } })
    expect(dropTargetOf(fileTargetAt(document.querySelector('[data-b-empty-page]'), { x: 1, y: 1 }, nodes)!)).toEqual({ node_id: PAGE_DROP_ID, kind: 'insert', into: 'page', index: 0, before: null })
    // The section's padding over its second column → that column; Shift keeps the background.
    expect(fileTargetAt(q('s_e'), { x: 700, y: 505 }, nodes)).toMatchObject({ node_id: 'c_e2', kind: 'insert', into: 'column', index: 0, before: null })
    expect(fileTargetAt(q('s_e'), { x: 700, y: 505 }, nodes, { background: true })).toMatchObject({ node_id: 's_e', kind: 'background' })
    // A section that already has a background picture keeps taking it (B10).
    expect(fileTargetAt(q('s_bgpic'), { x: 10, y: 805 }, nodes)).toMatchObject({ node_id: 's_bgpic', kind: 'background' })
  })

  it('B24c: a slide / tile of a hero slider or banner grid is that banner’s picture; Shift and other sections keep the background', () => {
    document.body.innerHTML = `
      <section data-b="s_h"><div data-b="c_h"><div data-b="e_slider"><div data-b-banner="ban-1"><h2>Eid sale</h2></div></div></div></section>
      <section data-b="s_t"><div data-b="c_t"><p data-b="e_t">Text</p></div></section>`
    const q = (id: string) => document.querySelector(`[data-b="${id}"]`)!
    box(q('s_h'), 0, 0, 1000, 400)
    box(q('c_h'), 0, 0, 1000, 400)
    box(q('e_slider'), 0, 0, 1000, 400)
    box(document.querySelector('[data-b-banner]')!, 0, 0, 1000, 400)
    box(q('s_t'), 0, 400, 1000, 300)
    box(q('c_t'), 0, 400, 1000, 300)
    box(q('e_t'), 0, 450, 1000, 200)
    const nodes = new Map<string, TreeNode>([
      ['s_h', { id: 's_h', type: 'section', style: {} }],
      ['c_h', { id: 'c_h', type: 'column', style: {} }],
      ['e_slider', { id: 'e_slider', type: 'hero_slider', props: { items: [{ item_type: 'banner', item_id: 'ban-1' }] } }],
      ['s_t', { id: 's_t', type: 'section', style: {} }],
      ['c_t', { id: 'c_t', type: 'column', style: {} }],
      ['e_t', { id: 'e_t', type: 'text' }],
    ])
    const hit = fileTargetAt(document.querySelector('[data-b-banner] h2'), { x: 500, y: 200 }, nodes)
    expect(hit).toEqual({ node_id: 'e_slider', kind: 'banner', banner_id: 'ban-1', rect: { x: 0, y: 0, w: 1000, h: 400 } })
    expect(dropTargetOf(hit!)).toEqual({ node_id: 'e_slider', kind: 'banner', banner_id: 'ban-1' })
    expect(fileTargetAt(document.querySelector('[data-b-banner] h2'), { x: 500, y: 200 }, nodes, { background: true })).toMatchObject({ node_id: 's_h', kind: 'background' })
    // A normal section still takes the picture as its background.
    expect(fileTargetAt(q('e_t'), { x: 10, y: 550 }, nodes)).toMatchObject({ node_id: 's_t', kind: 'background' })
  })

  it('B24c: a double-click on a slide asks the editor for that banner’s form', () => {
    document.body.innerHTML = `<section data-b="s_h"><div data-b="c_h"><div data-b="e_slider"><p>Title</p><div data-b-banner="ban-1"><h2>Eid sale</h2></div></div></div></section>`
    const sections = [{ id: 's_h', type: 'section', columns: [{ id: 'c_h', elements: [{ id: 'e_slider', type: 'hero_slider', props: {} }] }] }] as unknown as RenderPageSection[]
    const post = vi.fn()
    const { result } = renderHook(() => useCanvasEditing({ post, sections, page: null, locale: 'en', selection: null }))
    const dblClick = (target: Element) => act(() => result.current.onDoubleClick({ target, clientX: 1, clientY: 1 } as unknown as MouseEvent))
    dblClick(document.querySelector('[data-b-banner] h2')!)
    expect(post).toHaveBeenCalledWith({ type: 'banner-edit', id: 'e_slider', banner_id: 'ban-1' })
    // Outside the slides: no banner form.
    post.mockClear()
    dblClick(document.querySelector('[data-b="e_slider"] > p')!)
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'banner-edit' }))
  })

  it('the protocol accepts drag-files, drop-files and banner-edit from the canvas', () => {
    for (const type of ['drag-files', 'drop-files', 'banner-edit']) {
      const event = new MessageEvent('message', { data: envelope({ type } as never), origin: ORIGIN, source: window })
      expect(readCanvasMessage(event, ORIGIN, window)).toMatchObject({ type })
    }
  })
})

describe('B21 files dropped on the canvas', () => {
  const doc = documentOf([elementNode('heading', 'e_head', { text: 'Fresh bread' }), elementNode('image', 'e_img', { media_id: IMAGE_MEDIA_ID, alt: 'Loaf' })])
  const payload = payloadOf(doc, { source: 'draft' })

  async function mount() {
    const posted: { type: string; [key: string]: unknown }[] = []
    vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
      posted.push(data as { type: string })
    })
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={ORIGIN} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: ORIGIN, source: window })))
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send({ type: 'render', sections: payload.sections, data: payload.data, media: payload.media, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })
    await screen.findByRole('heading', { name: 'Fresh bread' })
    return { sent: (type: string) => posted.filter((m) => m.type === type) }
  }

  /** A drag event at a point (jsdom has no DragEvent coordinates). */
  const drag = (type: 'dragOver' | 'drop', el: Element, init: { dataTransfer: unknown; shiftKey?: boolean }, y = 0) => {
    const event = createEvent[type](el, init)
    Object.defineProperty(event, 'clientX', { value: 1 })
    Object.defineProperty(event, 'clientY', { value: y })
    fireEvent(el, event)
  }

  const transfer = (files: File[]) => ({ types: ['Files'], files, items: files.map(() => ({ kind: 'file' })), dropEffect: 'none' })

  it('tells the editor where the files would land, and hands several files over as drop-files', async () => {
    const { sent } = await mount()
    const heading = screen.getByRole('heading', { name: 'Fresh bread' })
    const files = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.jpg', { type: 'image/jpeg' })]
    const dataTransfer = transfer(files)
    // jsdom draws nothing (0-size boxes): the pointer is at the heading's top edge.
    drag('dragOver', heading, { dataTransfer })
    expect(dataTransfer.dropEffect).toBe('copy')
    expect(sent('drag-files')).toEqual([expect.objectContaining({ over: expect.objectContaining({ node_id: 'c_row0', kind: 'insert', into: 'column', before: 'e_head', line: true }), count: 2 })])
    // The same place again: not repeated.
    drag('dragOver', heading, { dataTransfer })
    expect(sent('drag-files')).toHaveLength(1)
    drag('drop', heading, { dataTransfer })
    expect(sent('drop-files')).toEqual([expect.objectContaining({ target: { node_id: 'c_row0', kind: 'insert', into: 'column', index: 0, before: 'e_head' }, files })])
    expect(sent('drag-files').at(-1)).toMatchObject({ over: null })
    expect(sent('image-drop')).toHaveLength(0)
  })

  it('one file on a picture is still the B10 image-drop; several replace it and add the rest (drop-files); at most 10 go', async () => {
    const { sent } = await mount()
    const image = document.querySelector<HTMLElement>('[data-b="e_img"]')!
    const one = new File(['x'], 'photo.png', { type: 'image/png' })
    fireEvent.drop(image, { dataTransfer: transfer([one]) })
    expect(sent('image-drop')).toEqual([expect.objectContaining({ id: 'e_img', target: 'image', file: one })])
    expect(sent('drop-files')).toHaveLength(0)

    const twelve = Array.from({ length: 12 }, (_, i) => new File([String(i)], `p${i}.png`, { type: 'image/png' }))
    fireEvent.drop(image, { dataTransfer: transfer(twelve) })
    const [drop] = sent('drop-files') as unknown as [{ target: unknown; files: File[] }]
    expect(drop.target).toEqual({ node_id: 'e_img', kind: 'replace' })
    expect(drop.files).toHaveLength(10)
    expect(sent('image-drop')).toHaveLength(1)
  })

  it('B22a: files dropped on the empty canvas go to a new section (drop-files, even one file)', async () => {
    await mount()
    const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: ORIGIN, source: window })))
    const posted = vi.mocked(window.postMessage)
    posted.mockClear()
    send({ type: 'render', sections: [], data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })
    const empty = await screen.findByTestId('canvas-empty')
    const one = new File(['x'], 'photo.png', { type: 'image/png' })
    drag('dragOver', empty, { dataTransfer: transfer([one]) })
    drag('drop', empty, { dataTransfer: transfer([one]) })
    const types = posted.mock.calls.map(([m]) => m as { type: string; target?: unknown; over?: unknown })
    expect(types.find((m) => m.type === 'drag-files' && m.over)).toMatchObject({ over: { node_id: PAGE_DROP_ID, kind: 'insert', into: 'page' } })
    expect(types.filter((m) => m.type === 'drop-files')).toEqual([expect.objectContaining({ target: { node_id: PAGE_DROP_ID, kind: 'insert', into: 'page', index: 0, before: null }, files: [one] })])
    expect(types.filter((m) => m.type === 'image-drop')).toHaveLength(0)
  })

  it('a dragged text (not files) is left alone; leaving the canvas clears the place', async () => {
    const { sent } = await mount()
    const heading = screen.getByRole('heading', { name: 'Fresh bread' })
    fireEvent.dragOver(heading, { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(sent('drag-files')).toHaveLength(0)
    drag('dragOver', heading, { dataTransfer: transfer([new File(['a'], 'a.png', { type: 'image/png' })]) })
    fireEvent.dragLeave(heading, { relatedTarget: null })
    expect(sent('drag-files').map((m) => m.over === null)).toEqual([false, true])
  })
})
