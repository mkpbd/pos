import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import type { DocumentSummary } from '../api'
import { copyAddress } from './page-helpers'

vi.mock('sonner', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sonner')>()
  return { ...actual, toast: Object.assign(vi.fn(), { ...actual.toast, success: vi.fn(), error: vi.fn() }) }
})

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })
const viewer = () => makeCurrentUser({ permissions: ['storefront.view'] })

const home: DocumentSummary = {
  id: 'd-home', kind: 'page', key: 'home', title: 'Home', schema_version: 1, draft_revision: 4, has_unpublished_changes: false,
  draft_updated_at: '2026-11-11T08:00:00+00:00', published: { version_id: 'v-3', number: 3, published_at: '2026-11-10T08:00:00+00:00' },
  path: '/', preview_url: 'https://shop.test/?preview=draft',
}
const landing: DocumentSummary = {
  ...home, id: 'd-eid', key: 'landing:eid-sale', title: 'Eid sale', published: null, path: '/p/eid-sale', preview_url: 'https://shop.test/p/eid-sale?preview=draft',
}
const copy: DocumentSummary = { ...landing, id: 'd-copy', key: 'landing:eid-sale-copy', title: 'Eid sale (copy)', draft_revision: 0, path: '/p/eid-sale-copy' }
const editorMocks = {
  'GET /storefront/builder/documents/d-copy': ok({ ...copy, content: { schema_version: 1, sections: [] } }),
  'GET /storefront/builder/elements': ok({ types: [], limits: {}, enums: {} }),
  'GET /storefront/builder/canvas-context': ok({ bootstrap: {}, store_url: null, locales: ['en'] }),
}

beforeEach(() => {
  window.localStorage.clear()
  vi.mocked(toast.success).mockClear()
})

describe('PB1: duplicate a page', () => {
  it('suggests "<name> (copy)" and "<address>-copy", posts them and opens the copy in the editor', async () => {
    const user = userEvent.setup()
    let body: unknown
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/builder/documents': ok([home, landing]),
      'POST /storefront/builder/documents/d-eid/duplicate': (init) => {
        body = JSON.parse(String(init.body))
        return { status: 201, ...ok({ document: copy, dropped_elements: [] }) }
      },
      ...editorMocks,
    })
    const { router } = renderRoutes(routes, '/storefront/pages')
    const row = await screen.findByTestId('page-row-landing:eid-sale')
    await user.click(within(row).getByRole('button', { name: 'Duplicate Eid sale' }))

    const dialog = await screen.findByRole('dialog', { name: 'Duplicate “Eid sale”' })
    expect(within(dialog).getByLabelText('Page name')).toHaveValue('Eid sale (copy)')
    expect(within(dialog).getByLabelText('Address')).toHaveValue('eid-sale-copy')
    expect(within(dialog).getByText('/p/eid-sale-copy')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Duplicate' }))
    await waitFor(() => expect(body).toEqual({ title: 'Eid sale (copy)', key: 'landing:eid-sale-copy' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/d-copy'))
    expect(toast.success).toHaveBeenCalledWith('Page duplicated. You are editing the copy.', undefined)
  })

  it('the home page can be duplicated too; a taken address and left-out items are reported', async () => {
    const user = userEvent.setup()
    let calls = 0
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/builder/documents': ok([home]),
      'POST /storefront/builder/documents/d-home/duplicate': (init) => {
        calls += 1
        const { key } = JSON.parse(String(init.body)) as { key: string }
        return key === 'landing:home-copy'
          ? fail(409, 'DOCUMENT_EXISTS', 'Exists')
          : { status: 201, ...ok({ document: copy, dropped_elements: [{ type: 'custom_html', count: 2 }] }) }
      },
      ...editorMocks,
    })
    renderRoutes(routes, '/storefront/pages')
    await user.click(await screen.findByRole('button', { name: 'Duplicate Home' }))
    const dialog = await screen.findByRole('dialog')
    const address = within(dialog).getByLabelText('Address')
    expect(address).toHaveValue('home-copy')

    await user.click(within(dialog).getByRole('button', { name: 'Duplicate' }))
    expect(await within(dialog).findByText(/already exists/)).toBeInTheDocument()

    await user.clear(address)
    await user.click(within(dialog).getByRole('button', { name: 'Duplicate' }))
    expect(within(dialog).getByText('Enter an address for the page.')).toBeInTheDocument()
    expect(calls).toBe(1)

    await user.type(address, 'home-test')
    await user.click(within(dialog).getByRole('button', { name: 'Duplicate' }))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Page duplicated. You are editing the copy.', {
        description: '2 items were left out of the copy (custom HTML or parts a campaign page cannot hold).',
      }),
    )
  })

  it('viewers get no duplicate button', async () => {
    mockApi({ 'GET /auth/me': ok(viewer()), 'GET /storefront/builder/documents': ok([home, landing]) })
    renderRoutes(routes, '/storefront/pages')
    expect(await screen.findByText('Eid sale')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Duplicate/ })).toBeNull()
  })

  it('makes the suggested address from the source', () => {
    expect(copyAddress({ key: 'home', title: 'Home' })).toBe('home-copy')
    expect(copyAddress({ key: 'landing:eid', title: 'x' })).toBe('eid-copy')
    expect(copyAddress({ key: 'cms:0f0e', title: 'About Us' })).toBe('about-us-copy')
    expect(copyAddress({ key: 'cms:0f0e', title: 'আমাদের কথা' })).toBe('page-copy')
    expect(copyAddress({ key: `landing:${'a'.repeat(60)}`, title: 'x' })).toHaveLength(60)
  })
})
