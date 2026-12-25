import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { branchesWithStores, CATALOG_MANAGER_PERMISSIONS, catalogManager, counterCashier, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** UI/UX review of Product & Catalog: UX-PC-01 … UX-PC-07 (docs/audit/modules/product-catalog-ui-ux-improvement.md). */

const units = [{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]
const catalog = {
  'GET /categories': ok([]),
  'GET /brands': ok([]),
  'GET /units': ok(units),
  'GET /tax-rates': ok([{ id: 't-15', name: 'VAT', rate: '15.0000', is_active: true }]),
  'GET /attributes': ok([]),
  'GET /branches': ok(branchesWithStores(), { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
}
const page = { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }

const product = (id: string, name: string, variantIds: string[]): Product => ({
  id, name, description: null, type: 'standard', category: null, brand: null,
  unit: { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null,
  variants: variantIds.map((v) => ({ id: v, sku: `SKU-${v}`, name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true })),
  images: [],
})

const label = (variant_id: string, product_name: string) => ({
  variant_id, product_name, variant_name: null, sku: `SKU-${variant_id}`, barcode: '4006381333931', barcode_format: 'ean13',
  price: '25.00', currency: 'BDT', unit: 'pcs', quantity: '1.000',
})

const cardTitles = () => [...document.querySelectorAll('[data-slot="card-title"]')].map((e) => e.textContent)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('product editor (UX-PC-01, 02, 05)', () => {
  it('asks for stock tracking before opening stock, marks required fields and keeps selling rules apart', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'inventory.view', 'inventory.adjust'] })),
      ...catalog,
    })
    renderRoutes(routes, '/products/new')

    const name = await screen.findByLabelText('Name')
    const titles = cardTitles()
    // UX-PC-01: tracking decides whether opening stock is asked for.
    expect(titles.indexOf('Stock tracking')).toBeGreaterThan(-1)
    expect(titles.indexOf('Stock tracking')).toBeLessThan(titles.indexOf('Opening stock'))
    // UX-PC-05: Details, then Selling, then the price.
    expect(titles.slice(0, 2)).toEqual(['Details', 'Selling'])
    expect(titles.indexOf('Selling')).toBeLessThan(titles.indexOf('Price'))
    const selling = document.getElementById('selling')!
    expect(within(selling).getByRole('combobox', { name: 'Tax' })).toBeInTheDocument()
    expect(within(selling).getByRole('switch', { name: 'Active' })).toBeInTheDocument()

    // UX-PC-02: the label stays the field's name; the input says it is required.
    expect(screen.getByText('Fields marked * are required.')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-required', 'true')
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveAttribute('aria-required', 'true')
    expect(screen.getByLabelText('Cost price')).toHaveAttribute('aria-required', 'true')
    expect(screen.getByLabelText('Selling price')).toHaveAttribute('aria-required', 'true')
    expect(screen.getByLabelText('Description')).not.toHaveAttribute('aria-required')
  })
})

describe('a refused save (U5)', () => {
  it('goes to the input that is wrong, not to the first one or to a message of another part', async () => {
    const user = userEvent.setup()
    const scrolled: Element[] = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this)
    })
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(product('p-1', 'Mango Juice', ['v-1'])),
      'PUT /products/p-1': fail(422, 'VALIDATION_FAILED', 'Check the form.', { description: ['Too long.'] }),
    })
    renderRoutes(routes, '/products/p-1')
    await user.type(await screen.findByLabelText('Name'), ' 2')
    // A message in no form, before every input: it is not the product form's.
    const stray = Object.assign(document.createElement('p'), { className: 'text-destructive' })
    document.body.prepend(stray)
    onTestFinished(() => stray.remove())
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(scrolled).toEqual([screen.getByLabelText('Description')]))
  })
})

