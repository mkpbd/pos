import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail } from './test-helpers'

/* PB3: the right-click menu of a node, on the canvas and in Layers (and the menu key). */

type Backend = { puts: { revision: number; content: BuilderContent }[]; copies: unknown[] }

function mockEditor(): Backend {
  const b: Backend = { puts: [], copies: [] }
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/documents': ok([
      { ...detail(), content: undefined },
      { id: 'doc-2', kind: 'page', key: 'landing:sale', title: 'Big sale', path: '/p/sale', schema_version: 1, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null, published: null },
      { id: 'doc-3', kind: 'popup', key: 'popup:x', title: 'Welcome popup', schema_version: 1, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null, published: null },
    ]),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'POST /storefront/builder/sections/copy': (init) => {
      const body = JSON.parse(String(init.body)) as { document_ids: string[] }
      b.copies.push(body)
      return ok({ results: body.document_ids.map((id) => ({ document_id: id, title: 'Big sale', status: 'copied', section_id: 's_new', revision: 2 })) })
    },
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as Backend['puts'][number]
      b.puts.push(body)
      return ok({ ...detail(body.content, body.revision + 1) })
    },
  })
  return b
}

const RECTS = {
  s_story: { x: 0, y: 300, w: 1200, h: 400 },
  e_heading: { x: 20, y: 320, w: 500, h: 40 },
  e_text: { x: 20, y: 370, w: 500, h: 80 },
  e_button: { x: 20, y: 460, w: 200, h: 40 },
  e_image: { x: 620, y: 320, w: 500, h: 300 },
}

async function openEditor() {
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  const fromCanvas = (data: CanvasMessage) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  fromCanvas({ type: 'rects', nodes: RECTS, scrollY: 0, height: 2000, viewport: { w: 1366, h: 900 } })
  return { frame, fromCanvas }
}

const layerNames = () => within(screen.getByRole('tree')).getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'))

const menu = () => screen.findByRole('menu', { name: /actions$/ })
const itemNames = (m: HTMLElement) => within(m).getAllByRole('menuitem').map((item) => item.textContent?.trim())

describe('store builder editor (PB3 right-click menu)', () => {
  it('a right-click on a canvas node selects only it and opens its actions there; Delete asks first', async () => {
    const user = userEvent.setup()
    mockEditor()
    const { fromCanvas } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    fromCanvas({ type: 'click', id: 'e_text', ctrl: false, shift: false, meta: false })
    fromCanvas({ type: 'click', id: 'e_button', ctrl: true, shift: false, meta: false })
    expect(await screen.findByTestId('group-toolbar')).toBeInTheDocument()

    fromCanvas({ type: 'context-menu', id: 'e_heading', x: 40, y: 330 })
    const m = await menu()
    await waitFor(() => expect(screen.queryByTestId('group-toolbar')).not.toBeInTheDocument())
    // The open menu hides the rest of the editor from assistive tech.
    expect(screen.getByRole('treeitem', { name: 'Heading: Made fresh every morning', hidden: true })).toHaveAttribute('aria-selected', 'true')
    const names = itemNames(m)
    expect(names).toEqual(expect.arrayContaining(['Edit text on the page (Enter)', 'Duplicate' + 'Ctrl+D', 'Hide', 'Copy' + 'Ctrl+C', 'Delete' + 'Del']))
    // Delete is last, as on the Delete key.
    expect(names.at(-1)).toBe('Delete' + 'Del')

    await user.click(within(m).getByRole('menuitem', { name: /^Delete/ }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('Duplicate from the right-click menu adds a copy; Esc closes the menu', async () => {
    const user = userEvent.setup()
    mockEditor()
    const { fromCanvas } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    fromCanvas({ type: 'context-menu', id: 'e_button', x: 30, y: 470 })
    await user.click(within(await menu()).getByRole('menuitem', { name: /^Duplicate/ }))
    await waitFor(() => expect(layerNames().filter((name) => name?.startsWith('Button'))).toHaveLength(2))

    fromCanvas({ type: 'context-menu', id: 'e_button', x: 30, y: 470 })
    await menu()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu', { name: /actions$/ })).not.toBeInTheDocument())
  })

  it('a section has its own items (Save as template); a Layers row opens the same menu on right-click', async () => {
    const user = userEvent.setup()
    mockEditor()
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'context-menu', id: 's_story', x: 10, y: 310 })
    expect(itemNames(await menu())).toContain('Save as template')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu', { name: /actions$/ })).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const row = screen.getByRole('treeitem', { name: 'Heading: Made fresh every morning' })
    await user.pointer({ keys: '[MouseRight]', target: within(row).getByText('Made fresh every morning') })
    const m = await menu()
    expect(row).toHaveAttribute('aria-selected', 'true')
    expect(itemNames(m)).toEqual(expect.arrayContaining(['Hide', 'Copy' + 'Ctrl+C']))
  })

  it('"Show until…" opens its panel where the menu was', async () => {
    const user = userEvent.setup()
    mockEditor()
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'context-menu', id: 'e_button', x: 30, y: 470 })
    await user.click(within(await menu()).getByRole('menuitem', { name: /Show until/ }))
    const until = await screen.findByTestId('show-until')
    await waitFor(() => expect(screen.queryByRole('menu', { name: /actions$/ })).not.toBeInTheDocument())
    await user.click(within(until).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByTestId('show-until')).not.toBeInTheDocument())
  })

  it('the menu key (from the canvas) opens the selected node\'s menu at the node', async () => {
    mockEditor()
    const { fromCanvas } = await openEditor()
    fromCanvas({ type: 'click', id: 'e_image', ctrl: false, shift: false, meta: false })
    fromCanvas({ type: 'key', key: 'ContextMenu', ctrl: false, shift: false, meta: false })
    expect(itemNames(await menu())).toContain('Duplicate' + 'Ctrl+D')
  })
})
