import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Courier } from '@/features/shipping/api'
import { courierSchema, toCourierInput, trackingUrl } from '@/features/shipping/shipping'
import { couriers, orderManager } from '@/features/web-orders/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess }) }
})

beforeEach(() => {
  toastSuccess.mockReset()
  toastError.mockReset()
})

describe('courier helpers', () => {
  it('validates the tracking link template', () => {
    const base = { name: 'Pathao', phone: '', is_active: true, sort_order: 0, provider: '' as const, api_key: '', secret_key: '', store_id: '', sandbox: false }
    expect(courierSchema.safeParse({ ...base, tracking_url_template: '' }).success).toBe(true)
    expect(courierSchema.safeParse({ ...base, tracking_url_template: 'https://x.test/t?id={tracking}' }).success).toBe(true)
    expect(courierSchema.safeParse({ ...base, tracking_url_template: 'https://x.test/t' }).success).toBe(false)
    expect(courierSchema.safeParse({ ...base, tracking_url_template: 'javascript:alert({tracking})' }).success).toBe(false)
    expect(courierSchema.safeParse({ ...base, name: ' ', tracking_url_template: '' }).success).toBe(false)
    expect(toCourierInput({ ...base, tracking_url_template: '' })).toEqual({ name: 'Pathao', phone: null, tracking_url_template: null, is_active: true, sort_order: 0, provider: null })
    // SHIP1: keys go only with a provider, and only when typed (empty = keep).
    expect(toCourierInput({ ...base, tracking_url_template: '', provider: 'steadfast', api_key: 'k' })).toMatchObject({ provider: 'steadfast', api_key: 'k' })
    expect(toCourierInput({ ...base, tracking_url_template: '', provider: 'steadfast' })).not.toHaveProperty('api_key')
    expect(toCourierInput({ ...base, tracking_url_template: '', api_key: 'k' })).not.toHaveProperty('api_key')
    // SHIP2: Pathao needs a numeric store id, sent with the sandbox switch.
    expect(courierSchema.safeParse({ ...base, tracking_url_template: '', provider: 'pathao' }).success).toBe(false)
    expect(courierSchema.safeParse({ ...base, tracking_url_template: '', provider: 'pathao', store_id: '12a' }).success).toBe(false)
    expect(toCourierInput({ ...base, tracking_url_template: '', provider: 'pathao', store_id: '501', sandbox: true })).toMatchObject({ provider: 'pathao', store_id: 501, sandbox: true })
    expect(toCourierInput({ ...base, tracking_url_template: '', provider: 'steadfast', store_id: '501' })).not.toHaveProperty('store_id')
  })

  it('builds the tracking link with the url-encoded number', () => {
    expect(trackingUrl('https://x.test/t?id={tracking}', 'A 1/2')).toBe('https://x.test/t?id=A%201%2F2')
    expect(trackingUrl(null, 'A1')).toBeNull()
    expect(trackingUrl('https://x.test/t?id={tracking}', null)).toBeNull()
  })
})

