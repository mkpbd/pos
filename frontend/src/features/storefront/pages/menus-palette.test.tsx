import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { MenuItemNode } from '@/features/storefront/api'
import { emptyNode, insertNode, MAX_MENU_DEPTH, nodeFromEntry, projectInsert, type EditorNode } from '@/features/storefront/menu-tree'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** MB: the "Add to menu" palette — pages, categories, brands and blog links dragged into the menu or added with "+". */

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn() }) }
})

afterEach(() => {
  resetAdminLocale()
  vi.restoreAllMocks()
})

/* ---------------------------------------------------------------- model */

const node = (label: string, children: EditorNode[] = []): EditorNode => ({ ...emptyNode(), label, url: '/x', children })
type Shape = string | [string, Shape[]]
const shape = (nodes: EditorNode[]): Shape[] => nodes.map((n) => (n.children.length ? [n.label, shape(n.children)] : n.label))
// A[A1, A2[A2a]], B
const tree = () => [node('A', [node('A1'), node('A2', [node('A2a')])]), node('B')]

describe('menu tree: new items at a projected place', () => {
  it('projects a new item before or after the item under the pointer, at its depth plus the drag', () => {
    const nodes = tree()
    expect(projectInsert(nodes, [1], false, 0)).toEqual({ parent: [], index: 1, depth: 0 })
    expect(projectInsert(nodes, [1], true, 0)).toEqual({ parent: [], index: 2, depth: 0 })
    // After A1 one step right: A1's first sub item; to the left it stays A's sub item (A2 follows on that level).
    expect(projectInsert(nodes, [0, 0], true, 1)).toEqual({ parent: [0, 0], index: 0, depth: 2 })
    expect(projectInsert(nodes, [0, 0], true, -1)).toEqual({ parent: [0], index: 1, depth: 1 })
    // After A2a, far left: a top-level item before B.
    expect(projectInsert(nodes, [0, 1, 0], true, -5)).toEqual({ parent: [], index: 1, depth: 0 })
    // The empty menu: the first item.
    expect(projectInsert([], null, false, 3)).toEqual({ parent: [], index: 0, depth: 0 })
    expect(projectInsert(nodes, null, false, 0)).toBeNull()
  })

  it('inserts at the place and refuses a fourth level', () => {
    const nodes = tree()
    const page = nodeFromEntry({ key: 'page:p-1', type: 'page', target_id: 'p-1', url: '/ignored', label: '  About us ', bn_label: 'আমাদের কথা' })
    expect(page).toMatchObject({ type: 'page', target_id: 'p-1', url: '', label: 'About us', bn_label: 'আমাদের কথা', children: [] })

    const added = insertNode(nodes, projectInsert(nodes, [0, 0], true, 1)!, page)
    expect(added.ok && shape(added.nodes)).toEqual([['A', [['A1', ['About us']], ['A2', ['A2a']]]], 'B'])

    // After A2a one more step right asks for a fourth level.
    const deep = projectInsert(nodes, [0, 1, 0], true, 1)!
    expect(deep.depth).toBe(MAX_MENU_DEPTH)
    expect(insertNode(nodes, deep, page)).toEqual({ ok: false, reason: 'depth' })
    expect(insertNode(nodes, { parent: [7], index: 0 }, page)).toEqual({ ok: false, reason: 'missing' })
    // Custom links keep their address; a long label is cut to the limit.
    expect(nodeFromEntry({ key: 'landing:d', type: 'custom', target_id: 'x', url: '/p/summer', label: 'x'.repeat(90) })).toMatchObject({ type: 'custom', target_id: null, url: '/p/summer', label: 'x'.repeat(80) })
  })
})

/* ---------------------------------------------------------------- Menus page */

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'media.manage'] })
const menu = { id: 'm-1', name: 'Main', location: 'main' as const, location_label: 'Main navigation', is_active: true, updated_at: null }
const item = (label: string, children: MenuItemNode[] = [], over: Partial<MenuItemNode> = {}): MenuItemNode => ({
  id: `i-${label}`, type: 'custom', label, url: `/${label.toLowerCase()}`, target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children, ...over,
})
// Cards in order: 0 Shoes, 1 Sneakers, 2 Bags, 3 Totes, 4 Leather, 5 Sale.
const items = () => [item('Shoes', [item('Sneakers')]), item('Bags', [item('Totes', [item('Leather')])]), item('Sale')]
const targets = {
  pages: [{ id: 'p-1', slug: 'about-us', title: 'About us', status: 'published' }, { id: 'p-2', slug: 'faq', title: 'Help centre', status: 'draft' }],
  categories: [{ id: 'c-1', name: 'Kurtis', url: '/c/kurtis' }],
  brands: [{ id: 'b-1', name: 'Aarong', url: null }],
  blog_categories: [{ id: 'bc-1', name: 'Recipes', slug: 'recipes' }],
  blog_posts: [],
}
const landing = { id: 'd-9', kind: 'page', key: 'landing:summer', title: 'Summer sale', path: '/p/summer', schema_version: 1, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null, published: { version_id: 'v', number: 1, published_at: null } }

