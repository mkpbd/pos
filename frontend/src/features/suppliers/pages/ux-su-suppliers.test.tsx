import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { branchesWithStores, makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: vi.fn(), message: vi.fn() }) }
})

/** UI/UX review of Suppliers: UX-SU-01 … UX-SU-07 (docs/audit/modules/suppliers-ui-ux-improvement.md). */

const paged = (items: unknown[], total = items.length) => ok(items, { pagination: { current_page: 1, per_page: 25, total, last_page: Math.ceil(total / 25) || 1 } })
const supplier = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, code: `SUP-${id}`, name, contact_person: null, phone: null, email: null, address: null, tax_number: null,
  payment_terms_days: 30, opening_balance: '1500.00', notes: null, is_active: true, archived_at: null, ...extra,
})
/** The first page of the list: 25 suppliers, none of them Zenith. */
const firstPage = Array.from({ length: 25 }, (_, i) => supplier(String(i + 1).padStart(2, '0'), `Supplier ${String(i + 1).padStart(2, '0')}`))
const zenith = supplier('40', 'Zenith Traders', { contact_person: 'Rahim', phone: '+880 1711-000000', email: 'orders@zenith.test', payment_terms_days: 15 })
const buyer = (extra: string[] = []) => makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'purchases.view', 'purchases.manage', ...extra] })

describe('supplier picker (UX-SU-01)', () => {
  it('finds a supplier past the first page by searching the server', async () => {
    const user = userEvent.setup()
    const searches: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /suppliers': (_init, url) => {
        searches.push(url.searchParams.get('search'))
        expect(url.searchParams.get('is_active')).toBe('1')
        return url.searchParams.get('search') === 'zen' ? paged([zenith]) : paged(firstPage, 41)
      },
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok([]),
      'GET /purchasing/supplier-products/lookup': ok([]),
    })
    renderRoutes(routes, '/purchasing/orders/new')

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }))
    expect(await screen.findByRole('option', { name: 'Supplier 01 (SUP-01)' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Zenith/ })).not.toBeInTheDocument()

    await user.type(screen.getByPlaceholderText('Search by name, code, phone or e-mail…'), 'zen')
    await user.click(await screen.findByRole('option', { name: 'Zenith Traders (SUP-40)' }))
    expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveTextContent('Zenith Traders (SUP-40)')
    expect(searches).toContain('zen')
  })

  it('starts a new order with the supplier it was opened for (UX-SU-04)', async () => {
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /suppliers': paged(firstPage, 41),
      // Not on the first page: its name is loaded by id.
      'GET /suppliers/40': ok(zenith),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok([]),
      'GET /purchasing/supplier-products/lookup': ok([]),
    })
    renderRoutes(routes, '/purchasing/orders/new?supplier_id=40')

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveTextContent('Zenith Traders (SUP-40)'))
  })
})

describe('supplier page header (UX-SU-02 – UX-SU-04)', () => {
  const pageApi = (user = buyer()) => ({
    'GET /auth/me': ok(user),
    'GET /suppliers/40': ok(zenith),
    'GET /purchasing/supplier-products': paged([]),
    'GET /purchasing/supplier-balances': ok({ '40': '12500.00' }),
    'GET /purchasing/suppliers/40/statement': ok({ supplier: { id: '40', name: 'Zenith Traders', code: 'SUP-40' }, opening_balance: '1500.00', closing_balance: '12500.00', entries: [] }),
  })

  it('shows how to reach the supplier, what is owed, the statement and a new order', async () => {
    const user = userEvent.setup()
    mockApi(pageApi())
    const { router } = renderRoutes(routes, '/suppliers/40')

    const contact = await screen.findByRole('list', { name: 'How to reach them' })
    expect(within(contact).getByText('Rahim')).toBeInTheDocument()
    expect(within(contact).getByRole('link', { name: '+880 1711-000000' })).toHaveAttribute('href', 'tel:+8801711000000')
    expect(within(contact).getByRole('link', { name: 'orders@zenith.test' })).toHaveAttribute('href', 'mailto:orders@zenith.test')
    expect(contact).toHaveTextContent('Payment terms: 15 days')
    // On the catalog tab, without opening Details.
    expect(screen.getByRole('tab', { name: 'Catalog', selected: true })).toBeInTheDocument()

    expect(await screen.findByText(/12,500\.00/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Statement' }))
    expect(await screen.findByRole('dialog', { name: /Zenith Traders/ })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('link', { name: 'New purchase order' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/purchasing/orders/new'))
    expect(router.state.location.search).toBe('?supplier_id=40')
  })

  it('offers no balance, statement or new order without the permissions, nor a new order for an inactive supplier', async () => {
    mockApi({ ...pageApi(makeCurrentUser({ permissions: ['branches.view', 'suppliers.view'] })), 'GET /suppliers/40': ok({ ...zenith, is_active: false }) })
    renderRoutes(routes, '/suppliers/40')

    expect(await screen.findByRole('list', { name: 'How to reach them' })).toBeInTheDocument()
    expect(screen.queryByText('Balance owed:')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Statement' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'New purchase order' })).not.toBeInTheDocument()
  })
})

describe('suppliers list and dialog (UX-SU-05 – UX-SU-07)', () => {
  const manager = () => makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'suppliers.manage', 'purchases.view'] })

  it('says why the list is empty and offers the next step', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': (_init, url) => (url.searchParams.get('search') === 'acme' ? paged([]) : url.searchParams.get('archived') ? paged([]) : paged([])),
      'GET /purchasing/supplier-balances': ok({}),
    })
    renderRoutes(routes, '/suppliers?q=acme')

    await user.click(await screen.findByRole('button', { name: 'Clear search' }))
    expect(screen.getByLabelText('Search suppliers')).toHaveValue('')
    const empty = (await screen.findByText('No suppliers yet')).parentElement!.parentElement!
    await user.click(within(empty).getByRole('button', { name: 'New supplier' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('switch', { name: 'Archived' }))
    expect(await screen.findByText('No archived suppliers')).toBeInTheDocument()
  })

  it('names the row icons on hover', async () => {
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': paged([zenith]),
      'GET /purchasing/supplier-balances': ok({ '40': '0.00' }),
    })
    renderRoutes(routes, '/suppliers')

    for (const name of ['Statement for Zenith Traders', 'Edit Zenith Traders', 'Archive Zenith Traders']) {
      expect(await screen.findByRole('button', { name })).toHaveAttribute('title', name)
    }
  })
})