describe('saved product bar (UX-PC-03)', () => {
  it('names each unsaved part and goes to it', async () => {
    const user = userEvent.setup()
    const scrolled: string[] = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this.id)
    })
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(product('p-1', 'Mango Juice', ['v-1'])),
    })
    renderRoutes(routes, '/products/p-1')

    await user.type(await screen.findByLabelText('Name'), ' 2')
    const status = () => screen.getByText('Unsaved changes').closest('[role="status"]') as HTMLElement
    expect(within(status()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Details'])

    await user.click(within(document.getElementById('selling')!).getByRole('switch', { name: 'Active' }))
    await user.type(screen.getByLabelText('Selling price for Default'), '9')
    expect(within(status()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Details', 'Selling', 'Variants & stock'])

    scrolled.length = 0
    await user.click(within(status()).getByRole('button', { name: 'Go to Variants & stock' }))
    await waitFor(() => expect(scrolled).toContain('variants'))
    // Nothing is saved for the user: the Save buttons are still waiting.
    expect(screen.getByRole('button', { name: 'Save details' })).toBeEnabled()
  })
})

describe('labels from the products list (UX-PC-04, UX-PC-07)', () => {
  it('prints every variant of the ticked products and asks before leaving an unprinted list', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('print', vi.fn())
    const asked: string[][] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'products.view'] })),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /products': ok([product('p-a', 'Chips', ['v-a1', 'v-a2']), product('p-b', 'Juice', ['v-b'])], page),
      'GET /products/labels': (_init, url) => {
        asked.push(url.searchParams.getAll('variant_ids[]'))
        return ok({ labels: [label('v-a1', 'Chips'), label('v-a2', 'Chips'), label('v-b', 'Juice')], shop: null })
      },
    })
    const { router } = renderRoutes(routes, '/products')

    // A user who may only view products still ticks them, for labels only.
    await user.click(await screen.findByRole('checkbox', { name: 'Select Chips' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Juice' }))
    expect(screen.queryByRole('button', { name: /Edit selected/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Print labels' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/products/labels'))
    // The ids travel in the page state, not the address.
    expect(router.state.location.search).toBe('')
    expect(await screen.findByRole('button', { name: 'Print 3 labels' })).toBeEnabled()
    expect(asked).toEqual([['v-a1', 'v-a2', 'v-b']])

    // UX-PC-07: the list is not kept, so leaving before printing asks.
    await act(() => router.navigate('/products'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without printing?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/products/labels')

    // Once printed, leaving is silent.
    await user.click(screen.getByRole('button', { name: 'Print 3 labels' }))
    await waitFor(() => expect(window.print).toHaveBeenCalled())
    // The page marks the list printed in the same animation frame, after print(); wait for that render.
    await waitFor(() => expect(document.querySelector('.print-root')).toBeNull())
    await act(() => router.navigate('/products'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('catalog (UX-PC-06)', () => {
  it('creates the first record from the empty list and names the icon buttons on hover', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([{ id: 't-15', name: 'VAT', rate: '15.0000', is_active: true }]),
    })
    renderRoutes(routes, '/catalog?tab=brands')

    const empty = (await screen.findByText('No brands yet')).parentElement!.parentElement!
    await user.click(within(empty).getByRole('button', { name: 'New brand' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('tab', { name: 'Tax rates' }))
    expect(await screen.findByRole('button', { name: 'Edit VAT' })).toHaveAttribute('title', 'Edit VAT')
    expect(screen.getByRole('button', { name: 'Delete VAT' })).toHaveAttribute('title', 'Delete VAT')
  })

  it('offers no New button in an empty list to users who cannot add', async () => {
    mockApi({
      'GET /auth/me': ok(counterCashier()),
      'GET /categories': ok([]),
      'GET /brands': ok([]),
      'GET /units': ok([]),
      'GET /tax-rates': ok([]),
    })
    renderRoutes(routes, '/catalog?tab=brands')

    expect(await screen.findByText('No brands yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New brand' })).not.toBeInTheDocument()
  })
})
