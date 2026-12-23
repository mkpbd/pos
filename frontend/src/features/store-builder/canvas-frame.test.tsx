import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { envelope, type CanvasMessage, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { cloneSample, samplePage } from '@/storefront/builder/test-payload'
import { POPUP_DEFAULTS } from '@/storefront/builder/validate'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { CanvasFrame, type CanvasHandle } from './canvas-frame'
import { leafRects, toolbarPosition } from './toolbar-position'
import { toRenderTree } from './render-tree'

const ORIGIN = window.location.origin

function setup(overrides: Partial<Parameters<typeof CanvasFrame>[0]> = {}) {
  const onSelect = vi.fn()
  const onHover = vi.fn()
  const onKey = vi.fn()
  const handle = createRef<CanvasHandle>()
  const page = samplePage({ source: 'draft' })
  const props = {
    bootstrap: bootstrapFixture(),
    locale: 'en',
    sections: page.sections,
    data: page.data,
    media: page.media,
    pending: [],
    selection: null,
    hover: null,
    errorIds: [],
    device: 'desktop' as const,
    dragging: false,
    indicator: null,
    onSelect,
    onHover,
    onKey,
    toolbar: () => <div data-testid="toolbar">Tools</div>,
    hoverLabel: (id: string) => `Label of ${id}`,
    handleRef: handle,
    ...overrides,
  }
  const view = render(<CanvasFrame {...props} />)
  const iframe = screen.getByTitle(/Page canvas/) as HTMLIFrameElement
  const child = iframe.contentWindow!
  const posted: (ParentMessage & { source: string })[] = []
  vi.spyOn(child, 'postMessage').mockImplementation((data: unknown) => {
    posted.push(data as ParentMessage & { source: string })
  })
  const fromCanvas = (data: CanvasMessage, init: { origin?: string; source?: MessageEventSource } = {}) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: init.origin ?? ORIGIN, source: init.source ?? child })))
  return { props, view, iframe, posted, fromCanvas, onSelect, onHover, onKey, handle }
}

