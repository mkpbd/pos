import { act, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { authKeys } from '@/features/auth/api'
import { useAuth, useCan } from '@/features/auth/use-auth'
import type { CurrentUser } from '@/features/auth/types'
import { visibleNavItems } from '@/app/navigation'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient } from '@/test/utils'

const me = {
  user: { id: 'u-1', name: 'Nadia Store', email: 'nadia@berry.test', phone: null, is_platform_admin: false, last_login_at: null },
  organization: null,
  roles: [],
  permissions: ['storefront.view'],
  branches: [],
} as unknown as CurrentUser

function Probe() {
  const user = useAuth()
  const can = useCan()
  return (
    <p>
      {user.user.name} · {can('storefront.view') ? 'can view' : 'cannot view'}
    </p>
  )
}

describe('useAuth', () => {
  it('keeps the last user while the session is cleared during sign-out; permissions follow the live session', async () => {
    const client = createTestQueryClient()
    client.setQueryData(authKeys.me, me)
    render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    )
    expect(screen.getByText('Nadia Store · can view')).toBeInTheDocument()

    // What useLogoutMutation does: the account menu must not throw before RequireAuth unmounts it.
    act(() => client.setQueryData(authKeys.me, null))
    expect(await screen.findByText('Nadia Store · cannot view')).toBeInTheDocument()
  })

  it('still refuses to run without any session', () => {
    const client = createTestQueryClient()
    client.setQueryData(authKeys.me, null)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() =>
      render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      ),
    ).toThrow('useAuth() used outside an authenticated route')
  })
})

describe('useCan with roles held in specific branches (AC1)', () => {
  const branchMe = makeCurrentUser({
    roles: [{ id: 'r-3', name: 'Cashier', system_key: 'cashier' }],
    permissions: ['branches.view', 'pos.sell'],
    branch_permissions: {
      'b-1': ['branches.view', 'pos.sell', 'users.view'],
      'b-2': ['branches.view', 'pos.sell'],
    },
  })

  function UsersProbe() {
    const can = useCan()
    return <p>{can('users.view') ? 'may see users' : 'no users'}</p>
  }

  afterEach(() => useSessionStore.setState({ activeBranchId: null }))

  it('follows the active branch without refetching the session', async () => {
    const client = createTestQueryClient()
    client.setQueryData(authKeys.me, branchMe)
    useSessionStore.setState({ activeBranchId: 'b-1' })
    render(
      <QueryClientProvider client={client}>
        <UsersProbe />
      </QueryClientProvider>,
    )
    expect(screen.getByText('may see users')).toBeInTheDocument()

    act(() => useSessionStore.getState().setActiveBranch('b-2'))
    expect(await screen.findByText('no users')).toBeInTheDocument()

    // No branch selected: the org-wide set.
    act(() => useSessionStore.getState().setActiveBranch(null))
    expect(await screen.findByText('no users')).toBeInTheDocument()
  })

  it('gates the navigation by the active branch; without a map `permissions` applies everywhere', () => {
    const hasUsers = (me: CurrentUser, branch: string | null) => visibleNavItems(me, branch).some((i) => i.to === '/users')
    expect(hasUsers(branchMe, 'b-1')).toBe(true)
    expect(hasUsers(branchMe, 'b-2')).toBe(false)
    expect(hasUsers(branchMe, null)).toBe(false)
    const plain = makeCurrentUser({ permissions: ['users.view'], branch_permissions: {} })
    expect(hasUsers(plain, 'b-2')).toBe(true)
  })
})
