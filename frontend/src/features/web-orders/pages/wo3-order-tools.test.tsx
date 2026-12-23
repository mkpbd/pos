import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { datePresetRange, filtersFromSearchParams, filtersToSearchParams, matchingDatePreset, toListParams } from '@/features/web-orders/orders'
import { orderSummaryText, stepForKey, whatsappNumber } from '@/features/web-orders/order-shortcuts'
import { couriers, orderManager, orderRow, orderViewer, webOrder } from '@/features/web-orders/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: toastSuccess, message: vi.fn() }) }
})

const paged = (items: unknown[], total = items.length) => ok(items, { pagination: { current_page: 1, per_page: 25, total, last_page: 1 }, status_counts: {} })
const common = { 'GET /shipping/couriers': ok(couriers()), 'GET /geography/districts': ok([]) }
const rows = [orderRow({ id: 'wo-1', number: 'WEB-000001' }), orderRow({ id: 'wo-2', number: 'WEB-000002' }), orderRow({ id: 'wo-3', number: 'WEB-000003' })]

beforeEach(() => toastSuccess.mockReset())

describe('WO3 helpers', () => {
  it('turns phones into WhatsApp numbers', () => {
    expect(whatsappNumber('01711-000000')).toBe('8801711000000')
    expect(whatsappNumber('+880 1711 000000')).toBe('8801711000000')
    expect(whatsappNumber('1711000000')).toBe('8801711000000')
    expect(whatsappNumber('12')).toBeNull()
    expect(whatsappNumber(null)).toBeNull()
  })

  it('maps step keys to the steps the order allows', () => {
    expect(stepForKey('p', ['process', 'cancel'])).toBe('process')
    expect(stepForKey('c', ['confirm_payment', 'cancel'])).toBe('confirm_payment')
    expect(stepForKey('s', ['process'])).toBeNull()
  })

  it('date shortcuts follow the organization calendar', () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in Dhaka.
    const now = new Date('2026-12-31T20:00:00Z')
    expect(datePresetRange('today', 'Asia/Dhaka', now)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    expect(datePresetRange('yesterday', 'Asia/Dhaka', now)).toEqual({ from: '2026-12-31', to: '2026-12-31' })
    expect(datePresetRange('last7', 'Asia/Dhaka', now)).toEqual({ from: '2026-12-26', to: '2027-01-01' })
    expect(datePresetRange('thisMonth', 'Asia/Dhaka', now)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    expect(matchingDatePreset('2026-12-26', '2027-01-01', 'Asia/Dhaka', now)).toBe('last7')
    expect(matchingDatePreset('2026-12-01', '2026-12-05', 'Asia/Dhaka', now)).toBeNull()
    expect(matchingDatePreset('', '', 'Asia/Dhaka', now)).toBeNull()
  })

  it('keeps sort and page size in the address and the query', () => {
    const filters = filtersFromSearchParams(new URLSearchParams('sort=-total&per_page=50'))
    expect(filters.sort).toBe('-total')
    expect(filters.perPage).toBe(50)
    expect(toListParams(filters, '')).toEqual({ page: 1, per_page: 50, sort: '-total' })
    expect(filtersToSearchParams(filters).toString()).toBe('sort=-total&per_page=50')
    // Unknown values and the defaults stay out.
    const plain = filtersFromSearchParams(new URLSearchParams('sort=drop&per_page=7'))
    expect(plain).not.toHaveProperty('sort')
    expect(plain).not.toHaveProperty('perPage')
    expect(toListParams(filtersFromSearchParams(new URLSearchParams('sort=-placed_at&per_page=25')), '')).toEqual({ page: 1, per_page: 25 })
  })

  it('writes the order summary', () => {
    const t = (key: string, params: Record<string, unknown> = {}) => `${key}${JSON.stringify(params)}`
    const text = orderSummaryText(webOrder({ number: 'WEB-000009' }), t as never, (a) => `৳${a}`, { status: 'Awaiting payment', payment: 'Bank transfer', paymentStatus: 'Unpaid' })
    expect(text.split('\n')[0]).toBe('webOrders.summary.order{"number":"WEB-000009"} · Awaiting payment')
    expect(text).toContain('Ayesha Rahman · 01711000000')
    expect(text).toContain('House 12, Road 5, Dhanmondi')
    expect(text).toContain('"payment":"Bank transfer","status":"Unpaid"')
  })
})

describe('WO3 order page', () => {
  it('adds a staff note with an Idempotency-Key and shows notes newest first', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let key: string | null = null
    const note = { id: 'n-1', body: 'Called, no answer', at: '2026-10-31T05:00:00Z', author: { id: 'u-1', name: 'Rafiq' } }
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders/wo-1': ok(webOrder({ staff_notes: [] })),
      'POST /web-orders/wo-1/notes': (init) => {
        body = JSON.parse(String(init.body))
        key = new Headers(init.headers).get('Idempotency-Key')
        return ok(webOrder({ staff_notes: [note] }))
      },
    })
    renderRoutes(routes, '/web-orders/wo-1')

    const card = await screen.findByTestId('staff-notes')
    expect(within(card).getByText('No notes yet.')).toBeInTheDocument()
    const add = within(card).getByRole('button', { name: 'Add note' })
    expect(add).toBeDisabled()
    await user.type(within(card).getByRole('textbox', { name: 'New staff note' }), '  Called, no answer ')
    await user.click(add)

    await waitFor(() => expect(body).toEqual({ body: 'Called, no answer' }))
    expect(key).toBeTruthy()
    expect(await within(card).findByText('Called, no answer')).toBeInTheDocument()
    expect(within(card).getByText(/Rafiq/)).toBeInTheDocument()
    expect(within(card).getByRole('textbox', { name: 'New staff note' })).toHaveValue('')
  })

  it('viewers read the notes without the form; contact buttons call and message the customer', async () => {
    mockApi({
      'GET /auth/me': ok(orderViewer()),
      ...common,
      'GET /web-orders/wo-1': ok(webOrder({ staff_notes: [{ id: 'n-1', body: 'VIP customer', at: '2026-10-31T05:00:00Z', author: null }] })),
    })
    renderRoutes(routes, '/web-orders/wo-1')

    const card = await screen.findByTestId('staff-notes')
    expect(within(card).getByText('VIP customer')).toBeInTheDocument()
    expect(within(card).queryByRole('textbox')).not.toBeInTheDocument()
    const contact = screen.getByTestId('contact-buttons')
    expect(within(contact).getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:01711000000')
    const whatsapp = within(contact).getByRole('link', { name: 'WhatsApp' })
    expect(whatsapp.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/8801711000000\?text=/)
    expect(whatsapp).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('button', { name: 'Copy summary' })).toBeInTheDocument()
  })

  it('step keys open their step; keys are ignored while typing', async () => {
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders/wo-1': ok(webOrder({ status: 'confirmed', payment_status: 'unpaid', payment_method: 'cod', allowed_actions: ['process', 'cancel'] })),
    })
    renderRoutes(routes, '/web-orders/wo-1')

    const process = await screen.findByRole('button', { name: 'Start processing' })
    expect(process).toHaveAttribute('aria-keyshortcuts', 'p')
    // Typing a "p" in the note box does nothing.
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New staff note' }), { key: 'p' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'p' })
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})