describe('canvas frame (editor side)', () => {
  it('loads the canvas page with a title and answers ready with init and render', () => {
    const { iframe, posted, fromCanvas } = setup({ selection: 'e_heading' })
    expect(iframe.getAttribute('src')).toBe('/admin/builder-canvas')
    fromCanvas({ type: 'ready' })
    expect(posted.map((m) => m.type)).toEqual(['init', 'render'])
    expect(posted[1]).toMatchObject({ type: 'render', selection: 'e_heading', device: 'desktop', source: 'pos-builder', v: 1 })
  })

  it('render → rects → click selects; messages from another origin or window are ignored', () => {
    const { fromCanvas, onSelect, onHover, onKey, handle, view, props } = setup()
    fromCanvas({ type: 'ready' })
    fromCanvas({ type: 'rects', nodes: { e_heading: { x: 10, y: 50, w: 300, h: 40 } }, scrollY: 0, height: 2000, viewport: { w: 1366, h: 800 } })
    expect(handle.current!.rects()).toEqual({ e_heading: { x: 10, y: 50, w: 300, h: 40 } })

    fromCanvas({ type: 'click', id: 'e_heading' })
    expect(onSelect).toHaveBeenCalledWith('e_heading', { toggle: false, range: false })
    fromCanvas({ type: 'hover', id: 'e_text' })
    expect(onHover).toHaveBeenCalledWith('e_text')
    fromCanvas({ type: 'key', key: 'z', ctrl: true, shift: false, meta: false })
    expect(onKey).toHaveBeenCalledWith(expect.objectContaining({ key: 'z', ctrl: true }))

    fromCanvas({ type: 'click', id: 'e_text' }, { origin: 'https://evil.test' })
    fromCanvas({ type: 'click', id: 'e_text' }, { source: window })
    expect(onSelect).toHaveBeenCalledTimes(1)

    // B12: Ctrl/Cmd+click adds or takes out, Shift+click adds a range.
    fromCanvas({ type: 'click', id: 'e_text', meta: true })
    expect(onSelect).toHaveBeenLastCalledWith('e_text', { toggle: true, range: false })
    fromCanvas({ type: 'click', id: 'e_text', shift: true, ctrl: false })
    expect(onSelect).toHaveBeenLastCalledWith('e_text', { toggle: false, range: true })
    onSelect.mockClear()

    // With the rects known, the selected node gets its toolbar.
    view.rerender(<CanvasFrame {...props} selection="e_heading" />)
    expect(screen.getByTestId('toolbar')).toBeInTheDocument()
  })

  it('sends a new render when the draft changes', () => {
    const { posted, fromCanvas, view, props } = setup()
    fromCanvas({ type: 'ready' })
    const doc = cloneSample()
    const sections = toRenderTree(doc, { locale: 'en', now: Date.now() })
    view.rerender(<CanvasFrame {...props} sections={sections} device="mobile" />)
    expect(posted.at(-1)).toMatchObject({ type: 'render', device: 'mobile' })
  })

  it('B8b: a popup document sends its settings with the render message', () => {
    const popup = { ...structuredClone(POPUP_DEFAULTS), layout: 'slide_in' as const }
    const { posted, fromCanvas } = setup({ surroundings: 'popup', popup })
    fromCanvas({ type: 'ready' })
    expect(posted.at(-1)).toMatchObject({ type: 'render', surroundings: 'popup', popup: { layout: 'slide_in' } })
  })

  it('P1b: a product page zone sends the product it is previewed on; without one, no product field', () => {
    const product = { name: 'Red sneaker', price: '1250.00', image_url: '/media/red.jpg' }
    const { posted, fromCanvas, view, props } = setup({ surroundings: 'zone:product.below_price', product })
    fromCanvas({ type: 'ready' })
    expect(posted.at(-1)).toMatchObject({ type: 'render', surroundings: 'zone:product.below_price', product })
    view.rerender(<CanvasFrame {...props} surroundings="zone:product.bottom" product={null} />)
    expect(posted.at(-1)).toMatchObject({ type: 'render', surroundings: 'zone:product.bottom' })
    expect(posted.at(-1)).not.toHaveProperty('product')
  })

  it('B22b: a product page layout sends its preview product’s slug with every render; without one, no field', () => {
    const { posted, fromCanvas, view, props } = setup({ previewProduct: 'red-sneaker' })
    fromCanvas({ type: 'ready' })
    expect(posted.at(-1)).toMatchObject({ type: 'render', surroundings: 'page', previewProduct: 'red-sneaker' })
    view.rerender(<CanvasFrame {...props} previewProduct="blue-sneaker" />)
    expect(posted.at(-1)).toMatchObject({ type: 'render', previewProduct: 'blue-sneaker' })
    view.rerender(<CanvasFrame {...props} previewProduct={null} />)
    expect(posted.at(-1)).not.toHaveProperty('previewProduct')
  })
})

describe('canvas frame (B3)', () => {
  it('sends the draft theme after init, and again when it changes', () => {
    const { posted, fromCanvas, view, props } = setup({ theme: { colors: { primary: '#111111' } } })
    fromCanvas({ type: 'ready' })
    expect(posted.map((m) => m.type)).toEqual(['init', 'theme', 'render'])
    view.rerender(<CanvasFrame {...props} theme={{ colors: { primary: '#222222' } }} />)
    expect(posted.at(-1)).toMatchObject({ type: 'theme', settings: { colors: { primary: '#222222' } } })
  })

  it('draws a handle between side-by-side columns; arrow keys and dragging resize', () => {
    const onResize = vi.fn()
    const resizeRow = { rowId: 's_story', columns: [{ id: 'c_story_text', width: 50 }, { id: 'c_story_media', width: 50 }] }
    const { fromCanvas } = setup({ resizeRow, onResize })
    fromCanvas({ type: 'ready' })
    fromCanvas({ type: 'rects', nodes: { c_story_text: { x: 0, y: 100, w: 500, h: 300 }, c_story_media: { x: 524, y: 100, w: 500, h: 300 } }, scrollY: 0, height: 2000, viewport: { w: 1366, h: 800 } })
    const handle = screen.getByRole('separator', { name: 'Width of columns 1 and 2' })
    expect(handle).toHaveAttribute('aria-valuenow', '50')
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(onResize).toHaveBeenLastCalledWith('s_story', 0, 55, 'end')

    // 1000 px for 100 % at scale 1 in jsdom (area width 0 → scale 1): 10 px per percent.
    fireEvent.pointerDown(handle, { button: 0, clientX: 512, pointerId: 1 })
    expect(screen.getByTestId('column-resize-cover')).toBeInTheDocument()
    fireEvent.pointerMove(window, { clientX: 612, pointerId: 1 })
    expect(onResize).toHaveBeenLastCalledWith('s_story', 0, 60, 'move')
    expect(screen.getByTestId('column-resize-label')).toHaveTextContent('60 % | 40 %')
    fireEvent.pointerUp(window, { clientX: 612, pointerId: 1 })
    expect(onResize).toHaveBeenLastCalledWith('s_story', 0, 60, 'end')
    expect(screen.queryByTestId('column-resize-cover')).toBeNull()
  })

  it('no handle between stacked columns', () => {
    const resizeRow = { rowId: 's_story', columns: [{ id: 'c_story_text', width: 100 }, { id: 'c_story_media', width: 100 }] }
    const { fromCanvas } = setup({ resizeRow, onResize: vi.fn() })
    fromCanvas({ type: 'ready' })
    fromCanvas({ type: 'rects', nodes: { c_story_text: { x: 0, y: 0, w: 375, h: 300 }, c_story_media: { x: 0, y: 320, w: 375, h: 300 } }, scrollY: 0, height: 2000, viewport: { w: 375, h: 800 } })
    expect(screen.queryByRole('separator')).toBeNull()
  })
})

