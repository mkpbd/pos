import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useParams, type RouteObject } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { PageHeader } from '@/components/common/page-header'
import { setWindowDesigns } from '@/components/common/page-window-designs'
import { resetAdminLocale } from '@/i18n/runtime'
import { envelope, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import type { RenderPageSection } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok } from '@/test/utils'
import type { AppPageDefinition } from '../define-page'
import FramedWindow from '../framed-window'
import { APP_PAGES, appPage } from '../registry'
import { AppCanvas, canvasRoutes } from './app-canvas'

/* U1: the page builder's canvas draws the real Customers page with the draft the editor sends. */

const PAGE = appPage('customers.list')!
const CUSTOMER = { id: 'c-1', code: 'CUS-1', name: 'Rina Akter', phone: '01711-000000', email: null, group: null, credit_limit: '500.00', opening_balance: '0.00', is_active: true, archived_at: null }

const base = { style: {}, hidden: false, schedule: null, translations: {} }
const el = (id: string, type: string, props: Record<string, unknown>) => ({ ...base, id, type, props, visibility: { desktop: true, tablet: true, mobile: true } })
const field = (id: string, more: object = {}) => ({ id, label: '', hidden: false, width: null, ...more })
const sections = (elements: unknown[]) => [{ ...base, id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, columns: [{ id: 'c_page', width: { base: 100 }, style: {}, elements }] }] as unknown as RenderPageSection[]
/** A column the draft does not name stays as the page has it, so the tests hide the others. */
const HIDDEN = ['group', 'credit_limit', 'status'].map((id) => field(id, { hidden: true }))
const DRAFT_PARTS = [
  el('e_header', 'app_part', { part: 'customers.list:header', fields: [field('title', { label: 'Members' }), field('create')] }),
  el('e_text', 'text', { html: '<p>Ask for a phone number.</p>' }),
  el('e_table', 'app_part', { part: 'customers.list:table', fields: [field('phone'), field('customer', { label: 'Member' }), ...HIDDEN, field('actions')] }),
]
const DRAFT = sections(DRAFT_PARTS)

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => undefined
})

afterEach(() => {
  resetAdminLocale()
  document.documentElement.classList.remove('dark')
  document.documentElement.style.colorScheme = ''
  vi.restoreAllMocks()
})

function mount({ of = routes, page = PAGE, at, answers = {} }: { of?: RouteObject[]; page?: AppPageDefinition; at?: string; answers?: Parameters<typeof mockApi>[0] } = {}) {
  const posted: { type: string; [key: string]: unknown }[] = []
  vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
    posted.push(data as { type: string })
  })
  const api = mockApi({
    'GET /auth/me': ok({ ...catalogManager(), app_designs: { 'customers.list': 7 } }),
    'GET /customers': ok([CUSTOMER], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    'GET /customer-groups': ok([]),
    'GET /sales/customer-balances': ok({}),
    ...answers,
  })
  render(<AppCanvas routes={of} page={page} at={at} />)
  const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
  const draw = async (drawn: RenderPageSection[], more: Partial<Extract<ParentMessage, { type: 'render' }>> = {}) => {
    await waitFor(() => expect(posted.some((m) => m.type === 'ready')).toBe(true))
    send({ type: 'init', bootstrap: { store: {}, theme: {} } as never, locale: 'en' })
    send({ type: 'render', sections: drawn, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [], ...more })
  }
  return { posted, send, draw, requests: () => api.mock.calls.map(([input]) => String(input)) }
}