function renderMenus(menuItems: MenuItemNode[] = items()) {
  const saves: { items: unknown[] }[] = []
  mockApi({
    'GET /auth/me': ok(manager()),
    'GET /storefront/menus': ok([menu]),
    'GET /storefront/menus/m-1': ok({ ...menu, items: menuItems }),
    'GET /storefront/link-targets': ok(targets),
    'GET /storefront/builder/documents': ok([landing, { ...landing, id: 'd-1', key: 'home', title: 'Home', path: '/' }]),
    'PUT /storefront/menus/m-1/items': (init) => {
      const body = JSON.parse(String(init.body)) as { items: MenuItemNode[] }
      saves.push(body)
      return ok({ ...menu, items: body.items })
    },
  })
  renderRoutes(routes, '/storefront/menus?menu=m-1')
  return saves
}

const label = (n: string) => (screen.getByRole('textbox', { name: `Item ${n} label` }) as HTMLInputElement).value

/** Lays the item cards out 100 px apart (90 px high, 600 px wide), in the order they are drawn now. */
function layOutCards() {
  const original = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const cards = [...document.querySelectorAll('[data-menu-card]')]
    const i = cards.indexOf(this)
    if (i < 0) return original.call(this)
    return { top: i * 100, bottom: i * 100 + 90, left: 0, right: 600, width: 600, height: 90, x: 0, y: i * 100, toJSON: () => ({}) } as DOMRect
  })
}

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

/** Drags a palette entry (from x 700, beside the cards) through the points, then drops it unless `drop` is false. */
async function dragIn(name: string, points: { x: number; y: number }[], drop = true) {
  const handle = screen.getByRole('button', { name: `Drag ${name} into the menu` })
  fireEvent.pointerDown(handle, { clientX: 700, clientY: 10, isPrimary: true, button: 0, pointerId: 1 })
  fireEvent.pointerMove(document, { clientX: 710, clientY: 20, isPrimary: true, pointerId: 1 })
  await tick()
  for (const p of points) {
    fireEvent.pointerMove(document, { clientX: p.x, clientY: p.y, isPrimary: true, pointerId: 1 })
    await tick()
  }
  const last = points.at(-1)!
  if (drop) {
    fireEvent.pointerUp(document, { clientX: last.x, clientY: last.y, isPrimary: true, pointerId: 1 })
    await tick()
  }
}

