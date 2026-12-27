import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale } from '@/i18n/runtime'
import type { BuilderPage } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/*
 * U1: the Customers page drawn by a published design. What it does without one is covered by the
 * page's own tests (customers-page.test.tsx, customers-bangla.test.tsx, ux-cl-customers.test.tsx).
 */

const PAGE = 'customers.list'
const CUSTOMERS = [
  { id: 'c-1', code: 'CUS-1', name: 'Rina Akter', phone: '01711-000000', email: null, group: { id: 'g-1', name: 'Traders', discount_percent: '5.00' }, credit_limit: '500.00', opening_balance: '0.00', is_active: true, archived_at: null },
  { id: 'c-2', code: 'CUS-2', name: 'Kamrul Islam', phone: null, email: null, group: null, credit_limit: '0.00', opening_balance: '0.00', is_active: true, archived_at: null },
]
const GROUPS = [{ id: 'g-1', name: 'Traders', description: null, discount_percent: '5.00', price_level: 'retail', customers_count: 1 }]

type Field = { id: string; label?: string; hidden?: boolean; width?: number }
let next = 0
const el = (type: string, props: Record<string, unknown>) => ({ id: `e_${++next}`, type, props, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} })
const part = (id: string, fields: Field[] = []) => el('app_part', { part: `${PAGE}:${id}`, fields: fields.map((field) => ({ label: '', hidden: false, width: null, ...field })) })
const ALL = ['header', 'tabs', 'filters', 'table', 'pagination', 'groups']

function design(elements: unknown[]): BuilderPage {
  return {
    document: { id: 'doc-1', key: `app:${PAGE}`, title: 'Customers', version: 3, source: 'published' },
    sections: [{ id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, style: {}, hidden: false, schedule: null, translations: {}, columns: [{ id: 'c_page', width: { base: 100 }, style: {}, elements }] }],
    media: {},
    data: {},
    device_order: null,
  } as unknown as BuilderPage
}

type Options = { path?: string; design?: BuilderPage | ReturnType<typeof fail>; permissions?: string[]; locale?: string; appDesigns?: Record<string, number> | null }
function open({ path = '/customers', design: payload, permissions = [], locale, appDesigns = payload ? { [PAGE]: 3 } : {} }: Options = {}) {
  const me = catalogManager()
  const api = mockApi({
    'GET /auth/me': ok({ ...me, user: { ...me.user, ...(locale ? { locale } : {}) }, permissions: [...me.permissions, ...permissions], app_designs: appDesigns }),
    'GET /customers': (_init, url) => ok(CUSTOMERS.filter((c) => c.name.toLowerCase().includes((url.searchParams.get('search') ?? '').toLowerCase())), { pagination: { current_page: Number(url.searchParams.get('page') ?? 1), per_page: 2, total: 4, last_page: 2 } }),
    'GET /customers/duplicates': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
    'GET /customer-groups': ok(GROUPS),
    'GET /sales/customer-balances': ok({ 'c-1': '75.00', 'c-2': '0.00' }),
    [`GET /app-designs/${PAGE}`]: payload && 'sections' in payload ? ok(payload) : (payload ?? fail(404, 'NO_APP_DESIGN')),
  })
  const view = renderRoutes(routes, path)
  const requests = (name: string) => api.mock.calls.map(([input]) => String(input)).filter((url) => url.includes(name))
  return { ...view, requests }
}

const headings = () => screen.getAllByRole('columnheader').map((th) => th.textContent)
/** True when `a` stands before `b` on the page. */
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

afterEach(() => {
  resetAdminLocale()
  vi.restoreAllMocks()
})

