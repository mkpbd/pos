import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: vi.fn(), message: vi.fn() }) }
})

/** Module audit 2 (docs/audit/modules/suppliers-audit.md): SU-03, SU-06 – SU-09. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'suppliers.manage', 'purchases.view', 'purchases.pay'] })
const supplier = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, code: `SUP-${id}`, name, contact_person: null, phone: null, email: null, address: null, tax_number: null,
  payment_terms_days: 30, opening_balance: '1500.00', notes: null, is_active: true, archived_at: null, ...extra,
})

describe('Suppliers audit fixes', () => {
  it('keeps search, archived and page in the URL (SU-09)', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': (_init, url) => {
        queries.push(url.searchParams)
        return paged([supplier('1', 'Pran Foods', { archived_at: '2026-12-01T00:00:00Z' })])
      },
      'GET /purchasing/supplier-balances': ok({ '1': '0.00' }),
    })
    renderRoutes(routes, '/suppliers?q=pran&archived=1&page=2')

    expect(await screen.findByText('Pran Foods')).toBeInTheDocument()
    expect(screen.getByLabelText('Search suppliers')).toHaveValue('pran')
    expect(screen.getByRole('switch', { name: 'Archived' })).toBeChecked()
    expect(queries[0]?.get('search')).toBe('pran')
    expect(queries[0]?.get('archived')).toBe('1')
    expect(queries[0]?.get('page')).toBe('2')

    await user.click(screen.getByRole('switch', { name: 'Archived' }))
    await waitFor(() => expect(queries.at(-1)?.get('archived')).toBeNull())
    expect(queries.at(-1)?.get('page')).toBe('1')
    expect(queries.at(-1)?.get('search')).toBe('pran')
  })

  it('keeps the other Restore buttons usable while one supplier is restored (SU-06)', async () => {
    const user = userEvent.setup()
    let restored = false
    const fetchMock = mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': paged([supplier('1', 'Old Mills', { archived_at: '2026-12-01T00:00:00Z' }), supplier('2', 'Old Juice', { archived_at: '2026-12-01T00:00:00Z' })]),
      'GET /purchasing/supplier-balances': ok({ '1': '0.00', '2': '0.00' }),
      'POST /suppliers/1/restore': () => {
        restored = true
        return ok(supplier('1', 'Old Mills'))
      },
    })
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const reply = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).includes('/restore')) await gate
      return reply(input, init)
    })
    renderRoutes(routes, '/suppliers?archived=1')

    const first = await screen.findByRole('button', { name: 'Restore Old Mills' })
    const second = screen.getByRole('button', { name: 'Restore Old Juice' })
    await user.click(first)
    await waitFor(() => expect(first).toBeDisabled())
    expect(second).toBeEnabled()

    release()
    await waitFor(() => expect(restored).toBe(true))
  })

  it('warns that archiving blocks payments and shows the open balance (SU-03)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': paged([supplier('1', 'Pran Foods')]),
      'GET /purchasing/supplier-balances': ok({ '1': '1500.00' }),
    })
    renderRoutes(routes, '/suppliers')

    await user.click(await screen.findByRole('button', { name: 'Archive Pran Foods' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/Payments, goods receipts and returns for them are refused/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Open balance with this supplier: BDT\s?1,500\.00/)).toBeInTheDocument()
  })

  it('refuses payment terms above 365 days before saving (SU-07)', async () => {
    const user = userEvent.setup()
    let posted = false
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /suppliers': paged([]),
      'POST /suppliers': () => {
        posted = true
        return ok(supplier('9', 'New'))
      },
    })
    renderRoutes(routes, '/suppliers')

    await user.click(await screen.findByRole('button', { name: /New supplier/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Long Terms Ltd')
    const terms = within(dialog).getByLabelText('Payment terms (days)')
    await user.clear(terms)
    await user.type(terms, '400')
    await user.click(within(dialog).getByRole('button', { name: 'Create supplier' }))
    expect(await within(dialog).findByText('Whole days, 0–365.')).toBeInTheDocument()
    expect(posted).toBe(false)
  })

  it('edits the supplier from its own page and shows the opening balance (SU-08)', async () => {
    const user = userEvent.setup()
    let patched: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['suppliers.view', 'suppliers.manage'] })),
      'GET /suppliers/1': ok(supplier('1', 'Pran Foods')),
      'PATCH /suppliers/1': (init) => {
        patched = JSON.parse(String(init.body))
        return ok(supplier('1', 'Pran Foods', { phone: '01711000000' }))
      },
    })
    renderRoutes(routes, '/suppliers/1')

    expect(await screen.findByRole('heading', { name: 'Pran Foods' })).toBeInTheDocument()
    expect(screen.getByText('Opening balance')).toBeInTheDocument()
    expect(screen.getByText(/BDT\s?1,500\.00/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Pran Foods')
    await user.type(within(dialog).getByLabelText('Phone'), '01711000000')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patched?.phone).toBe('01711000000'))
  })

  it('does not offer Edit for an archived supplier (SU-08)', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['suppliers.view', 'suppliers.manage'] })),
      'GET /suppliers/1': ok(supplier('1', 'Old Mills', { archived_at: '2026-12-01T00:00:00Z' })),
    })
    renderRoutes(routes, '/suppliers/1')

    expect(await screen.findByRole('heading', { name: 'Old Mills' })).toBeInTheDocument()
    expect(screen.getByText('Archived')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })
})
