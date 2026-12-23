import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { branchesWithStores, CATALOG_MANAGER_PERMISSIONS, catalogManager, counterCashier, makeCurrentUser } from '@/test/fixtures'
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

const units = [{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]
const catalog = {
  'GET /categories': ok([{ id: 'c-1', parent_id: null, name: 'Beverages', description: null, sort_order: 0, is_active: true }]),
  'GET /brands': ok([]),
  'GET /units': ok(units),
  'GET /tax-rates': ok([{ id: 't-15', name: 'VAT', rate: '15.0000', is_active: true }]),
  'GET /attributes': ok([{ id: 'a-1', name: 'Colour', slug: 'colour', display: 'swatch', is_filterable: true, sort_order: 0, values: [{ id: 'av-1', value: 'Red', swatch_hex: '#d00', sort_order: 0 }, { id: 'av-2', value: 'Blue', swatch_hex: '#00d', sort_order: 1 }] }]),
  'GET /branches': ok(branchesWithStores(), { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
}

/** Catalog manager who may also adjust stock and run the online store. */
const shopOwner = () => makeCurrentUser({
  permissions: [...CATALOG_MANAGER_PERMISSIONS, 'inventory.view', 'inventory.adjust', 'online_catalog.view', 'online_catalog.manage'],
})

const saved = (overrides: Partial<Product> = {}): Product => ({
  id: 'p-1', name: 'Mango Juice', description: null, type: 'standard', category: null, brand: null,
  unit: { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null,
  variants: [{ id: 'v-1', sku: 'SKU-000001', name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: null, reorder_level: '0.000', barcodes: ['96385074'], is_active: true }],
  images: [],
  ...overrides,
})

describe('ProductEditorPage', () => {
  it('creates a simple product with exact decimal strings and parsed barcodes', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'POST /products': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(saved())
      },
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    // Pieces are filled in: most products are counted so.
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveTextContent('Piece (pcs)')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.type(screen.getByLabelText('Barcodes'), '96385074, 4006381333931')
    await user.click(screen.getByRole('button', { name: 'Create product' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(posted).toMatchObject({
      name: 'Mango Juice',
      unit_id: 'u-pcs',
      options: null,
      variants: [{ sku: null, purchase_price: '18.50', selling_price: '25', wholesale_price: null, reorder_level: '0', barcodes: ['96385074', '4006381333931'] }],
    })
  })

  it('puts a product in several categories and lets the shopkeeper choose the main one', async () => {
    const user = userEvent.setup()
    const category = (id: string, name: string, parent_id: string | null = null, is_active = true) => ({ id, parent_id, name, description: null, sort_order: 0, is_active })
    let sent: Record<string, unknown> | undefined
    let stored = saved({ category: { id: 'c-1', name: 'Beverages' }, extra_categories: [{ id: 'c-4', name: 'Old offers' }] })
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /categories': ok([category('c-1', 'Beverages'), category('c-2', 'Juice', 'c-1'), category('c-3', 'Eid'), category('c-4', 'Old offers', null, false), category('c-5', 'Closed', null, false)]),
      'GET /products/p-1': () => ok(stored),
      'PUT /products/p-1': (init) => {
        sent = JSON.parse(String(init.body))
        stored = saved({ category: { id: 'c-2', name: 'Juice' }, extra_categories: [{ id: 'c-1', name: 'Beverages' }, { id: 'c-3', name: 'Eid' }] })
        return ok(stored)
      },
    })
    renderRoutes(routes, '/products/p-1')

    const picker = await screen.findByRole('combobox', { name: 'Category' })
    await waitFor(() => expect(picker).toHaveTextContent('2 categories chosen'))
    await user.click(picker)
    // An inactive category is offered only when the product already has it.
    expect(await screen.findByRole('option', { name: /Old offers/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Closed' })).not.toBeInTheDocument()
    // The list stays open for picking more; a search finds a category by its parents' names too.
    await user.type(screen.getByPlaceholderText('Search categories…'), 'juice')
    await user.click(await screen.findByRole('option', { name: 'Beverages › Juice' }))
    await user.clear(screen.getByPlaceholderText('Search categories…'))
    await user.click(await screen.findByRole('option', { name: 'Eid' }))
    await user.keyboard('{Escape}')

    const chosen = screen.getByRole('list', { name: 'Chosen categories' })
    expect(within(chosen).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['BeveragesMain', 'Old offers', 'Beverages › Juice', 'Eid'])
    await user.click(within(chosen).getByRole('button', { name: 'Remove Old offers' }))
    await user.click(within(chosen).getByRole('button', { name: 'Make Beverages › Juice the main category' }))
    expect(within(chosen).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Beverages › JuiceMain', 'Beverages', 'Eid'])

    await user.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(sent).toMatchObject({ category_id: 'c-2', extra_category_ids: ['c-1', 'c-3'] }))
  })

  it('shows the server message of a refused extra category', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(saved({ category: { id: 'c-1', name: 'Beverages' } })),
      'PUT /products/p-1': fail(422, 'VALIDATION_FAILED', 'Check the form.', { 'extra_category_ids.1': ['The selected category does not exist or is inactive.'] }),
    })
    renderRoutes(routes, '/products/p-1')

    await user.type(await screen.findByLabelText('Name'), ' 2')
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByText('The selected category does not exist or is inactive.')).toBeInTheDocument()
  })

  it('takes pictures while creating a product and uploads them once it exists', async () => {
    const user = userEvent.setup()
    // jsdom has no object URLs for the previews.
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
    onTestFinished(() => {
      Object.assign(URL, { createObjectURL, revokeObjectURL })
    })
    const uploaded: string[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'POST /products': ok(saved()),
      'POST /products/p-1/images': (init) => {
        const file = (init.body as FormData).get('image') as File
        uploaded.push(file.name)
        return ok(saved({ images: uploaded.map((name, i) => ({ id: `i-${i}`, url: `/${name}`, original_name: name })) }))
      },
      'GET /products/p-1': () => ok(saved({ images: uploaded.map((name, i) => ({ id: `i-${i}`, url: `/${name}`, original_name: name })) })),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    const png = (name: string, bytes = 10) => new File([new Uint8Array(bytes)], name, { type: 'image/png' })
    await user.upload(screen.getByLabelText('Upload image'), [png('front.png'), png('side.png'), png('back.png'), png('huge.png', 3 * 1024 * 1024)])
    // The oversized picture is left out; the shopkeeper drops one more and picks the main one.
    expect(screen.queryByRole('button', { name: 'Remove huge.png' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove back.png' }))
    expect(screen.queryByRole('button', { name: 'Make front.png the main picture' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Make side.png the main picture' }))
    expect(screen.getByRole('button', { name: 'Make front.png the main picture' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create product' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(uploaded).toEqual(['side.png', 'front.png'])
    // The saved product's picture replaces the preview.
    await waitFor(() => expect(screen.getByRole('img', { name: 'front.png' })).toHaveAttribute('src', '/front.png'))
  })

  it('makes another picture the main one and puts it back when the server refuses', async () => {
    const user = userEvent.setup()
    const images = [{ id: 'i-1', url: '/1.png', original_name: 'front.png' }, { id: 'i-2', url: '/2.png', original_name: 'back.png' }]
    const orders: unknown[] = []
    let refuse = false
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(saved({ images })),
      'PUT /products/p-1/images/order': (init) => {
        const body = JSON.parse(String(init.body)) as { image_ids: string[] }
        orders.push(body)
        if (refuse) return fail(422, 'IMAGE_ORDER_MISMATCH', "The list must name each of the product's images once.")
        return ok(saved({ images: body.image_ids.map((id) => images.find((i) => i.id === id)!) }))
      },
    })
    renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('button', { name: 'Make back.png the main picture' }))
    expect(orders).toEqual([{ image_ids: ['i-2', 'i-1'] }])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make front.png the main picture' })).toBeEnabled())
    const names = () => screen.getAllByRole('img').map((img) => img.getAttribute('alt')).filter((alt) => alt?.endsWith('.png'))
    expect(names()).toEqual(['back.png', 'front.png'])

    refuse = true
    await user.click(screen.getByRole('button', { name: 'Make front.png the main picture' }))
    await waitFor(() => expect(orders).toHaveLength(2))
    await waitFor(() => expect(names()).toEqual(['back.png', 'front.png']))
  })

  it('validates grid prices client-side and shows server errors on the right cell', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(saved()),
      'PUT /products/p-1/variants': (init) => {
        body = JSON.parse(String(init.body))
        return fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { 'variants.0.barcodes.0': ['Barcode "96385074" is already assigned to another product.'] })
      },
    })
    renderRoutes(routes, '/products/p-1')

    const selling = await screen.findByLabelText('Selling price for Default')
    await user.clear(selling)
    await user.type(selling, '1.999')
    await user.click(screen.getByRole('button', { name: 'Save variants' }))
    expect(await screen.findByText('Amount with up to 2 decimals.')).toBeInTheDocument()

    await user.clear(selling)
    await user.type(selling, '26')
    // BD2a: the parcel weight of the variant.
    await user.type(screen.getByLabelText('Weight (g) for Default'), '450')
    await user.click(screen.getByRole('button', { name: 'Save variants' }))
    expect(await screen.findByText('Barcode "96385074" is already assigned to another product.')).toBeInTheDocument()
    expect(body).toEqual({
      options: null,
      variants: [{ id: 'v-1', option_values: {}, sku: 'SKU-000001', barcodes: ['96385074'], purchase_price: '18.50', selling_price: '26', wholesale_price: null, compare_at_price: null, reorder_level: '0', weight_grams: 450, is_active: true, price_tiers: [], branch_prices: [] }],
    })
  })

  it('generates variants from options, bulk edits rows and saves the grid with opening stock', async () => {
    const user = userEvent.setup()
    let body: { options: unknown; variants: Record<string, unknown>[]; stock_store_id?: string } | undefined
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products/p-1': ok(saved({ variants: [{ ...saved().variants[0]!, stock: { total: '4.000', by_store: [{ store_id: 's-1', branch_id: 'b-1', quantity: '4.000' }] }, back_in_stock_open: 0 }] })),
      'GET /products/p-1/back-in-stock-requests': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
      'GET /online-catalog/products/p-1': fail(404, 'NOT_FOUND'),
      'PUT /products/p-1/variants': (init) => {
        body = JSON.parse(String(init.body))
        return ok(saved())
      },
    })
    renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('button', { name: 'Add option' }))
    await user.type(screen.getByLabelText('Option 1'), 'Colour')
    // Known values of the Colour attribute are one click away.
    await user.click(await screen.findByRole('button', { name: 'Add Red to Colour' }))
    await user.type(screen.getByLabelText('Values of option 1'), ', Blue, Green')
    await user.click(screen.getByRole('button', { name: 'Generate 3 variants' }))

    const grid = screen.getByRole('table', { name: 'Variant grid' })
    expect(within(grid).getAllByRole('rowheader').map((h) => h.textContent)).toEqual([expect.stringContaining('Red'), expect.stringContaining('Blue'), expect.stringContaining('Green'), 'Total'])
    // The saved single variant becomes Red (keeps its id); the others are new with pattern SKUs.
    expect(screen.getByLabelText('SKU for Red')).toHaveValue('SKU-000001')
    expect(screen.getByLabelText('SKU for Blue')).toHaveValue('MANGOJUICE-BLUE')

    // Spreadsheet keys: ArrowDown / Enter move to the same column of the next row.
    screen.getByLabelText('Selling price for Red').focus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByLabelText('Selling price for Blue')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByLabelText('Selling price for Green')).toHaveFocus()

    // Bulk edit: select Blue and Green, raise their selling price by 10 %.
    await user.click(screen.getByRole('checkbox', { name: 'Select Blue' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Green' }))
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Change selling price by %' }))
    await user.type(within(bulk).getByLabelText('Bulk value'), '10')
    await user.click(within(bulk).getByRole('button', { name: 'Apply to 2' }))
    expect(screen.getByLabelText('Selling price for Blue')).toHaveValue('27.50')
    expect(screen.getByLabelText('Selling price for Red')).toHaveValue('25.00')

    await user.type(screen.getByLabelText('Opening stock for Blue'), '6')
    await user.click(screen.getByRole('button', { name: 'Save variants' }))
    expect(await screen.findByText('Choose where the opening stock goes.')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Quantity goes to' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await user.click(screen.getByRole('button', { name: 'Save variants' }))

    await waitFor(() => expect(body).toBeDefined())
    expect(body?.options).toEqual([{ name: 'Colour', values: ['Red', 'Blue', 'Green'] }])
    expect(body?.stock_store_id).toBe('s-1')
    expect(body?.variants.map((v) => [v.id, v.sku, v.selling_price, v.opening_stock])).toEqual([
      ['v-1', 'SKU-000001', '25.00', undefined],
      [undefined, 'MANGOJUICE-BLUE', '27.50', '6'],
      [undefined, 'MANGOJUICE-GREEN', '27.50', undefined],
    ])
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Variants saved.'))
  })

  it('adjusts stock of a variant through an inventory adjustment and lists back-in-stock requests', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    let fetched = 0
    const withStock = saved({ variants: [{ ...saved().variants[0]!, stock: { total: '4.000', by_store: [{ store_id: 's-1', branch_id: 'b-1', quantity: '4.000' }] }, back_in_stock_open: 2 }] })
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products/p-1': () => {
        fetched++
        return ok(withStock)
      },
      'GET /products/p-1/back-in-stock-requests': ok(
        [{ id: 'r-1', variant_id: 'v-1', variant_label: 'Default', email: 'mina@example.com', locale: 'bn', created_at: '2026-11-01T10:00:00Z', notified_at: null }],
        { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } },
      ),
      'GET /online-catalog/products/p-1': fail(404, 'NOT_FOUND'),
      'POST /inventory/adjustments': (init) => {
        posted = JSON.parse(String(init.body))
        return ok({ id: 'adj-1', number: 'ADJ-000007' })
      },
    })
    renderRoutes(routes, '/products/p-1')

    const grid = await screen.findByRole('table', { name: 'Variant grid' })
    expect(within(grid).getByRole('link', { name: /2 waiting/ })).toHaveAttribute('href', '#back-in-stock')
    expect(await screen.findByText('mina@example.com')).toBeInTheDocument()

    await user.click(within(grid).getByRole('button', { name: 'Adjust stock of Default' }))
    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Store for the stock change' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    expect(within(dialog).getByText('Now in this store: 4')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('radio', { name: 'Remove stock' }))
    await user.type(within(dialog).getByLabelText(/Remove from Default/), '1.5')
    await user.click(within(dialog).getByRole('button', { name: 'Remove stock' }))
    expect(await within(dialog).findByText('Whole numbers only.')).toBeInTheDocument()

    await user.clear(within(dialog).getByLabelText(/Remove from Default/))
    await user.type(within(dialog).getByLabelText(/Remove from Default/), '2')
    const before = fetched
    await user.click(within(dialog).getByRole('button', { name: 'Remove stock' }))

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Stock updated (adjustment ADJ-000007).'))
    expect(posted).toEqual({ store_id: 's-1', reason: 'correction', note: 'Variant grid', lines: [{ variant_id: 'v-1', quantity: '-2' }] })
    await waitFor(() => expect(fetched).toBeGreaterThan(before))
  })

  it('picks photos per colour and the swatch style', async () => {
    const user = userEvent.setup()
    let body: unknown
    const shirt = saved({
      options: [{ name: 'Colour', values: ['Red', 'Blue'] }],
      variants: [
        { ...saved().variants[0]!, id: 'v-r', sku: 'S-RED', option_values: { Colour: 'Red' } },
        { ...saved().variants[0]!, id: 'v-b', sku: 'S-BLUE', option_values: { Colour: 'Blue' }, barcodes: [] },
      ],
      images: [{ id: 'i-1', url: '/1.png', original_name: 'front.png' }, { id: 'i-2', url: '/2.png', original_name: 'back.png' }],
      photo_option: null, option_styles: {}, option_images: {},
    })
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(shirt),
      'PUT /products/p-1/option-images': (init) => {
        body = JSON.parse(String(init.body))
        return ok({ ...shirt, photo_option: 'Colour', option_styles: { Colour: 'image' }, option_images: { Red: ['i-2', 'i-1'] } })
      },
    })
    renderRoutes(routes, '/products/p-1')

    const card = await screen.findByRole('region', { name: 'Photos by colour' })
    await user.click(within(card).getByRole('combobox', { name: 'Option with its own photos' }))
    await user.click(await screen.findByRole('option', { name: 'Colour' }))
    await user.click(within(card).getByRole('button', { name: 'Photo 2 for Red' }))
    await user.click(within(card).getByRole('button', { name: 'Photo 1 for Red' }))
    expect(within(card).getByRole('button', { name: 'Photo 2 for Red' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(card).getByRole('combobox', { name: 'How shoppers pick Colour' }))
    await user.click(await screen.findByRole('option', { name: 'Photo chips' }))
    await user.click(within(card).getByRole('button', { name: 'Save photos by colour' }))

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Photos by colour saved.'))
    expect(body).toEqual({ photo_option: 'Colour', styles: { Colour: 'image' }, values: [{ value: 'Red', image_ids: ['i-2', 'i-1'] }, { value: 'Blue', image_ids: [] }] })
  })

  it('says what a unit earns, and warns below cost', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(catalogManager()), ...catalog })
    renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    expect(screen.getByText('Profit per unit: BDT 6.50')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Selling price'))
    await user.type(screen.getByLabelText('Selling price'), '18')
    expect(screen.getByText('The selling price is BDT 0.50 below the cost price.')).toBeInTheDocument()
  })

  /** A list page of GET /products. */
  const found = (...items: Product[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

  it('creates a product with its opening stock and an in-store barcode', async () => {
    const user = userEvent.setup()
    const calls: [string, unknown][] = []
    const stored = saved({ variants: [{ ...saved().variants[0]!, barcodes: [] }] })
    let barcodes: string[] = []
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products': found(),
      'POST /products': (init) => {
        calls.push(['product', JSON.parse(String(init.body))])
        return ok(stored)
      },
      'POST /products/barcodes/generate': (init) => {
        calls.push(['barcode', JSON.parse(String(init.body))])
        barcodes = ['2000000000015']
        return ok([{ variant_id: 'v-1', barcode: barcodes[0], generated: true }])
      },
      'POST /inventory/adjustments': (init) => {
        calls.push(['stock', JSON.parse(String(init.body))])
        return ok({ id: 'adj-1', number: 'ADJ-000001' })
      },
      'GET /products/p-1': () => ok({ ...stored, variants: [{ ...stored.variants[0]!, barcodes }] }),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.click(screen.getByRole('switch', { name: 'Make a barcode' }))
    await user.type(screen.getByLabelText('Quantity in stock'), '12.5')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    // Two stores: one has to be chosen. Pieces are whole.
    expect(await screen.findByText('Choose a store.')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'In store' }))
    await user.click(await screen.findByRole('option', { name: /Warehouse/ }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('Whole units only.')).toBeInTheDocument()
    expect(calls).toEqual([])

    await user.clear(screen.getByLabelText('Quantity in stock'))
    await user.type(screen.getByLabelText('Quantity in stock'), '12')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(calls.map(([name]) => name)).toEqual(['product', 'barcode', 'stock'])
    expect(calls[0]![1]).not.toHaveProperty('opening_stock')
    expect(calls[1]![1]).toEqual({ variant_ids: ['v-1'] })
    expect(calls[2]![1]).toEqual({ store_id: 's-2', reason: 'opening', note: 'New product', lines: [{ variant_id: 'v-1', quantity: '12' }] })
    // The page starts from the product with its new barcode.
    expect(await screen.findByLabelText('Barcodes for Default')).toHaveValue('2000000000015')
  })

  it('creates a product with sizes and colours: one variant per combination, stock on each (PO1)', async () => {
    const user = userEvent.setup()
    const calls: [string, unknown][] = []
    const variant = saved().variants[0]!
    const stored = saved({
      name: 'Kids Shoe',
      options: [{ name: 'Size', values: ['21', '22'] }, { name: 'Colour', values: ['Red'] }],
      variants: [
        { ...variant, id: 'v-21', sku: 'SHOE-21-RED', option_values: { Size: '21', Colour: 'Red' }, barcodes: [] },
        { ...variant, id: 'v-22', sku: 'SHOE-22-RED', option_values: { Size: '22', Colour: 'Red' }, barcodes: [] },
      ],
    })
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products': found(),
      'POST /products': (init) => {
        calls.push(['product', JSON.parse(String(init.body))])
        return ok(stored)
      },
      'POST /inventory/adjustments': (init) => {
        calls.push(['stock', JSON.parse(String(init.body))])
        return ok({ id: 'adj-1', number: 'ADJ-000001' })
      },
      'GET /products/p-1': () => ok(stored),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Kids Shoe')
    await user.click(screen.getByRole('button', { name: 'Size' }))
    // The name is filled in; the values field has the focus.
    expect(screen.getByLabelText('Option 1')).toHaveValue('Size')
    expect(screen.getByLabelText('Values of option 1')).toHaveFocus()
    await user.keyboard('21, 22, 21')
    // AT1: the Attribute Master's "Colour" replaces the built-in Color shortcut, so the option links to it.
    expect(screen.queryByRole('button', { name: 'Color' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Colour' }))
    await user.keyboard('Red')
    expect(screen.queryByRole('button', { name: 'Size' })).toBeNull()
    expect(screen.getByTestId('new-variant-count')).toHaveTextContent('2 variants will be created.')

    await user.type(screen.getByLabelText('Cost price'), '900')
    await user.type(screen.getByLabelText('Selling price'), '1950')
    await user.type(screen.getByLabelText('SKU'), 'shoe')
    // A barcode belongs to one variant.
    await user.type(screen.getByLabelText('Barcodes'), '96385074')
    await user.type(screen.getByLabelText('Quantity of each variant'), '5')
    await user.click(screen.getByRole('combobox', { name: 'In store' }))
    await user.click(await screen.findByRole('option', { name: /Warehouse/ }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText(/A barcode belongs to one variant/)).toBeInTheDocument()
    expect(calls).toEqual([])

    await user.clear(screen.getByLabelText('Barcodes'))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(calls.map(([name]) => name)).toEqual(['product', 'stock'])
    expect(calls[0]![1]).toMatchObject({
      options: [{ name: 'Size', values: ['21', '22'] }, { name: 'Colour', values: ['Red'] }],
      variants: [
        { sku: 'SHOE-21-RED', name: null, option_values: { Size: '21', Colour: 'Red' }, purchase_price: '900', selling_price: '1950', barcodes: [] },
        { sku: 'SHOE-22-RED', name: null, option_values: { Size: '22', Colour: 'Red' }, purchase_price: '900', selling_price: '1950', barcodes: [] },
      ],
    })
    expect(calls[1]![1]).toEqual({ store_id: 's-2', reason: 'opening', note: 'New product', lines: [{ variant_id: 'v-21', quantity: '5' }, { variant_id: 'v-22', quantity: '5' }] })
  })

  it('shows the server message about a variant made from the options (PO1)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'POST /products': fail(422, 'VALIDATION_FAILED', 'Invalid', { 'variants.1.sku': ['SKU "SHOE-22" is already used by another product.'] }),
    })
    renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Kids Shoe')
    await user.click(screen.getByRole('button', { name: 'Size' }))
    await user.keyboard('21, 22')
    await user.type(screen.getByLabelText('Cost price'), '900')
    await user.type(screen.getByLabelText('Selling price'), '1950')
    await user.type(screen.getByLabelText('SKU'), 'shoe')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('SKU "SHOE-22" is already used by another product.')).toBeInTheDocument()
  })

  it('asks for the values of an option and leaves empty option rows out (PO1)', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'POST /products': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(saved())
      },
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.click(screen.getByRole('button', { name: 'Size' }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('List at least one value.')).toBeInTheDocument()
    expect(posted).toBeUndefined()

    // Removed again: a single product.
    await user.click(screen.getByRole('button', { name: 'Remove option 1' }))
    await user.click(screen.getByRole('button', { name: 'Add option' }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(posted).toMatchObject({ options: null, variants: [{ option_values: {} }] })
  })

  it('combines an Attribute Master option, picked values and a typed option on a new product (AT1)', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'POST /products': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(saved())
      },
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Tee')
    await user.type(screen.getByLabelText('Cost price'), '100')
    await user.type(screen.getByLabelText('Selling price'), '200')
    // SP1: specifications need online catalog management.
    expect(screen.queryByRole('button', { name: 'Add specification' })).toBeNull()
    // The master's attribute: its known values are one click each, picked ones leave the list.
    await user.click(await screen.findByRole('button', { name: 'Colour' }))
    await user.click(screen.getByRole('button', { name: 'Add Red to Colour' }))
    await user.click(screen.getByRole('button', { name: 'Add Blue to Colour' }))
    expect(screen.getByLabelText('Values of option 1')).toHaveValue('Red, Blue')
    expect(screen.queryByRole('group', { name: 'Known Colour values' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Colour' })).toBeNull()
    // A typed option the master does not know is the product's own.
    await user.click(screen.getByRole('button', { name: 'Add option' }))
    await user.type(screen.getByLabelText('Option 2'), 'Fabric')
    await user.type(screen.getByLabelText('Values of option 2'), 'Cotton')
    expect(screen.getByText(/this product's own option/)).toBeInTheDocument()
    // The same name twice is refused before anything is sent.
    await user.click(screen.getByRole('button', { name: 'Add option' }))
    await user.type(screen.getByLabelText('Option 3'), 'colour')
    await user.type(screen.getByLabelText('Values of option 3'), 'Green')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('Each option needs its own name.')).toBeInTheDocument()
    expect(posted).toBeUndefined()

    await user.click(screen.getByRole('button', { name: 'Remove option 3' }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(posted).toMatchObject({
      options: [{ name: 'Colour', values: ['Red', 'Blue'] }, { name: 'Fabric', values: ['Cotton'] }],
      variants: [{ option_values: { Colour: 'Red', Fabric: 'Cotton' } }, { option_values: { Colour: 'Blue', Fabric: 'Cotton' } }],
    })
  })

  it('saves the specifications of a new product as its unpublished listing (SP1)', async () => {
    const user = userEvent.setup()
    const calls: [string, unknown][] = []
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products': found(),
      'POST /products': (init) => {
        calls.push(['product', JSON.parse(String(init.body))])
        return ok(saved())
      },
      'PUT /online-catalog/products/p-1': (init) => {
        calls.push(['listing', JSON.parse(String(init.body))])
        return ok({})
      },
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.click(screen.getByRole('button', { name: 'Add specification' }))
    expect(screen.getByLabelText('Specification 1 label')).toHaveFocus()
    await user.keyboard('Origin')
    await user.type(screen.getByLabelText('Specification 1 value'), ' Rajshahi ')
    await user.click(screen.getByRole('button', { name: 'Add specification' }))
    await user.type(screen.getByLabelText('Specification 2 label'), 'origin')
    await user.type(screen.getByLabelText('Specification 2 value'), 'Dhaka')
    // An empty row is left out; a half-filled one or the same label twice is refused.
    await user.click(screen.getByRole('button', { name: 'Add specification' }))
    await user.click(screen.getByRole('button', { name: 'Add specification' }))
    await user.type(screen.getByLabelText('Specification 4 label'), 'Pack')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('Each specification needs its own label.')).toBeInTheDocument()
    expect(screen.getByText('Enter a value.')).toBeInTheDocument()
    expect(calls).toEqual([])

    await user.clear(screen.getByLabelText('Specification 2 label'))
    await user.type(screen.getByLabelText('Specification 2 label'), 'Pack size')
    await user.click(screen.getByRole('button', { name: 'Remove specification 4' }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(calls.map(([name]) => name)).toEqual(['product', 'listing'])
    expect(calls[0]![1]).not.toHaveProperty('specifications')
    expect(calls[1]![1]).toEqual({ is_published: false, is_featured: false, specifications: [{ label: 'Origin', value: 'Rajshahi' }, { label: 'Pack size', value: 'Dhaka' }] })
  })

  it('keeps the product when its specifications are refused, and says so (SP1)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products': found(),
      'POST /products': ok(saved()),
      'PUT /online-catalog/products/p-1': fail(500, 'SERVER_ERROR', 'Something went wrong.'),
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.click(screen.getByRole('button', { name: 'Add specification' }))
    await user.keyboard('Origin')
    await user.type(screen.getByLabelText('Specification 1 value'), 'Rajshahi')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/^Mango Juice is created, but its specifications were not saved: /))
  })

  it('keeps the product when its opening stock is refused, and says so', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products': found(),
      'POST /products': ok(saved()),
      'POST /inventory/adjustments': fail(409, 'STORE_INACTIVE', 'The store is inactive.'),
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.type(screen.getByLabelText('Quantity in stock'), '3')
    await user.click(screen.getByRole('combobox', { name: 'In store' }))
    await user.click(await screen.findByRole('option', { name: /Shop floor/ }))
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/^Mango Juice is created, but its stock was not saved: /))
  })

  it('asks for no opening stock without the permission, for services or with batches', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(shopOwner()), ...catalog })
    const { unmount } = renderRoutes(routes, '/products/new')
    expect(await screen.findByLabelText('Quantity in stock')).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: 'Batches & expiry' }))
    expect(screen.queryByLabelText('Quantity in stock')).not.toBeInTheDocument()
    expect(screen.getByText(/With batches or serial numbers, add the stock under/)).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Type' }))
    await user.click(await screen.findByRole('option', { name: 'Service (not stocked)' }))
    expect(screen.queryByText('Opening stock')).not.toBeInTheDocument()
    unmount()

    mockApi({ 'GET /auth/me': ok(catalogManager()), ...catalog })
    renderRoutes(routes, '/products/new')
    expect(await screen.findByLabelText('Cost price')).toBeInTheDocument()
    expect(screen.queryByText('Opening stock')).not.toBeInTheDocument()
  })

  it('creates one product after another with the same category', async () => {
    const user = userEvent.setup()
    const posted: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': found(),
      'POST /products': (init) => {
        posted.push(JSON.parse(String(init.body)))
        return ok(saved({ id: `p-${posted.length}`, name: String(posted.at(-1)!.name) }))
      },
    })
    const { router } = renderRoutes(routes, '/products/new')

    const name = await screen.findByLabelText('Name')
    await user.type(name, 'Mango Juice')
    await user.click(screen.getByRole('combobox', { name: 'Category' }))
    await user.click(await screen.findByRole('option', { name: 'Beverages' }))
    await user.keyboard('{Escape}')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.type(screen.getByLabelText('Barcodes'), '96385074')
    await user.click(screen.getByRole('button', { name: 'Create & add another' }))

    await waitFor(() => expect(name).toHaveValue(''))
    await waitFor(() => expect(name).toHaveFocus())
    expect(router.state.location.pathname).toBe('/products/new')
    for (const label of ['Cost price', 'Selling price', 'Barcodes']) expect(screen.getByLabelText(label)).toHaveValue('')
    await user.type(name, 'Lemon Juice')
    await user.type(screen.getByLabelText('Cost price'), '15')
    await user.type(screen.getByLabelText('Selling price'), '20')
    await user.click(screen.getByRole('button', { name: 'Create & add another' }))
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1]).toMatchObject({ name: 'Lemon Juice', category_id: 'c-1', unit_id: 'u-pcs', variants: [{ selling_price: '20', barcodes: [] }] })
  })

  it('starts a new product as a copy, with the variants of one that has options', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    const variant = saved().variants[0]!
    const shirt = saved({
      name: 'Polo Shirt', category: { id: 'c-1', name: 'Beverages' }, options: [{ name: 'Size', values: ['M', 'L'] }],
      variants: [
        { ...variant, id: 'v-1', sku: 'POLO-M', option_values: { Size: 'M' }, barcodes: ['96385074'] },
        { ...variant, id: 'v-2', sku: 'POLO-L', option_values: { Size: 'L' }, selling_price: '27.00', barcodes: [] },
      ],
    })
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'GET /products': found(),
      'GET /products/p-1': ok(shirt),
      'GET /products/p-2': ok({ ...shirt, id: 'p-2', name: 'Polo Shirt Blue' }),
      'POST /products': (init) => {
        posted = JSON.parse(String(init.body))
        return ok({ ...shirt, id: 'p-2', name: 'Polo Shirt Blue' })
      },
    })
    const { router } = renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Copy' }))
    expect(await screen.findByText(/^Copied from Polo Shirt with its 2 variants\./)).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Polo Shirt')
    // The variants bring their prices; stock goes in the grid.
    expect(screen.queryByLabelText('Cost price')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Quantity in stock')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), ' Blue', { initialSelectionStart: 10 })
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-2'))
    expect(posted).toMatchObject({
      name: 'Polo Shirt Blue', category_id: 'c-1', options: [{ name: 'Size', values: ['M', 'L'] }],
      variants: [
        { sku: null, option_values: { Size: 'M' }, purchase_price: '18.50', selling_price: '25.00', barcodes: [] },
        { sku: null, option_values: { Size: 'L' }, selling_price: '27.00', barcodes: [] },
      ],
    })
    expect(JSON.stringify(posted)).not.toContain('v-1')
  })

  it('adds a category and a brand without leaving the form', async () => {
    const user = userEvent.setup()
    const categories = [{ id: 'c-1', parent_id: null as string | null, name: 'Beverages', description: null, sort_order: 0, is_active: true }]
    const brands: unknown[] = []
    let products = 0
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': found(),
      'GET /categories': () => ok(categories),
      'POST /categories': (init) => {
        const body = JSON.parse(String(init.body))
        expect(body).toEqual({ name: 'Juice', parent_id: 'c-1', is_active: true })
        categories.push({ ...categories[0]!, ...body, id: 'c-2' })
        return ok(categories[1])
      },
      'GET /brands': () => ok(brands),
      'POST /brands': (init) => {
        brands.push({ id: 'br-1', description: null, ...JSON.parse(String(init.body)) })
        return ok(brands[0])
      },
      'POST /products': () => {
        products++
        return ok(saved())
      },
    })
    renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Mango Juice')
    await user.type(screen.getByLabelText('Cost price'), '18.50')
    await user.type(screen.getByLabelText('Selling price'), '25')
    await user.click(screen.getByRole('combobox', { name: 'Category' }))
    await user.type(screen.getByPlaceholderText('Search categories…'), 'Juice')
    await user.click(await screen.findByRole('button', { name: 'Create “Juice”' }))
    const dialog = await screen.findByRole('dialog', { name: 'New category' })
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Juice')
    await user.click(within(dialog).getByRole('combobox', { name: 'Parent category' }))
    await user.click(await screen.findByRole('option', { name: 'Beverages' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create category' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Beverages › Juice'))

    await user.click(screen.getByRole('button', { name: 'New brand' }))
    await user.type(within(await screen.findByRole('dialog', { name: 'New brand' })).getByLabelText('Name'), 'Pran{Enter}')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveTextContent('Pran'))
    // The dialogs' own submit never creates the product.
    expect(products).toBe(0)
  })

  it('takes scanned barcodes one after another and names the product that has one', async () => {
    const user = userEvent.setup()
    let products = 0
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': (_init, url) => (['96385074', 'mango juice'].includes(url.searchParams.get('search') ?? '') ? found(saved()) : found()),
      'POST /products': () => {
        products++
        return ok(saved())
      },
    })
    renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Barcodes'), '4006381333931{Enter}96385074{Enter}96385074{Enter}')
    expect(screen.getByLabelText('Barcodes')).toHaveValue('4006381333931, 96385074, ')
    expect(products).toBe(0)
    expect(await screen.findByText(/^96385074 is already used by Mango Juice\./)).toBeInTheDocument()
    expect(screen.queryByText(/^4006381333931 is already/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/products/p-1')

    await user.type(screen.getByLabelText('Name'), 'mango juice')
    expect(await screen.findByText(/^A product named Mango Juice already exists\./)).toBeInTheDocument()
  })

  it('works the selling price out from a profit percentage', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(catalogManager()), ...catalog })
    renderRoutes(routes, '/products/new')

    const percent = await screen.findByLabelText('Profit %')
    expect(percent).toBeDisabled()
    await user.type(screen.getByLabelText('Cost price'), '33.33')
    await user.type(percent, '25')
    expect(screen.getByLabelText('Selling price')).toHaveValue('41.66')
    await user.clear(screen.getByLabelText('Selling price'))
    await user.type(screen.getByLabelText('Selling price'), '50')
    expect(percent).toHaveValue('50.02')
  })

  it('adds pictures dropped on the card and refuses other files', async () => {
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
    onTestFinished(() => {
      Object.assign(URL, { createObjectURL, revokeObjectURL })
    })
    mockApi({ 'GET /auth/me': ok(catalogManager()), ...catalog })
    renderRoutes(routes, '/products/new')

    const add = await screen.findByRole('button', { name: 'Add image' })
    const files = [new File(['x'], 'front.png', { type: 'image/png' }), new File(['x'], 'list.pdf', { type: 'application/pdf' })]
    fireEvent.drop(add, { dataTransfer: { types: ['Files'], files } })
    expect(await screen.findByRole('button', { name: 'Remove front.png' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove list.pdf' })).not.toBeInTheDocument()
    expect(toastError).toHaveBeenCalledWith('list.pdf is not a JPEG, PNG or WebP picture.')
  })

  it('lists only the sections the page shows and goes back to the list as it was', async () => {
    const user = userEvent.setup()
    const lists: Record<string, string>[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': (_init, url) => {
        lists.push(Object.fromEntries(url.searchParams))
        return ok([saved()], { pagination: { current_page: 2, per_page: 25, total: 26, last_page: 2 } })
      },
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products?search=mango&status=active&page=2')

    await user.click(await screen.findByRole('link', { name: 'Edit Mango Juice' }))
    const menu = await screen.findByRole('navigation', { name: 'Sections of this product' })
    expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual(['Details', 'Selling', 'Variants & stock', 'Images', 'Kit'])
    await user.click(screen.getByRole('link', { name: 'Back to products' }))
    expect(await screen.findByRole('textbox', { name: 'Search products' })).toHaveValue('mango')
    expect(router.state.location.search).toBe('?search=mango&status=active&page=2')
    expect(lists[0]).toEqual({ search: 'mango', is_active: '1', page: '2' })
  })

  it('asks before leaving with unsaved details or variants', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/p-1')

    // The variant grid is a form of its own; the page still knows about it.
    await user.type(await screen.findByLabelText('Selling price for Default'), '9')
    await user.click(screen.getByRole('link', { name: 'Back to products' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/products/p-1')
    expect(screen.getByLabelText('Selling price for Default')).toHaveValue('25.009')

    await user.click(screen.getByRole('button', { name: 'Undo changes' }))
    await user.type(screen.getByLabelText('Name'), ' 2')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back to products' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products'))
  })

  it('is not reachable without edit permissions', async () => {
    mockApi({ 'GET /auth/me': ok(counterCashier()) })
    renderRoutes(routes, '/products/new')

    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
  })
})

describe('ProductsPage', () => {
  it('lists price ranges and hides editing for cashiers', async () => {
    const shirt = saved({
      id: 'p-2', name: 'Polo Shirt', options: [{ name: 'Size', values: ['M', 'L'] }],
      variants: [
        { ...saved().variants[0]!, id: 'v-m', sku: 'POLO-M', selling_price: '450.00' },
        { ...saved().variants[0]!, id: 'v-l', sku: 'POLO-L', selling_price: '480.00' },
      ],
    })
    mockApi({
      'GET /auth/me': ok(counterCashier()),
      'GET /categories': ok([]),
      'GET /products': ok([shirt], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    })
    renderRoutes(routes, '/products')

    const row = (await screen.findByText('Polo Shirt')).closest('tr') as HTMLElement
    expect(within(row).getByText('BDT 450.00 – 480.00')).toBeInTheDocument()
    expect(within(row).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /New product/ })).not.toBeInTheDocument()
  })

  it('shows stock, filters by it and keeps the filters in the address', async () => {
    const user = userEvent.setup()
    const lists: Record<string, string>[] = []
    const stock = (total: string) => ({ total, by_store: [] })
    const base = saved().variants[0]!
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['products.view', 'inventory.view'] })),
      'GET /categories': ok([]),
      'GET /brands': ok([{ id: 'b-1', name: 'Fresh', is_active: true }]),
      'GET /products': (_init, url) => {
        // The stock alert counts ask for one product per page; only the list itself is recorded.
        if (!url.searchParams.has('per_page')) lists.push(Object.fromEntries(url.searchParams))
        return ok([
          saved({ id: 'p-a', name: 'Plenty', variants: [{ ...base, stock: stock('4.500') }, { ...base, id: 'v-2', stock: stock('2.000') }] }),
          saved({ id: 'p-b', name: 'Running low', variants: [{ ...base, reorder_level: '3.000', stock: stock('3.000') }] }),
          saved({ id: 'p-c', name: 'Gone', variants: [{ ...base, reorder_level: '3.000', stock: stock('0.000') }] }),
          saved({ id: 'p-d', name: 'Repair', track_stock: false, variants: [{ ...base, stock: null }] }),
        ], { pagination: { current_page: 1, per_page: 25, total: 4, last_page: 1 } })
      },
    })
    const { router } = renderRoutes(routes, '/products?page=3')

    const row = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement
    expect(within(await row('Plenty')).getByText('6.5')).toBeInTheDocument()
    expect(within(await row('Running low')).getByText('Low stock')).toBeInTheDocument()
    expect(within(await row('Gone')).getByText('Out of stock')).toBeInTheDocument()
    expect(within(await row('Repair')).queryByText(/stock/i)).not.toBeInTheDocument()
    expect(lists[0]).toEqual({ with_stock: '1', page: '3' })

    await user.click(screen.getByRole('combobox', { name: 'Filter by stock' }))
    await user.click(await screen.findByRole('option', { name: 'Low stock' }))
    await user.click(screen.getByRole('combobox', { name: 'Filter by brand' }))
    await user.click(await screen.findByRole('option', { name: 'Fresh' }))
    await user.click(screen.getByRole('combobox', { name: 'Sort by' }))
    await user.click(await screen.findByRole('option', { name: 'Newest first' }))
    await user.type(screen.getByRole('textbox', { name: 'Search products' }), 'juice')
    // Another filter starts at the first page again.
    await waitFor(() => expect(lists.at(-1)).toEqual({ with_stock: '1', page: '1', stock: 'low', brand_id: 'b-1', sort: '-created_at', search: 'juice' }))
    expect(router.state.location.search).toBe('?stock=low&brand=b-1&sort=-created_at&search=juice')

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(router.state.location.search).toBe('?sort=-created_at'))
    expect(screen.getByRole('textbox', { name: 'Search products' })).toHaveValue('')
  })

  it('has an Edit button on every row for product editors', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['products.view', 'products.manage', 'products.view_cost'] })),
      'GET /categories': ok([]),
      'GET /products': ok([saved({ id: 'p-2', name: 'Polo Shirt' })], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    })
    renderRoutes(routes, '/products')

    const edit = await screen.findByRole('link', { name: 'Edit Polo Shirt' })
    expect(edit).toHaveTextContent('Edit')
    expect(edit).toHaveAttribute('href', '/products/p-2')
  })
})
