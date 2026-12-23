import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { Element } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { EaseContext, type EaseUi } from './easy/ease-context'
import { easyShowAll, TIP_IDS, writeEase } from './easy/ease-store'
import { showOnOf, withShowOn, withShowUntil } from './easy/show-on-model'
import { forgetInspectorGroups } from './inspector/group-memory'
import { FormGroup } from './inspector/inspector-group'
import { detail } from './test-helpers'

/* B24c (EC) "Easy mode, really": a short Add list, closed advanced groups, Show on / Show until in the mini toolbar; a roomier shell on laptops. */

const THEME_SETTINGS = {
  colors: bootstrapFixture().theme.colors,
  typography: { heading_font: 'baloo', body_font: 'poppins' },
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1170, sticky_header: true, listing_columns: { desktop: 4, tablet: 3, mobile: 2 }, product: { gallery: 'left', thumbnails: 'bottom', sticky_summary: false, details: 'tabs' } },
  logo_media_id: null,
  favicon_media_id: null,
  announcement: { enabled: false, text: null, link: null, background: '#000000', foreground: '#ffffff', starts_at: null, ends_at: null },
  footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: {}, payment_logo_media_ids: [] },
}

function mockEditor() {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'PUT /storefront/builder/documents/doc-1/draft': ok({ draft_revision: 4, updated_at: '2026-12-06T10:00:00Z' }),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'POST /storefront/builder/documents/doc-1/check': ok({ issues: [] }),
    'GET /storefront/builder/documents/doc-1/comments': ok([]),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /storefront/theme/presets': ok([]),
    'GET /storefront/theme/draft': ok({ settings: THEME_SETTINGS, draft_revision: 0, has_unpublished_changes: false, published: null, custom_css: null, has_custom_css: false }),
  })
}

async function openEditor() {
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  fromCanvas({ type: 'rects', nodes: { s_story: { x: 0, y: 300, w: 1200, h: 400 }, e_heading: { x: 20, y: 320, w: 500, h: 40 } }, scrollY: 0, height: 2000, viewport: { w: 1366, h: 900 } })
  return { fromCanvas }
}

/** A laptop (≤ 1366 px) or a big screen, as `matchMedia` answers it. */
function screenWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query)
    return { matches: max ? width <= Number(max[1]) : false, media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false }
  })
}

const seedEase = (easy: boolean) => writeEase('u-1', { easy, tourSeen: true, tips: [...TIP_IDS] })
const panel = () => screen.getByTestId('left-panel')
const dock = () => screen.getByTestId('inspector-panel')
const select = (fromCanvas: (data: CanvasMessage) => void, id: string) => fromCanvas({ type: 'click', id, ctrl: false, shift: false, meta: false })

beforeEach(() => {
  easyShowAll.on = false
  forgetInspectorGroups()
})

afterEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('B24c Easy mode Add panel', () => {
  it('R17: the search finds elements by the command box words too (Bangla names, everyday words)', async () => {
    const user = userEvent.setup()
    seedEase(true)
    screenWidth(1600)
    mockEditor()
    await openEditor()
    const add = within(panel())
    const search = add.getByRole('searchbox', { name: 'Search elements' })
    const find = async (query: string) => {
      await user.clear(search)
      await user.type(search, query)
    }
    await find('ছবি')
    expect(add.getByTestId('add-image')).toBeInTheDocument()
    await find('photo')
    expect(add.getByTestId('add-image')).toBeInTheDocument()
    expect(add.queryByTestId('add-heading')).toBeNull()
    await find('carousel')
    expect(add.getByTestId('add-hero_slider')).toBeInTheDocument()
    await find('বাটন')
    expect(add.getByTestId('add-button')).toBeInTheDocument()
    // Names and hints still work; every word of the query must be found.
    await find('spacer')
    expect(add.getByTestId('add-spacer')).toBeInTheDocument()
    await find('photo zzzz')
    expect(add.queryByTestId('add-image')).toBeNull()
    expect(add.getByText(/zzzz/)).toBeInTheDocument()
  })

  it('shows the everyday elements; Show all elements reveals the rest for the session; search looks through all', async () => {
    const user = userEvent.setup()
    seedEase(true)
    screenWidth(1600)
    mockEditor()
    await openEditor()
    const add = within(panel())
    expect(add.getByTestId('add-heading')).toBeInTheDocument()
    expect(add.getByTestId('add-product_grid')).toBeInTheDocument()
    expect(add.getByTestId('add-order_form')).toBeInTheDocument()
    for (const type of ['custom_html', 'chart', 'scroll_story', 'illustration', 'animated_icon', 'inner_row', 'spacer', 'map']) {
      expect(add.queryByTestId(`add-${type}`)).toBeNull()
    }
    const shown = add.getAllByRole('button', { name: /^Add / }).length
    expect(shown).toBeGreaterThanOrEqual(25)
    expect(shown).toBeLessThanOrEqual(36)

    // A search finds a hidden one.
    await user.type(add.getByRole('searchbox', { name: 'Search elements' }), 'spacer')
    expect(add.getByTestId('add-spacer')).toBeInTheDocument()
    await user.clear(add.getByRole('searchbox', { name: 'Search elements' }))
    expect(add.queryByTestId('add-spacer')).toBeNull()

    await user.click(add.getByTestId('add-show-all'))
    expect(add.getByTestId('add-spacer')).toBeInTheDocument()
    expect(add.getByTestId('add-custom_html')).toBeInTheDocument()
    expect(add.getByTestId('add-show-fewer')).toBeInTheDocument()
  })

  it('full mode lists every element with no Show all link', async () => {
    seedEase(false)
    screenWidth(1600)
    mockEditor()
    await openEditor()
    const add = within(panel())
    expect(add.getByTestId('add-spacer')).toBeInTheDocument()
    expect(add.getByTestId('add-custom_html')).toBeInTheDocument()
    expect(add.queryByTestId('add-show-all')).toBeNull()
  })
})

