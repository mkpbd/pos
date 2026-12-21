import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { flattenCategoryTree, parentChoices, type Category } from '@/features/catalog/api'
import { catalogManager, counterCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: toastError, message: vi.fn() }) }
})

beforeEach(() => {
  toastSuccess.mockReset()
  toastError.mockReset()
})

const cat = (id: string, name: string, parent_id: string | null = null, sort_order = 0): Category => ({ id, name, parent_id, sort_order, description: null, is_active: true })
const categories = [cat('c-2', 'Snacks', 'c-1'), cat('c-1', 'Food'), cat('c-3', 'Apparel'), cat('c-4', 'Chips', 'c-2')]

describe('catalog', () => {
  it('flattens the category tree depth-first with paths', () => {
    expect(flattenCategoryTree(categories).map((c) => [c.path, c.depth])).toEqual([
      ['Apparel', 0],
      ['Food', 0],
      ['Food › Snacks', 1],
      ['Food › Snacks › Chips', 2],
    ])
  })

  it('creates a subcategory from the categories tab', async () => {
    const user = userEvent.setup()
    let posted: unknown
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok(categories),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([]),
      'POST /categories': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(cat('c-5', 'Crisps', 'c-2'))
      },
    })
    renderRoutes(routes, '/catalog')

    await user.click(await screen.findByRole('button', { name: 'New category' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Crisps')
    await user.click(within(dialog).getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Food › Snacks' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create category' }))

    await waitFor(() => expect(posted).toEqual({ name: 'Crisps', parent_id: 'c-2', description: null, is_active: true }))
  })

  it('offers only parents the server accepts: never itself, its subcategories or too deep (PC-03)', () => {
    const tree = flattenCategoryTree([...categories, cat('c-6', 'Lays', 'c-4'), cat('c-7', 'Shirts', 'c-3')])
    const names = (row: Category | null) => parentChoices(tree, row).map((c) => c.name)

    // Food › Snacks › Chips › Lays is 4 levels: nothing goes under Lays.
    expect(names(null)).toEqual(['Apparel', 'Shirts', 'Food', 'Snacks', 'Chips'])
    // Snacks carries 3 levels (Snacks › Chips › Lays): only top-level parents, and not under itself.
    expect(names(tree.find((c) => c.id === 'c-2')!)).toEqual(['Apparel', 'Food'])
    // Food already has 4 levels: it can only stay at the top.
    expect(names(tree.find((c) => c.id === 'c-1')!)).toEqual([])
  })

  it('edits a category without listing it or its subcategories as parent', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok(categories),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([]),
    })
    renderRoutes(routes, '/catalog')

    await user.click(await screen.findByRole('button', { name: 'Edit Snacks' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('combobox'))
    expect(await screen.findByRole('option', { name: 'Food' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Apparel' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Food › Snacks' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Food › Snacks › Chips' })).not.toBeInTheDocument()
  })

  it('searches a tab and says when nothing matches (PC-05)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok(categories),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([]),
    })
    renderRoutes(routes, '/catalog')

    const search = await screen.findByRole('searchbox', { name: 'Search this list' })
    await user.type(search, 'snack')
    // Matches the path: Snacks and Chips (Food › Snacks › Chips).
    expect(screen.getByText(/Snacks$/)).toBeInTheDocument()
    expect(screen.getByText(/Chips$/)).toBeInTheDocument()
    expect(screen.queryByText('Apparel')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'zzz')
    expect(screen.getByText('Nothing matches “zzz”')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByText('Apparel')).toBeInTheDocument()
  })

  it('offers to turn off a record that is still in use (PC-05)', async () => {
    const user = userEvent.setup()
    let patched: unknown
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok(categories),
      'GET /brands': ok([{ id: 'b-1', name: 'Acme', description: null, is_active: true }]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([]),
      'DELETE /brands/b-1': fail(409, 'IN_USE', 'This brand is still used.'),
      'PATCH /brands/b-1': (init) => {
        patched = JSON.parse(String(init.body))
        return ok({ id: 'b-1', name: 'Acme', description: null, is_active: false })
      },
    })
    renderRoutes(routes, '/catalog?tab=brands')

    await user.click(await screen.findByRole('button', { name: 'Delete Acme' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('A brand that is still in use cannot be deleted — deactivate it instead.', expect.objectContaining({ action: expect.objectContaining({ label: 'Turn off' }) })))
    const [, options] = toastError.mock.calls[0] as [string, { action: { onClick: () => void } }]
    act(() => options.action.onClick())

    await waitFor(() => expect(patched).toEqual({ is_active: false }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Acme turned off.'))
  })

  it('opens the tab named in the address; units never derive from themselves (PC-03, PC-07)', async () => {
    const user = userEvent.setup()
    const unit = (id: string, name: string, code: string, base_unit_id: string | null = null) =>
      ({ id, name, code, allow_decimal: false, base_unit_id, conversion_factor: base_unit_id ? '12.000000' : null, is_active: true })
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok(categories),
      'GET /brands': ok([]),
      'GET /units': ok([unit('u-1', 'Piece', 'pcs'), unit('u-2', 'Box', 'box', 'u-1'), unit('u-3', 'Kilogram', 'kg')]),
      'GET /tax-rates': ok([]),
    })
    renderRoutes(routes, '/catalog?tab=units')

    expect(await screen.findByRole('tab', { name: 'Units', selected: true })).toBeInTheDocument()

    // Box derives from Piece: Piece stays a base unit.
    await user.click(await screen.findByRole('button', { name: 'Edit Piece' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('combobox', { name: 'Derived from' })).toBeDisabled()
    expect(within(dialog).getByText('Other units are derived from this one, so it stays a base unit.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'Edit Kilogram' }))
    dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('combobox', { name: 'Derived from' }))
    expect(await screen.findByRole('option', { name: 'Piece (pcs)' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Kilogram (kg)' })).not.toBeInTheDocument()
  })

  it('shows tax rates with their stored decimals (PC-06)', async () => {
    const rate = (id: string, name: string, value: string) => ({ id, name, rate: value, is_active: true })
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([rate('t-1', 'Standard VAT', '15.0000'), rate('t-2', 'Reduced', '7.1250')]),
    })
    renderRoutes(routes, '/catalog?tab=taxes')

    expect(await screen.findByText('7.125 %')).toBeInTheDocument()
    expect(screen.getByText('15 %')).toBeInTheDocument()
  })

  it('is read-only for users without manage permissions', async () => {
    mockApi({
      'GET /auth/me': ok(counterCashier()),
      'GET /categories': ok(categories),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([]),
    })
    renderRoutes(routes, '/catalog')

    expect(await screen.findByText(/Chips$/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New category' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  })
})
