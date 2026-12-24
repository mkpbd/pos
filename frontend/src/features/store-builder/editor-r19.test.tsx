import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail, seedFullMode } from './test-helpers'

/* R19 (G27): Alt+↑ / Alt+↓ move the selected item on the page, as they do in Layers and as the toolbar's Move up / Move down. */

type Backend = { puts: { revision: number; content: BuilderContent }[] }

function mockEditor(): Backend {
  const b: Backend = { puts: [] }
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
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as Backend['puts'][number]
      b.puts.push(body)
      return ok(detail(body.content, body.revision + 1))
    },
  })
  return b
}

async function openEditor() {
  const user = userEvent.setup()
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  await user.click(screen.getByRole('button', { name: 'Layers' }))
  await screen.findByRole('tree')
  return { user, fromCanvas }
}

const select = (fromCanvas: (data: CanvasMessage) => void, id: string, ctrl = false) => fromCanvas({ type: 'click', id, ctrl, shift: false, meta: false })
const altKey = (key: 'ArrowUp' | 'ArrowDown'): CanvasMessage => ({ type: 'key', key, ctrl: false, shift: false, meta: false, alt: true })
const rowIds = () => within(screen.getByRole('tree')).getAllByRole('treeitem').map((r) => r.dataset.testid!.replace('layer-', ''))
const story = () => rowIds().filter((id) => ['e_heading', 'e_text', 'e_button'].includes(id))
const sectionOrder = () => within(screen.getByRole('tree')).getAllByRole('treeitem').filter((r) => r.getAttribute('aria-level') === '1').map((r) => r.dataset.testid!.replace('layer-', ''))
const selected = (id: string) => screen.getByTestId(`layer-${id}`).getAttribute('aria-selected')

beforeEach(() => seedFullMode())

describe('store builder editor (R19 Alt+arrows move the item on the page)', () => {
  it('moves the selected item one place from the canvas, keeps it selected, and undoes in one step', async () => {
    mockEditor()
    const { fromCanvas } = await openEditor()
    select(fromCanvas, 'e_heading')
    expect(story()).toEqual(['e_heading', 'e_text', 'e_button'])

    fromCanvas(altKey('ArrowDown'))
    await waitFor(() => expect(story()).toEqual(['e_text', 'e_heading', 'e_button']))
    expect(selected('e_heading')).toBe('true')
    fromCanvas(altKey('ArrowDown'))
    await waitFor(() => expect(story()).toEqual(['e_text', 'e_button', 'e_heading']))
    // Already last: it stays, and the selection does not jump either.
    fromCanvas(altKey('ArrowDown'))
    expect(story()).toEqual(['e_text', 'e_button', 'e_heading'])
    expect(selected('e_heading')).toBe('true')

    fromCanvas({ type: 'key', key: 'z', ctrl: true, shift: false, meta: false })
    await waitFor(() => expect(story()).toEqual(['e_text', 'e_heading', 'e_button']))

    // A plain arrow still moves the selection, not the item.
    fromCanvas({ type: 'key', key: 'ArrowDown', ctrl: false, shift: false, meta: false })
    await waitFor(() => expect(selected('e_button')).toBe('true'))
    expect(story()).toEqual(['e_text', 'e_heading', 'e_button'])
  })

  it('works from the editor window too (focus on the page body) and saves the new order', async () => {
    const b = mockEditor()
    const { fromCanvas } = await openEditor()
    select(fromCanvas, 'e_button')
    ;(document.activeElement as HTMLElement | null)?.blur()
    fireEvent.keyDown(document.body, { key: 'ArrowUp', altKey: true })
    await waitFor(() => expect(story()).toEqual(['e_heading', 'e_button', 'e_text']))
    await waitFor(() => expect(b.puts.at(-1)?.content.sections.find((s) => s.id === 's_story')?.columns[0]?.elements.map((e) => e.id)).toEqual(['e_heading', 'e_button', 'e_text']), { timeout: 4000 })
  })

  it('moves several selected items as a block', async () => {
    mockEditor()
    const { fromCanvas } = await openEditor()
    select(fromCanvas, 'e_text')
    select(fromCanvas, 'e_button', true)
    fromCanvas(altKey('ArrowUp'))
    await waitFor(() => expect(story()).toEqual(['e_text', 'e_button', 'e_heading']))
    expect([selected('e_text'), selected('e_button')]).toEqual(['true', 'true'])
  })

  it('in the phone view moves in the phone order only', async () => {
    const b = mockEditor()
    const { user, fromCanvas } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Mobile view' }))
    await screen.findByTestId('device-order-banner')
    select(fromCanvas, 's_products')
    fromCanvas(altKey('ArrowUp'))
    await waitFor(() => expect(sectionOrder()).toEqual(['s_hero', 's_story', 's_products', 's_features', 's_hidden']))
    await waitFor(() => expect(b.puts.at(-1)?.content.device_order).toEqual({ mobile: { root: ['s_hero', 's_story', 's_products', 's_features', 's_hidden'] } }), { timeout: 4000 })
    expect(b.puts.at(-1)?.content.sections.map((s) => s.id)).toEqual(['s_hero', 's_story', 's_features', 's_products', 's_hidden'])
  })

  it('lists Alt+↑ / Alt+↓ for the page in the shortcut sheet', async () => {
    mockEditor()
    const { user } = await openEditor()
    ;(document.activeElement as HTMLElement | null)?.blur()
    await user.keyboard('?')
    const sheet = await screen.findByTestId('shortcut-sheet')
    // Under "Changing the selection" (the page) as well as under Layers.
    const changing = within(sheet).getByRole('region', { name: 'Changing the selection' })
    expect(within(changing).getByRole('rowheader', { name: 'Move the item one place up or down' })).toBeInTheDocument()
  })
})