describe('B24c Easy mode Content groups', () => {
  const ease = (easy: boolean): EaseUi => ({ easy, setEasy: () => {}, available: true, tipSeen: () => true, seeTip: () => {}, lang: 'en', bangla: false })
  const groups = (easy: boolean) =>
    render(
      <EaseContext value={ease(easy)}>
        <FormGroup part="content">main</FormGroup>
        <FormGroup part="effects">effects</FormGroup>
        <FormGroup part="advanced">more</FormGroup>
      </EaseContext>,
    )
  const toggle = (part: string) => within(screen.getByTestId(`form-group-${part}`)).getByRole('button')

  it('Effects and More settings start closed in Easy mode; the main group stays open', () => {
    groups(true)
    expect(toggle('content')).toHaveAttribute('aria-expanded', 'true')
    expect(toggle('effects')).toHaveAttribute('aria-expanded', 'false')
    expect(toggle('advanced')).toHaveAttribute('aria-expanded', 'false')
  })

  it('full mode opens them as before; a problem inside opens a closed group', () => {
    groups(false)
    expect(toggle('effects')).toHaveAttribute('aria-expanded', 'true')
    expect(toggle('advanced')).toHaveAttribute('aria-expanded', 'true')
    forgetInspectorGroups()
    render(
      <EaseContext value={ease(true)}>
        <FormGroup part="advanced" errors={{ layout: 'Choose a layout.' }} errorKeys={['layout']}>
          broken
        </FormGroup>
      </EaseContext>,
    )
    expect(screen.getAllByTestId('form-group-advanced').at(-1)).toHaveTextContent('broken')
  })
})

