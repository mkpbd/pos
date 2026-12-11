import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { BranchFormDialog } from '@/features/branches/components/branch-form-dialog'
import type { Organization } from '@/features/organization/api'
import { ProductGrid } from '@/features/pos/components/product-grid'
import { saleDocument } from '@/features/pos/printing/receipt-document'
import type { Sale } from '@/features/sales/api'
import { ReceiptDialog } from '@/features/sales/components/receipt-dialog'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'

/** BR1: per-branch receipt text, invoice numbering per fiscal year, "COPY" on reprints, other stores' stock at the till. */

function sale(receipt: Partial<Sale['receipt']> = {}): Sale {
  return {
    id: 'sa-1', number: 'INV-MAIN-2627-000001', status: 'completed', sold_at: '2026-10-31T06:00:00Z',
    store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' }, customer: null, cashier: { id: 'u-4', name: 'Pos Cashier' },
    tax_mode: 'exclusive', currency: 'BDT', subtotal: '50.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '50.00',
    paid_total: '50.00', change_total: '0.00', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
    notes: null, invoice_discount: null, cost_total: null, lines: [], returns: [], payments: [],
    receipt: { organization_name: 'Corner Shop', header: 'Gulshan branch', footer: null, branch: null, timezone: 'Asia/Dhaka', prints: 0, ...receipt },
  } as unknown as Sale
}

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })
const juice = {
  variant_id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
  price: '25.00', tax_rate: '0.0000', max_discount_percent: null, track_stock: true, track_batches: false, track_serials: false,
  category_id: null, image_url: null, on_hand: '0.000', sellable: true,
}

afterEach(() => vi.restoreAllMocks())

describe('BR1 branch receipts & numbering', () => {
  it('prints the branch header and marks a reprint as a copy on the till printer', () => {
    const original = saleDocument(sale(), null)
    const copy = saleDocument(sale(), null, true)
    const texts = (blocks: ReturnType<typeof saleDocument>) => blocks.flatMap((b) => (b.kind === 'text' ? [b.text] : []))

    expect(texts(original)).toContain('Gulshan branch')
    expect(texts(original)).not.toContain('*** COPY ***')
    expect(texts(copy)).toContain('*** COPY ***')
    expect(texts(saleDocument(sale({ language: 'bn' }), null, true))).toContain('*** কপি ***')
  })

  it('says COPY once the receipt was printed before, and records each print', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'print').mockImplementation(() => {})
    let prints = 0
    mockApi({
      'POST /sales/sa-1/receipt-prints': () => ok({ receipt_prints: ++prints }),
      'GET /sales/sa-1': () => ok(sale({ prints })),
    })
    renderWithQuery(<ReceiptDialog sale={sale()} open onOpenChange={() => {}} title="Receipt" />)

    const dialog = await screen.findByRole('dialog', { name: 'Receipt' })
    expect(within(dialog).queryByTestId('copy-banner')).not.toBeInTheDocument()

    // First print: the original. From then on the preview and the print say COPY.
    await user.click(within(dialog).getByRole('button', { name: 'Print' }))
    await waitFor(() => expect(prints).toBe(1))
    expect(within(dialog).getByTestId('copy-banner')).toHaveTextContent('COPY')
    await user.click(within(dialog).getByRole('button', { name: 'Print' }))
    await waitFor(() => expect(prints).toBe(2))
  })

  it('shows COPY straight away for a receipt the server already counted', async () => {
    mockApi({})
    renderWithQuery(<ReceiptDialog sale={sale({ prints: 1 })} open onOpenChange={() => {}} title="Receipt" />)
    const dialog = await screen.findByRole('dialog', { name: 'Receipt' })
    expect(within(dialog).getByTestId('copy-banner')).toHaveTextContent('COPY')
  })

  it('shows what the other stores hold of an item at the till', async () => {
    const user = userEvent.setup()
    const calls: string[] = []
    mockApi({
      'GET /pos/catalog': paged([juice]),
      'GET /pos/stock': (_init, url) => {
        calls.push(url.toString())
        return ok([
          { store_id: 's-2', store_code: 'MAIN', store_name: 'Main Store', branch_id: 'b-2', branch_name: 'Branch NORTH', on_hand: '12.000' },
          { store_id: 's-3', store_code: 'WH', store_name: 'Godown', branch_id: 'b-2', branch_name: 'Branch NORTH', on_hand: '0.000' },
        ])
      },
    })
    renderWithQuery(<ProductGrid storeId="s-1" categoryId={null} search="" page={1} onPageChange={() => {}} onPick={() => {}} />)

    await screen.findByText('Mango Juice')
    expect(calls).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Stock in other stores' }))
    const popover = await screen.findByTestId('other-stores-stock')
    await waitFor(() => expect(within(popover).getByText('Branch NORTH · Main Store')).toBeInTheDocument())
    expect(within(popover).getByText('12 pcs')).toBeInTheDocument()
    expect(within(popover).getByText('0 pcs')).toHaveClass('text-destructive')
    expect(calls[0]).toContain('store_id=s-1')
    expect(calls[0]).toContain('variant_id=v-1')
  })

  it('saves a branch receipt header and footer', async () => {
    const user = userEvent.setup()
    const patches: Record<string, unknown>[] = []
    const branch = {
      id: 'b-1', code: 'MAIN', name: 'Main Branch', email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: false,
      settings: { receipt_header: null, receipt_footer: 'Old footer' }, stores: [], created_at: '2026-01-01T00:00:00Z',
    }
    mockApi({
      'PATCH /branches/b-1': (init) => {
        const patch = JSON.parse(String(init.body)) as Record<string, unknown>
        patches.push(patch)
        return ok({ ...branch, ...patch })
      },
    })
    renderWithQuery(<BranchFormDialog open onOpenChange={() => {}} branch={branch} />)

    const dialog = await screen.findByRole('dialog', { name: 'Edit Main Branch' })
    expect(within(dialog).getByLabelText('Receipt footer')).toHaveValue('Old footer')
    await user.type(within(dialog).getByLabelText('Receipt header'), 'Gulshan branch — open 9-9')
    await user.clear(within(dialog).getByLabelText('Receipt footer'))
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]?.settings).toEqual({ receipt_header: 'Gulshan branch — open 9-9', receipt_footer: null })
  })

  it('lets the organization number invoices per fiscal year', async () => {
    const user = userEvent.setup()
    const patches: { settings?: Organization['settings'] }[] = []
    let current: Organization = {
      id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
      base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: {},
    }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /organization': () => ok(current),
      'PATCH /organization': (init) => {
        const patch = JSON.parse(String(init.body)) as { settings?: Organization['settings'] }
        patches.push(patch)
        current = { ...current, settings: { ...current.settings, ...patch.settings } }
        return ok(current)
      },
    })
    renderRoutes(routes, '/organization')

    const select = await screen.findByRole('combobox', { name: 'Invoice numbering' })
    expect(select).toHaveTextContent('One running number per branch')
    await user.click(select)
    await user.click(await screen.findByRole('option', { name: 'Restart each fiscal year' }))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]?.settings).toMatchObject({ invoice_numbering: 'fiscal_year' })
  })
})
