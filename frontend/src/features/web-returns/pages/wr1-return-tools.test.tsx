import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bulkReturnIds, returnFiltersFromSearchParams, returnFiltersToSearchParams, toReturnListParams, waitingBadge } from '@/features/web-returns/returns'
import { returnRow, returnsManager, returnsViewer, webReturn } from '@/features/web-returns/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: toastSuccess, message: vi.fn() }) }
})

beforeEach(() => toastSuccess.mockReset())
afterEach(() => vi.restoreAllMocks())

const paged = (items: unknown[], total = items.length) => ok(items, { pagination: { current_page: 1, per_page: 25, total, last_page: 1 }, status_counts: {} })
const rows = [
  returnRow({ id: 'rt-1', number: 'RTN-WEB-000001', status: 'requested', contact_phone: '01711000000', line_count: 2, waiting_since: '2026-10-01T04:00:00Z' }),
  returnRow({ id: 'rt-2', number: 'RTN-WEB-000002', status: 'approved', status_label: 'Approved', waiting_since: null }),
  returnRow({ id: 'rt-3', number: 'RTN-WEB-000003', status: 'refunded', status_label: 'Refunded' }),
]

describe('WR1 helpers', () => {
  it('waiting badge: today, amber from 3 days, red from 7, none when done', () => {
    const now = new Date('2026-11-10T04:00:00Z')
    expect(waitingBadge('2026-11-10T01:00:00Z', now)).toEqual({ label: 'Waiting today', variant: 'outline' })
    expect(waitingBadge('2026-11-07T04:00:00Z', now)).toEqual({ label: 'Waiting 3 days', variant: 'warning' })
    expect(waitingBadge('2026-11-01T04:00:00Z', now)).toEqual({ label: 'Waiting 9 days', variant: 'destructive' })
    expect(waitingBadge(null, now)).toBeNull()
  })

  it('splits a selection into what each bulk step can take', () => {
    expect(bulkReturnIds(['rt-1', 'rt-2', 'rt-3'], rows)).toEqual({ approve: ['rt-1'], receive: ['rt-2'] })
    expect(bulkReturnIds([], rows)).toEqual({ approve: [], receive: [] })
  })

  it('keeps the new filters in the address and the query', () => {
    const search = 'reason=damaged&requested_by=staff&from=2026-11-01&to=2026-11-05&sort=waiting&per_page=50'
    const filters = returnFiltersFromSearchParams(new URLSearchParams(search))
    expect(toReturnListParams(filters, '')).toEqual({ page: 1, per_page: 50, reason_code: 'damaged', requested_by: 'staff', date_from: '2026-11-01', date_to: '2026-11-05', sort: 'waiting' })
    expect(returnFiltersToSearchParams(filters).toString()).toBe(search)
    // Unknown values stay out.
    const plain = returnFiltersFromSearchParams(new URLSearchParams('reason=nope&requested_by=bot&sort=drop&per_page=7&from=x'))
    expect(toReturnListParams(plain, '')).toEqual({ page: 1, per_page: 25 })
  })
})