describe('Customers page with a design (U1)', () => {
  it('without a published design nothing is asked for and nothing changes', async () => {
    for (const appDesigns of [{}, null, { 'other.page': 1 }]) {
      const { requests, unmount } = open({ appDesigns: appDesigns as Record<string, number> | null })
      expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
      expect(requests('app-designs')).toEqual([])
      expect(screen.queryByTestId('app-design')).not.toBeInTheDocument()
      expect(headings()).toEqual(['', 'Customer', 'Phone', 'Group', 'Credit limit', 'Status', 'Actions'])
      unmount()
    }
  })

  it('draws the parts in the design\'s order with its words, columns, widths and extra content', async () => {
    open({
      permissions: ['sales.view'],
      design: design([
        part('filters', [{ id: 'archived', label: 'Show old ones' }, { id: 'search', label: 'Find a member' }, { id: 'group', hidden: true }]),
        el('notice', { tone: 'info', title: 'Ask for a phone number', text: 'It finds the customer next time.', show_icon: true }),
        part('header', [{ id: 'title', label: 'Members' }, { id: 'description', hidden: true }, { id: 'create', label: 'Add a member' }, { id: 'export' }, { id: 'import', hidden: true }]),
        part('tabs', [{ id: 'groups', label: 'Clubs' }, { id: 'customers', label: 'Everyone' }]),
        part('table', [{ id: 'balance', label: 'Owes', width: 180 }, { id: 'customer', label: 'Member' }, { id: 'phone', hidden: true }, { id: 'group' }, { id: 'credit_limit', hidden: true }, { id: 'status' }, { id: 'actions' }]),
        part('pagination'),
        part('groups'),
      ]),
    })

    const title = await screen.findByRole('heading', { name: 'Members' })
    expect(screen.queryByText(/Registered customers/)).not.toBeInTheDocument()
    expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
    // Order: filters, notice, title, tabs, table.
    const search = screen.getByRole('textbox', { name: 'Find a member' })
    expect(before(search, screen.getByText('Ask for a phone number'))).toBe(true)
    expect(before(screen.getByText('Ask for a phone number'), title)).toBe(true)
    expect(before(title, screen.getByRole('table'))).toBe(true)
    // Inputs, buttons and tabs: moved, renamed, left out.
    expect(before(screen.getByRole('switch', { name: 'Show old ones' }), search)).toBe(true)
    expect(screen.queryByRole('combobox', { name: 'Filter by group' })).not.toBeInTheDocument()
    expect(before(screen.getByRole('button', { name: 'Add a member' }), screen.getByRole('button', { name: 'Export' }))).toBe(true)
    expect(screen.queryByRole('link', { name: 'Import customers' })).not.toBeInTheDocument()
    // "Duplicates" (CU1c) is younger than this design: it stands where it belongs, after the groups.
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Clubs', 'Duplicates', 'Everyone'])
    // Columns: heading and cells move together.
    expect(headings()).toEqual(['', 'Owes', 'Member', 'Group', 'Status', 'Actions'])
    expect(screen.getByRole('columnheader', { name: 'Owes' })).toHaveStyle({ width: '180px' })
    await waitFor(() => expect(within(screen.getByRole('row', { name: /Rina Akter/ })).getAllByRole('cell')[1]).toHaveTextContent('BDT 75.00'))
    // Nothing of the editor on the live page.
    expect(document.querySelector('[data-builder-item]')).toBeNull()
  })

  it('a design made before the Duplicates tab still opens it (CU1c)', async () => {
    const user = userEvent.setup()
    const { requests } = open({ design: design([part('header'), part('tabs', [{ id: 'customers' }, { id: 'groups' }]), part('table'), part('pagination'), part('groups')]) })
    await user.click(await screen.findByRole('tab', { name: 'Duplicates' }))
    expect(await screen.findByText('No duplicates found')).toBeInTheDocument()
    expect(requests('/customers/duplicates')).toHaveLength(1)
  })

  it('search, paging, tabs, dialogs and rights work on the designed page', async () => {
    const user = userEvent.setup()
    const { router, requests } = open({ design: design(ALL.map((id) => part(id))) })
    expect(await screen.findByText('Kamrul Islam')).toBeInTheDocument()
    // No right to see balances: no column, whatever the design knows.
    expect(headings()).toEqual(['', 'Customer', 'Phone', 'Group', 'Credit limit', 'Status', 'Actions'])

    await user.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(requests('/customers?').at(-1)).toContain('page=2'))

    await user.type(screen.getByRole('textbox', { name: 'Search customers' }), 'rina')
    await waitFor(() => expect(screen.queryByText('Kamrul Islam')).not.toBeInTheDocument())
    expect(router.state.location.search).toBe('?search=rina')
    expect(screen.getByRole('textbox', { name: 'Search customers' })).toHaveFocus()

    await user.click(screen.getByRole('tab', { name: 'Groups' }))
    expect(await screen.findByText('Traders')).toBeInTheDocument()
    expect(screen.queryByText('Rina Akter')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Search customers' })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Customers' }))
    expect(screen.getByRole('textbox', { name: 'Search customers' })).toHaveValue('rina')
    await user.click(screen.getByRole('button', { name: 'New customer' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('a column or button the design does not know yet shows in its usual place', async () => {
    open({ design: design([part('header'), part('tabs'), part('table', [{ id: 'status' }, { id: 'customer', label: 'Member' }, { id: 'long_gone' }]), part('pagination')]) })
    expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
    expect(headings()).toEqual(['', 'Status', 'Actions', 'Member', 'Phone', 'Group', 'Credit limit'])
    expect(screen.getByRole('button', { name: 'New customer' })).toBeInTheDocument()
  })

  it('shows the original page when the design cannot be loaded, or lacks a needed part', async () => {
    for (const payload of [fail(404, 'NO_APP_DESIGN'), design([part('header'), part('pagination')]), { ...design([]), sections: null } as unknown as BuilderPage]) {
      const { unmount } = open({ design: payload })
      expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Customers' })).toBeInTheDocument()
      expect(screen.queryByTestId('app-design')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('?original=1 shows the original page', async () => {
    const { requests } = open({ path: '/customers?original=1', design: design([part('header', [{ id: 'title', label: 'Members' }]), part('tabs'), part('table'), part('pagination')]) })
    expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Customers' })).toBeInTheDocument()
    expect(requests('app-designs')).toEqual([])
  })

  it('asks for the design in the language of the user; words the design leaves alone are the page\'s own', async () => {
    const { requests } = open({ locale: 'bn', design: design([part('header', [{ id: 'title', label: 'সদস্য' }]), part('tabs'), part('table'), part('pagination')]) })
    expect(await screen.findByRole('heading', { name: 'সদস্য' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'নতুন কাস্টমার' })).toBeInTheDocument()
    await waitFor(() => expect(requests('app-designs').at(-1)).toContain('lang=bn'))
  })
})
