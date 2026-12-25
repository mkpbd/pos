import { createRef } from 'react'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BUILDER_SOURCE, envelope, PROTOCOL_VERSION, readCanvasMessage, readParentMessage, type CanvasMessage, type ParentMessage, type SmallTarget } from '@/storefront/builder/canvas/protocol'
import { createTouchTargets, findSmallTargets } from '@/storefront/builder/canvas/touch-targets'
import { samplePage } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { CanvasFrame, type CanvasHandle } from './canvas-frame'
import { touchTargetIssues } from './page-check-touch'
import { designNote, PREVIEW_KEY, previewWidth, resetPreviewPrefs, setPreviewPrefs, usePreviewPrefs } from './preview-size'
import { createEditorStore, EditorStoreContext } from './store'
import { detail } from './test-helpers'
import { Toolbar } from './toolbar'

/* B22c §2: the preview size inside Mobile / Tablet, the device frame and the small tap targets. */

const ORIGIN = window.location.origin

beforeEach(() => {
  window.localStorage.removeItem(PREVIEW_KEY)
  resetPreviewPrefs()
})

function toolbar(device: 'desktop' | 'tablet' | 'mobile' = 'mobile') {
  const store = createEditorStore(detail())
  store.getState().setDevice(device)
  const noop = () => {}
  render(
    <MemoryRouter>
      <TooltipProvider>
        <EditorStoreContext value={store}>
          <Toolbar canPublish onRename={async () => {}} onPreview={noop} onPublish={noop} onDiscard={noop} onHistory={noop} onShowProblem={noop} previewAs={false} />
        </EditorStoreContext>
      </TooltipProvider>
    </MemoryRouter>,
  )
  return store
}

function canvas(device: 'desktop' | 'tablet' | 'mobile', onSmallTargets?: (t: SmallTarget[]) => void) {
  const page = samplePage({ source: 'draft' })
  const props = {
    bootstrap: bootstrapFixture(), locale: 'en', sections: page.sections, data: page.data, media: page.media, pending: [], selection: null, hover: null, errorIds: [],
    device, dragging: false, indicator: null, onSelect: vi.fn(), onHover: vi.fn(), onKey: vi.fn(), toolbar: () => null, hoverLabel: (id: string) => id, handleRef: createRef<CanvasHandle>(), onSmallTargets,
  }
  const view = render(<CanvasFrame {...props} />)
  const frame = screen.getByTitle(/Page canvas/) as HTMLIFrameElement
  const child = frame.contentWindow!
  const posted: ParentMessage[] = []
  vi.spyOn(child, 'postMessage').mockImplementation((data: unknown) => void posted.push(data as ParentMessage))
  const fromCanvas = (message: CanvasMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(message), origin: ORIGIN, source: child })))
  return { frame, posted, fromCanvas, rerender: (next: 'desktop' | 'tablet' | 'mobile') => view.rerender(<CanvasFrame {...props} device={next} />) }
}