describe('toolbarPosition', () => {
  const area = { w: 1200, h: 800 }

  it('sits above a node when there is room', () => {
    expect(toolbarPosition({ x: 100, y: 200, w: 400, h: 60 }, 1, area, 380)).toEqual({ left: 100, top: 166 })
  })

  it('goes just below a node at the top of the page when that is on screen', () => {
    expect(toolbarPosition({ x: 0, y: 0, w: 1200, h: 300 }, 1, area, 380)).toEqual({ left: 0, top: 302 })
  })

  it('sits inside a tall top node at its top-right corner, so the first heading stays clear', () => {
    expect(toolbarPosition({ x: 0, y: 0, w: 1200, h: 2000 }, 1, area, 380)).toEqual({ left: 818, top: 2 })
  })

  it('never runs off the right edge, whatever its width', () => {
    expect(toolbarPosition({ x: 1000, y: 300, w: 150, h: 40 }, 1, area, 420)).toEqual({ left: 780, top: 266 })
  })

  // A column after Duplicate on heading + button: originals, then the selected copies, nothing below.
  const section = { x: 0, y: 0, w: 1200, h: 400 }
  const column = { x: 100, y: 10, w: 800, h: 380 }
  const heading = { x: 100, y: 20, w: 600, h: 40 }
  const button = { x: 100, y: 70, w: 120, h: 40 }
  const copyHeading = { x: 100, y: 120, w: 600, h: 40 }
  const copyButton = { x: 100, y: 170, w: 120, h: 40 }
  const copies = { x: 100, y: 120, w: 600, h: 90 }

  it('PB9 fix: goes below the selection when above would cover another item and below is clear', () => {
    const items = leafRects({ section, column, heading, button, copyHeading, copyButton })
    expect(items).toEqual([heading, button, copyHeading, copyButton])
    expect(toolbarPosition(copies, 1, area, 300, items)).toEqual({ left: 100, top: 212 })
  })

  it('counts a column and its only item, same box, once (a spacer section under the copy)', () => {
    // Measured in the browser after Ctrl+D on a section, with a spacer section below the copy.
    const rects = {
      s_intro: { x: 0, y: 0, w: 1366, h: 151 }, c_intro: { x: 114, y: 0, w: 1138, h: 151 }, e_title: { x: 114, y: 0, w: 1138, h: 48 }, e_story: { x: 114, y: 64, w: 1138, h: 27 }, e_buy: { x: 114, y: 107, w: 126, h: 44 },
      s_copy: { x: 0, y: 151, w: 1366, h: 151 }, c_copy: { x: 114, y: 151, w: 1138, h: 151 }, e_copy: { x: 114, y: 258, w: 126, h: 44 },
      s_space: { x: 0, y: 302, w: 1366, h: 24 }, c_space: { x: 114, y: 302, w: 1138, h: 24 }, e_space: { x: 114, y: 302, w: 1138, h: 24 },
    }
    expect(leafRects(rects).filter((r) => r.y === 302)).toHaveLength(1)
    expect(toolbarPosition(rects.s_copy, 0.67, { w: 915, h: 630 }, 296, leafRects(rects))).toEqual({ left: 0, top: 151 * 0.67 + 151 * 0.67 + 2 })
  })

  // R1: the page's first item (no room above): heading box full width, its words on the left.
  const top = {
    s: { x: 0, y: 0, w: 1200, h: 160 },
    c: { x: 100, y: 0, w: 800, h: 160 },
    heading: { x: 100, y: 0, w: 800, h: 48 },
    text: { x: 100, y: 64, w: 800, h: 27 },
    button: { x: 100, y: 107, w: 126, h: 44 },
  }
  const words = { heading: { x: 100, y: 4, w: 420, h: 40 }, text: { x: 100, y: 66, w: 200, h: 22 } }

  it('R1: puts the toolbar in the top heading’s empty top-right corner, not over the text under it', () => {
    expect(leafRects(top, words)).toEqual([words.heading, words.text, top.button])
    expect(toolbarPosition(top.heading, 1, area, 300, leafRects(top, words))).toEqual({ left: 598, top: 2 })
  })

  it('R1: sits just right of the words when they reach past the corner', () => {
    const half = { ...words, heading: { x: 100, y: 4, w: 560, h: 40 } }
    expect(toolbarPosition(top.heading, 1, area, 300, leafRects(top, half))).toEqual({ left: 666, top: 2 })
  })

  it('R7: no room right of the words — over the heading’s own top-right corner, not the text under it', () => {
    const narrow = { w: 900, h: 800 }
    const long = { ...words, heading: { x: 100, y: 4, w: 790, h: 40 } }
    expect(toolbarPosition(top.heading, 1, narrow, 300, leafRects(top, long))).toEqual({ left: 598, top: 2 })
    expect(toolbarPosition(top.heading, 1, narrow, 300, leafRects(top))).toEqual({ left: 598, top: 2 })
  })

  it('R7: below as before for an item shorter than the toolbar, or when the corner hides about as much', () => {
    const short = { ...top, heading: { x: 100, y: 0, w: 800, h: 36 } }
    expect(toolbarPosition(short.heading, 1, { w: 900, h: 800 }, 300, leafRects(short))).toEqual({ left: 100, top: 38 })
    // A badge in the top-right margin, right beside the heading: the corner hides it as much as below hides the text.
    const badge = { ...top, badge: { x: 610, y: 0, w: 300, h: 30 }, heading: { x: 100, y: 0, w: 800, h: 48 } }
    expect(toolbarPosition(badge.heading, 1, { w: 1200, h: 800 }, 300, [badge.badge, top.text, top.button])).toEqual({ left: 100, top: 50 })
  })

  it('R5: the text under the heading gets the spot right of its words — above hides the heading, below the button', () => {
    expect(toolbarPosition(top.text, 1, area, 300, leafRects(top, words))).toEqual({ left: 598, top: 66 })
    // No ink (words fill the box): no free spot beside them, so above as before.
    expect(toolbarPosition(top.text, 1, area, 300, leafRects(top))).toEqual({ left: 100, top: 30 })
  })

  // R6: a new Image right under a heading, the next item right under it; no words in the picture.
  const pic = {
    s: { x: 0, y: 0, w: 1200, h: 420 },
    c: { x: 100, y: 0, w: 800, h: 420 },
    heading: { x: 100, y: 20, w: 600, h: 40 },
    image: { x: 100, y: 70, w: 800, h: 300 },
    text: { x: 100, y: 372, w: 800, h: 27 },
  }
  const picWords = [{ x: 100, y: 24, w: 420, h: 32 }, { x: 100, y: 374, w: 300, h: 22 }]

  it('R6: a picture with the item above and the next one tight gets its own top-right corner, not the heading', () => {
    expect(toolbarPosition(pic.image, 1, area, 300, leafRects(pic), picWords)).toEqual({ left: 598, top: 72 })
  })

  it('R6: never over words in the item, never on an older canvas (no words), never on a short item', () => {
    // R12: above, slid to the right edge, where it hides 100 px of the heading instead of 300.
    const above = { left: 600, top: 36 }
    const caption = [...picWords, { x: 600, y: 72, w: 280, h: 20 }]
    expect(toolbarPosition(pic.image, 1, area, 300, leafRects(pic), caption)).toEqual(above)
    expect(toolbarPosition(pic.image, 1, area, 300, leafRects(pic))).toEqual(above)
    const short = { ...pic, image: { x: 100, y: 70, w: 800, h: 36 }, text: { x: 100, y: 108, w: 800, h: 27 } }
    expect(toolbarPosition(short.image, 1, area, 300, leafRects(short), picWords)).toEqual(above)
  })

  it('stays above when below would cover about as much — R12: on the right, clear of the button', () => {
    const footer = { x: 100, y: 214, w: 600, h: 40 }
    expect(toolbarPosition(copies, 1, area, 300, leafRects({ section, column, heading, button, copyHeading, copyButton, footer }))).toEqual({ left: 400, top: 86 })
  })

  // R12: a new Divider between a short heading and a text; each draws its words on the left.
  const rule = {
    s: { x: 0, y: 0, w: 1200, h: 120 },
    c: { x: 100, y: 0, w: 800, h: 120 },
    heading: { x: 100, y: 20, w: 800, h: 40 },
    divider: { x: 100, y: 70, w: 800, h: 2 },
    text: { x: 100, y: 80, w: 800, h: 20 },
  }

  it('R12: a thin item under a short heading gets its toolbar above on the right, clear of the words', () => {
    const ink = { heading: { x: 100, y: 20, w: 400, h: 40 }, text: { x: 100, y: 82, w: 200, h: 16 } }
    expect(toolbarPosition(rule.divider, 1, area, 300, leafRects(rule, ink))).toEqual({ left: 600, top: 36 })
  })

  it('R12: stays above on the left when the right hides about as much (the words run across)', () => {
    const ink = { heading: { x: 100, y: 20, w: 790, h: 40 }, text: { x: 100, y: 82, w: 200, h: 16 } }
    expect(toolbarPosition(rule.divider, 1, area, 300, leafRects(rule, ink))).toEqual({ left: 100, top: 36 })
  })

  // R18: the first heading on a laptop (one line, thinner than the toolbar, words filling most of the
  // row), the text and button tight under it; each draws its words on the left.
  const lap = {
    s: { x: 0, y: 0, w: 900, h: 100 },
    c: { x: 100, y: 0, w: 800, h: 100 },
    heading: { x: 100, y: 0, w: 800, h: 30 },
    text: { x: 100, y: 40, w: 800, h: 16 },
    button: { x: 100, y: 64, w: 70, h: 24 },
  }
  const lapInk = { heading: { x: 100, y: 2, w: 700, h: 26 }, text: { x: 100, y: 40, w: 250, h: 16 } }

  it('R18: the first heading on a laptop gets its toolbar below on the right, clear of the text and the button', () => {
    expect(toolbarPosition(lap.heading, 1, { w: 900, h: 800 }, 300, leafRects(lap, lapInk))).toEqual({ left: 600, top: 32 })
  })

  it('R18: stays below on the left when the right hides about as much (no words known: the text box runs across)', () => {
    expect(toolbarPosition(lap.heading, 1, { w: 900, h: 800 }, 300, leafRects(lap))).toEqual({ left: 100, top: 32 })
  })

  it('R18: R7 keeps a heading taller than the toolbar in its own corner', () => {
    const tall = { ...lap, heading: { x: 100, y: 0, w: 800, h: 40 }, text: { x: 100, y: 50, w: 800, h: 16 }, button: { x: 100, y: 74, w: 70, h: 24 } }
    const ink = { heading: { x: 100, y: 2, w: 700, h: 36 }, text: { x: 100, y: 50, w: 250, h: 16 } }
    expect(toolbarPosition(tall.heading, 1, { w: 900, h: 800 }, 300, leafRects(tall, ink))).toEqual({ left: 598, top: 2 })
  })

  it('stays above a text between a wide heading and a small button: a strip of the heading, not the whole button', () => {
    const items = [{ x: 100, y: 20, w: 800, h: 50 }, { x: 100, y: 80, w: 800, h: 20 }, { x: 100, y: 110, w: 120, h: 40 }]
    expect(toolbarPosition(items[1]!, 1, area, 300, items)).toEqual({ left: 100, top: 46 })
  })

  it('stays above when it covers nothing; the selection and what holds it never count', () => {
    expect(toolbarPosition(copyButton, 1, area, 300, [copyButton, column, { x: 400, y: 100, w: 200, h: 200 }])).toEqual({ left: 100, top: 136 })
  })
})

