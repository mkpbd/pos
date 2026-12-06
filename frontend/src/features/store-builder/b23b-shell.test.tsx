import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { setCanvasZoom } from './canvas-zoom'
import { detail } from './test-helpers'

/* B23b (DA): the left icon rail, the three-zone toolbar with its View menu and zoom readout, the compact mini toolbar. */

function mockEditor(locales = ['en']) {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'POST /storefront/builder/documents/doc-1/check': ok({ issues: [] }),
    'GET /storefront/builder/documents/doc-1/comments': ok([]),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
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

const rail = () => screen.getByRole('toolbar', { name: 'Panels' })
const panel = () => screen.getByTestId('left-panel')

describe('B23b editor shell', () => {
  it('while the editor opens it shows its shape: toolbar, rail and three panels', async () => {
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')
    const skeleton = await screen.findByTestId('editor-skeleton')
    expect(skeleton).toHaveAttribute('role', 'status')
    expect(skeleton).toHaveAttribute('aria-busy', 'true')
    expect(await screen.findByTitle(/Page canvas/)).toBeInTheDocument()
    expect(screen.queryByTestId('editor-skeleton')).toBeNull()
  })

  it('the rail switches panels, a second press hides the panel and a third shows it again', async () => {
    const user = userEvent.setup()
    mockEditor()
    await openEditor()
    const add = within(rail()).getByRole('button', { name: 'Add' })
    const layers = within(rail()).getByRole('button', { name: 'Layers' })
    expect(add).toHaveAttribute('aria-pressed', 'true')
    expect(within(panel()).getByRole('heading', { name: 'Add' })).toBeInTheDocument()

    await user.click(layers)
    expect(layers).toHaveAttribute('aria-pressed', 'true')
    expect(add).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('tree', { name: 'Page layers' })).toBeInTheDocument()

    // Pressing the active item hides the panel (the canvas gets the room); the item stays current.
    await user.click(layers)
    expect(panel()).not.toBeVisible()
    expect(layers).toHaveAttribute('aria-pressed', 'false')
    expect(layers).toHaveAttribute('aria-current', 'true')
    await user.click(layers)
    expect(panel()).toBeVisible()
    expect(screen.getByRole('tree', { name: 'Page layers' })).toBeInTheDocument()

    // The panel header's hide button does the same; another item shows its panel again.
    await user.click(within(panel()).getByRole('button', { name: 'Hide panel' }))
    expect(panel()).not.toBeVisible()
    await user.click(add)
    expect(panel()).toBeVisible()
    expect(add).toHaveAttribute('aria-pressed', 'true')
  })

  it('Check page and Comments open in the same fixed panel; closing one goes back to the last tab panel', async () => {
    const user = userEvent.setup()
    mockEditor()
    await openEditor()
    await user.click(within(rail()).getByRole('button', { name: 'Layers' }))
    await user.click(within(rail()).getByRole('button', { name: /Check page/ }))
    expect(await within(panel()).findByTestId('check-panel')).toBeInTheDocument()
    expect(within(rail()).getByRole('button', { name: /Check page/ })).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(rail()).getByRole('button', { name: /Comments/ }))
    expect(within(panel()).queryByTestId('check-panel')).toBeNull()
    expect(within(rail()).getByRole('button', { name: /Comments/ })).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(rail()).getByRole('button', { name: /Check page/ }))
    await user.click(within(panel()).getByRole('button', { name: 'Close the page check' }))
    expect(within(rail()).getByRole('button', { name: 'Layers' })).toHaveAttribute('aria-pressed', 'true')
    expect(panel().className).toContain('w-72')
  })

  it('the rail is one tab stop with arrow keys between its buttons', async () => {
    const user = userEvent.setup()
    mockEditor()
    await openEditor()
    const buttons = within(rail()).getAllByRole('button')
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1)
    buttons[0]!.focus()
    await user.keyboard('{ArrowDown}')
    expect(buttons[1]).toHaveFocus()
    await user.keyboard('{End}')
    expect(buttons.at(-1)).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(buttons[0]).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(buttons.at(-1)).toHaveFocus()
  })

  it('the toolbar: save status under the title, a zoom readout, the Edit in chip and one View menu for motion', async () => {
    const user = userEvent.setup()
    mockEditor(['en', 'bn'])
    await openEditor()
    const toolbar = screen.getByRole('banner', { name: 'Editor toolbar' })
    expect(within(toolbar).getByTestId('save-status')).toBeInTheDocument()
    // The panel toggles live on the rail now.
    expect(within(toolbar).queryByTestId('check-page-button')).toBeNull()
    expect(within(toolbar).queryByTestId('comments-button')).toBeNull()

    act(() => setCanvasZoom(0.49))
    expect(within(toolbar).getByTestId('canvas-zoom')).toHaveTextContent('Canvas zoom: 49 %')

    // B24a: Edit in is a chip on the toolbar itself, no longer in View.
    expect(within(toolbar).getByRole('group', { name: 'Edit in' })).toBeInTheDocument()
    await user.click(within(toolbar).getByRole('button', { name: 'View' }))
    const view = await screen.findByTestId('view-menu')
    expect(within(view).queryByRole('group', { name: 'Edit in' })).toBeNull()
    await user.click(within(view).getByRole('switch', { name: 'Preview motion' }))
    await waitFor(() => expect(within(toolbar).getByTestId('view-menu-button')).toHaveAccessibleName('View (a preview is on)'))
  })

  it('the mini toolbar keeps six actions inline; the rest are under ⋯', async () => {
    const user = userEvent.setup()
    mockEditor()
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'click', id: 's_story', ctrl: false, shift: false, meta: false })
    const mini = await screen.findByTestId('mini-toolbar')
    const inline = within(mini)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? '')
    // Drag, up, down, duplicate, delete (+ ⋯); a section has no text to edit here.
    expect(inline.filter((name) => !/More actions/.test(name)).length).toBeLessThanOrEqual(6)
    expect(within(mini).queryByRole('button', { name: 'Hide' })).toBeNull()
    expect(within(mini).queryByRole('button', { name: /Copy \(paste/ })).toBeNull()

    await user.click(within(mini).getByRole('button', { name: /More actions/ }))
    expect(await screen.findByRole('menuitem', { name: 'Hide' })).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem', { name: /^Copy/ }).length).toBeGreaterThan(0)
  })
})
