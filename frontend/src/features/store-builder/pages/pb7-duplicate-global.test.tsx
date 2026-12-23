import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import type { GlobalSummary } from '../global-api'

vi.mock('sonner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sonner')>()
  return { ...actual, toast: Object.assign(vi.fn(), { ...actual.toast, success: vi.fn(), error: vi.fn() }) }
})

/*
 * PB7: "Duplicate" on a global section of the start screen — name only (no address), the copy is
 * a new global section for the same place, the editor opens on it, the globals list is refreshed.
 */

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })
const viewer = () => makeCurrentUser({ permissions: ['storefront.view'] })

const promo: GlobalSummary = {
  id: 'g-promo', kind: 'global', key: 'global:g-promo', title: 'Promo strip', schema_version: 1, draft_revision: 3, has_unpublished_changes: false,
  draft_updated_at: '2026-11-11T08:00:00+00:00', path: null, cms_page: null, preview_url: null,
  published: { version_id: 'v-1', number: 1, published_at: '2026-11-10T08:00:00+00:00' },
  context: 'page', usage_count: 1, used_in: [{ id: 'd-eid', title: 'Eid sale', kind: 'page', key: 'landing:eid' }],
}
const copy: GlobalSummary = { ...promo, id: 'g-copy', key: 'global:g-copy', title: 'Promo strip (copy)', published: null, draft_revision: 0, usage_count: 0, used_in: [] }
const editorMocks = {
  'GET /storefront/builder/documents/g-copy': ok({ ...copy, content: { schema_version: 1, sections: [] } }),
  'GET /storefront/builder/elements': ok({ types: [], limits: {}, enums: {} }),
  'GET /storefront/builder/canvas-context': ok({ bootstrap: {}, store_url: null, locales: ['en'] }),
}

beforeEach(() => {
  window.localStorage.clear()
  vi.mocked(toast.success).mockClear()
})

describe('PB7: duplicate a global section', () => {
  it('asks only for a name, posts no address, refreshes the list and opens the copy', async () => {
    const user = userEvent.setup()
    let body: unknown
    let globalsLoads = 0
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/builder/documents': ok([]),
      'GET /storefront/builder/globals': () => {
        globalsLoads += 1
        return ok([promo])
      },
      'POST /storefront/builder/documents/g-promo/duplicate': (init) => {
        body = JSON.parse(String(init.body))
        return { status: 201, ...ok({ document: copy, dropped_elements: [] }) }
      },
      ...editorMocks,
    })
    const { router } = renderRoutes(routes, '/storefront/pages')
    const row = await screen.findByTestId('global-row-g-promo')
    const button = within(row).getByRole('button', { name: 'Duplicate Promo strip' })
    expect(button).toHaveAttribute('title', 'Make a new global section from a copy of this one')
    await user.click(button)

    const dialog = await screen.findByRole('dialog', { name: 'Duplicate “Promo strip”' })
    expect(within(dialog).getByText(/no page shows it yet/)).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Address')).toBeNull()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Promo strip (copy)')
    const loadsBefore = globalsLoads

    await user.click(within(dialog).getByRole('button', { name: 'Duplicate' }))
    await waitFor(() => expect(body).toEqual({ title: 'Promo strip (copy)' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/g-copy'))
    expect(toast.success).toHaveBeenCalledWith('Global section duplicated. You are editing the copy.', undefined)
    await waitFor(() => expect(globalsLoads).toBeGreaterThan(loadsBefore))
  })

  it('viewers get no duplicate button on global sections', async () => {
    mockApi({ 'GET /auth/me': ok(viewer()), 'GET /storefront/builder/documents': ok([]), 'GET /storefront/builder/globals': ok([promo]) })
    renderRoutes(routes, '/storefront/pages')
    const row = await screen.findByTestId('global-row-g-promo')
    expect(within(row).queryByRole('button', { name: /^Duplicate/ })).toBeNull()
  })
})
