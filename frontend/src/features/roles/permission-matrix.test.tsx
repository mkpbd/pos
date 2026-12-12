import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** AC2: the permission matrix on the Roles page (/roles?view=matrix). */

const catalog = [
  { module: 'Audit', permissions: [{ name: 'audit.view', description: 'View the audit trail' }] },
  { module: 'Users', permissions: [{ name: 'users.view', description: 'View users' }, { name: 'users.manage', description: 'Manage users' }] },
]
const roles = [
  { id: 'r-3', name: 'Cashier', description: 'Operates the POS', system_key: 'cashier', is_system: true, users_count: 2, permissions: ['audit.view', 'users.view'] },
  { id: 'r-9', name: 'HR', description: null, system_key: null, is_system: false, users_count: 1, permissions: ['users.view'] },
  { id: 'r-11', name: 'Night shift', description: 'Late tills', system_key: null, is_system: false, users_count: 0, permissions: ['audit.view'] },
]

const base = { 'GET /auth/me': ok(makeCurrentUser()), 'GET /roles': ok(roles), 'GET /permissions': ok(catalog) }

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})

async function openMatrix() {
  renderRoutes(routes, '/roles?view=matrix')
  return screen.findByRole('table', { name: 'Permissions by role' })
}

describe('Permission matrix (AC2)', () => {
  it('renders permissions by module × roles, built-in columns read-only, modules collapsible', async () => {
    const user = userEvent.setup()
    mockApi(base)
    const table = await openMatrix()

    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Cashier'), expect.stringContaining('HR'), expect.stringContaining('Night shift')]),
    )
    const cashier = within(table).getByRole('checkbox', { name: 'Cashier – View users' })
    expect(cashier).toBeChecked()
    expect(cashier).toBeDisabled()
    expect(within(table).getByRole('checkbox', { name: 'HR – View users' })).toBeEnabled()
    expect(within(table).getByRole('checkbox', { name: 'HR – Manage users' })).not.toBeChecked()

    await user.click(within(table).getByRole('button', { name: 'Users' }))
    expect(within(table).getByRole('button', { name: 'Users' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(table).queryByRole('checkbox', { name: 'HR – View users' })).not.toBeInTheDocument()
    expect(within(table).getByRole('checkbox', { name: 'HR – View the audit trail' })).toBeInTheDocument()
  })

  it('saves one update per changed custom role, with its full permission list', async () => {
    const user = userEvent.setup()
    const puts: Record<string, unknown[]> = {}
    const record = (id: string) => (init: RequestInit) => {
      ;(puts[id] ??= []).push(JSON.parse(String(init.body)))
      return ok(roles.find((r) => r.id === id))
    }
    mockApi({ ...base, 'PUT /roles/r-9': record('r-9'), 'PUT /roles/r-11': record('r-11') })
    const table = await openMatrix()

    await user.click(within(table).getByRole('checkbox', { name: 'HR – Manage users' }))
    await user.click(within(table).getByRole('checkbox', { name: 'Night shift – View the audit trail' }))
    // Ticked and unticked again: no longer a change.
    await user.click(within(table).getByRole('checkbox', { name: 'Night shift – View users' }))
    await user.click(within(table).getByRole('checkbox', { name: 'Night shift – View users' }))
    expect(screen.getByText('2 roles have unsaved changes.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument())
    expect(puts).toEqual({
      'r-9': [{ name: 'HR', description: null, permissions: ['users.manage', 'users.view'] }],
      'r-11': [{ name: 'Night shift', description: 'Late tills', permissions: [] }],
    })
  })

  it('shows a refused role’s reason under its name and keeps its ticks; the others are saved', async () => {
    const user = userEvent.setup()
    let nightSaved = 0
    mockApi({
      ...base,
      'PUT /roles/r-9': fail(422, 'PRIVILEGE_ESCALATION', 'You cannot grant permissions you do not have yourself.'),
      'PUT /roles/r-11': () => {
        nightSaved++
        return ok(roles[2])
      },
    })
    const table = await openMatrix()

    await user.click(within(table).getByRole('checkbox', { name: 'HR – Manage users' }))
    await user.click(within(table).getByRole('checkbox', { name: 'Night shift – Manage users' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const hrHeader = within(table).getAllByRole('columnheader').find((h) => h.textContent?.startsWith('HR'))!
    expect(await within(hrHeader).findByRole('alert')).toHaveTextContent('You cannot grant permissions you do not have yourself.')
    expect(nightSaved).toBe(1)
    expect(within(table).getByRole('checkbox', { name: 'HR – Manage users' })).toBeChecked()
    expect(screen.getByText('1 role has unsaved changes.')).toBeInTheDocument()
  })

  it('copies a role into a new custom role with the same permissions', async () => {
    const user = userEvent.setup()
    let posted: unknown
    mockApi({
      ...base,
      'POST /roles': (init) => {
        posted = JSON.parse(String(init.body))
        return ok({ ...roles[0], id: 'r-12', name: 'Cashier (late)', system_key: null, is_system: false })
      },
    })
    const table = await openMatrix()

    await user.click(within(table).getByRole('button', { name: 'Copy Cashier' }))
    const dialog = await screen.findByRole('dialog', { name: 'Copy role' })
    const name = within(dialog).getByLabelText('Name')
    expect(name).toHaveValue('Cashier (copy)')
    await user.clear(name)
    await user.type(name, 'Cashier (late)')
    await user.click(within(dialog).getByRole('button', { name: 'Create copy' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(posted).toEqual({ name: 'Cashier (late)', description: 'Operates the POS', permissions: ['audit.view', 'users.view'] })
  })

  it('compares two roles showing only the permissions that differ', async () => {
    const user = userEvent.setup()
    mockApi(base)
    await openMatrix()

    await user.click(screen.getByRole('button', { name: 'Compare two roles' }))
    let diff = await screen.findByRole('table', { name: 'Differences between Cashier and HR' })
    expect(within(diff).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Audit', 'View the audit trailaudit.view'])

    await user.click(screen.getByRole('combobox', { name: 'Second role' }))
    await user.click(await screen.findByRole('option', { name: 'Night shift' }))
    diff = await screen.findByRole('table', { name: 'Differences between Cashier and Night shift' })
    expect(within(diff).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Users', 'View usersusers.view'])
    expect(within(diff).getAllByText('Has it')).toHaveLength(1)
    expect(within(diff).getAllByText('Does not have it')).toHaveLength(1)

    await user.click(screen.getByRole('combobox', { name: 'Second role' }))
    await user.click(await screen.findByRole('option', { name: 'Cashier' }))
    expect(await screen.findByText('These roles have the same permissions.')).toBeInTheDocument()
  })

  it('filters permissions by key or description', async () => {
    const user = userEvent.setup()
    mockApi(base)
    const table = await openMatrix()

    await user.type(screen.getByRole('searchbox', { name: 'Search permissions' }), 'manage')
    expect(within(table).getByRole('checkbox', { name: 'HR – Manage users' })).toBeInTheDocument()
    expect(within(table).queryByRole('checkbox', { name: 'HR – View users' })).not.toBeInTheDocument()
    expect(within(table).queryByRole('button', { name: 'Audit' })).not.toBeInTheDocument()

    await user.clear(screen.getByRole('searchbox', { name: 'Search permissions' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search permissions' }), 'audit.vi')
    expect(within(table).getByRole('checkbox', { name: 'HR – View the audit trail' })).toBeInTheDocument()
    expect(within(table).queryByRole('button', { name: 'Users' })).not.toBeInTheDocument()

    await user.type(screen.getByRole('searchbox', { name: 'Search permissions' }), 'zzz')
    expect(await screen.findByText('No permissions match “audit.vizzz”.')).toBeInTheDocument()
  })
})
