import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage, type Rect } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { detail, seedFullMode } from './test-helpers'

/*
 * The header and footer are rows of columns like any page: a column can be added next to another
 * or deleted with what is in it (inspector, canvas bar, Delete key), and elements are dragged in.
 */

beforeAll(() => preloadInspectorForms())

const common = { visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const heading = (id: string, text: string) => ({ id, type: 'heading', props: { text, level: 2, link: null }, style: {}, ...common })
const column = (id: string, base: number, element: ReturnType<typeof heading>) => ({ id, type: 'column', width: { base, tablet: 100, mobile: 100 }, style: {}, elements: [element] })

/** Logo, search, account, wishlist and cart in a five-column row. */
const headerContent = (): BuilderContent =>
  ({
    schema_version: 1,
    sections: [
      {
        id: 's_head',
        type: 'section',
        props: { layout: 'boxed', anchor: null },
        style: {},
        ...common,
        columns: [
          column('c_logo', 20, heading('e_logo', 'Logo')),
          column('c_search', 40, heading('e_search', 'Search')),
          column('c_account', 15, heading('e_account', 'Account')),
          column('c_wish', 10, heading('e_wish', 'Wishlist')),
          column('c_cart', 15, heading('e_cart', 'Cart')),
        ],
      },
    ],
  }) as unknown as BuilderContent

async function openHeader(content: BuilderContent = headerContent()) {
  seedFullMode()
  const headerDetail = (content: BuilderContent, revision: number) => ({ ...detail(content, revision), kind: 'header', key: 'header', title: 'Header', path: null })
  const puts: BuilderContent[] = []
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(headerDetail(content, 3)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: BuilderContent }
      puts.push(body.content)
      return ok(headerDetail(body.content, body.revision + 1))
    },
  })
  renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTitle(/Page canvas/, {}, { timeout: 10_000 })) as HTMLIFrameElement
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined)
  const fromCanvas = (data: CanvasMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  return { fromCanvas, frame, puts }
}

const layerTree = () => screen.getByRole('tree', { name: /layers/i })
const columnRows = () => within(layerTree()).getAllByRole('treeitem').filter((row) => /^Column \d+ of \d+/.test(row.getAttribute('aria-label') ?? ''))
const columnCount = () => columnRows().length
/** Selects column `n` (1-based) from its Layers row. */
const pickColumn = (user: ReturnType<typeof userEvent.setup>, n: number) => user.click(within(layerTree()).getByRole('button', { name: new RegExp(`^Column ${n} of \\d+`) }))

async function showLayers(user: ReturnType<typeof userEvent.setup>) {
  if (!screen.queryByRole('tree', { name: /layers/i })) await user.click(screen.getByRole('button', { name: 'Layers' }))
  return layerTree()
}