describe('preview size', () => {
  it('widths per device, sideways and the breakpoint note (the store: phones < 640 px, tablets < 1024 px)', () => {
    const prefs = { phone: 390, tablet: 820, laptop: 1180, turned: false, frame: { mobile: true, tablet: false }, touch: false }
    expect(previewWidth('mobile', prefs)).toBe(390)
    expect(previewWidth('tablet', prefs)).toBe(820)
    expect(previewWidth('laptop', prefs)).toBe(1180)
    expect(previewWidth('desktop', prefs)).toBe(1366)
    expect(previewWidth('mobile', { ...prefs, turned: true })).toBe(740)
    expect(previewWidth('mobile', { ...prefs, phone: 375, turned: true })).toBe(667)
    expect(designNote('mobile', 430)).toBeNull()
    expect(designNote('mobile', 667)).toMatch(/tablet design/)
    expect(designNote('tablet', 820)).toBeNull()
    expect(designNote('tablet', 1024)).toMatch(/computer design/)
  })

  it('the picker sets the width, remembers it and turns the phone sideways', async () => {
    const user = userEvent.setup()
    toolbar('mobile')
    await user.click(screen.getByTestId('preview-size-button'))
    expect(await screen.findByRole('menuitemradio', { name: '375 px (usual)' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('menuitemradio', { name: '414 px' }))
    await waitFor(() => expect(screen.getByTestId('preview-size-button')).toHaveAccessibleName('Preview size: 414 px'))
    expect(JSON.parse(window.localStorage.getItem(PREVIEW_KEY)!)).toMatchObject({ phone: 414 })

    await user.click(screen.getByTestId('preview-size-button'))
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Turn sideways (740 px)' }))
    await waitFor(() => expect(screen.getByTestId('preview-size-button')).toHaveAccessibleName('Preview size: 740 px'))

    // A new visit reads the stored choice.
    resetPreviewPrefs()
    expect(renderHook(() => usePreviewPrefs()).result.current).toMatchObject({ phone: 414, turned: true })
  })

  it('no picker on the computer', () => {
    toolbar('desktop')
    expect(screen.queryByTestId('preview-size-button')).not.toBeInTheDocument()
  })

  it('tablet: its own widths, no Turn or tap targets', async () => {
    const user = userEvent.setup()
    toolbar('tablet')
    await user.click(screen.getByTestId('preview-size-button'))
    expect((await screen.findAllByRole('menuitemradio')).map((item) => item.textContent)).toEqual(['768 px (usual)', '820 px', '1024 px'])
    expect(screen.queryByRole('menuitemcheckbox', { name: /Turn sideways/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitemcheckbox', { name: /tap targets/ })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitemcheckbox', { name: 'Tablet frame' })).toHaveAttribute('aria-checked', 'false')
  })

  it('the canvas draws at the chosen width and says when it shows another design', () => {
    setPreviewPrefs({ phone: 390 })
    const { frame, rerender } = canvas('mobile')
    expect(frame.style.width).toBe('390px')
    expect(screen.queryByTestId('preview-size-note')).not.toBeInTheDocument()
    act(() => setPreviewPrefs({ turned: true }))
    expect(frame.style.width).toBe('740px')
    expect(screen.getByTestId('preview-size-note')).toHaveTextContent('At 740 px your store shows the tablet design')
    rerender('desktop')
    expect(frame.style.width).toBe('1366px')
    expect(screen.queryByTestId('preview-size-note')).not.toBeInTheDocument()
  })
})

describe('device frame', () => {
  it('on by default for phones (with a status bar, none sideways), off for tablets; the toggle is remembered', async () => {
    const { rerender } = canvas('mobile')
    expect(screen.getByTestId('device-frame')).toHaveAttribute('data-status-bar')
    act(() => setPreviewPrefs({ turned: true }))
    expect(screen.getByTestId('device-frame')).not.toHaveAttribute('data-status-bar')
    rerender('tablet')
    expect(screen.queryByTestId('device-frame')).not.toBeInTheDocument()
    rerender('desktop')
    expect(screen.queryByTestId('device-frame')).not.toBeInTheDocument()
  })

  it('the toolbar toggle turns the phone frame off', async () => {
    const user = userEvent.setup()
    toolbar('mobile')
    await user.click(screen.getByTestId('preview-size-button'))
    const toggle = await screen.findByRole('menuitemcheckbox', { name: 'Phone frame' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await user.click(toggle)
    expect(JSON.parse(window.localStorage.getItem(PREVIEW_KEY)!).frame).toEqual({ mobile: false, tablet: false })
  })
})

describe('small tap targets', () => {
  it('touch-targets is a parent message and small-targets a canvas message', () => {
    const event = (data: unknown) => new MessageEvent('message', { data, origin: ORIGIN, source: window })
    expect(readParentMessage(event(envelope({ type: 'touch-targets', on: true })), ORIGIN, window)).toEqual({ type: 'touch-targets', on: true, source: BUILDER_SOURCE, v: PROTOCOL_VERSION })
    expect(readCanvasMessage(event(envelope({ type: 'small-targets', targets: [] })), ORIGIN, window)).toMatchObject({ type: 'small-targets' })
  })

  it('the editor sends the toggle in Mobile view only (on change and after a reload) and hands the report on', async () => {
    const reports: SmallTarget[][] = []
    const { posted, fromCanvas, rerender } = canvas('mobile', (t) => reports.push(t))
    fromCanvas({ type: 'ready' })
    expect(posted.map((m) => m.type)).not.toContain('touch-targets')
    act(() => setPreviewPrefs({ touch: true }))
    expect(posted.filter((m) => m.type === 'touch-targets')).toEqual([expect.objectContaining({ on: true })])
    posted.length = 0
    fromCanvas({ type: 'ready' })
    expect(posted.filter((m) => m.type === 'touch-targets')).toEqual([expect.objectContaining({ on: true })])
    rerender('desktop')
    expect(posted.filter((m) => m.type === 'touch-targets').at(-1)).toMatchObject({ on: false })

    const targets: SmallTarget[] = [{ id: 'e_button', what: 'button', label: 'Shop now', w: 90, h: 32 }]
    fromCanvas({ type: 'small-targets', targets })
    expect(reports).toEqual([targets])
  })

  describe('in the canvas', () => {
    const box = (w: number, h: number) => ({ x: 0, y: 0, width: w, height: h, top: 0, left: 0, right: w, bottom: h, toJSON: () => ({}) }) as DOMRect
    let sizes: Map<Element, [number, number]>
    beforeEach(() => {
      sizes = new Map()
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const [w, h] = sizes.get(this) ?? [0, 0]
        return box(w, h)
      })
      document.documentElement.dataset.device = 'mobile'
      document.body.innerHTML = `
        <div data-b="e_button"><a id="small" href="/shop">Shop now</a></div>
        <div data-b="e_big"><button id="big">Add to cart</button></div>
        <div data-b="e_text"><p>Read our <a id="inline" href="/terms">terms</a> first.</p></div>
        <div data-b="s_global" data-b-global="g1"><div data-b="e_inner"><input id="field" placeholder="Email" /></div></div>
        <div><a id="sample" href="/x">Sample</a></div>`
      const at = (id: string, w: number, h: number) => sizes.set(document.getElementById(id)!, [w, h])
      at('small', 90, 32)
      at('big', 200, 48)
      at('inline', 40, 18)
      at('field', 300, 36)
      at('sample', 20, 20)
    })
    afterEach(() => {
      document.body.innerHTML = ''
      delete document.documentElement.dataset.device
    })

    it('finds the page’s links, buttons and fields under 44 × 44 px (not links in a sentence, not the samples)', () => {
      expect(findSmallTargets(document).targets).toEqual([
        { id: 'e_button', what: 'link', label: 'Shop now', w: 90, h: 32 },
        { id: 's_global', what: 'field', label: 'Email', w: 300, h: 36 },
      ])
    })

    it('reports when the list changes and outlines them only while on', () => {
      const posted: CanvasMessage[] = []
      const touch = createTouchTargets()
      touch.measure(document, (m) => posted.push(m))
      touch.measure(document, (m) => posted.push(m))
      expect(posted).toHaveLength(1)
      expect(document.querySelectorAll('[data-b-small-tap]')).toHaveLength(0)
      touch.setOn(true)
      touch.measure(document, (m) => posted.push(m))
      expect(Array.from(document.querySelectorAll('[data-b-small-tap]')).map((el) => el.id)).toEqual(['small', 'field'])
      touch.setOn(false)
      touch.measure(document, (m) => posted.push(m))
      expect(document.querySelectorAll('[data-b-small-tap]')).toHaveLength(0)
      // Not on a phone: nothing is measured or reported.
      document.documentElement.dataset.device = 'desktop'
      sizes.set(document.getElementById('big')!, [20, 20])
      touch.measure(document, (m) => posted.push(m))
      expect(posted).toHaveLength(1)
    })
  })

  it('the page check warns per node, listing them', () => {
    const issues = touchTargetIssues(
      [
        { id: 'e_button', what: 'button', label: 'Shop now', w: 90, h: 32 },
        { id: 'e_button', what: 'link', label: '', w: 24, h: 24 },
        { id: 'e_gone', what: 'link', label: 'Old', w: 10, h: 10 },
      ],
      new Set(['e_button']),
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'small_tap_target', severity: 'warning', node_id: 'e_button', fix: { kind: 'focus', node_id: 'e_button', tab: 'style' } })
    expect(issues[0]!.message).toContain('these 2 are smaller than 44 × 44 px')
    expect(issues[0]!.message).toContain('“Shop now” button (90 × 32 px), link (24 × 24 px)')
    expect(touchTargetIssues(null, new Set())).toEqual([])
  })
})