describe('couriers tab', () => {
  it('lists couriers next to the zones tab and adds one', async () => {
    const user = userEvent.setup()
    let list: Courier[] = couriers()
    let created: unknown
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': () => ok(list),
      'POST /shipping/couriers': (init) => {
        created = JSON.parse(String(init.body))
        const courier = { id: 'c-4', ...(created as Omit<Courier, 'id'>) }
        list = [...list, courier]
        return { status: 201, ...ok(courier) }
      },
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    const table = await screen.findByRole('table', { name: 'Couriers' })
    expect(within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual(['Pathao09610003030', 'Steadfast', 'RedX'])
    expect(screen.getByRole('link', { name: 'Couriers' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Zones & methods' })).toHaveAttribute('href', '/storefront/shipping')
    expect(screen.getByRole('switch', { name: 'RedX active' })).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'New courier' }))
    const dialog = await screen.findByRole('dialog', { name: 'New courier' })
    await user.type(within(dialog).getByLabelText('Name'), 'eCourier')
    await user.type(within(dialog).getByLabelText('Tracking link (optional)'), 'https://ecourier.test/track')
    await user.click(within(dialog).getByRole('button', { name: 'Add courier' }))
    expect(await within(dialog).findByText('Must contain {tracking} where the tracking number goes.')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Tracking link (optional)'), '?id={{tracking}')
    expect(within(dialog).getByText('https://ecourier.test/track?id=ABC123')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add courier' }))

    await waitFor(() => expect(created).toEqual({ name: 'eCourier', phone: null, tracking_url_template: 'https://ecourier.test/track?id={tracking}', is_active: true, sort_order: 3, provider: null }))
    expect(toastSuccess).toHaveBeenCalledWith('eCourier saved.')
    expect(await screen.findByText('eCourier')).toBeInTheDocument()
  })

  it('switches a courier off and on', async () => {
    const user = userEvent.setup()
    let patched: unknown
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'PATCH /shipping/couriers/c-2': (init) => {
        patched = JSON.parse(String(init.body))
        return ok({ ...couriers()[1], is_active: false })
      },
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    await user.click(await screen.findByRole('switch', { name: 'Steadfast active' }))
    await waitFor(() => expect(patched).toEqual({ is_active: false }))
    expect(toastSuccess).toHaveBeenCalledWith('Steadfast switched off.')
  })

  it('edits a courier', async () => {
    const user = userEvent.setup()
    let patched: unknown
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'PATCH /shipping/couriers/c-1': (init) => {
        patched = JSON.parse(String(init.body))
        return ok({ ...couriers()[0], phone: '0170' })
      },
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    await user.click(await screen.findByRole('button', { name: 'Edit Pathao' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Pathao' })
    const phone = within(dialog).getByLabelText('Phone (optional)')
    await user.clear(phone)
    await user.type(phone, '0170')
    await user.click(within(dialog).getByRole('button', { name: 'Save courier' }))
    await waitFor(() => expect(patched).toMatchObject({ name: 'Pathao', phone: '0170', tracking_url_template: 'https://merchant.pathao.com/tracking?consignment_id={tracking}' }))
  })

  it('links a courier to the Steadfast API and shows its webhook (SHIP1)', async () => {
    const user = userEvent.setup()
    let patched: unknown
    let tested = 0
    const linked: Courier = { ...couriers()[1]!, provider: 'steadfast', api_connected: true, webhook: { url: 'https://pos.test/api/v1/courier-webhooks/c-2', token: 'tok-123' } }
    let list: Courier[] = couriers()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': () => ok(list),
      'PATCH /shipping/couriers/c-2': (init) => {
        patched = JSON.parse(String(init.body))
        list = [list[0]!, linked, list[2]!]
        return ok(linked)
      },
      'POST /shipping/couriers/c-2/test-connection': () => {
        tested++
        return ok({ ok: true, balance: '1250' })
      },
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    await user.click(await screen.findByRole('button', { name: 'Edit Steadfast' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Steadfast' })
    await user.click(within(dialog).getByLabelText('Courier API (optional)'))
    await user.click(await screen.findByRole('option', { name: 'Steadfast' }))
    expect(within(dialog).getByLabelText('Tracking link (optional)')).toHaveValue('https://steadfast.com.bd/t/{tracking}')
    await user.type(within(dialog).getByLabelText('API key'), 'key-1')
    await user.type(within(dialog).getByLabelText('Secret key'), 'secret-1')
    await user.click(within(dialog).getByRole('button', { name: 'Save courier' }))
    await waitFor(() => expect(patched).toMatchObject({ provider: 'steadfast', api_key: 'key-1', secret_key: 'secret-1', tracking_url_template: 'https://steadfast.com.bd/t/{tracking}' }))

    // A linked courier: keys stay hidden, the webhook is shown and the keys can be checked.
    expect(await screen.findByText('API linked')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit Steadfast' }))
    const again = await screen.findByRole('dialog', { name: 'Edit Steadfast' })
    expect(within(again).getByLabelText('API key')).toHaveValue('')
    expect(within(again).getAllByText('Saved. Leave empty to keep it.')).toHaveLength(2)
    const panel = within(again).getByTestId('courier-api-panel')
    expect(panel).toHaveTextContent('https://pos.test/api/v1/courier-webhooks/c-2')
    expect(panel).toHaveTextContent('tok-123')
    await user.click(within(panel).getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(tested).toBe(1))
    expect(toastSuccess).toHaveBeenCalledWith('Steadfast accepted the keys. Balance: 1250.')
  })

  it('links a courier to the Pathao API with its store (SHIP2)', async () => {
    const user = userEvent.setup()
    let patched: unknown
    const linked: Courier = { ...couriers()[0]!, provider: 'pathao', api_connected: true, store_id: 501, sandbox: false, webhook: { url: 'https://pos.test/api/v1/courier-webhooks/c-1', token: 'sec-9' } }
    let list: Courier[] = couriers()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': () => ok(list),
      'PATCH /shipping/couriers/c-1': (init) => {
        patched = JSON.parse(String(init.body))
        list = [linked, list[1]!, list[2]!]
        return ok(linked)
      },
      'POST /shipping/couriers/c-1/test-connection': ok({ ok: true, balance: null, store_name: 'Main shop' }),
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    await user.click(await screen.findByRole('button', { name: 'Edit Pathao' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Pathao' })
    await user.click(within(dialog).getByLabelText('Courier API (optional)'))
    await user.click(await screen.findByRole('option', { name: 'Pathao' }))
    await user.type(within(dialog).getByLabelText('Client ID'), 'client-1')
    await user.type(within(dialog).getByLabelText('Client secret'), 'secret-1')
    await user.click(within(dialog).getByRole('button', { name: 'Save courier' }))
    expect(await within(dialog).findByText('Enter the Pathao store ID (numbers only).')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Pathao store ID'), '501')
    await user.click(within(dialog).getByRole('switch', { name: "Use Pathao's sandbox (test orders only)" }))
    await user.click(within(dialog).getByRole('button', { name: 'Save courier' }))
    await waitFor(() => expect(patched).toMatchObject({ provider: 'pathao', api_key: 'client-1', secret_key: 'secret-1', store_id: 501, sandbox: true }))

    // Linked: the token is called the webhook secret and the test names the pickup store.
    await user.click(await screen.findByRole('button', { name: 'Edit Pathao' }))
    const again = await screen.findByRole('dialog', { name: 'Edit Pathao' })
    expect(within(again).getByLabelText('Pathao store ID')).toHaveValue('501')
    const panel = within(again).getByTestId('courier-api-panel')
    expect(panel).toHaveTextContent('Webhook secret')
    expect(panel).toHaveTextContent('sec-9')
    await user.click(within(panel).getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Pathao accepted the keys. Pickup store: Main shop.'))
  })

  it('explains that a courier with shipments cannot be deleted', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'DELETE /shipping/couriers/c-1': fail(409, 'IN_USE', 'Courier is in use.'),
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    await user.click(await screen.findByRole('button', { name: 'Delete Pathao' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Pathao?' })
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Pathao has shipments, so it cannot be deleted')))
  })

  it('needs shipping management rights', async () => {
    mockApi({ 'GET /auth/me': ok(makeCurrentUser({ permissions: ['web_orders.view'] })) })
    renderRoutes(routes, '/storefront/shipping/couriers')
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
  })
})
