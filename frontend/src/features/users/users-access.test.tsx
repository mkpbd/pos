import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { ManagedUser } from '@/features/users/api'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** AC1: roles in specific branches and extra / blocked permissions on the user form. */

const roles = [
  { id: 'r-1', name: 'Organization Admin', description: null, system_key: 'organization_admin', is_system: true, users_count: 1, permissions: [] },
  { id: 'r-3', name: 'Cashier', description: 'Operates the POS', system_key: 'cashier', is_system: true, users_count: 1, permissions: [] },
  { id: 'r-9', name: 'Night shift', description: null, system_key: null, is_system: false, users_count: 0, permissions: [] },
]
const catalog = [
  { module: 'Sales', permissions: [{ name: 'sales.view', description: 'View sales' }, { name: 'sales.void', description: 'Void sales' }] },
  { module: 'Users', permissions: [{ name: 'users.view', description: 'View users' }] },
]
const self: ManagedUser = {
  id: 'u-1', name: 'Rahim Uddin', email: 'rahim@corner.test', phone: null, status: 'active', is_platform_admin: false,
  last_login_at: null, roles: [{ id: 'r-1', name: 'Organization Admin', system_key: 'organization_admin' }], branch_ids: ['b-1'], created_at: '',
}
const karim: ManagedUser = {
  ...self, id: 'u-2', name: 'Karim Mia', email: 'karim@corner.test', roles: [{ id: 'r-3', name: 'Cashier', system_key: 'cashier' }],
  branch_ids: ['b-1', 'b-2'],
  branch_roles: [{ branch_id: 'b-2', role_ids: ['r-9'] }],
  permission_overrides: [{ permission: 'sales.void', effect: 'deny' }],
}
const page = (items: ManagedUser[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

describe('User form — branch roles and permission overrides (AC1)', () => {
  it('edits roles per branch and overrides, sending only what changed', async () => {
    const user = userEvent.setup()
    document.cookie = 'XSRF-TOKEN=t'
    const sent: unknown[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /users': page([self, karim]),
      'GET /roles': ok(roles),
      'GET /permissions': ok(catalog),
      'PATCH /users/u-2': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return ok(karim)
      },
    })
    renderRoutes(routes, '/users')

    await user.click(await screen.findByRole('button', { name: 'Edit Karim Mia' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Users with branch roles work one branch at a time; reports show the selected branch.')).toBeInTheDocument()
    const north = within(dialog).getByRole('group', { name: 'Roles in North' })
    expect(within(north).getByRole('button', { name: 'Night shift' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).getByText(/Blocked: sales\.void/)).toBeInTheDocument()

    // Unchanged access is not sent.
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).not.toHaveProperty('branch_roles')
    expect(sent[0]).not.toHaveProperty('permission_overrides')

    await user.click(await screen.findByRole('button', { name: 'Edit Karim Mia' }))
    dialog = await screen.findByRole('dialog')
    await user.click(within(within(dialog).getByRole('group', { name: 'Roles in Main Branch' })).getByRole('button', { name: 'Cashier' }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove sales.void' }))
    await user.type(within(dialog).getByLabelText('Find a permission to allow or block'), 'users')
    expect(within(dialog).queryByText('sales.view')).not.toBeInTheDocument()
    await user.click(await within(dialog).findByRole('button', { name: 'Allow users.view' }))
    expect(within(dialog).getByText(/Allowed: users\.view/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]).toMatchObject({
      branch_roles: [{ branch_id: 'b-1', role_ids: ['r-3'] }, { branch_id: 'b-2', role_ids: ['r-9'] }],
      permission_overrides: [{ permission: 'users.view', effect: 'grant' }],
    })
  })

  it('drops the roles of a branch the user leaves and shows the hint until a branch is picked', async () => {
    const user = userEvent.setup()
    document.cookie = 'XSRF-TOKEN=t'
    let sent: Record<string, unknown> = {}
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /users': page([self, karim]),
      'GET /roles': ok(roles),
      'GET /permissions': ok(catalog),
      'PATCH /users/u-2': (init) => {
        sent = JSON.parse(String(init.body))
        return ok(karim)
      },
    })
    renderRoutes(routes, '/users')

    await user.click(await screen.findByRole('button', { name: 'Edit Karim Mia' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('checkbox', { name: /North/ }))
    expect(within(dialog).queryByRole('group', { name: 'Roles in North' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(sent).toMatchObject({ branch_ids: ['b-1'], branch_roles: [] }))
  })

  it('does not let users change their own branch roles or overrides', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(makeCurrentUser()), 'GET /users': page([self]), 'GET /roles': ok(roles), 'GET /permissions': ok(catalog) })
    renderRoutes(routes, '/users')

    await user.click(await screen.findByRole('button', { name: 'Edit Rahim Uddin' }))
    const dialog = await screen.findByRole('dialog')
    const main = within(dialog).getByRole('group', { name: 'Roles in Main Branch' })
    expect(within(main).getByRole('button', { name: 'Cashier' })).toBeDisabled()
    expect(within(dialog).queryByLabelText('Find a permission to allow or block')).not.toBeInTheDocument()
    expect(within(dialog).getAllByText('(you cannot change your own access)')).toHaveLength(2)
  })
})
