import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { CodRemittance } from '@/features/cod-remittances/api'
import { computedFee, receivedDifference, remittanceCsv, remittanceFiltersFromSearchParams, remittanceFiltersToSearchParams, statementValues, toRemittanceListParams } from '@/features/cod-remittances/remittances'
import { candidate, candidatesReply } from '@/features/cod-remittances/test-data'
import { couriers, remitter } from '@/features/web-orders/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** CR1: money still with couriers, list search / totals, statement paste, fee helper, received check, confirm, CSV and print. */

const saveBlob = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api/download')>()), saveBlob }))
const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: toastSuccess, message: vi.fn() }) }
})

beforeEach(() => {
  saveBlob.mockReset()
  toastSuccess.mockReset()
})
afterEach(() => vi.useRealTimers())

const page = (items: unknown[], totals: unknown = null) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, totals })

const remittance = (overrides: Partial<CodRemittance> = {}): CodRemittance => ({
  id: 'rem-1', number: 'REM-000001', courier_id: 'c-1', courier: { id: 'c-1', name: 'Pathao' }, reference: 'PTH-STMT-77', received_at: '2026-11-01',
  method: 'bank_transfer', gross_amount: '2560.00', fee_amount: '50.00', net_amount: '2510.00', order_count: 2, currency: 'BDT', note: null,
  created_by: { id: 'u-1', name: 'Rahim Uddin' }, expense: { id: 'ex-1', number: 'EXP-000009' }, created_at: '2026-11-01T09:00:00Z',
  lines: [
    { order_id: 'wo-1', number: 'WEB-000001', amount: '1560.00', tracking_number: 'PT1001', contact_name: 'Karim, Ahmed', contact_phone: '01711000000', delivered_at: '2026-10-22T09:00:00Z' },
    { order_id: 'wo-2', number: 'WEB-000002', amount: '1000.00', tracking_number: null, contact_name: '=cmd', contact_phone: null, delivered_at: null },
  ],
  ...overrides,
})

const orders = [
  candidate({ id: 'wo-1', number: 'WEB-000001', amount: '1000.00', total: '1000.00', tracking_number: 'PT1001', contact_name: 'Karim Ahmed', delivered_at: '2026-10-20T09:00:00Z' }),
  candidate({ id: 'wo-2', number: 'WEB-000002', amount: '600.00', total: '1000.00', paid_total: '400.00', contact_name: 'Salma Begum', contact_phone: '01822000000', delivered_at: '2026-10-21T09:00:00Z' }),
  candidate({ id: 'wo-3', number: 'WEB-000003', amount: '400.00', total: '400.00', contact_name: 'Rafiq Islam', delivered_at: '2026-10-23T09:00:00Z' }),
]

describe('CR1 helpers', () => {
  it('reads order and tracking numbers out of a pasted statement', () => {
    const text = 'Order,Tracking,COD,Fee\r\n"WEB-000001",PT1001,1000.00,60\nweb-000001\tDT12345678;  \n3\n-15.50\n' + 'x'.repeat(81)
    expect(statementValues(text)).toEqual(['Order', 'Tracking', 'COD', 'Fee', 'WEB-000001', 'PT1001', 'DT12345678'])
    expect(statementValues(Array.from({ length: 1200 }, (_, i) => `WEB-${100000 + i}`).join('\n'))).toHaveLength(1000)
  })

  it('works out the fee as an amount, a percent or a rate per order', () => {
    expect(computedFee('amount', '50', '2000.00', 3)).toBe('50')
    expect(computedFee('amount', '5.555', '2000.00', 3)).toBeNull()
    expect(computedFee('percent', '2.5', '2000.00', 3)).toBe('50.00')
    expect(computedFee('percent', '1', '1234.50', 1)).toBe('12.35')
    expect(computedFee('percent', '101', '2000.00', 3)).toBeNull()
    expect(computedFee('per_order', '60', '2000.00', 3)).toBe('180.00')
    expect(receivedDifference('1940', '1950.00')).toBe('-10.00')
    expect(receivedDifference('', '1950.00')).toBeNull()
    expect(receivedDifference('abc', '1950.00')).toBeNull()
  })

  it('writes the remittance as CSV with a total row and no formulas', () => {
    const csv = remittanceCsv(remittance(), { order: 'Order', tracking: 'Tracking', customer: 'Customer', phone: 'Phone', delivered: 'Delivered', amount: 'Amount', total: 'Total' })
    expect(csv.startsWith('\uFEFFOrder,Tracking,Customer,Phone,Delivered,Amount\r\n')).toBe(true)
    expect(csv).toContain('WEB-000001,PT1001,"Karim, Ahmed",01711000000,2026-10-22,1560.00\r\n')
    expect(csv).toContain("WEB-000002,,'=cmd,,,1000.00\r\n")
    expect(csv.endsWith('Total,,,,,2560.00\r\n')).toBe(true)
  })

  it('keeps search, sort and page size in the address', () => {
    const f = remittanceFiltersFromSearchParams(new URLSearchParams('search=PTH&sort=-gross_amount&per_page=50&page=2&sort_bad=1'))
    expect(toRemittanceListParams(f)).toMatchObject({ page: 2, search: 'PTH', sort: '-gross_amount', per_page: 50 })
    expect(remittanceFiltersToSearchParams(f).toString()).toContain('sort=-gross_amount')
    expect(toRemittanceListParams(remittanceFiltersFromSearchParams(new URLSearchParams('sort=drop_table&per_page=7')))).not.toHaveProperty('sort')
  })
})

