import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 15, IE-03: the import history keeps its filters, and Back returns to them. */

const importer = () => makeCurrentUser({ permissions: ['branches.view', 'customers.view', 'customers.manage'] })
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 2, per_page: 25, total: 26, last_page: 2 } })
const record = {
  id: 'imp-1', type: 'customers', status: 'validated', file_name: 'customers.xlsx', file_size: 2048,
  rows_total: 10, rows_valid: 9, rows_error: 1, to_create: 9, to_update: 0, to_skip: 0,
  created: null, updated: null, skipped: null, failed_rows: null, error_count: 1, errors: [], errors_truncated: false,
  options: { update_existing: true }, created_by: { id: 'u-1', name: 'Rahim Uddin' },
  created_at: '2026-12-20T04:00:00Z', validated_at: '2026-12-20T04:01:00Z', started_at: null, finished_at: null, message: null,
}

describe('IE-03: the import history keeps its filters', () => {
  it('reads type, status and page from the URL, and the import page goes back to them', async () => {
    const user = userEvent.setup()
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(importer()),
      'GET /imports': (_init, url) => {
        queries.push(url.searchParams)
        return paged([record])
      },
      'GET /imports/imp-1': ok(record),
    })
    renderRoutes(routes, '/imports?type=customers&status=validated&page=2')

    expect(await screen.findByRole('combobox', { name: 'Filter by type' })).toHaveTextContent('Customers')
    const table = await screen.findByRole('table', { name: /imports/i })
    const last = queries[queries.length - 1] ?? new URLSearchParams()
    expect([last.get('type'), last.get('status'), last.get('page')]).toEqual(['customers', 'validated', '2'])

    await user.click(within(table).getByRole('link', { name: 'customers.xlsx' }))
    expect(await screen.findByRole('link', { name: 'Back to imports' })).toHaveAttribute('href', '/imports?type=customers&status=validated&page=2')
  })

  it('ignores an unknown type or status in the URL', async () => {
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(importer()),
      'GET /imports': (_init, url) => {
        queries.push(url.searchParams)
        return paged([record])
      },
    })
    renderRoutes(routes, '/imports?type=toString&status=nope')

    expect(await screen.findByRole('combobox', { name: 'Filter by type' })).toHaveTextContent('All types')
    const last = queries[queries.length - 1] ?? new URLSearchParams()
    expect([last.get('type'), last.get('status')]).toEqual([null, null])
  })

  it('IE-04: an import closed by retention says why', async () => {
    mockApi({
      'GET /auth/me': ok(importer()),
      'GET /imports/imp-1': ok({ ...record, status: 'cancelled', finished_at: '2027-01-20T00:00:00Z', message: 'Not run within 30 days of the check; upload the file again to import it.' }),
      'GET /imports/imp-2': ok({ ...record, id: 'imp-2', status: 'cancelled', finished_at: '2026-12-20T05:00:00Z' }),
    })
    const { router } = renderRoutes(routes, '/imports/imp-1')

    expect(await screen.findByText(/checked but not run in time, so it was closed and its file deleted/)).toBeInTheDocument()
    await router.navigate('/imports/imp-2')
    expect(await screen.findByText('This import was cancelled; nothing was changed.')).toBeInTheDocument()
  })

  it('opened by URL, the back link is the plain history', async () => {
    mockApi({ 'GET /auth/me': ok(importer()), 'GET /imports/imp-1': ok(record) })
    renderRoutes(routes, '/imports/imp-1')

    expect(await screen.findByRole('link', { name: 'Back to imports' })).toHaveAttribute('href', '/imports')
  })
})