describe('Menus page: the "Add to menu" palette', () => {
  it('lists pages (with builder landing pages), categories, brands and blog links, with a search', async () => {
    const user = userEvent.setup()
    renderMenus()
    const palette = await screen.findByTestId('menu-palette')
    expect(within(palette).getByRole('heading', { name: 'Add to menu' })).toBeInTheDocument()
    await within(palette).findByRole('button', { name: 'Add Summer sale to the menu' })
    expect(within(palette).getByRole('list', { name: 'Pages' })).toHaveTextContent('About usHelp centre(draft)Summer sale')
    expect(within(palette).getByRole('list', { name: 'Brands' })).toHaveTextContent('Aarong(not on the store)')
    expect(within(palette).getByRole('list', { name: 'Blog' })).toHaveTextContent('BlogRecipes')
    // The home page is not a landing page.
    expect(within(palette).queryByRole('button', { name: 'Add Home to the menu' })).not.toBeInTheDocument()

    await user.type(within(palette).getByRole('searchbox', { name: 'Search pages, categories, brands and blog' }), 'kur')
    expect(within(palette).getAllByTestId('menu-palette-entry').map((e) => e.textContent)).toEqual(['Kurtis'])
    await user.type(within(palette).getByRole('searchbox'), 'zz')
    expect(within(palette).getByText('Nothing matches your search.')).toBeInTheDocument()
  })

  it('drags a page in above an item: a linked page item, announced, one undo step', async () => {
    const user = userEvent.setup()
    const saves = renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    await screen.findByRole('button', { name: 'Drag About us into the menu' })
    layOutCards()

    // Over Bags' upper half (card 2): the second top-level item.
    await dragIn('About us', [{ x: 10, y: 205 }, { x: 10, y: 206 }])
    expect([label('1'), label('2'), label('3'), label('4')]).toEqual(['Shoes', 'About us', 'Bags', 'Sale'])
    expect(screen.getByRole('combobox', { name: 'Item 2 link type' })).toHaveTextContent('Page: About us')
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent('About us added as Item 2.')

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect([label('1'), label('2'), label('3')]).toEqual(['Shoes', 'Bags', 'Sale'])
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()

    // Below Sneakers (card 1, lower half) and dragged two steps right: Sneakers' sub item (third level).
    await dragIn('About us', [{ x: 10, y: 160 }, { x: 10, y: 161 }, { x: 42, y: 162 }])
    expect(label('1.1.1')).toBe('About us')
    await user.click(screen.getByRole('button', { name: 'Save items' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect((saves[0]!.items[0] as MenuItemNode).children[0]!.children[0]).toEqual({
      type: 'page', label: 'About us', url: null, target_id: 'p-1', open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children: [],
    })
  })

  it('refuses a drop past the third level with the depth message and adds nothing', async () => {
    renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    await screen.findByRole('button', { name: 'Drag Kurtis into the menu' })
    layOutCards()

    // Below Leather (card 4, already the third level) and one step right.
    await dragIn('Kurtis', [{ x: 10, y: 460 }, { x: 10, y: 461 }, { x: 26, y: 462 }], false)
    expect(screen.getByTestId('menu-drop-line')).toHaveAttribute('data-invalid')
    expect(screen.getByTestId('menu-drag-preview')).toHaveTextContent('Kurtis Can’t drop here. Menus go at most three levels deep.')
    fireEvent.pointerUp(document, { clientX: 26, clientY: 462, isPrimary: true, pointerId: 1 })
    await tick()
    expect(screen.queryByDisplayValue('Kurtis')).not.toBeInTheDocument()
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent('Kurtis was not added.')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  it('adds at the end with "+" (keyboard users) and drops into an empty menu', async () => {
    const user = userEvent.setup()
    const saves = renderMenus([])
    await user.click(await screen.findByRole('button', { name: 'Add Kurtis to the menu' }))
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent('Kurtis added as Item 1.')
    await user.click(await screen.findByRole('button', { name: 'Add Summer sale to the menu' }))
    expect([label('1'), label('2')]).toEqual(['Kurtis', 'Summer sale'])
    expect(screen.getByRole('textbox', { name: 'Item 2 link' })).toHaveValue('/p/summer')
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent('Summer sale added as Item 2.')
    // One undo step per add.
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.queryByRole('textbox', { name: 'Item 2 label' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.queryByRole('textbox', { name: 'Item 1 label' })).not.toBeInTheDocument()

    // The empty menu is a drop area.
    layOutCards()
    await dragIn('Recipes', [{ x: 10, y: 40 }, { x: 10, y: 41 }])
    expect(label('1')).toBe('Recipes')
    await user.click(screen.getByRole('button', { name: 'Add Blog to the menu' }))
    await user.click(screen.getByRole('button', { name: 'Save items' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(saves[0]!.items).toMatchObject([
      { type: 'blog_category', label: 'Recipes', target_id: 'bc-1', url: null },
      { type: 'blog', label: 'Blog', target_id: null, url: null },
    ])
  })

  it('speaks Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    renderMenus()
    const palette = await screen.findByTestId('menu-palette')
    expect(within(palette).getByRole('heading', { name: 'মেনুতে যোগ করুন' })).toBeInTheDocument()
    expect(within(palette).getByRole('searchbox', { name: 'পেজ, ক্যাটাগরি, ব্র্যান্ড ও ব্লগ খুঁজুন' })).toBeInTheDocument()
    expect(await within(palette).findByRole('button', { name: 'About us টেনে মেনুতে আনুন' })).toBeInTheDocument()
    await user.click(within(palette).getByRole('button', { name: 'About us মেনুতে যোগ করুন' }))
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent(/^About us যোগ হয়েছে, এখন .+-এ।$/)
    expect(within(palette).queryAllByText(/Add to menu|Drag|Search/)).toHaveLength(0)
  })
})