describe('header columns', () => {
  it('adds a column after a column and deletes columns from the inspector, the canvas bar and the Delete key; undo restores', { timeout: 60_000 }, async () => {
    const user = userEvent.setup()
    await openHeader()
    await showLayers(user)
    expect(columnCount()).toBe(5)

    // Column 2 (search): "Add column after" puts an empty column after it and selects it.
    await pickColumn(user, 2)
    const inspector = await screen.findByRole('complementary', { name: 'Inspector' })
    await user.click(within(inspector).getByRole('button', { name: 'Add column after' }))
    await waitFor(() => expect(columnCount()).toBe(6))
    expect(columnRows()[2]).toHaveAttribute('aria-selected', 'true')
    // A full row (six columns) takes no more.
    expect(within(screen.getByRole('complementary', { name: 'Inspector' })).getByRole('button', { name: 'Add column after' })).toBeDisabled()

    // The new (empty) column goes with the Delete key, after confirming.
    await user.keyboard('{Delete}')
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete this column?' })
    expect(confirm).toHaveTextContent('the column next to it takes its width')
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(columnCount()).toBe(5))

    // The cart column goes with its element from the inspector's "Delete column".
    await pickColumn(user, 5)
    await user.click(within(await screen.findByRole('complementary', { name: 'Inspector' })).getByRole('button', { name: 'Delete column' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete this column?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(columnCount()).toBe(4))
    expect(within(layerTree()).queryByRole('treeitem', { name: /Cart/ })).not.toBeInTheDocument()

    // Undo brings it back.
    await user.click(within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(columnCount()).toBe(5))
    expect(within(layerTree()).getByRole('treeitem', { name: /Cart/ })).toBeInTheDocument()

    // The section's "Add column" adds one at the end.
    await user.click(within(layerTree()).getAllByRole('button', { name: /^Section/ })[0]!)
    await user.click(within(await screen.findByRole('complementary', { name: 'Inspector' })).getByRole('button', { name: 'Add column' }))
    await waitFor(() => expect(columnCount()).toBe(6))
    expect(columnRows()[5]).toHaveAttribute('aria-selected', 'true')
  })

  it('the canvas bar of a column adds one after it and deletes it', { timeout: 60_000 }, async () => {
    const user = userEvent.setup()
    const { fromCanvas } = await openHeader()
    // The canvas reports where the columns are (the bar sits above the selected one).
    const nodes: Record<string, Rect> = { s_head: { x: 0, y: 0, w: 1000, h: 100 } }
    ;['c_logo', 'c_search', 'c_account', 'c_wish', 'c_cart'].forEach((id, i) => (nodes[id] = { x: i * 200, y: 40, w: 200, h: 60 }))
    fromCanvas({ type: 'rects', nodes, scrollY: 0, height: 100, viewport: { w: 1000, h: 800 } } as never)
    await showLayers(user)
    fromCanvas({ type: 'click', id: 'c_logo', ctrl: false, shift: false, meta: false })
    const bar = await screen.findByTestId('mini-toolbar')
    await user.click(within(bar).getByRole('button', { name: 'Add a column after this one' }))
    await waitFor(() => expect(columnCount()).toBe(6))
    expect(columnRows()[1]).toHaveAttribute('aria-selected', 'true')

    // The wishlist column (the canvas knows where it is) goes from its bar, with its element.
    fromCanvas({ type: 'click', id: 'c_wish', ctrl: false, shift: false, meta: false })
    await waitFor(() => expect(within(layerTree()).getByTestId('layer-c_wish')).toHaveAttribute('aria-selected', 'true'))
    await user.click(within(await screen.findByTestId('mini-toolbar')).getByRole('button', { name: 'Delete column (Delete)' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete this column?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(columnCount()).toBe(5))
    expect(within(layerTree()).queryByRole('treeitem', { name: /Wishlist/ })).not.toBeInTheDocument()
  })

  it('takes elements dragged from the Add panel into a header column', { timeout: 60_000 }, async () => {
    const { fromCanvas, frame } = await openHeader()
    // The canvas: one 100 px high row, five columns side by side, one 40 px element in each.
    const widths = [['c_logo', 'e_logo', 20], ['c_search', 'e_search', 40], ['c_account', 'e_account', 15], ['c_wish', 'e_wish', 10], ['c_cart', 'e_cart', 15]] as const
    const nodes: Record<string, Rect> = { s_head: { x: 0, y: 0, w: 1000, h: 100 } }
    let x = 0
    for (const [col, el, w] of widths) {
      nodes[col] = { x, y: 0, w: w * 10, h: 100 }
      nodes[el] = { x, y: 0, w: w * 10, h: 40 }
      x += w * 10
    }
    fromCanvas({ type: 'rects', nodes, scrollY: 0, height: 100, viewport: { w: 1000, h: 800 } } as never)
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ left: 300, top: 50, right: 1300, bottom: 850, width: 1000, height: 800, x: 300, y: 50, toJSON: () => ({}) } as DOMRect)
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const source = await screen.findByTestId('add-heading')

    // Into the cart column, below its element (canvas x 900, y 80).
    fireEvent.pointerDown(source, { clientX: 100, clientY: 100, isPrimary: true, button: 0, pointerId: 1 })
    for (const [cx, cy] of [[1150, 110], [1200, 130], [1200, 132]]) {
      await act(async () => {
        fireEvent.pointerMove(document, { clientX: cx, clientY: cy, isPrimary: true, pointerId: 1 })
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    }
    fireEvent.pointerUp(document, { clientX: 1200, clientY: 132, isPrimary: true, pointerId: 1 })
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Layers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Layers' }))
    const rows = within(await screen.findByRole('tree', { name: /layers/i })).getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'))
    const cart = rows.indexOf('Column 5 of 5')
    expect(rows.slice(cart + 1)).toEqual(['Heading: Cart', expect.stringMatching(/^Heading/)])
  })

  it('moves an icon to another place in the row by dragging it (its column moves)', { timeout: 60_000 }, async () => {
    const user = userEvent.setup()
    const { fromCanvas, frame } = await openHeader()
    // Logo 0–200, search 200–600, account 600–750, wishlist 750–850, cart 850–1000; 100 px high.
    const cols = [['c_logo', 'e_logo', 0, 200], ['c_search', 'e_search', 200, 400], ['c_account', 'e_account', 600, 150], ['c_wish', 'e_wish', 750, 100], ['c_cart', 'e_cart', 850, 150]] as const
    const nodes: Record<string, Rect> = { s_head: { x: 0, y: 0, w: 1000, h: 100 } }
    for (const [col, el, x, w] of cols) {
      nodes[col] = { x, y: 0, w, h: 100 }
      nodes[el] = { x, y: 30, w, h: 40 }
    }
    fromCanvas({ type: 'rects', nodes, scrollY: 0, height: 100, viewport: { w: 1000, h: 800 } } as never)
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ left: 300, top: 50, right: 1300, bottom: 850, width: 1000, height: 800, x: 300, y: 50, toJSON: () => ({}) } as DOMRect)
    await showLayers(user)
    fromCanvas({ type: 'click', id: 'e_account', ctrl: false, shift: false, meta: false })
    const grip = within(await screen.findByTestId('mini-toolbar')).getByRole('button', { name: /^Drag/ })

    // Onto the right third of the cart (canvas x 980): the account column goes last.
    fireEvent.pointerDown(grip, { clientX: 960, clientY: 60, isPrimary: true, button: 0, pointerId: 1 })
    for (const [cx, cy] of [[1100, 90], [1270, 100], [1280, 100]]) {
      await act(async () => {
        fireEvent.pointerMove(document, { clientX: cx, clientY: cy, isPrimary: true, pointerId: 1 })
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    }
    expect(screen.getByTestId('drop-indicator').className).toMatch(/w-1/)
    fireEvent.pointerUp(document, { clientX: 1280, clientY: 100, isPrimary: true, pointerId: 1 })
    await waitFor(() => {
      const labels = within(layerTree()).getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'))
      expect(labels.filter((l) => l?.startsWith('Heading'))).toEqual(['Heading: Logo', 'Heading: Search', 'Heading: Wishlist', 'Heading: Cart', 'Heading: Account'])
    })
    expect(columnCount()).toBe(5)
  })

  it('sets a column\'s icons side by side and reorders them by dragging left or right', { timeout: 60_000 }, async () => {
    const user = userEvent.setup()
    // Logo, search and one column holding account, wishlist and cart.
    const content = headerContent()
    const [logo, search, account, wish, cart] = content.sections[0]!.columns!
    content.sections[0]!.columns = [logo!, search!, { ...account!, id: 'c_icons', width: { base: 40 }, elements: [...account!.elements, ...wish!.elements, ...cart!.elements] }]
    const { fromCanvas, frame, puts } = await openHeader(content)
    await showLayers(user)

    // The column's Content tab: "Elements: Side by side".
    await pickColumn(user, 3)
    const inspector = await screen.findByRole('complementary', { name: 'Inspector' })
    await user.click(within(inspector).getByRole('radio', { name: 'Side by side' }))
    await waitFor(() => expect(puts.at(-1)?.sections[0]!.columns![2]!.style).toEqual({ base: { layout: { direction: 'row' } } }), { timeout: 5_000 })

    // The canvas now shows them in a line: account 620–680, wishlist 700–760, cart 780–840.
    const nodes: Record<string, Rect> = {
      s_head: { x: 0, y: 0, w: 1000, h: 100 },
      c_logo: { x: 0, y: 0, w: 200, h: 100 }, e_logo: { x: 0, y: 30, w: 200, h: 40 },
      c_search: { x: 200, y: 0, w: 400, h: 100 }, e_search: { x: 200, y: 30, w: 400, h: 40 },
      c_icons: { x: 600, y: 0, w: 400, h: 100 }, e_account: { x: 620, y: 30, w: 60, h: 40 }, e_wish: { x: 700, y: 30, w: 60, h: 40 }, e_cart: { x: 780, y: 30, w: 60, h: 40 },
    }
    fromCanvas({ type: 'rects', nodes, scrollY: 0, height: 100, viewport: { w: 1000, h: 800 } } as never)
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ left: 300, top: 50, right: 1300, bottom: 850, width: 1000, height: 800, x: 300, y: 50, toJSON: () => ({}) } as DOMRect)
    fromCanvas({ type: 'click', id: 'e_wish', ctrl: false, shift: false, meta: false })
    const grip = within(await screen.findByTestId('mini-toolbar')).getByRole('button', { name: /^Drag/ })

    // Dragged right of the cart's middle (canvas x 830): wishlist goes last.
    fireEvent.pointerDown(grip, { clientX: 1030, clientY: 100, isPrimary: true, button: 0, pointerId: 1 })
    for (const [cx, cy] of [[1080, 100], [1120, 100], [1130, 100]]) {
      await act(async () => {
        fireEvent.pointerMove(document, { clientX: cx, clientY: cy, isPrimary: true, pointerId: 1 })
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    }
    expect(screen.getByTestId('drop-indicator').className).toMatch(/w-1/)
    fireEvent.pointerUp(document, { clientX: 1130, clientY: 100, isPrimary: true, pointerId: 1 })
    await waitFor(() => {
      const labels = within(layerTree()).getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'))
      expect(labels.filter((l) => l?.startsWith('Heading'))).toEqual(['Heading: Logo', 'Heading: Search', 'Heading: Account', 'Heading: Cart', 'Heading: Wishlist'])
    })
    expect(columnCount()).toBe(3)
  })

  it('the Layers rows of columns move, add and delete columns (⋯ menu, Alt+arrows) and have a drag handle', { timeout: 60_000 }, async () => {
    const user = userEvent.setup()
    await openHeader()
    await showLayers(user)
    const order = () => within(layerTree()).getAllByRole('treeitem').map((row) => row.getAttribute('aria-label')).filter((l) => l?.startsWith('Heading'))
    const menuOf = async (n: number) => {
      await user.click(within(columnRows()[n - 1]!).getByRole('button', { name: /^More actions for Column/ }))
      return screen.findByRole('menu')
    }
    expect(within(columnRows()[0]!).getByRole('button', { name: /^Drag Column 1 of 5/ })).toBeInTheDocument()

    // Cart's column one place earlier, then the first column's "earlier" is off.
    await user.click(within(await menuOf(5)).getByRole('menuitem', { name: 'Move column earlier' }))
    await waitFor(() => expect(order()).toEqual(['Heading: Logo', 'Heading: Search', 'Heading: Account', 'Heading: Cart', 'Heading: Wishlist']))
    expect(within(await menuOf(1)).getByRole('menuitem', { name: 'Move column earlier' })).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Escape}')

    // Alt+↓ on the logo's column row.
    within(layerTree()).getByRole('button', { name: /^Column 1 of 5/ }).focus()
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
    await waitFor(() => expect(order()).toEqual(['Heading: Search', 'Heading: Logo', 'Heading: Account', 'Heading: Cart', 'Heading: Wishlist']))

    // Add one after column 2, then delete it from its own menu.
    await user.click(within(await menuOf(2)).getByRole('menuitem', { name: 'Add column after' }))
    await waitFor(() => expect(columnCount()).toBe(6))
    await user.click(within(await menuOf(3)).getByRole('menuitem', { name: 'Delete column' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete this column?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(columnCount()).toBe(5))
    expect(order()).toHaveLength(5)
  })
})

