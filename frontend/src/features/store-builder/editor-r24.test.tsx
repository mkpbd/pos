import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail, seedFullMode } from './test-helpers'

/* R24 (G32): "Choose a picture" on an empty Image opens the picker, titled for choosing, not replacing. */

function mockEditor(content = cloneSample()) {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(content, 3)),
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
  return { user, select, fromCanvas }
}

/** The sample page with its image's picture taken off. */
function withEmptyImage() {
  const content = cloneSample()
  for (const section of content.sections) for (const column of section.columns) for (const element of column.elements) if (element.id === 'e_image') (element.props as Record<string, unknown>).media_id = null
  return content
}

beforeEach(() => {
  window.localStorage.clear()
  seedFullMode()
})

describe('store builder editor (R24 empty boxes say what to do)', () => {
  it('the canvas hint on an image with no picture opens "Choose a picture"', async () => {
    mockEditor(withEmptyImage())
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'image-replace', id: 'e_image', target: 'image' })
    expect(await screen.findByRole('dialog', { name: 'Choose a picture' })).toBeInTheDocument()
  })

  it('an image that has a picture still opens "Replace picture"', async () => {
    mockEditor()
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'image-replace', id: 'e_image', target: 'image' })
    expect(await screen.findByRole('dialog', { name: 'Replace picture' })).toBeInTheDocument()
  })
})
