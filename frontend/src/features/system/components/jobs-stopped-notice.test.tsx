import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppLayout } from '@/app/layouts/app-layout'
import { RequireAuth } from '@/features/auth/components/route-guards'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const owner = makeCurrentUser({ permissions: ['organization.update', 'pos.sell'] })
const stopped = { status: 503, body: { success: true, data: { status: 'degraded', checks: { scheduler: 'ok', queue: 'fail' } }, meta: { request_id: 'test' } } }
const routes = [
  {
    element: <RequireAuth />,
    children: [{ element: <AppLayout />, children: [{ path: '/products', element: <p>Product list</p> }, { path: '/pos', element: <p>Till</p> }] }],
  },
]

let api: ReturnType<typeof mockApi>

function server(me: unknown, jobs: Parameters<typeof mockApi>[0][string]) {
  api = mockApi({ 'GET /auth/me': ok(me), 'GET /health/jobs': jobs })
}

const asked = () => api.mock.calls.some(([url]) => String(url).includes('/health/jobs'))

describe('JobsStoppedNotice', () => {
  it('tells the owner on a page of the admin that background work has stopped', async () => {
    server(owner, stopped)
    renderRoutes(routes, '/products')

    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent('Background work has stopped.')
    expect(screen.getByText('Product list')).toBeInTheDocument()
    expect(within(notice).queryByRole('link')).not.toBeInTheDocument()
  })

  it('leads a platform admin to the system status', async () => {
    server({ ...owner, user: { ...owner.user, is_platform_admin: true } }, stopped)
    renderRoutes(routes, '/products')

    expect(within(await screen.findByRole('alert')).getByRole('link', { name: 'System status' })).toHaveAttribute('href', '/system-status')
  })

  it('says nothing while the jobs run, or when the answer is about something else', async () => {
    server(owner, ok({ status: 'ok', checks: { scheduler: 'ok', queue: 'ok' } }))
    const { unmount } = renderRoutes(routes, '/products')
    await waitFor(() => expect(asked()).toBe(true))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    unmount()

    // Maintenance mode is a 503 too.
    server(owner, { status: 503, body: { message: 'Service Unavailable' } })
    renderRoutes(routes, '/products')
    await waitFor(() => expect(asked()).toBe(true))
    await screen.findByText('Product list')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not ask for people who cannot act on it, and not at the till', async () => {
    server(makeCurrentUser({ permissions: ['pos.sell'] }), stopped)
    const { unmount } = renderRoutes(routes, '/products')
    expect(await screen.findByText('Product list')).toBeInTheDocument()
    expect(asked()).toBe(false)
    unmount()

    server(owner, stopped)
    renderRoutes(routes, '/pos')
    expect(await screen.findByText('Till')).toBeInTheDocument()
    expect(asked()).toBe(false)
  })
})
