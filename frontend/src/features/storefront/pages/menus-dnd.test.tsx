import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { MenuItemNode } from '@/features/storefront/api'
import { emptyNode, indentNode, moveNodeTo, outdentNode, pathOf, projectDrop, type EditorNode, type MoveResult } from '@/features/storefront/menu-tree'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** M1: menus are rearranged by drag and drop, indent / outdent buttons, and Undo before Save. */

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn() }) }
})

afterEach(() => {
  resetAdminLocale()
  vi.restoreAllMocks()
})

/* ---------------------------------------------------------------- model */

const node = (label: string, children: EditorNode[] = [], patch: Partial<EditorNode> = {}): EditorNode => ({ ...emptyNode(), label, url: '/x', children, ...patch })
type Shape = string | [string, Shape[]]
const shape = (nodes: EditorNode[]): Shape[] => nodes.map((n) => (n.children.length ? [n.label, shape(n.children)] : n.label))
const moved = (result: MoveResult) => {
  if (!result.ok) throw new Error(`refused: ${result.reason}`)
  return result
}

// A[A1, A2[A2a]], B, C
const tree = () => [node('A', [node('A1'), node('A2', [node('A2a')])]), node('B'), node('C')]

describe('menu tree moves', () => {
  it('moves an item with its sub items across parents and among siblings', () => {
    expect(shape(moved(moveNodeTo(tree(), [0, 1], { parent: [1], index: 0 })).nodes)).toEqual([['A', ['A1']], ['B', [['A2', ['A2a']]]], 'C'])
    // Into a later sibling: the target's path shifts once the item is taken out.
    expect(shape(moved(moveNodeTo(tree(), [1], { parent: [2], index: 0 })).nodes)).toEqual([['A', ['A1', ['A2', ['A2a']]]], ['C', ['B']]])
    expect(shape(moved(moveNodeTo(tree(), [0], { parent: [], index: 3 })).nodes)).toEqual(['B', 'C', ['A', ['A1', ['A2', ['A2a']]]]])
    expect(shape(moved(moveNodeTo(tree(), [2], { parent: [], index: 0 })).nodes)).toEqual(['C', ['A', ['A1', ['A2', ['A2a']]]], 'B'])
    expect(shape(moved(moveNodeTo(tree(), [0, 1, 0], { parent: [], index: 1 })).nodes)).toEqual([['A', ['A1', 'A2']], 'A2a', 'B', 'C'])
  })

  it('refuses moves into itself, past three levels and no-ops', () => {
    expect(moveNodeTo(tree(), [0], { parent: [0], index: 0 })).toEqual({ ok: false, reason: 'self' })
    expect(moveNodeTo(tree(), [0], { parent: [0, 1], index: 0 })).toEqual({ ok: false, reason: 'self' })
    // A spans three levels: it can only stay at the top.
    expect(moveNodeTo(tree(), [0], { parent: [1], index: 0 })).toEqual({ ok: false, reason: 'depth' })
    // A2 spans two levels: under B is fine, under A1 is a fourth level.
    expect(moveNodeTo(tree(), [0, 1], { parent: [1], index: 0 }).ok).toBe(true)
    expect(moveNodeTo(tree(), [0, 1], { parent: [0, 0], index: 0 })).toEqual({ ok: false, reason: 'depth' })
    expect(moveNodeTo(tree(), [1], { parent: [], index: 1 })).toEqual({ ok: false, reason: 'same' })
    expect(moveNodeTo(tree(), [1], { parent: [], index: 2 })).toEqual({ ok: false, reason: 'same' })
    expect(moveNodeTo(tree(), [1], { parent: [7], index: 0 })).toEqual({ ok: false, reason: 'missing' })
  })

  it('turns the mega menu off when a mega item moves below the top level', () => {
    const nodes = [node('A'), node('Mega', [], { is_mega: true, mega_columns: 3, image_media_id: 'm-1' }), node('C')]
    const result = moved(moveNodeTo(nodes, [1], { parent: [0], index: 0 }))
    expect(result.megaCleared).toBe(true)
    expect(result.nodes[0]!.children[0]).toMatchObject({ label: 'Mega', is_mega: false, mega_columns: null, image_media_id: null })
    // Along the top level it stays mega.
    const along = moved(moveNodeTo(nodes, [1], { parent: [], index: 3 }))
    expect(along.megaCleared).toBe(false)
    expect(along.nodes[2]).toMatchObject({ label: 'Mega', is_mega: true, mega_columns: 3, image_media_id: 'm-1' })
  })

  it('indents under the item above and outdents after the parent', () => {
    expect(indentNode(tree(), [0])).toEqual({ ok: false, reason: 'first' })
    expect(shape(moved(indentNode(tree(), [1])).nodes)).toEqual([['A', ['A1', ['A2', ['A2a']], 'B']], 'C'])
    expect(indentNode(tree(), [0, 1])).toEqual({ ok: false, reason: 'depth' })
    expect(shape(moved(indentNode(tree(), [2])).nodes)).toEqual([['A', ['A1', ['A2', ['A2a']]]], ['B', ['C']]])
    expect(outdentNode(tree(), [1])).toEqual({ ok: false, reason: 'top' })
    expect(shape(moved(outdentNode(tree(), [0, 1, 0])).nodes)).toEqual([['A', ['A1', 'A2', 'A2a']], 'B', 'C'])
    expect(shape(moved(outdentNode(tree(), [0, 0])).nodes)).toEqual([['A', [['A2', ['A2a']]]], 'A1', 'B', 'C'])
  })

  it('projects a drop from the item under the pointer and the horizontal offset', () => {
    const nodes = tree()
    // C over B's lower half: same place at the top level; one step right makes it B's sub item.
    expect(projectDrop(nodes, [2], [1], true, 0)).toEqual({ parent: [], index: 2, depth: 0 })
    expect(projectDrop(nodes, [2], [1], true, 1)).toEqual({ parent: [1], index: 0, depth: 1 })
    // Above A1 it can only be A's first sub item, however far it is dragged.
    expect(projectDrop(nodes, [2], [0, 0], false, -3)).toEqual({ parent: [0], index: 0, depth: 1 })
    // A2a dragged left below C becomes a top-level item at the end.
    expect(projectDrop(nodes, [0, 1, 0], [2], true, -2)).toEqual({ parent: [], index: 3, depth: 0 })
    // A (three levels) stays on the top level.
    expect(projectDrop(nodes, [0], [2], true, 2)).toEqual({ parent: [], index: 3, depth: 0 })
    // Two levels between two third-level items: the move is refused.
    const deep = [node('D', [node('D1', [node('D1a'), node('D1b')])]), node('E', [node('E1')])]
    const target = projectDrop(deep, [1], [0, 0, 1], false, 0)!
    expect(target).toEqual({ parent: [0, 0], index: 1, depth: 2 })
    expect(moveNodeTo(deep, [1], target)).toEqual({ ok: false, reason: 'depth' })
    expect(pathOf(deep, deep[0]!.children[0]!.children[1]!.key)).toEqual([0, 0, 1])
  })
})