describe('canvas of a window (U5b)', () => {
  afterEach(() => setWindowDesigns(null))

  it('stands on its page as people see it, whose parts are not taken for those of the window', async () => {
    const id = 'window.customers.customer'
    setWindowDesigns({ open: (one) => one === id, draw: (one, content) => (one === id ? <FramedWindow id={one}>{content}</FramedWindow> : content) })
    const behind = sections([...DRAFT_PARTS, el('e_pages', 'app_part', { part: 'customers.list:pagination', fields: [] })])
    const { draw } = mount({
      page: appPage(id)!,
      answers: { 'GET /app-designs/customers.list': ok({ document: { id: 'd-1', key: 'app:customers.list', title: '', version: 7, source: 'published' }, sections: behind, media: {}, data: {} }) },
    })
    await draw(sections(['header', 'form', 'footer'].map((part) => el(`e_${part}`, 'app_part', { part: `${id}:${part}`, fields: [] }))))
    const box = await screen.findByRole('dialog')
    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument()
    await waitFor(() => expect(box.querySelector('[data-b="e_header"] h2')).not.toBeNull())
    expect(document.querySelectorAll('[data-b="e_header"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-b="s_page"]')).toHaveLength(1)
  })
})

describe('canvas of an application page (U1)', () => {
  it('draws the real page and its data by the draft, never the published design', async () => {
    const { draw, requests } = mount()
    await draw(DRAFT)
    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument()
    expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
    expect(screen.getByText('Ask for a phone number.')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['', 'Phone', 'Member', 'Actions'])
    // A part the draft leaves out is not drawn.
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(requests().some((url) => url.includes('/app-designs/'))).toBe(false)

    // The next draft redraws at once, over the same data.
    await draw(sections([el('e_table', 'app_part', { part: 'customers.list:table', fields: [field('customer'), field('phone', { hidden: true }), ...HIDDEN, field('actions')] })]))
    await waitFor(() => expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['', 'Customer', 'Actions']))
    expect(requests().filter((url) => url.includes('/customers?'))).toHaveLength(1)
  })

  it('a click selects the part and the line under it, and runs nothing of the page', async () => {
    const { posted, draw } = mount()
    await draw(DRAFT)
    const button = await screen.findByRole('button', { name: /New customer/ })
    fireEvent.pointerDown(button)
    fireEvent.mouseDown(button)
    fireEvent.click(button)
    await waitFor(() => expect(posted.find((m) => m.type === 'click')).toMatchObject({ id: 'e_header', item: 'create' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(await screen.findByRole('columnheader', { name: 'Phone' }))
    await waitFor(() => expect(posted.filter((m) => m.type === 'click').at(-1)).toMatchObject({ id: 'e_table', item: 'phone' }))
  })

  it('U5: a button that is switched off takes no click, so it is found by its place', async () => {
    const { posted, draw } = mount()
    await draw(DRAFT)
    const button = await screen.findByRole('button', { name: 'New customer' })
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ left: 100, right: 180, top: 10, bottom: 40 } as DOMRect)
    const header = document.querySelector('[data-b="e_header"]')!
    const picked = () => posted.filter((m) => m.type === 'click').at(-1)
    fireEvent.click(header, { clientX: 120, clientY: 20 })
    await waitFor(() => expect(picked()).toMatchObject({ id: 'e_header' }))
    expect(picked()).not.toHaveProperty('item')
    button.style.pointerEvents = 'none'
    fireEvent.click(header, { clientX: 120, clientY: 20 })
    await waitFor(() => expect(picked()).toMatchObject({ id: 'e_header', item: 'create' }))
    fireEvent.click(header, { clientX: 90, clientY: 20 })
    await waitFor(() => expect(picked()).not.toHaveProperty('item'))
    // In a row that is an item too: the button counts, beside it the row.
    const row = button.parentElement!.closest<HTMLElement>('div')!
    row.dataset.builderItem = 'buttons'
    fireEvent.click(row, { clientX: 120, clientY: 20 })
    await waitFor(() => expect(picked()).toMatchObject({ item: 'create' }))
    fireEvent.click(row, { clientX: 90, clientY: 20 })
    await waitFor(() => expect(picked()).toMatchObject({ item: 'buttons' }))
  })

  it('keys go to the editor, not to the page', async () => {
    const { posted, draw } = mount()
    await draw(DRAFT)
    const button = await screen.findByRole('button', { name: /New customer/ })
    const heard = vi.fn()
    button.addEventListener('keydown', heard)
    expect(fireEvent.keyDown(button, { key: 'a' })).toBe(false)
    fireEvent.keyDown(button, { key: 'Delete' })
    expect(heard).not.toHaveBeenCalled()
    await waitFor(() => expect(posted.some((m) => m.type === 'key' && m.key === 'Delete')).toBe(true))
    // Tab still walks the page.
    expect(fireEvent.keyDown(button, { key: 'Tab' })).toBe(true)
  })

  it('shows the language and the dark look the editor asks for, for this window only', async () => {
    window.localStorage.clear()
    const { draw, send } = mount()
    await draw(DRAFT)
    await screen.findByText('Rina Akter')
    send({ type: 'set-locale', locale: 'bn' })
    expect(await screen.findByRole('button', { name: /নতুন/ })).toBeInTheDocument()
    expect(Object.values({ ...window.localStorage })).not.toContain('bn')
    send({ type: 'preview-dark', on: true })
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
    send({ type: 'preview-dark', on: false })
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'))
  })

  it('says what to do while the draft is empty', async () => {
    const { draw } = mount()
    await draw([], { emptyText: 'Nothing on this page yet.' })
    expect(await screen.findByText('Nothing on this page yet.')).toBeInTheDocument()
  })

  it('says so when the page itself fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const Broken = () => {
      throw new Error('boom')
    }
    const { draw } = mount({ of: [{ path: PAGE.route, element: <Broken /> }] })
    await draw(DRAFT)
    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be shown here.')
  })
})

