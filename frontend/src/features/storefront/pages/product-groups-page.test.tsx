import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useSaveStorefrontSettingsMutation, useSectionsQuery, type HomepageSection, type SectionTypeInfo } from '@/features/storefront/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { createQueryClient } from '@/lib/query-client'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SGP1: Online store → Product groups: the rows of products above the full list of the shop page. */

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'online_catalog.view'] })
const viewer = () => makeCurrentUser({ permissions: ['storefront.view'] })
const defaults = { source: 'featured' as const, category_id: null, limit: 8, view_all_url: null }
const types: SectionTypeInfo[] = [
  { type: 'newsletter', label: 'Newsletter sign-up', description: 'E-mail form.', banner_placement: null, items: null, defaults: { text: null, button_label: 'Subscribe', image_media_id: null, background: '#c2410c', foreground: '#ffffff' } },
  { type: 'product_carousel', label: 'Product carousel', description: 'A row.', banner_placement: null, items: null, defaults },
]
const group = (id: string, overrides: Partial<HomepageSection> = {}): HomepageSection => ({
  id, placement: 'shop', type: 'product_carousel', type_label: 'Product carousel', title: `Group ${id}`, subtitle: null, config: defaults, banner_ids: [], item_ids: [],
  is_enabled: true, starts_at: null, ends_at: null, state: 'live', sort_order: 0, updated_at: null, ...overrides,
})
const standard = [
  group('a', { title: 'Popular products', config: { ...defaults, source: 'best_sellers' } }),
  group('b', { title: 'New arrivals', config: { ...defaults, source: 'new_arrivals' }, is_enabled: false, state: 'disabled' }),
]
const categories = [{ id: 'c-1', name: 'Juices', slug: 'juices', parent_id: null, is_active: true, products_count: 2, children: [] }]
const shopDesign = (published: object | null) => ({ id: 'd-1', kind: 'page', key: 'template:shop', template: 'shop', title: 'Shop', published })

const body = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>

function open(more: Parameters<typeof mockApi>[0] = {}) {
  const fetchMock = mockApi({
    'GET /auth/me': ok(manager()),
    'GET /storefront/homepage-sections/types': ok(types),
    'GET /storefront/homepage-sections': (_init, url) => ok(url.searchParams.get('placement') === 'shop' ? standard : [group('home', { placement: 'home', title: 'Homepage row' })]),
    'GET /storefront/builder/documents': ok([]),
    'GET /categories': ok(categories),
    ...more,
  })
  return { fetchMock, ...renderRoutes(routes, '/storefront/product-groups') }
}

afterEach(() => resetAdminLocale())