describe('WR1 returns list', () => {
  it('shows phone, items and waiting time; filters, sort and page size reach the server', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(returnsViewer()),
      'GET /web-order-returns': (_init, url) => {
        if (url?.searchParams.get('per_page') !== '1') queries.push(url!.searchParams)
        return paged(rows)
      },
    })
    renderRoutes(routes, '/web-returns')
    const table = await screen.findByRole('table', { name: 'Web returns' })
    expect(within(table).getByText('01711000000')).toBeInTheDocument()
    expect(within(table).getByText(/2 items/)).toBeInTheDocument()
    expect(screen.getByTestId('waiting-rt-1')).toHaveTextContent(/Waiting \d+ days/)
    expect(screen.queryByTestId('waiting-rt-2')).not.toBeInTheDocument()
    // Viewers get no selection.
    expect(within(table).queryByRole('checkbox')).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Reason' }))
    await user.click(await screen.findByRole('option', { name: 'Wrong item' }))
    await waitFor(() => expect(queries.at(-1)?.get('reason_code')).toBe('wrong_item'))

    await user.click(screen.getByRole('combobox', { name: 'Requested by' }))
    await user.click(await screen.findByRole('option', { name: 'By staff' }))
    await waitFor(() => expect(queries.at(-1)?.get('requested_by')).toBe('staff'))

    await user.click(screen.getByRole('combobox', { name: 'Sort' }))
    await user.click(await screen.findByRole('option', { name: 'Oldest waiting first' }))
    await waitFor(() => expect(queries.at(-1)?.get('sort')).toBe('waiting'))

    await user.click(screen.getByRole('combobox', { name: 'Returns per page' }))
    await user.click(await screen.findByRole('option', { name: '50 per page' }))
    await waitFor(() => expect(queries.at(-1)?.get('per_page')).toBe('50'))

    await user.click(screen.getByRole('combobox', { name: 'Date shortcut' }))
    await user.click(await screen.findByRole('option', { name: 'Today' }))
    await waitFor(() => expect(queries.at(-1)?.get('date_from')).toBeTruthy())
    expect(screen.getByLabelText('Requested from')).toHaveValue(queries.at(-1)?.get('date_from'))

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(queries.at(-1)?.get('reason_code')).toBeNull())
    // Sort and page size stay.
    expect(queries.at(-1)?.get('sort')).toBe('waiting')
    expect(queries.at(-1)?.get('requested_by')).toBeNull()
  })

  it('bulk approve sends only the requested returns, with an Idempotency-Key, and lists each outcome', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let key: string | null = null
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns': paged(rows),
      'POST /web-order-returns/bulk/approve': (init) => {
        body = JSON.parse(String(init.body))
        key = new Headers(init.headers).get('Idempotency-Key')
        return ok({ results: [{ id: 'rt-1', number: 'RTN-WEB-000001', ok: true }], succeeded: 1, failed: 0 })
      },
    })
    renderRoutes(routes, '/web-returns')
    await screen.findByRole('link', { name: 'RTN-WEB-000001' })

    await user.click(screen.getByRole('checkbox', { name: 'Select all returns on this page' }))
    const bar = screen.getByRole('toolbar', { name: 'Selected returns' })
    expect(bar).toHaveTextContent('3 selected')
    await user.click(within(bar).getByRole('button', { name: /Change/ }))
    await user.click(await screen.findByRole('menuitem', { name: /Approve \(1\)/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Approve 1 return?' })
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Photos checked')
    await user.click(within(dialog).getByRole('button', { name: 'Approve (1)' }))

    await waitFor(() => expect(body).toEqual({ return_ids: ['rt-1'], note: 'Photos checked' }))
    expect(key).toBeTruthy()
    const results = await within(dialog).findByRole('list', { name: 'Results per return' })
    expect(within(results).getByText('Approved')).toBeInTheDocument()
    // The approved return leaves the selection.
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('toolbar', { name: 'Selected returns' })).toHaveTextContent('2 selected')
  })

  it('the row menu opens a quick view; J / Q work from the keyboard', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(returnsViewer()),
      'GET /web-order-returns': paged(rows),
      'GET /web-order-returns/rt-1': ok(webReturn()),
      'GET /web-order-returns/rt-2': ok(webReturn({ id: 'rt-2', number: 'RTN-WEB-000002', status: 'approved' })),
    })
    renderRoutes(routes, '/web-returns')
    await screen.findByRole('link', { name: 'RTN-WEB-000001' })

    await user.click(screen.getByRole('button', { name: 'More for RTN-WEB-000001' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Quick view' }))
    const sheet = await screen.findByRole('dialog')
    expect(await within(sheet).findByText('Mango Juice')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.keyDown(window, { key: 'j' })
    fireEvent.keyDown(window, { key: 'j' })
    await waitFor(() => expect(document.querySelector('[data-focused]')).toHaveAttribute('data-row-id', 'rt-2'))
    fireEvent.keyDown(window, { key: 'q' })
    const second = await screen.findByRole('dialog')
    expect(await within(second).findByText('RTN-WEB-000002')).toBeInTheDocument()
  })

  it('says when new returns came in and shows them', async () => {
    const user = userEvent.setup()
    let newest = { id: 'rt-1', total: 3 }
    mockApi({
      'GET /auth/me': ok(returnsViewer()),
      'GET /web-order-returns': (_init, url) =>
        url?.searchParams.get('per_page') === '1' ? paged([returnRow({ id: newest.id })], newest.total) : paged(newest.id === 'rt-1' ? rows : [returnRow({ id: 'rt-9', number: 'RTN-WEB-000009' }), ...rows]),
    })
    const { queryClient } = renderRoutes(routes, '/web-returns?status=approved')
    await screen.findByRole('link', { name: 'RTN-WEB-000001' })
    await waitFor(() => expect(queryClient.getQueryData(['web-returns', 'newest'])).toBeTruthy())
    expect(screen.queryByTestId('new-items')).not.toBeInTheDocument()

    newest = { id: 'rt-9', total: 4 }
    await queryClient.refetchQueries({ queryKey: ['web-returns', 'newest'] })
    const bar = await screen.findByTestId('new-items')
    expect(bar).toHaveTextContent('1 new return')
    await user.click(within(bar).getByRole('button', { name: 'Show' }))
    expect(await screen.findByRole('link', { name: 'RTN-WEB-000009' })).toBeInTheDocument()
  })
})

