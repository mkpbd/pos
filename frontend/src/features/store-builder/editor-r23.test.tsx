import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail, seedFullMode } from './test-helpers'

/* R23 (G31): a just-added item opens on its Content tab; picking one already on the page keeps the tab. */

function mockEditor() {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/documents': ok([{ ...detail(), content: undefined }]),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'PUT /storefront/builder/documents/doc-1/draft': (init) => ok(detail(JSON.parse(String(init.body)).content, 4)),
  })
}

async function openEditor() {
  const user = userEvent.setup()
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTestId('builder-canvas')) as HTMLIFrameElement
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  const select = (id: string) => fromCanvas({ type: 'click', id, ctrl: false, shift: false, meta: false })
  return { user, select }
}

const inspector = () => within(screen.getByTestId('inspector-panel'))
const activeTab = () => inspector().getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent

beforeEach(() => {
  window.localStorage.clear()
  seedFullMode()
})

describe('store builder editor (R23 a new item opens on its Content tab)', () => {
  it('after styling the heading, a new Image opens on Content with its picture chooser', async () => {
    mockEditor()
    const { user, select } = await openEditor()
    select('e_heading')
    await user.click(await inspector().findByRole('tab', { name: 'Style' }))
    expect(activeTab()).toBe('Style')

    await user.click(screen.getByRole('button', { name: 'Add Image' }))
    await vi.waitFor(() => expect(inspector().getAllByRole('button', { name: /Choose image/ }).length).toBeGreaterThan(0))
    expect(activeTab()).toBe('Content')
  })

  it('picking items already on the page keeps the tab, the new one too once it has been opened', async () => {
    mockEditor()
    const { user, select } = await openEditor()
    select('e_heading')
    await user.click(screen.getByRole('button', { name: 'Add Button' }))
    await vi.waitFor(() => expect(activeTab()).toBe('Content'))
    await user.click(inspector().getByRole('tab', { name: 'Style' }))

    select('e_text')
    await vi.waitFor(() => expect(activeTab()).toBe('Style'))
    select('e_heading')
    expect(activeTab()).toBe('Style')
  })

  it('the command box adds on the Content tab too', async () => {
    mockEditor()
    const { user, select } = await openEditor()
    select('e_text')
    await user.click(await inspector().findByRole('tab', { name: 'Style' }))
    await user.keyboard('{Control>}k{/Control}')
    const box = await screen.findByRole('dialog')
    await user.keyboard('divider')
    await user.click(within(box).getAllByRole('option').find((o) => /Divider/.test(o.textContent ?? ''))!)
    await vi.waitFor(() => expect(activeTab()).toBe('Content'))
    expect(inspector().getAllByText(/Divider/).length).toBeGreaterThan(0)
  })
})