describe('product groups of the shop page', () => {
  it('lists the groups of the shop page only, each with where its products come from', async () => {
    open()
    const list = await screen.findByRole('list', { name: 'Product groups on the shop page' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]!).getByText('Popular products')).toBeInTheDocument()
    expect(within(rows[0]!).getByText('Best sellers (last 30 days)')).toBeInTheDocument()
    expect(within(rows[1]!).getByText('Hidden')).toBeInTheDocument()
    expect(screen.queryByText('Homepage row')).toBeNull()
    expect(screen.getByRole('link', { name: 'Open the shop page' })).toHaveAttribute('href', '/shop')
    expect(within(screen.getByRole('navigation', { name: 'Online store sections' })).getByRole('link', { name: 'Product groups' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('looks again after the store settings are saved: the first save creates the standard groups', async () => {
    let saved = false
    mockApi({
      'GET /storefront/homepage-sections': () => ok(saved ? standard : []),
      'PATCH /storefront/settings': () => {
        saved = true
        return ok({})
      },
    })
    const client = createQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const before = renderHook(() => useSectionsQuery('shop'), { wrapper })
    await waitFor(() => expect(before.result.current.data).toEqual([]))
    before.unmount()

    const settings = renderHook(() => useSaveStorefrontSettingsMutation(), { wrapper })
    await settings.result.current.mutateAsync({})

    const after = renderHook(() => useSectionsQuery('shop'), { wrapper })
    await waitFor(() => expect(after.result.current.data).toHaveLength(2))
  })

  it('adds a group of a category, named after it', async () => {
    const user = userEvent.setup()
    let created: Record<string, unknown> | undefined
    open({
      'POST /storefront/homepage-sections': (init) => {
        created = body(init)
        return { status: 201, ...ok(group('c')) }
      },
    })
    // One kind of group: no list of types first.
    await user.click(await screen.findByRole('button', { name: 'Add group' }))
    const dialog = await screen.findByRole('dialog', { name: 'New product group' })
    await user.click(within(dialog).getByRole('button', { name: 'Add group' }))
    expect(await within(dialog).findByText('Enter a title.')).toBeInTheDocument()
    expect(created).toBeUndefined()

    await user.click(within(dialog).getByRole('combobox', { name: 'Products' }))
    await user.click(await screen.findByRole('option', { name: 'Juices' }))
    expect(within(dialog).getByRole('textbox', { name: /^Title/ })).toHaveValue('Juices')
    expect(within(dialog).getByText(/When empty it opens the same products/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add group' }))
    await waitFor(() => expect(created).toMatchObject({ placement: 'shop', type: 'product_carousel', title: 'Juices', config: { source: 'category', category_id: 'c-1', limit: 8, view_all_url: null }, item_ids: [], is_enabled: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('edits, moves, switches off and deletes a group', async () => {
    const user = userEvent.setup()
    const sent: [string, unknown][] = []
    const { fetchMock } = open({
      'PATCH /storefront/homepage-sections/a': (init) => {
        sent.push(['patch', body(init)])
        return ok(standard[0])
      },
      'PUT /storefront/homepage-sections/order': (init) => {
        sent.push(['order', body(init)])
        return ok([standard[1], standard[0]])
      },
      'DELETE /storefront/homepage-sections/b': () => {
        sent.push(['delete', null])
        return { status: 204, body: undefined }
      },
    })
    const lists = () => fetchMock.mock.calls.filter(([input, init]) => String(input).includes('placement=shop') && (init?.method ?? 'GET') === 'GET').length

    await user.click(await screen.findByRole('button', { name: 'Edit Popular products' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit product group' })
    await user.clear(within(dialog).getByRole('textbox', { name: /^Title/ }))
    await user.type(within(dialog).getByRole('textbox', { name: /^Title/ }), 'Best of the month')
    await user.click(within(dialog).getByRole('button', { name: 'Save group' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]![1]).toMatchObject({ title: 'Best of the month', config: { source: 'best_sellers' } })
    // The page of a group never changes, so it is not sent.
    expect(sent[0]![1]).not.toHaveProperty('placement')
    // The saved list is asked for again.
    await waitFor(() => expect(lists()).toBe(2))

    await user.click(await screen.findByRole('button', { name: 'Move Popular products down' }))
    await waitFor(() => expect(sent[1]).toEqual(['order', { ids: ['b', 'a'], placement: 'shop' }]))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Product groups on the shop page' })).getAllByRole('listitem')[0]).toHaveTextContent('New arrivals'))

    await user.click(screen.getByRole('switch', { name: 'Show Popular products' }))
    await waitFor(() => expect(sent[2]).toEqual(['patch', { is_enabled: false }]))
    await user.click(screen.getByRole('button', { name: 'Delete New arrivals' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete this group?' })).getByRole('button', { name: 'Delete group' }))
    await waitFor(() => expect(sent[3]).toEqual(['delete', null]))
  })

  it('says that a published design of the shop page hides the groups', async () => {
    const live = open({ 'GET /storefront/builder/documents': ok([shopDesign({ version: 1 })]) })
    expect(await screen.findByRole('note')).toHaveTextContent('customers do not see these groups')
    live.unmount()

    const draft = open({ 'GET /storefront/builder/documents': ok([shopDesign(null)]) })
    await screen.findByRole('list', { name: 'Product groups on the shop page' })
    expect(screen.queryByRole('note')).toBeNull()
    draft.unmount()

    // It is a hint only: the page does without it.
    open({ 'GET /storefront/builder/documents': fail(403, 'FORBIDDEN', 'No.') })
    await screen.findByRole('list', { name: 'Product groups on the shop page' })
    expect(screen.queryByText('No.')).toBeNull()
  })

  it('is to look at only without the right to manage the store', async () => {
    open({ 'GET /auth/me': ok(viewer()) })
    await screen.findByRole('list', { name: 'Product groups on the shop page' })
    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('speaks Bangla', async () => {
    await setAdminLocale('bn')
    open({ 'GET /storefront/builder/documents': ok([shopDesign({ version: 1 })]), 'GET /storefront/homepage-sections': ok([]) })
    expect(await screen.findByText('শপ পেজে এখনো কোনো পণ্যের গ্রুপ নেই')).toBeInTheDocument()
    await screen.findByRole('note')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    await userEvent.setup().click(screen.getByRole('button', { name: 'গ্রুপ যোগ করুন' }))
    expect(englishLeftovers(screenText(await screen.findByRole('dialog', { name: 'নতুন পণ্যের গ্রুপ' })))).toEqual([])
  })
})
