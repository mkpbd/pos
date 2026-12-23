import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { hiddenOnDevice } from './device-hidden'
import { detail, seedFullMode } from './test-helpers'

/* R15 (G23): an item set not to show on a device stays on the editor canvas in that device's view, tagged, with a Layers mark. */

function sample(): BuilderContent {
  const content = cloneSample()
  for (const section of content.sections)
    for (const column of section.columns) for (const element of column.elements) if (element.id === 'e_text') element.visibility = { desktop: true, tablet: true, mobile: false }
  return content
}

function mockEditor() {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(sample(), 3)),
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
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  fromCanvas({
    type: 'rects',
    nodes: { e_heading: { x: 20, y: 320, w: 500, h: 40 }, e_text: { x: 20, y: 370, w: 500, h: 80 }, e_button: { x: 20, y: 460, w: 200, h: 40 } },
    scrollY: 0,
    height: 2000,
    viewport: { w: 1366, h: 900 },
  })
}

beforeEach(() => seedFullMode())

describe('hiddenOnDevice (R15)', () => {
  it('lists the outermost nodes not shown on the device', () => {
    const content = sample()
    // The sample's spacer is already set not to show on phones.
    expect(hiddenOnDevice(content.sections, 'mobile')).toEqual(['e_text', 'e_spacer'])
    expect(hiddenOnDevice(content.sections, 'desktop')).toEqual([])
    // A hidden section takes what it holds with it: only the section is listed.
    const first = content.sections[0]!
    first.visibility = { desktop: true, tablet: false, mobile: true }
    expect(hiddenOnDevice(content.sections, 'tablet')).toEqual([first.id])
  })
})

describe('store builder editor (R15 items hidden on a device)', () => {
  it('tags the item on the canvas and marks its Layers row only in the device view it is hidden in', async () => {
    const user = userEvent.setup()
    mockEditor()
    await openEditor()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    await screen.findByTestId('layers-scroll')
    // Desktop: shown there, nothing to tag.
    expect(screen.queryByTestId('device-hidden-e_text')).not.toBeInTheDocument()
    expect(screen.queryByTestId('layer-device-hidden')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mobile view' }))
    const tag = await screen.findByTestId('device-hidden-e_text')
    expect(tag).toHaveTextContent('Not on phones')
    expect(tag).toHaveAttribute('title', expect.stringContaining('Advanced → Show on'))
    expect(screen.queryByTestId('device-hidden-e_heading')).not.toBeInTheDocument()
    // The text's row and the sample's spacer (also not on phones) carry the mark; the heading's doesn't.
    const marks = within(screen.getByTestId('layers-scroll')).getAllByTestId('layer-device-hidden')
    expect(marks).toHaveLength(2)
    for (const mark of marks) expect(mark).toHaveAccessibleName('Not on phones')
    expect(marks.map((mark) => mark.closest('[data-layer-id]')?.getAttribute('data-layer-id'))).toEqual(['e_text', 'e_spacer'])

    await user.click(screen.getByRole('button', { name: 'Tablet view' }))
    expect(screen.queryByTestId('device-hidden-e_text')).not.toBeInTheDocument()
    expect(screen.queryByTestId('layer-device-hidden')).not.toBeInTheDocument()
  })
})