describe('B24c Show on / Show until', () => {
  const node = { id: 'e1', type: 'text', visibility: { desktop: true, tablet: true, mobile: true }, schedule: { starts_at: '2026-12-01T00:00:00+06:00', ends_at: null } } as unknown as Element

  it('maps the three choices to the device switches and keeps the schedule start', () => {
    expect(showOnOf(node.visibility)).toBe('all')
    expect(withShowOn(node, 'phone').visibility).toEqual({ desktop: false, tablet: false, mobile: true })
    expect(withShowOn(node, 'computer').visibility).toEqual({ desktop: true, tablet: true, mobile: false })
    expect(showOnOf({ desktop: true, tablet: false, mobile: true })).toBeNull()
    expect(withShowUntil(node, '2026-12-31T23:59:00+06:00').schedule).toEqual({ starts_at: '2026-12-01T00:00:00+06:00', ends_at: '2026-12-31T23:59:00+06:00' })
    expect(withShowUntil({ ...node, schedule: null }, null).schedule).toBeNull()
  })

  it('the mini toolbar writes the same device and end-time props the Advanced tab shows', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1600)
    mockEditor()
    const { fromCanvas } = await openEditor()
    select(fromCanvas, 'e_heading')
    const mini = await screen.findByTestId('mini-toolbar')
    await user.click(within(mini).getByRole('button', { name: /More actions/ }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Phones only' }))

    await user.click(within(mini).getByRole('button', { name: /More actions/ }))
    expect(await screen.findByRole('menuitemradio', { name: 'Phones only' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('menuitem', { name: /Show until/ }))
    const until = await screen.findByTestId('show-until')
    fireEvent.change(within(until).getByLabelText('Show until'), { target: { value: '2026-12-31T23:30' } })
    await user.click(within(until).getByRole('button', { name: 'Done' }))

    await user.click(screen.getByRole('tab', { name: 'Advanced' }))
    const devices = screen.getByRole('group', { name: 'Devices' })
    expect(within(devices).getByRole('button', { name: 'Show on desktop' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(devices).getByRole('button', { name: 'Show on tablet' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(devices).getByRole('button', { name: 'Show on mobile' })).toHaveAttribute('aria-pressed', 'true')
    const advanced = screen.getByRole('tabpanel', { name: 'Advanced' })
    expect(within(advanced).getAllByDisplayValue('2026-12-31T23:30')).toHaveLength(1)
  })
})

describe('R13 tablet-sized windows', () => {
  const rail = () => within(screen.getByRole('toolbar', { name: 'Panels' }))

  it('a window under 1280 px opens with the left panel closed; its rail item opens it', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1024)
    mockEditor()
    await openEditor()
    expect(panel()).not.toBeVisible()
    await user.click(rail().getByRole('button', { name: 'Add' }))
    expect(panel()).toBeVisible()
    expect(within(panel()).getByTestId('add-heading')).toBeVisible()
  })

  it('another rail item opens its own panel straight away', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(820)
    mockEditor()
    await openEditor()
    expect(panel()).not.toBeVisible()
    await user.click(rail().getByRole('button', { name: 'Layers' }))
    expect(panel()).toBeVisible()
    expect(within(panel()).getByRole('tree')).toBeInTheDocument()
  })

  it('Easy mode in a tablet window: the panel it picks (Templates) starts closed too; its rail item opens it', async () => {
    const user = userEvent.setup()
    seedEase(true)
    screenWidth(820)
    mockEditor()
    await openEditor()
    expect(panel()).not.toBeVisible()
    await user.click(rail().getByRole('button', { name: 'Templates' }))
    expect(panel()).toBeVisible()
  })

  it('a 1280 px window opens with the panel as before', async () => {
    seedEase(false)
    screenWidth(1280)
    mockEditor()
    await openEditor()
    expect(panel()).toBeVisible()
  })
})

describe('B24c roomier shell', () => {
  it('on a laptop (1280 px) the Add panel steps aside after an insert; its rail item shows it again', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1280)
    mockEditor()
    await openEditor()
    await user.click(within(panel()).getByTestId('add-heading'))
    await waitFor(() => expect(panel()).not.toBeVisible())
    await user.click(within(screen.getByRole('toolbar', { name: 'Panels' })).getByRole('button', { name: 'Add' }))
    expect(panel()).toBeVisible()
  })

  it('on a big screen (1600 px) the panel stays after an insert', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1600)
    mockEditor()
    await openEditor()
    await user.click(within(panel()).getByTestId('add-heading'))
    // The new heading is selected (the inspector shows its tabs).
    expect(await within(dock()).findByRole('tab', { name: 'Content' })).toBeInTheDocument()
    expect(panel()).toBeVisible()
  })

  it('the inspector folds to a strip, shows over the canvas while something is selected, and remembers the fold for the session', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1600)
    mockEditor()
    const { fromCanvas } = await openEditor()
    await user.click(screen.getByTestId('inspector-fold'))
    expect(dock()).toHaveAttribute('data-folded', 'true')
    expect(window.sessionStorage.getItem('pos.builder.inspector-folded')).toBe('1')
    expect(screen.getByTestId('inspector-overlay')).not.toBeVisible()

    select(fromCanvas, 'e_heading')
    await waitFor(() => expect(screen.getByTestId('inspector-overlay')).toBeVisible())
    expect(within(screen.getByTestId('inspector-overlay')).getByRole('tab', { name: 'Content' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show the inspector' }))
    expect(dock()).not.toHaveAttribute('data-folded')
    expect(window.sessionStorage.getItem('pos.builder.inspector-folded')).toBeNull()
  })

  it('the focus key (Ctrl + \\) hides both panels and shows them again; it is in the shortcut sheet', async () => {
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1600)
    mockEditor()
    const { fromCanvas } = await openEditor()
    await user.keyboard('{Control>}\\{/Control}')
    expect(panel()).not.toBeVisible()
    expect(dock()).not.toBeVisible()
    // From inside the canvas too.
    fromCanvas({ type: 'key', key: '\\', ctrl: true, shift: false, meta: false })
    expect(panel()).toBeVisible()
    expect(dock()).toBeVisible()

    await user.keyboard('?')
    const sheet = await screen.findByTestId('shortcut-sheet')
    expect(within(sheet).getByText('Hide both side panels, or show them again')).toBeInTheDocument()
  })

  it('the canvas zoom follows the room the panels leave', async () => {
    // The canvas area is the window minus the rail and the panels (jsdom has no layout).
    const observers: { cb: ResizeObserverCallback; self: ResizeObserver }[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          observers.push({ cb, self: this as unknown as ResizeObserver })
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.testid !== 'canvas-area') return 0
      const left = screen.queryByTestId('left-panel')
      const right = screen.queryByTestId('inspector-panel')
      const leftWidth = left && !left.hidden ? 288 : 0
      const rightWidth = !right || right.hidden ? 0 : right.dataset.folded ? 40 : 320
      return 1280 - 44 - leftWidth - rightWidth
    })
    const resize = () => act(() => observers.forEach(({ cb, self }) => cb([], self)))
    const user = userEvent.setup()
    seedEase(false)
    screenWidth(1280)
    mockEditor()
    await openEditor()
    resize()
    const zoom = () => screen.getByTestId('canvas-zoom')
    // (628 - 32) / 1366
    expect(zoom()).toHaveTextContent('Canvas zoom: 44 %')
    await user.click(screen.getByTestId('inspector-fold'))
    resize()
    // (908 - 32) / 1366
    expect(zoom()).toHaveTextContent('Canvas zoom: 64 %')
    await user.keyboard('{Control>}\\{/Control}')
    resize()
    // (1236 - 32) / 1366
    expect(zoom()).toHaveTextContent('Canvas zoom: 88 %')
    width.mockRestore()
  })
})
