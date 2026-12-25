import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { visibleNavItems } from '@/app/navigation'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* U1: where admin pages are designed from: the "Page designs" screen, the menu entry and "Design this page". */

const summary = (published: boolean) => ({
  id: 'doc-1', kind: 'app', key: 'app:customers.list', title: 'Customers', schema_version: 1, draft_revision: 2, has_unpublished_changes: false, draft_updated_at: '2026-12-25T08:00:00Z',
  published: published ? { version_id: 'v-1', number: 1, published_at: '2026-12-25T08:00:00Z' } : null, path: '/customers', preview_url: null, context: null,
})
const entry = (document: unknown) => ({ page: 'customers.list', title: 'Customers', route: '/customers', document })

type Options = { document?: unknown; permissions?: string[]; appDesigns?: Record<string, number> | null; more?: Parameters<typeof mockApi>[0] }
function setup(path: string, { document = null, permissions = ['app_design.manage', 'app_design.publish', 'customers.view'], appDesigns = {}, more = {} }: Options = {}) {
  const bodies: Record<string, unknown>[] = []
  let current = document
  const user = userEvent.setup()
  mockApi({
    'GET /auth/me': ok({ ...makeCurrentUser({ permissions }), app_designs: appDesigns }),
    'GET /app-designs': () => ok([entry(current)]),
    'POST /storefront/builder/documents': (init) => {
      bodies.push(JSON.parse(String(init.body)))
      return ok({ ...summary(false), content: { schema_version: 1, sections: [] } })
    },
    'POST /storefront/builder/documents/doc-1/unpublish': () => {
      current = summary(false)
      return ok(summary(false))
    },
    'GET /customers': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
    'GET /customer-groups': ok([]),
    'GET /sales/customer-balances': ok({}),
    ...more,
  })
  const { router } = renderRoutes(routes, path)
  return { user, bodies, address: () => router.state.location.pathname }
}

describe('the "Page designs" screen (U1)', () => {
  it('starts a design from the page as it is and opens it', async () => {
    const { user, bodies, address } = setup('/page-designs')
    const row = await screen.findByTestId('page-design-customers.list')
    expect(row).toHaveTextContent('Shows the original page.')
    expect(within(row).getByRole('link', { name: 'Open the page Customers' })).toHaveAttribute('href', '/customers')
    expect(within(row).queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Design the page Customers' }))
    await waitFor(() => expect(address()).toBe('/storefront/builder/doc-1'))
    expect(bodies).toEqual([{ kind: 'app', key: 'app:customers.list', title: 'Customers', from: 'starter' }])
  })

  it('opens the design someone else started meanwhile', async () => {
    let asked = 0
    const { user, address } = setup('/page-designs', {
      more: {
        // Not there when the screen loads and when the button is pressed; there after the server said so.
        'GET /app-designs': () => ok([entry(++asked > 2 ? summary(false) : null)]),
        'POST /storefront/builder/documents': fail(409, 'DOCUMENT_EXISTS'),
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Design the page Customers' }))
    await waitFor(() => expect(address()).toBe('/storefront/builder/doc-1'))
  })

  it('puts the original page back after asking', async () => {
    const { user } = setup('/page-designs', { document: summary(true), appDesigns: { 'customers.list': 1 } })
    const row = await screen.findByTestId('page-design-customers.list')
    expect(within(row).getByRole('link', { name: 'Edit the design of Customers' })).toHaveAttribute('href', '/storefront/builder/doc-1')
    await user.click(within(row).getByRole('button', { name: 'Reset Customers to the original design' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Reset “Customers” to the original?' })
    await user.click(within(ask).getByRole('button', { name: 'Reset to original' }))
    await waitFor(() => expect(row).toHaveTextContent('Shows the original page.'))
    expect(within(row).queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument()
  })

  it('offers the reset only to those who may publish', async () => {
    setup('/page-designs', { document: summary(true), permissions: ['app_design.manage', 'customers.view'] })
    const row = await screen.findByTestId('page-design-customers.list')
    expect(within(row).queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument()
  })
})

describe('"Design this page" (U1)', () => {
  const openMenu = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: 'Account menu' }))

  it('opens the design of the page one is on', async () => {
    const { user, address } = setup('/customers', { document: summary(true) })
    await openMenu(user)
    await user.click(await screen.findByRole('menuitem', { name: 'Design this page' }))
    await waitFor(() => expect(address()).toBe('/storefront/builder/doc-1'))
  })

  it.each<[string, string, Options]>([
    ['without the right', '/customers', { permissions: ['customers.view'] }],
    ['with the feature off', '/customers', { appDesigns: null }],
    ['on a page that cannot be designed', '/page-designs', {}],
  ])('is not there %s', async (_when, path, options) => {
    const { user } = setup(path, options)
    await openMenu(user)
    await screen.findByRole('menuitem', { name: /Sign out|Log out/ })
    // The entry comes a moment later (its own file); give it the chance to be wrong.
    await new Promise((done) => setTimeout(done, 50))
    expect(screen.queryByRole('menuitem', { name: 'Design this page' })).not.toBeInTheDocument()
  })
})

describe('the menu entry (U1)', () => {
  const names = (permissions: string[], app_designs: Record<string, number> | null) => visibleNavItems({ ...makeCurrentUser({ permissions }), app_designs } as Parameters<typeof visibleNavItems>[0]).map((item) => item.to)

  it('shows for those who may design, while the server has the feature on', () => {
    expect(names(['app_design.manage'], {})).toContain('/page-designs')
    expect(names(['app_design.manage'], null)).not.toContain('/page-designs')
    expect(names(['storefront.manage'], {})).not.toContain('/page-designs')
  })
})
