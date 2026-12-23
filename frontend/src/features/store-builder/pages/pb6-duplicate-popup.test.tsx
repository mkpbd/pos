import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import type { DocumentSummary } from '../api'

vi.mock('sonner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sonner')>()
  return { ...actual, toast: Object.assign(vi.fn(), { ...actual.toast, success: vi.fn(), error: vi.fn() }) }
})

/*
 * PB6: "Duplicate" on a popup or bar of the start screen — name only (no address), the copy is a
 * new popup switched off, the editor opens on it; left-out custom HTML is reported.
 */

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })
const viewer = () => makeCurrentUser({ permissions: ['storefront.view'] })

const newsletter: DocumentSummary = {
  id: 'p-news', kind: 'popup', key: 'popup:p-news', title: 'Newsletter', schema_version: 1, draft_revision: 2, has_unpublished_changes: false,
  draft_updated_at: '2026-11-11T08:00:00+00:00', path: null, cms_page: null, active: true, status: 'live',
  published: { version_id: 'v-1', number: 1, published_at: '2026-11-10T08:00:00+00:00' }, preview_url: 'https://shop.test/?preview=draft&popup=p-news',
  popup: { layout: 'modal', trigger: 'on_load', starts_at: null, ends_at: null },
}
const copy: DocumentSummary = { ...newsletter, id: 'p-copy', key: 'popup:p-copy', title: 'Newsletter (copy)', active: false, status: 'draft', published: null, draft_revision: 0 }
const editorMocks = {
  'GET /storefront/builder/documents/p-copy': ok({ ...copy, content: { schema_version: 1, popup: {}, sections: [] } }),
  'GET /storefront/builder/elements': ok({ types: [], limits: {}, enums: {} }),
  'GET /storefront/builder/canvas-context': ok({ bootstrap: {}, store_url: null, locales: ['en'] }),
}

beforeEach(() => {
  window.localStorage.clear()
  vi.mocked(toast.success).mockClear()
})

describe('PB6: duplicate a popup', () => {
  it('asks only for a name, posts no address and opens the copy', async () => {
    const user = userEvent.setup()
    let body: unknown
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/builder/documents': ok([newsletter]),
      'POST /storefront/builder/documents/p-news/duplicate': (init) => {
        body = JSON.parse(String(init.body))
        return { status: 201, ...ok({ document: copy, dropped_elements: [{ type: 'custom_html', count: 1 }] }) }
      },
      ...editorMocks,
    })
    const { router } = renderRoutes(routes, '/storefront/pages')
    const row = await screen.findByTestId('popup-row-p-news')
    const button = within(row).getByRole('button', { name: 'Duplicate Newsletter' })
    expect(button).toHaveAttribute('title', 'Make a new popup from a copy of this one (switched off)')
    await user.click(button)

    const dialog = await screen.findByRole('dialog', { name: 'Duplicate “Newsletter”' })
    expect(within(dialog).getByText(/It is switched off and not published/)).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Address')).toBeNull()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Newsletter (copy)')

    await user.click(within(dialog).getByRole('button', { name: 'Duplicate' }))
    await waitFor(() => expect(body).toEqual({ title: 'Newsletter (copy)' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/p-copy'))
    expect(toast.success).toHaveBeenCalledWith('Popup duplicated. You are editing the copy.', { description: '1 item was left out of the copy (custom HTML).' })
  })

  it('viewers get no duplicate button on popups', async () => {
    mockApi({ 'GET /auth/me': ok(viewer()), 'GET /storefront/builder/documents': ok([newsletter]) })
    renderRoutes(routes, '/storefront/pages')
    const row = await screen.findByTestId('popup-row-p-news')
    expect(within(row).queryByRole('button', { name: /^Duplicate/ })).toBeNull()
  })
})