/* ---------------------------------------------------------------- editor */

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'media.manage'] })
const viewer = () => makeCurrentUser({ permissions: ['storefront.view'] })
const menu = { id: 'm-1', name: 'Main', location: 'main' as const, location_label: 'Main navigation', is_active: true, updated_at: null }

const item = (label: string, children: MenuItemNode[] = [], over: Partial<MenuItemNode> = {}): MenuItemNode => ({
  id: `i-${label}`, type: 'custom', label, url: `/${label.toLowerCase()}`, target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children, ...over,
})
/** What the PUT sends for an item: the same `items[].children[]` shape as before M1. */
const sent = (label: string, children: unknown[] = [], over: Record<string, unknown> = {}) => ({
  type: 'custom', label, url: `/${label.toLowerCase()}`, target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, ...over, children,
})

// Cards in order: 0 Shoes, 1 Sneakers, 2 Bags, 3 Totes, 4 Leather, 5 Sale.
const items = () => [item('Shoes', [item('Sneakers')], { is_mega: true, mega_columns: 3 }), item('Bags', [item('Totes', [item('Leather')])]), item('Sale')]

function renderMenus(user = manager()) {
  const saves: { items: unknown[] }[] = []
  mockApi({
    'GET /auth/me': ok(user),
    'GET /storefront/menus': ok([menu]),
    'GET /storefront/menus/m-1': ok({ ...menu, items: items() }),
    'GET /storefront/link-targets': ok({ pages: [] }),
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

/** Lays the item cards out 100 px apart (90 px high), in the order they are drawn now. */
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

/** Drags an item's handle from its card to (x, y), then drops it there unless `drop` is false. */
async function drag(name: string, fromY: number, to: { x: number; y: number }, drop = true) {
  const handle = screen.getByRole('button', { name: `Drag ${name}` })
  fireEvent.pointerDown(handle, { clientX: 10, clientY: fromY, isPrimary: true, button: 0, pointerId: 1 })
  fireEvent.pointerMove(document, { clientX: 10, clientY: fromY + 10, isPrimary: true, pointerId: 1 })
  await tick()
  fireEvent.pointerMove(document, { clientX: to.x, clientY: to.y, isPrimary: true, pointerId: 1 })
  await tick()
  fireEvent.pointerMove(document, { clientX: to.x, clientY: to.y + 1, isPrimary: true, pointerId: 1 })
  await tick()
  if (drop) {
    fireEvent.pointerUp(document, { clientX: to.x, clientY: to.y + 1, isPrimary: true, pointerId: 1 })
    await tick()
  }
}

describe('menu editor drag and drop', () => {
  it('drags an item to another place and depth, folding its sub items in the preview', async () => {
    renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    layOutCards()

    // Sale (card 5) above Bags (card 2): the second top-level item.
    await drag('Item 3', 510, { x: 10, y: 205 })
    expect([label('1'), label('2'), label('3')]).toEqual(['Shoes', 'Sale', 'Bags'])
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent('Sale moved to Item 2.')

    // Bags (card 3 now) dragged while its sub items fold away: the preview counts them.
    await drag('Item 3', 310, { x: 10, y: 395 }, false)
    expect(screen.getByTestId('menu-drag-preview')).toHaveTextContent('Bags+2 sub items')
    expect(screen.queryByRole('textbox', { name: 'Item 3.1 label' })).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    await tick()
    expect(label('3.1')).toBe('Totes')

    // Sale below Sneakers (card 1, lower half) and two steps right: Sneakers' sub item.
    await drag('Item 2', 210, { x: 42, y: 160 })
    expect(label('1.1.1')).toBe('Sale')
  })

  it('shows a not-allowed drop line and drops nothing past three levels', async () => {
    renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    layOutCards()

    // Shoes (two levels) above Leather (third level): once Sneakers folds away, Leather is card 3.
    await drag('Item 1', 10, { x: 10, y: 305 }, false)
    expect(screen.getByTestId('menu-drop-line')).toHaveAttribute('data-invalid')
    expect(screen.getByTestId('menu-drag-preview')).toHaveTextContent('Can’t drop here. Menus go at most three levels deep.')
    fireEvent.pointerUp(document, { clientX: 10, clientY: 306, isPrimary: true, pointerId: 1 })
    await tick()
    expect([label('1'), label('1.1'), label('2.1.1')]).toEqual(['Shoes', 'Sneakers', 'Leather'])
  })

  it('asks before a move turns a mega menu off; Cancel keeps it, Move turns it off and saves the same shape', async () => {
    const user = userEvent.setup()
    const saves = renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    layOutCards()

    // Shoes (mega) below Bags (card 1 once Sneakers folds away): Bags' first sub item.
    await drag('Item 1', 10, { x: 10, y: 160 })
    const dialog = await screen.findByRole('alertdialog', { name: 'Turn off the mega menu of Shoes?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(label('1')).toBe('Shoes')
    expect(screen.getAllByRole('switch', { name: 'Mega menu' })[0]).toBeChecked()

    await drag('Item 1', 10, { x: 10, y: 160 })
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Move and turn off' }))
    expect([label('1'), label('1.1'), label('1.1.1'), label('1.2')]).toEqual(['Bags', 'Shoes', 'Sneakers', 'Totes'])
    // Bags and Sale may open one; none does now.
    expect(screen.getAllByRole('switch', { name: 'Mega menu' }).map((s) => s.getAttribute('aria-checked'))).toEqual(['false', 'false'])

    await user.click(screen.getByRole('button', { name: 'Save items' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(saves[0]).toEqual({
      items: [sent('Bags', [sent('Shoes', [sent('Sneakers')]), sent('Totes', [sent('Leather')])]), sent('Sale')],
    })
  })
})

describe('menu editor move buttons and undo', () => {
  it('indents and outdents with buttons that say why they are off', async () => {
    const user = userEvent.setup()
    renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })

    expect(screen.getByRole('button', { name: 'Move Item 1 under the item above' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Item 1 under the item above' })).toHaveAccessibleDescription('There is no item above to move it under.')
    expect(screen.getByRole('button', { name: 'Move Item 1 out' })).toHaveAccessibleDescription('It is already at the top level.')
    // Bags spans three levels: under Shoes would be a fourth.
    expect(screen.getByRole('button', { name: 'Move Item 2 under the item above' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Item 2 under the item above' })).toHaveAccessibleDescription('Menus go at most three levels deep.')

    await user.click(screen.getByRole('button', { name: 'Move Item 3 under the item above' }))
    expect(label('2.2')).toBe('Sale')
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent('Sale moved to Item 2.2.')
    await user.click(screen.getByRole('button', { name: 'Move Item 2.1.1 out' }))
    expect([label('2.1'), label('2.2'), label('2.3')]).toEqual(['Totes', 'Leather', 'Sale'])
    await user.click(screen.getByRole('button', { name: 'Move Item 2.3 out' }))
    expect(label('3')).toBe('Sale')
  })

  it('undoes structural changes step by step (button and Ctrl+Z) and Save clears the history', async () => {
    const user = userEvent.setup()
    const saves = renderMenus()
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    const undo = screen.getByRole('button', { name: 'Undo' })
    expect(undo).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Move Item 3 up' }))
    await user.click(screen.getByRole('button', { name: 'Move Item 2 under the item above' }))
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    expect(screen.getByRole('textbox', { name: 'Item 3 label' })).toHaveValue('')

    await user.click(undo)
    expect(screen.queryByRole('textbox', { name: 'Item 3 label' })).not.toBeInTheDocument()
    expect([label('1.2'), label('2')]).toEqual(['Sale', 'Bags'])
    // Ctrl+Z outside a text field steps back too; inside one it is left to the field.
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Item 1 label' }), { key: 'z', ctrlKey: true })
    expect(label('1.2')).toBe('Sale')
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect([label('1'), label('2'), label('3')]).toEqual(['Shoes', 'Sale', 'Bags'])
    await user.click(undo)
    expect([label('1'), label('2'), label('3')]).toEqual(['Shoes', 'Bags', 'Sale'])
    expect(undo).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Move Item 3 up' }))
    expect(undo).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Save items' }))
    await waitFor(() => expect(saves).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled())
    expect(saves[0]!.items).toEqual([sent('Shoes', [sent('Sneakers')], { is_mega: true, mega_columns: 3 }), sent('Sale'), sent('Bags', [sent('Totes', [sent('Leather')])])])
  })

  it('moves nothing when read-only', async () => {
    renderMenus(viewer())
    await screen.findByRole('textbox', { name: 'Item 3 label' })
    expect(screen.queryByRole('button', { name: /^Drag / })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: /^Move Item/ })).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(label('3')).toBe('Sale')
  })

  it('speaks Bangla, and English stays as it was', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    renderMenus()
    const drags = await screen.findAllByRole('button', { name: /টেনে সরান$/ })
    expect(drags).toHaveLength(6)
    const indents = screen.getAllByRole('button', { name: /উপরের আইটেমের সাব-মেনুতে নিন$/ })
    expect(indents[0]).toHaveAccessibleDescription('উপরে এমন কোনো আইটেম নেই যার নিচে নেওয়া যায়।')
    expect(screen.getAllByRole('button', { name: /সাব-মেনু থেকে বের করুন$/ })[0]).toHaveAccessibleDescription('এটি আগে থেকেই প্রথম স্তরে আছে।')
    expect(screen.getByRole('button', { name: 'আগের অবস্থায় ফিরুন' })).toBeDisabled()
    await user.click(indents[5]!)
    expect(screen.getByTestId('menu-moves-status')).toHaveTextContent(/^Sale এখন .+-এ।$/)
    expect(screen.getByRole('button', { name: 'আগের অবস্থায় ফিরুন' })).toBeEnabled()
    expect(screen.queryAllByText(/Drag|under the item above|Undo|moved to/)).toHaveLength(0)
  })
})
