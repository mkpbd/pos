import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { PickupPoint, PickupStore } from '@/features/shipping/api'
import { pickupPointDeleteError, pickupPointSchema, toPickupPointInput } from '@/features/shipping/shipping'
import { orderManager } from '@/features/web-orders/test-data'
import { ApiError } from '@/lib/api/client'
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

const stores: PickupStore[] = [
  { id: 's-main', code: 'MAIN', name: 'Main store', branch_name: 'Dhanmondi' },
  { id: 's-utt', code: 'MAIN', name: 'Main store', branch_name: 'Uttara' },
]

const points = (): PickupPoint[] => [
  { id: 'pp-1', store_id: 's-main', store_name: 'Main store', branch_name: 'Dhanmondi', name: 'Dhanmondi shop', instructions: 'Bring your order number.', is_active: true, sort_order: 0 },
  { id: 'pp-2', store_id: 's-utt', store_name: 'Main store', branch_name: 'Uttara', name: 'Uttara shop', instructions: null, is_active: false, sort_order: 1 },
]

describe('pickup point helpers (BD3)', () => {
  it('validates and converts the form', () => {
    const base = { store_id: 's-main', name: 'Dhanmondi shop', instructions: '', is_active: true, sort_order: 0 }
    expect(pickupPointSchema.safeParse(base).success).toBe(true)
    expect(pickupPointSchema.safeParse({ ...base, store_id: '' }).success).toBe(false)
    expect(pickupPointSchema.safeParse({ ...base, name: ' ' }).success).toBe(false)
    expect(toPickupPointInput(base)).toEqual({ store_id: 's-main', name: 'Dhanmondi shop', instructions: null, is_active: true, sort_order: 0 })
    expect(pickupPointDeleteError(new ApiError(422, 'IN_USE', 'in use'), 'Uttara shop')).toBe('Uttara shop has orders, so it cannot be deleted. Switch it off instead to hide it from the checkout.')
  })
})

describe('pickup points tab (BD3)', () => {
  it('lists pickup points next to the couriers tab and adds one for a store', async () => {
    const user = userEvent.setup()
    let list = points()
    let created: unknown
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/pickup-points': () => ok({ pickup_points: list, stores }),
      'POST /shipping/pickup-points': (init) => {
        created = JSON.parse(String(init.body))
        const point: PickupPoint = { id: 'pp-3', store_name: 'Main store', branch_name: 'Uttara', ...(created as Omit<PickupPoint, 'id' | 'store_name' | 'branch_name'>) }
        list = [...list, point]
        return { status: 201, ...ok(point) }
      },
    })
    renderRoutes(routes, '/storefront/shipping/pickup-points')

    const table = await screen.findByRole('table', { name: 'Pickup points' })
    expect(within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual(['Dhanmondi shop', 'Uttara shop'])
    expect(screen.getByRole('link', { name: 'Pickup points' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Couriers' })).toHaveAttribute('href', '/storefront/shipping/couriers')
    expect(screen.getByRole('switch', { name: 'Uttara shop active' })).not.toBeChecked()
    expect(within(table).getByText('Bring your order number.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New pickup point' }))
    const dialog = await screen.findByRole('dialog', { name: 'New pickup point' })
    await user.type(within(dialog).getByLabelText('Name'), 'Gulshan shop')
    await user.click(within(dialog).getByRole('button', { name: 'Add pickup point' }))
    expect(await within(dialog).findByText('Required.')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('combobox', { name: 'Store' }))
    await user.click(await screen.findByRole('option', { name: 'Main store · Uttara' }))
    await user.type(within(dialog).getByLabelText('Instructions (optional)'), 'Ask at the counter.')
    await user.click(within(dialog).getByRole('button', { name: 'Add pickup point' }))

    await waitFor(() => expect(created).toEqual({ store_id: 's-utt', name: 'Gulshan shop', instructions: 'Ask at the counter.', is_active: true, sort_order: 2 }))
    expect(toastSuccess).toHaveBeenCalledWith('Gulshan shop saved.')
    expect(await screen.findByText('Gulshan shop')).toBeInTheDocument()
  })

  it('switches a pickup point on and explains a refused delete', async () => {
    const user = userEvent.setup()
    let list = points()
    const patches: unknown[] = []
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/pickup-points': () => ok({ pickup_points: list, stores }),
      'PATCH /shipping/pickup-points/pp-2': (init) => {
        const body = JSON.parse(String(init.body)) as Partial<PickupPoint>
        patches.push(body)
        list = list.map((p) => (p.id === 'pp-2' ? { ...p, ...body } : p))
        return ok(list[1])
      },
      'DELETE /shipping/pickup-points/pp-1': fail(422, 'IN_USE', 'in use'),
    })
    renderRoutes(routes, '/storefront/shipping/pickup-points')

    await user.click(await screen.findByRole('switch', { name: 'Uttara shop active' }))
    await waitFor(() => expect(patches).toEqual([{ is_active: true }]))
    expect(toastSuccess).toHaveBeenCalledWith('Uttara shop is offered at checkout.')

    await user.click(screen.getByRole('button', { name: 'Delete Dhanmondi shop' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Dhanmondi shop has orders, so it cannot be deleted. Switch it off instead to hide it from the checkout.'))
  })
})
