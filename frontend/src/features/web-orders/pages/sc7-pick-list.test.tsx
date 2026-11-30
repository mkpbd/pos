import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { couriers, orderManager, orderRow, orderViewer } from '@/features/web-orders/test-data'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SC7 §4.5: one pick list (PDF) for the selected web orders, optionally marking confirmed ones processing. */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: toastSuccess, message: vi.fn() }) }
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const common = { 'GET /shipping/couriers': ok(couriers()), 'GET /geography/districts': ok([]) }
const rows = [orderRow({ status: 'confirmed' }), orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'processing' })]

beforeEach(() => {
  toastSuccess.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:pick', revokeObjectURL: () => undefined }))
})
afterEach(() => vi.unstubAllGlobals())

/** mockApi, except the pick list answers with a PDF. */
function withPdf(fetchMock: ReturnType<typeof mockApi>, seen: { url: string; init: RequestInit }[]) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (String(input).includes('/orders/pick-list')) {
      seen.push({ url: String(input), init })
      return new Response(new Blob(['%PDF-1.4']), { status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="pick-list.pdf"' } })
    }
    return fetchMock(input, init)
  })
}

describe('web orders — pick list', () => {
  it('posts the selected orders with mark_processing and downloads the PDF', async () => {
    const user = userEvent.setup()
    const seen: { url: string; init: RequestInit }[] = []
    withPdf(mockApi({ 'GET /auth/me': ok(orderManager()), ...common, 'GET /web-orders': paged(rows) }), seen)
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    await user.click(within(screen.getByRole('toolbar', { name: 'Selected orders' })).getByRole('button', { name: 'Pick list' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pick list' })
    expect(dialog).toHaveTextContent('One list for 2 orders')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Mark confirmed orders as processing' }))
    await user.click(within(dialog).getByRole('button', { name: 'Open pick list' }))

    await waitFor(() => expect(seen).toHaveLength(1))
    expect(new URL(seen[0]!.url, 'http://localhost').searchParams.get('format')).toBe('pdf')
    expect(seen[0]!.init.method).toBe('POST')
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ order_ids: ['wo-1', 'wo-2'], mark_processing: true })
    expect(new Headers(seen[0]!.init.headers).get('Content-Type')).toBe('application/json')
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Pick list ready. Confirmed orders are now processing.'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pick list' })).not.toBeInTheDocument())
  })

  it('lists the orders that cannot be picked; viewers cannot mark processing', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(orderViewer()),
      ...common,
      'GET /web-orders': paged([...rows, orderRow({ id: 'wo-3', number: 'WEB-000003', status: 'shipped' })]),
      'POST /orders/pick-list': (init) => {
        body = JSON.parse(String(init.body))
        return fail(422, 'PICK_LIST_INVALID_STATUS', 'Only confirmed or processing orders can be picked.', { numbers: ['WEB-000003'] })
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    await user.click(within(screen.getByRole('toolbar', { name: 'Selected orders' })).getByRole('button', { name: 'Pick list' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pick list' })
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Open pick list' }))

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Only confirmed or processing orders can be picked.')
    expect(within(alert).getByRole('list', { name: "Orders that can't be picked" })).toHaveTextContent('WEB-000003')
    expect(body).toEqual({ order_ids: ['wo-1', 'wo-2', 'wo-3'], mark_processing: false })
  })
})