describe('WO3 web orders list', () => {
  it('sends sort and page size, and date shortcuts set the dates', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': (_init, url) => {
        if (url?.searchParams.get('per_page') !== '1') queries.push(url!.searchParams)
        return paged(rows)
      },
    })
    renderRoutes(routes, '/web-orders')
    await screen.findByRole('link', { name: 'WEB-000001' })

    await user.click(screen.getByRole('combobox', { name: 'Sort' }))
    await user.click(await screen.findByRole('option', { name: 'Largest total' }))
    await waitFor(() => expect(queries.at(-1)?.get('sort')).toBe('-total'))

    await user.click(screen.getByRole('combobox', { name: 'Orders per page' }))
    await user.click(await screen.findByRole('option', { name: '100 per page' }))
    await waitFor(() => expect(queries.at(-1)?.get('per_page')).toBe('100'))

    await user.click(screen.getByRole('combobox', { name: 'Date shortcut' }))
    await user.click(await screen.findByRole('option', { name: 'Today' }))
    await waitFor(() => expect(queries.at(-1)?.get('date_from')).toBeTruthy())
    expect(queries.at(-1)?.get('date_from')).toBe(queries.at(-1)?.get('date_to'))
    expect(screen.getByLabelText('Placed from')).toHaveValue(queries.at(-1)?.get('date_from'))
  })

  it('says when new orders came in and shows them', async () => {
    const user = userEvent.setup()
    let newest = { id: 'wo-1', total: 3 }
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': (_init, url) =>
        url?.searchParams.get('per_page') === '1' ? paged([orderRow({ id: newest.id })], newest.total) : paged(newest.id === 'wo-1' ? rows : [orderRow({ id: 'wo-9', number: 'WEB-000009' }), ...rows]),
    })
    const { queryClient } = renderRoutes(routes, '/web-orders?status=confirmed')
    await screen.findByRole('link', { name: 'WEB-000001' })
    await waitFor(() => expect(queryClient.getQueryData(['web-orders', 'newest'])).toBeTruthy())
    expect(screen.queryByTestId('new-orders')).not.toBeInTheDocument()

    newest = { id: 'wo-9', total: 5 }
    await queryClient.refetchQueries({ queryKey: ['web-orders', 'newest'] })
    const bar = await screen.findByTestId('new-orders')
    expect(bar).toHaveTextContent('2 new orders')
    await user.click(within(bar).getByRole('button', { name: 'Show' }))
    // Back to the plain list, where they are.
    expect(await screen.findByRole('link', { name: 'WEB-000009' })).toBeInTheDocument()
    expect(screen.queryByTestId('new-orders')).not.toBeInTheDocument()
  })

  it('keys move through rows, select, quick view and open; the order page steps to the next one', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged(rows),
      'GET /web-orders/wo-1': ok(webOrder({ id: 'wo-1', number: 'WEB-000001' })),
      'GET /web-orders/wo-2': ok(webOrder({ id: 'wo-2', number: 'WEB-000002' })),
      'GET /web-orders/wo-3': ok(webOrder({ id: 'wo-3', number: 'WEB-000003' })),
    })
    renderRoutes(routes, '/web-orders')
    await screen.findByRole('link', { name: 'WEB-000001' })

    fireEvent.keyDown(window, { key: '/' })
    const search = screen.getByRole('textbox', { name: 'Search web orders' })
    expect(search).toHaveFocus()
    // Typed in the box, J is a letter; Escape leaves the box.
    fireEvent.keyDown(search, { key: 'j' })
    expect(document.querySelector('[data-focused]')).toBeNull()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search).not.toHaveFocus()

    fireEvent.keyDown(window, { key: 'j' })
    fireEvent.keyDown(window, { key: 'j' })
    expect(document.querySelector('[data-focused]')).toHaveAttribute('data-row-id', 'wo-2')
    fireEvent.keyDown(window, { key: 'x' })
    expect(screen.getByRole('checkbox', { name: 'Select WEB-000002' })).toBeChecked()
    fireEvent.keyDown(window, { key: 'k' })
    expect(document.querySelector('[data-focused]')).toHaveAttribute('data-row-id', 'wo-1')
    fireEvent.keyDown(window, { key: 'q' })
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.keyDown(window, { key: 'Enter' })
    expect(await screen.findByRole('heading', { name: 'WEB-000001' })).toBeInTheDocument()
    expect(screen.getByTestId('order-position')).toHaveTextContent('1 of 3')
    expect(screen.getByRole('button', { name: 'Previous order' })).toBeDisabled()
    fireEvent.keyDown(window, { key: 'j' })
    expect(await screen.findByRole('heading', { name: 'WEB-000002' })).toBeInTheDocument()
    expect(screen.getByTestId('order-position')).toHaveTextContent('2 of 3')
    await user.click(screen.getByRole('button', { name: 'Next order' }))
    expect(await screen.findByRole('heading', { name: 'WEB-000003' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next order' })).toBeDisabled()
  })
})
