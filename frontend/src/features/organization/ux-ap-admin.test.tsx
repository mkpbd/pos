import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { AlertSettings, Organization } from '@/features/organization/api'
import { paged as smsPaged, SMS_ADMIN, smsSettings } from '@/features/sms/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn(), message: vi.fn() }) }
})

/** UX-AP-01..04: the Administration & Platform UI/UX review fixes (docs/audit/modules/administration-platform-ui-ux-improvement.md). */

const NOTE = 'Fields marked * are required.'
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const dialogOverlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element
const sheetOverlay = () => document.querySelector('[data-slot="sheet-overlay"]') as Element

const catalog = [{ module: 'Users', permissions: [{ name: 'users.view', description: 'View users' }, { name: 'users.manage', description: 'Manage users' }] }]
const roles = [
  { id: 'r-1', name: 'Organization Admin', description: null, system_key: 'organization_admin', is_system: true, users_count: 1, permissions: [] },
  { id: 'r-9', name: 'HR', description: null, system_key: null, is_system: false, users_count: 1, permissions: ['users.view'] },
]
const organization: Organization = {
  id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
  base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: { two_factor_policy: 'admins' },
  two_factor_summary: { users: 12, enabled: 5, required_missing: 2 },
}
const alerts: AlertSettings = {
  daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'weekly', due_reminder_min: '100.00', due_reminder_weekday: 6,
}
const branch = {
  id: 'b-1', code: 'MAIN', name: 'Main Branch', email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: true, created_at: '2026-01-01T00:00:00Z',
  stores: [{ id: 's-1', branch_id: 'b-1', code: 'FLOOR', name: 'Shop floor', type: 'store', is_active: true }],
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})

describe('Settings pages ask before unsaved changes are left (UX-AP-01, UX-AP-02)', () => {
  it('guards unsaved permission matrix ticks', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /roles': ok(roles), 'GET /permissions': ok(catalog), 'GET /users': paged([]) })
    const { router } = renderRoutes(routes, '/roles?view=matrix')

    const table = await screen.findByRole('table', { name: 'Permissions by role' })
    await user.click(within(table).getByRole('checkbox', { name: 'HR – Manage users' }))
    act(() => { void router.navigate('/users') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/roles')
    expect(within(table).getByRole('checkbox', { name: 'HR – Manage users' })).toBeChecked()
  })

  it('does not stop leaving the matrix when nothing changed', async () => {
    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /roles': ok(roles), 'GET /permissions': ok(catalog), 'GET /users': paged([]) })
    const { router } = renderRoutes(routes, '/roles?view=matrix')

    await screen.findByRole('table', { name: 'Permissions by role' })
    act(() => { void router.navigate('/users') })
    await waitFor(() => expect(router.state.location.pathname).toBe('/users'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('guards an edited organization profile', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['organization.view', 'organization.update'] })),
      'GET /organization': ok(organization),
      'GET /settings/alerts': ok(alerts),
      'GET /roles': ok(roles),
    })
    const { router } = renderRoutes(routes, '/organization')

    await user.type(await screen.findByLabelText('Legal name'), 'Corner Shop Ltd')
    act(() => { void router.navigate('/roles') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/roles'))
  })

  it('guards an edited SMS gateway', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(SMS_ADMIN()), 'GET /sms/settings': ok(smsSettings()), 'GET /sms/messages': ok([], smsPaged(0)) })
    const { router } = renderRoutes(routes, '/settings/sms')

    const card = (await screen.findByRole('heading', { name: 'Gateway' })).closest('[data-slot=card]') as HTMLElement
    await user.click(within(card).getByRole('switch', { name: 'Send SMS' }))
    act(() => { void router.navigate('/') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/settings/sms')
  })
})

describe('Admin forms keep their work on a stray click and mark required fields (UX-AP-03, UX-AP-04)', () => {
  it('user dialog: outside click keeps it open; name, email, password and roles marked', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /users': paged([]), 'GET /roles': ok(roles) })
    renderRoutes(routes, '/users')

    await user.click(await screen.findByRole('button', { name: 'New user' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    for (const label of ['Full name', 'E-mail', 'Password']) expect(within(dialog).getByLabelText(label)).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByText('Roles').closest('legend')).toHaveTextContent('Roles *')

    await user.type(within(dialog).getByLabelText('Full name'), 'Karim')
    await user.click(dialogOverlay())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByLabelText('Full name')).toHaveValue('Karim')
  })

  it('branch dialog and stores panel: outside click keeps the form; code and name marked', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({ 'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'branches.manage'] })), 'GET /branches': paged([branch]) })
    renderRoutes(routes, '/branches')

    await user.click(await screen.findByRole('button', { name: 'New branch' }))
    const dialog = await screen.findByRole('dialog', { name: 'New branch' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Code')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    await user.click(dialogOverlay())
    expect(screen.getByRole('dialog', { name: 'New branch' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Stores of Main Branch' }))
    const sheet = await screen.findByRole('dialog', { name: 'Stores of Main Branch' })
    await user.click(within(sheet).getByRole('button', { name: 'Add store' }))
    expect(within(sheet).getByText(NOTE)).toBeInTheDocument()
    expect(within(sheet).getByLabelText('Code')).toHaveAttribute('aria-required', 'true')
    await user.type(within(sheet).getByLabelText('Code'), 'BACK')
    await user.click(sheetOverlay())
    expect(screen.getByRole('dialog', { name: 'Stores of Main Branch' })).toBeInTheDocument()
    expect(within(sheet).getByLabelText('Code')).toHaveValue('BACK')
  })

  it('webhook dialog: outside click keeps it open; address and events marked', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['webhooks.manage'] })),
      'GET /webhooks': ok([], { events: [{ key: 'sale.completed', description: 'A sale was completed at a till.' }], max_endpoints: 20 }),
    })
    renderRoutes(routes, '/settings/webhooks')

    await user.click(await screen.findByRole('button', { name: 'Add endpoint' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Address')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByText('Events').closest('legend')).toHaveTextContent('Events*')
    await user.click(dialogOverlay())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