describe('CR1 remittance list', () => {
  it('shows the money still with each courier and the totals, and searches and sorts', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(remitter()),
      'GET /notifications/unread-count': ok({ count: 0 }),
      'GET /shipping/couriers': ok(couriers()),
      'GET /cod-remittances/outstanding': ok([
        { courier: { id: 'c-1', name: 'Pathao' }, order_count: 3, amount: '2000.00', oldest_delivered_at: new Date(Date.now() - 20 * 86_400_000).toISOString() },
        { courier: { id: 'c-2', name: 'Steadfast' }, order_count: 1, amount: '450.00', oldest_delivered_at: new Date().toISOString() },
      ]),
      'GET /cod-remittances': (_init, url) => {
        queries.push(url.searchParams)
        return page([{ ...remittance(), lines: undefined }], { count: 1, gross_amount: '2560.00', fee_amount: '50.00', net_amount: '2510.00' })
      },
    })
    renderRoutes(routes, '/cod-remittances')

    const pathao = await screen.findByTestId('outstanding-c-1')
    expect(pathao).toHaveTextContent('BDT 2,000.00')
    expect(pathao).toHaveTextContent('3 orders')
    expect(pathao).toHaveTextContent('Oldest 20 days')
    expect(within(pathao).getByRole('link', { name: 'Record a payment from Pathao' })).toHaveAttribute('href', '/cod-remittances/new?courier_id=c-1')
    expect(screen.getByTestId('outstanding-c-2')).toHaveTextContent('Delivered today')

    const totals = await screen.findByTestId('remittance-totals')
    expect(totals).toHaveTextContent('Remittances1')
    expect(totals).toHaveTextContent('BDT 2,510.00')

    await user.type(screen.getByRole('textbox', { name: 'Search remittances' }), 'PTH-STMT')
    await waitFor(() => expect(queries.at(-1)?.get('search')).toBe('PTH-STMT'))
    await user.click(screen.getByRole('combobox', { name: 'Sort' }))
    await user.click(await screen.findByRole('option', { name: 'Largest amount first' }))
    await waitFor(() => expect(queries.at(-1)?.get('sort')).toBe('-gross_amount'))
    expect(queries.at(-1)?.get('search')).toBe('PTH-STMT')
  })

  it('says when no courier holds COD money', async () => {
    mockApi({ 'GET /auth/me': ok(remitter()), 'GET /shipping/couriers': ok(couriers()), 'GET /cod-remittances/outstanding': ok([]), 'GET /cod-remittances': page([]) })
    renderRoutes(routes, '/cod-remittances')
    expect(await screen.findByTestId('outstanding-none')).toHaveTextContent('No cash-on-delivery money is waiting with a courier.')
  })
})