describe('canvas of a page designed as a whole (U2)', () => {
  const One = () => (
    <div>
      <PageHeader title="Suppliers" description="Who you buy from" />
      <p>Record {useParams().supplierId ?? 'none'}</p>
    </div>
  )
  const page = (id: string, ...fields: object[]) => sections([el('e_text', 'text', { html: '<p>Pay on Thursdays.</p>' }), el('e_page', 'app_part', { part: `${id}:page`, fields })])

  it('draws the page with the words of the draft, and selects its title', async () => {
    const { posted, draw } = mount({ of: [{ path: '/suppliers', element: <One /> }], page: appPage('suppliers')! })
    await draw(page('suppliers', field('title', { label: 'Vendors' }), field('description', { hidden: true })))
    fireEvent.click(await screen.findByRole('heading', { name: 'Vendors' }))
    expect(screen.queryByText('Who you buy from')).not.toBeInTheDocument()
    await waitFor(() => expect(posted.find((m) => m.type === 'click')).toMatchObject({ id: 'e_page' }))
    await draw(page('suppliers', field('title'), field('description')))
    expect(await screen.findByRole('heading', { name: 'Suppliers' })).toBeInTheDocument()
    expect(screen.getByText('Who you buy from')).toBeInTheDocument()
  })

  it('shows the record that was chosen; without one, only what is around the page', async () => {
    const one = { of: [{ path: '/suppliers/:supplierId', element: <One /> }], page: appPage('suppliers.supplier')! }
    const { draw } = mount({ ...one, at: '/suppliers/s-9' })
    await draw(page('suppliers.supplier'))
    expect(await screen.findByText('Record s-9')).toBeInTheDocument()
    cleanup()

    for (const at of [undefined, '/sales/s-9', 'https://evil.test/']) {
      const again = mount({ ...one, at })
      await again.draw(page('suppliers.supplier'))
      expect(await screen.findByText(/one record/)).toBeInTheDocument()
      expect(screen.getByText('Pay on Thursdays.')).toBeInTheDocument()
      expect(screen.queryByText(/^Record/)).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('finds the page of the application for every entry', () => {
    for (const { route, id } of APP_PAGES) {
      const own = canvasRoutes(routes, appPage(id)!)[0]!.children!
      const drawn = (own[0]!.children ?? own)[0]!
      expect(drawn.path, id).toBe(route)
      expect(drawn.lazy ?? drawn.element ?? drawn.Component, id).toBeTruthy()
    }
  })
})