describe('WR1 return page', () => {
  const detailed = webReturn({
    contact: { name: 'Ayesha Rahman', email: 'ayesha@example.com', phone: '01711000000' },
    shipping_address: { recipient_name: 'Ayesha Rahman', phone: '01711000000', address_line: 'House 12, Road 5', area: 'Dhanmondi', district: 'Dhaka', division: 'Dhaka', postcode: '1205' },
    order: { id: 'wo-1', number: 'WEB-000001', shipping_total: '60.00', payment_status: 'paid', payment_status_label: 'Paid', refunded_total: '0.00' },
    shipping_refund: '60.00',
    items_amount: '200.00',
    refund_amount: '260.00',
    other_returns: { count: 1, returns: [{ id: 'rt-0', number: 'RTN-WEB-000000', status: 'refunded', status_label: 'Refunded', refund_amount: '90.00', created_at: '2026-10-01T04:00:00Z' }] },
    staff_notes: [],
    lines: [
      { id: 'rl-1', order_line_id: 'ol-1', product_name: 'Mango Juice', variant_name: null, sku: 'MJ-1', image_url: 'https://cdn.example.com/mj.jpg', quantity: '1.000', requested_quantity: '2', ordered_quantity: '3.000', amount: '200.00', restock: null, restocked_quantity: null, returned_elsewhere: '1.000', unit_price: '100.00' },
    ],
  })

  it('shows the customer, contact buttons, address, payment and their other returns', async () => {
    mockApi({ 'GET /auth/me': ok(returnsViewer()), 'GET /web-order-returns/rt-1': ok(detailed) })
    renderRoutes(routes, '/web-returns/rt-1')

    const contact = await screen.findByTestId('contact-buttons')
    expect(within(contact).getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:01711000000')
    expect(within(contact).getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/8801711000000\?text=.*RTN-WEB-000001/)
    expect(screen.getByRole('link', { name: 'ayesha@example.com' })).toHaveAttribute('href', 'mailto:ayesha@example.com')
    expect(screen.getByTestId('return-address')).toHaveTextContent('House 12, Road 5')
    expect(screen.getByText('Paid')).toBeInTheDocument()
    expect(within(screen.getByTestId('other-returns')).getByRole('link', { name: 'RTN-WEB-000000' })).toHaveAttribute('href', '/web-returns/rt-0')
  })

  it('items show photo, ordered / in other returns / this return; the refund adds items and delivery', async () => {
    mockApi({ 'GET /auth/me': ok(returnsViewer()), 'GET /web-order-returns/rt-1': ok(detailed) })
    renderRoutes(routes, '/web-returns/rt-1')

    const table = await screen.findByRole('table', { name: 'Returned items' })
    expect(table.querySelector('img')).toHaveAttribute('src', 'https://cdn.example.com/mj.jpg')
    expect(within(table).getByRole('columnheader', { name: 'In other returns' })).toBeInTheDocument()
    expect(within(table).getByTestId('line-elsewhere')).toHaveTextContent('1')
    expect(within(table).getByText('asked for 2')).toBeInTheDocument()
    expect(within(table).getByText('BDT 100.00 each')).toBeInTheDocument()
    const breakdown = screen.getByTestId('refund-breakdown')
    expect(breakdown).toHaveTextContent('BDT 200.00')
    expect(breakdown).toHaveTextContent('BDT 60.00')
    expect(screen.getByTestId('refund-amount')).toHaveTextContent('BDT 260.00')
  })

  it('adds a staff note; viewers read them without the form', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let key: string | null = null
    const note = { id: 'n-1', body: 'Courier picks up Monday', at: '2026-11-02T05:00:00Z', author: { id: 'u-1', name: 'Rafiq' } }
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns/rt-1': ok(detailed),
      'POST /web-order-returns/rt-1/notes': (init) => {
        body = JSON.parse(String(init.body))
        key = new Headers(init.headers).get('Idempotency-Key')
        return ok({ ...detailed, staff_notes: [note] })
      },
    })
    renderRoutes(routes, '/web-returns/rt-1')
    const card = await screen.findByTestId('staff-notes')
    await user.type(within(card).getByRole('textbox', { name: 'New staff note' }), 'Courier picks up Monday')
    await user.click(within(card).getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(body).toEqual({ body: 'Courier picks up Monday' }))
    expect(key).toBeTruthy()
    expect(await within(card).findByText('Courier picks up Monday')).toBeInTheDocument()
  })

  it('viewers see notes read-only and no step keys', async () => {
    mockApi({ 'GET /auth/me': ok(returnsViewer()), 'GET /web-order-returns/rt-1': ok({ ...detailed, staff_notes: [{ id: 'n-1', body: 'Called twice', at: '2026-11-02T05:00:00Z', author: null }] }) })
    renderRoutes(routes, '/web-returns/rt-1')
    const card = await screen.findByTestId('staff-notes')
    expect(within(card).getByText('Called twice')).toBeInTheDocument()
    expect(within(card).queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'a' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('step keys open their step (not while typing); P opens the slip link', async () => {
    mockApi({ 'GET /auth/me': ok(returnsManager()), 'GET /web-order-returns/rt-1': ok(detailed) })
    renderRoutes(routes, '/web-returns/rt-1')
    const approve = await screen.findByRole('button', { name: 'Approve' })
    expect(approve).toHaveAttribute('aria-keyshortcuts', 'a')
    expect(screen.getByRole('button', { name: 'Reject' })).toHaveAttribute('aria-keyshortcuts', 'x')
    expect(screen.getByRole('link', { name: 'Return slip' })).toHaveAttribute('href', '/web-returns/rt-1/print')

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New staff note' }), { key: 'a' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'a' })
    expect(await screen.findByRole('dialog', { name: /Approve RTN-WEB-000001/ })).toBeInTheDocument()
  })

  it('steps to the previous / next return of the list it came from', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(returnsViewer()),
      'GET /web-order-returns': paged(rows),
      'GET /web-order-returns/rt-1': ok(webReturn()),
      'GET /web-order-returns/rt-2': ok(webReturn({ id: 'rt-2', number: 'RTN-WEB-000002', status: 'approved' })),
    })
    renderRoutes(routes, '/web-returns')
    await user.click(await screen.findByRole('link', { name: 'RTN-WEB-000001' }))
    expect(await screen.findByTestId('return-position')).toHaveTextContent('1 of 3')
    expect(screen.getByRole('button', { name: 'Previous return' })).toBeDisabled()

    fireEvent.keyDown(window, { key: 'j' })
    expect(await screen.findByRole('heading', { name: 'RTN-WEB-000002' })).toBeInTheDocument()
    expect(screen.getByTestId('return-position')).toHaveTextContent('2 of 3')
    await user.click(screen.getByRole('button', { name: 'Previous return' }))
    expect(await screen.findByRole('heading', { name: 'RTN-WEB-000001' })).toBeInTheDocument()
  })
})

describe('WR1 return slip', () => {
  it('prints the return slip once it has loaded', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    mockApi({ 'GET /auth/me': ok(returnsViewer()), 'GET /web-order-returns/rt-1': ok(webReturn({ shipping_refund: '60.00', items_amount: '200.00', refund_amount: '260.00' })) })
    renderRoutes(routes, '/web-returns/rt-1/print')

    const slip = await screen.findByRole('article', { name: 'Return slip RTN-WEB-000001' })
    expect(within(slip).getByText('WEB-000001')).toBeInTheDocument()
    expect(within(slip).getByText('Mango Juice')).toBeInTheDocument()
    expect(within(slip).getByLabelText('Refund of RTN-WEB-000001')).toHaveTextContent('BDT 260.00')
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  })
})