describe('CR1 new remittance', () => {
  const setup = (extra: Parameters<typeof mockApi>[0] = {}) =>
    mockApi({
      'GET /auth/me': ok(remitter()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /cod-remittances/candidates': candidatesReply(orders),
      ...extra,
    })

  it('opens with the courier from the address, finds orders, selects all and shows what is due', async () => {
    const user = userEvent.setup()
    setup()
    renderRoutes(routes, '/cod-remittances/new?courier_id=c-1')

    const table = await screen.findByRole('table', { name: 'Orders to remit' })
    const partly = within(table).getByRole('checkbox', { name: 'Select WEB-000002' }).closest('tr')!
    expect(partly).toHaveTextContent('BDT 600.00')
    expect(partly).toHaveTextContent('of BDT 1,000.00 (advance paid)')
    expect(partly).toHaveTextContent('01822000000')

    await user.type(screen.getByRole('textbox', { name: 'Search the courier’s orders' }), 'pt1001')
    expect(within(table).getAllByRole('checkbox')).toHaveLength(2)
    await user.clear(screen.getByRole('textbox', { name: 'Search the courier’s orders' }))
    await user.type(screen.getByRole('textbox', { name: 'Search the courier’s orders' }), 'nobody')
    expect(within(table).getByText('No order matches the search.')).toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', { name: 'Search the courier’s orders' }))

    await user.click(screen.getByRole('button', { name: 'Select all 3 orders' }))
    expect(screen.getByTestId('running-total')).toHaveTextContent('3 orders selected · collected BDT 2,000.00')
    await user.click(screen.getByRole('button', { name: 'Unselect all 3 orders' }))
    expect(screen.getByTestId('running-total')).toHaveTextContent('0 orders selected')
  })

  it('ticks the orders of a pasted statement and lists the lines it cannot tick', async () => {
    const user = userEvent.setup()
    let sent: unknown
    setup({
      'POST /cod-remittances/lookup': (init) => {
        sent = JSON.parse(String(init.body))
        return ok([
          { value: 'WEB-000001', order_id: 'wo-1', number: 'WEB-000001', amount: '1000.00', reason: 'ok' },
          { value: 'PT-3', order_id: 'wo-3', number: 'WEB-000003', amount: '400.00', reason: 'ok' },
          { value: 'WEB-000077', order_id: 'wo-77', number: 'WEB-000077', amount: null, reason: 'already_paid' },
          { value: 'NOPE-1', order_id: null, number: null, amount: null, reason: 'not_found' },
        ])
      },
    })
    renderRoutes(routes, '/cod-remittances/new?courier_id=c-1')
    await screen.findByRole('table', { name: 'Orders to remit' })

    await user.click(screen.getByRole('button', { name: 'Paste statement' }))
    const dialog = await screen.findByRole('dialog', { name: 'Paste the courier’s statement' })
    await user.click(within(dialog).getByLabelText('Order or tracking numbers'))
    await user.paste('WEB-000001\t1000.00\nPT-3\nWEB-000077\nNOPE-1\nweb-000001')
    expect(within(dialog).getByText('4 numbers found (up to 1,000)')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Check' }))

    expect(await within(dialog).findByText('2 orders can be paid')).toBeInTheDocument()
    expect(sent).toEqual({ courier_id: 'c-1', values: ['WEB-000001', 'PT-3', 'WEB-000077', 'NOPE-1'] })
    const problems = within(dialog).getByRole('list', { name: 'Statement lines that cannot be ticked' })
    expect(problems).toHaveTextContent('WEB-000077')
    expect(problems).toHaveTextContent('Already paid')
    expect(problems).toHaveTextContent('NOPE-1')
    await user.click(within(dialog).getByRole('button', { name: 'Tick 2 orders' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('running-total')).toHaveTextContent('2 orders selected · collected BDT 1,400.00')
    expect(toastSuccess).toHaveBeenCalledWith('2 orders ticked from the statement.')
  })

  it('works out the fee, checks the amount received and confirms before recording', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    setup({
      'POST /cod-remittances': (init) => {
        body = JSON.parse(String(init.body))
        return { status: 201, ...ok(remittance()) }
      },
      'GET /cod-remittances/rem-1': ok(remittance()),
    })
    renderRoutes(routes, '/cod-remittances/new?courier_id=c-1')
    await screen.findByRole('table', { name: 'Orders to remit' })
    await user.click(screen.getByRole('button', { name: 'Select all 3 orders' }))

    await user.click(screen.getByLabelText('Courier fee as'))
    await user.click(await screen.findByRole('option', { name: 'A rate per order' }))
    await user.type(screen.getByLabelText('Fee per order (BDT)'), '20')
    expect(screen.getByText('Fee: BDT 60.00')).toBeInTheDocument()
    expect(screen.getByTestId('net-amount')).toHaveTextContent('BDT 1,940.00')

    await user.click(screen.getByLabelText('Courier fee as'))
    await user.click(await screen.findByRole('option', { name: 'A percent of the collected cash' }))
    await user.type(screen.getByLabelText('Fee (%)'), '150')
    expect(screen.getByText('Enter a percent from 0 to 100 with up to 2 decimals.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Fee (%)'))
    await user.type(screen.getByLabelText('Fee (%)'), '2.5')
    expect(screen.getByTestId('net-amount')).toHaveTextContent('BDT 1,950.00')

    await user.type(screen.getByLabelText('Amount received (BDT, optional)'), '1940')
    const check = screen.getByTestId('received-check')
    expect(check).toHaveTextContent('BDT 10.00 less than the net.')
    await user.click(within(check).getByRole('button', { name: 'Make the fee BDT 60.00' }))
    expect(screen.getByTestId('received-check')).toHaveTextContent('The amount received matches the net.')
    expect(screen.getByTestId('net-amount')).toHaveTextContent('BDT 1,940.00')

    await user.click(screen.getByLabelText('Note (optional)'))
    await user.keyboard('{Control>}{Enter}{/Control}')
    const confirm = await screen.findByRole('dialog', { name: 'Record this remittance?' })
    const summary = within(confirm).getByTestId('confirm-summary')
    expect(summary).toHaveTextContent('Pathao')
    expect(summary).toHaveTextContent('3 orders')
    expect(summary).toHaveTextContent('BDT 2,000.00')
    expect(summary).toHaveTextContent('BDT 1,940.00')
    expect(body).toBeUndefined()

    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(body).toBeUndefined()
    await user.click(screen.getByRole('button', { name: 'Record remittance' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Record remittance' }))
    await waitFor(() => expect(body).toMatchObject({ courier_id: 'c-1', fee_amount: '60.00', order_ids: ['wo-1', 'wo-2', 'wo-3'] }))
    expect(await screen.findByRole('heading', { name: 'REM-000001' })).toBeInTheDocument()
  })

  it('moves through the orders with J / K and ticks with X', async () => {
    const user = userEvent.setup()
    setup()
    renderRoutes(routes, '/cod-remittances/new?courier_id=c-1')
    const table = await screen.findByRole('table', { name: 'Orders to remit' })
    ;(document.activeElement as HTMLElement | null)?.blur()

    await user.keyboard('jjkx')
    expect(within(table).getByRole('checkbox', { name: 'Select WEB-000001' })).toBeChecked()
    expect(within(table).getByRole('checkbox', { name: 'Select WEB-000002' })).not.toBeChecked()
    await user.keyboard('jx')
    expect(within(table).getByRole('checkbox', { name: 'Select WEB-000002' })).toBeChecked()
    await user.keyboard('/')
    expect(screen.getByRole('textbox', { name: 'Search the courier’s orders' })).toHaveFocus()
  })

  it('says when only the oldest orders are shown', async () => {
    setup({ 'GET /cod-remittances/candidates': candidatesReply(orders, 1500) })
    renderRoutes(routes, '/cod-remittances/new?courier_id=c-1')
    expect(await screen.findByRole('note')).toHaveTextContent('Showing the 3 oldest of 1,500 orders.')
  })
})

describe('CR1 remittance detail and statement', () => {
  it('shows tracking and phone, downloads CSV and links the printable statement', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(remitter()), 'GET /cod-remittances/rem-1': ok(remittance()) })
    renderRoutes(routes, '/cod-remittances/rem-1')

    const lines = await screen.findByRole('table', { name: 'Orders in this remittance' })
    expect(within(lines).getByText('PT1001')).toBeInTheDocument()
    expect(within(lines).getByText('01711000000')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Print statement' })).toHaveAttribute('href', '/cod-remittances/rem-1/print')

    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'REM-000001.csv')
    const csv = await (saveBlob.mock.calls[0]![0] as Blob).text()
    expect(csv).toContain('WEB-000001,PT1001')
  })

  it('prints the statement once it is loaded', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    mockApi({ 'GET /auth/me': ok(remitter()), 'GET /cod-remittances/rem-1': ok(remittance()) })
    renderRoutes(routes, '/cod-remittances/rem-1/print')

    const sheet = await screen.findByRole('article', { name: 'COD remittance REM-000001' })
    expect(screen.getByRole('heading', { name: 'Remittance statement' })).toBeInTheDocument()
    expect(sheet).toHaveTextContent('PT1001')
    expect(sheet).toHaveTextContent('Karim, Ahmed')
    const amounts = within(sheet).getByLabelText('Amounts of REM-000001')
    expect(amounts).toHaveTextContent('2,510.00')
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    print.mockRestore()
  })
})