describe('canvas frame (B10)', () => {
  const rects = { e_heading: { x: 10, y: 100, w: 300, h: 40 }, s_features: { x: 0, y: 200, w: 1000, h: 300 } }

  it('hands edit messages to the editor and hides the mini toolbar while a text is edited', () => {
    const onEdit = vi.fn()
    const { fromCanvas, handle, posted } = setup({ selection: 'e_heading', onEdit })
    fromCanvas({ type: 'ready' })
    fromCanvas({ type: 'rects', nodes: rects, scrollY: 0, height: 2000, viewport: { w: 1366, h: 800 } })
    expect(screen.getByTestId('toolbar')).toBeInTheDocument()

    fromCanvas({ type: 'text-edit-start', id: 'e_heading', field: 'text', locale: 'en', kind: 'line' })
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'text-edit-start', id: 'e_heading', field: 'text' }))
    expect(screen.queryByTestId('toolbar')).toBeNull()
    expect(handle.current!.editing()).toBe('e_heading')

    // Ending the edit from the editor (another node chosen, undo, device switch).
    handle.current!.endTextEdit(true)
    expect(posted.at(-1)).toMatchObject({ type: 'end-text-edit', commit: true, source: 'pos-builder' })

    fromCanvas({ type: 'text-edit-commit', id: 'e_heading', field: 'text', value: 'New', locale: 'en' })
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'text-edit-commit', value: 'New' }))
    expect(screen.getByTestId('toolbar')).toBeInTheDocument()
    expect(handle.current!.editing()).toBeNull()
    // Nothing to end any more.
    const count = posted.length
    handle.current!.endTextEdit(false)
    expect(posted).toHaveLength(count)

    const file = new File(['x'], 'a.png', { type: 'image/png' })
    fromCanvas({ type: 'image-drop', id: 'e_image', target: 'image', file })
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'image-drop', id: 'e_image', file }))
    fromCanvas({ type: 'text-edit-link', id: 'e_text', field: 'html', url: null })
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'text-edit-link' }))
  })

  it('rerender sends the render again; edit-text focuses the canvas first; a desktop file drag lets the pointer through the overlay', () => {
    const { fromCanvas, handle, posted, iframe } = setup({ selection: 'e_heading' })
    fromCanvas({ type: 'ready' })
    const renders = () => posted.filter((m) => m.type === 'render').length
    const before = renders()
    act(() => handle.current!.rerender())
    expect(renders()).toBe(before + 1)

    const focus = vi.spyOn(iframe.contentWindow!, 'focus')
    handle.current!.editText('e_heading')
    expect(focus).toHaveBeenCalled()
    expect(posted.at(-1)).toMatchObject({ type: 'edit-text', id: 'e_heading' })

    const overlay = screen.getByTestId('canvas-overlay')
    expect(overlay).not.toHaveAttribute('data-file-drag')
    const files = new Event('dragenter') as Event & { dataTransfer: { types: string[] } }
    Object.defineProperty(files, 'dataTransfer', { value: { types: ['Files'] } })
    act(() => void window.dispatchEvent(files))
    expect(overlay).toHaveAttribute('data-file-drag', 'true')
    expect(overlay.className).toContain('[&_*]:pointer-events-none!')
    // Dropped on the canvas: the overlay comes back.
    fromCanvas({ type: 'image-drop', id: 'e_image', target: 'image', file: new File(['x'], 'a.png', { type: 'image/png' }) })
    expect(overlay).not.toHaveAttribute('data-file-drag')
    // A text being dragged (not a file) changes nothing.
    const text = new Event('dragenter') as Event & { dataTransfer: { types: string[] } }
    Object.defineProperty(text, 'dataTransfer', { value: { types: ['text/plain'] } })
    act(() => void window.dispatchEvent(text))
    expect(overlay).not.toHaveAttribute('data-file-drag')
  })

  it('edit-text, link results and the language go to the canvas; a language change is set-locale, not a new init', () => {
    const { fromCanvas, handle, posted, view, props } = setup()
    fromCanvas({ type: 'ready' })
    handle.current!.editText('e_heading')
    expect(posted.at(-1)).toMatchObject({ type: 'edit-text', id: 'e_heading' })
    expect(posted.at(-1)).not.toHaveProperty('field')
    handle.current!.editText('e_heading', 'text')
    expect(posted.at(-1)).toMatchObject({ type: 'edit-text', id: 'e_heading', field: 'text' })
    handle.current!.linkResult('/shop')
    expect(posted.at(-1)).toMatchObject({ type: 'text-edit-link-result', url: '/shop' })

    posted.length = 0
    view.rerender(<CanvasFrame {...props} locale="bn" />)
    expect(posted.map((m) => m.type)).toEqual(['set-locale'])
    expect(posted[0]).toMatchObject({ locale: 'bn' })
  })

  it('sends the store’s uploaded fonts with the theme, and again when they change', () => {
    const fonts = [{ id: 'f-1', key: 'custom:f-1', name: 'Shapla', family: 'sf-custom-f1', url: '/fonts/f1.woff2' }]
    const { fromCanvas, posted, view, props } = setup({ theme: { colors: { primary: '#111111' } }, fonts })
    fromCanvas({ type: 'ready' })
    expect(posted.find((m) => m.type === 'theme')).toMatchObject({ fonts })
    view.rerender(<CanvasFrame {...props} fonts={[]} />)
    expect(posted.at(-1)).toMatchObject({ type: 'theme', fonts: [] })
  })

  it('draws upload progress over the node', () => {
    const { fromCanvas } = setup({ uploads: { s_features: { progress: 0.42, name: 'farm.jpg' } } })
    fromCanvas({ type: 'ready' })
    fromCanvas({ type: 'rects', nodes: rects, scrollY: 0, height: 2000, viewport: { w: 1366, h: 800 } })
    const bar = screen.getByRole('progressbar', { name: 'Uploading farm.jpg' })
    expect(bar).toHaveAttribute('aria-valuenow', '42')
    expect(bar).toHaveTextContent('42 %')
  })

  it('spacing handles: drag snaps to 4 px with a badge (Alt = margin); arrow keys step by 4 px', () => {
    const onChange = vi.fn()
    const spacing = {
      nodeId: 's_features', label: 'section', deviceLabel: 'mobile',
      values: { padding: { top: 48, bottom: 48 }, margin: { top: 0, bottom: null } }, onChange,
    }
    const { fromCanvas } = setup({ selection: 's_features', spacing })
    fromCanvas({ type: 'ready' })
    fromCanvas({ type: 'rects', nodes: rects, scrollY: 0, height: 2000, viewport: { w: 1366, h: 800 } })
    const bottom = screen.getByRole('slider', { name: 'Padding bottom of the section on mobile' })
    expect(bottom).toHaveAttribute('aria-valuenow', '48')

    fireEvent.pointerDown(bottom, { button: 0, clientY: 500, pointerId: 1 })
    expect(screen.getByTestId('spacing-cover')).toBeInTheDocument()
    fireEvent.pointerMove(window, { clientY: 517, pointerId: 1 })
    expect(onChange).toHaveBeenLastCalledWith('padding', 'bottom', 64, 'move')
    expect(screen.getByTestId('spacing-badge')).toHaveTextContent('Padding bottom · 64 px')
    fireEvent.pointerUp(window, { clientY: 517, pointerId: 1 })
    expect(onChange).toHaveBeenLastCalledWith('padding', 'bottom', 64, 'end')
    expect(screen.queryByTestId('spacing-cover')).toBeNull()

    // Alt + drag up on the top edge grows the margin above.
    const top = screen.getByRole('slider', { name: 'Padding top of the section on mobile' })
    fireEvent.pointerDown(top, { button: 0, clientY: 200, altKey: true, pointerId: 2 })
    fireEvent.pointerMove(window, { clientY: 176, pointerId: 2 })
    expect(onChange).toHaveBeenLastCalledWith('margin', 'top', 24, 'move')
    expect(screen.getByTestId('spacing-badge')).toHaveTextContent('Margin top · 24 px')
    fireEvent.pointerUp(window, { clientY: 176, pointerId: 2 })

    fireEvent.keyDown(top, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith('padding', 'top', 52, 'end')
    // A margin set in a unit that can't be dragged is left alone.
    onChange.mockClear()
    fireEvent.keyDown(bottom, { key: 'ArrowDown', altKey: true })
    expect(onChange).not.toHaveBeenCalled()
  })
})
