import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { RouteObject } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale } from '@/i18n/runtime'
import { envelope, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import type { RenderPageSection } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok } from '@/test/utils'
import { appPage } from '../registry'
import { AppCanvas } from './app-canvas'

/* U1: the page builder's canvas draws the real Customers page with the draft the editor sends. */

const PAGE = appPage('customers.list')!
const CUSTOMER = { id: 'c-1', code: 'CUS-1', name: 'Rina Akter', phone: '01711-000000', email: null, group: null, credit_limit: '500.00', opening_balance: '0.00', is_active: true, archived_at: null }

const base = { style: {}, hidden: false, schedule: null, translations: {} }
const el = (id: string, type: string, props: Record<string, unknown>) => ({ ...base, id, type, props, visibility: { desktop: true, tablet: true, mobile: true } })
const field = (id: string, more: object = {}) => ({ id, label: '', hidden: false, width: null, ...more })
const sections = (elements: unknown[]) => [{ ...base, id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, columns: [{ id: 'c_page', width: { base: 100 }, style: {}, elements }] }] as unknown as RenderPageSection[]
/** A column the draft does not name stays as the page has it, so the tests hide the others. */
const HIDDEN = ['group', 'credit_limit', 'status'].map((id) => field(id, { hidden: true }))
const DRAFT = sections([
  el('e_header', 'app_part', { part: 'customers.list:header', fields: [field('title', { label: 'Members' }), field('create')] }),
  el('e_text', 'text', { html: '<p>Ask for a phone number.</p>' }),
  el('e_table', 'app_part', { part: 'customers.list:table', fields: [field('phone'), field('customer', { label: 'Member' }), ...HIDDEN, field('actions')] }),
])

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => undefined
})

afterEach(() => {
  resetAdminLocale()
  document.documentElement.classList.remove('dark')
  document.documentElement.style.colorScheme = ''
  vi.restoreAllMocks()
})

function mount(of: RouteObject[] = routes) {
  const posted: { type: string; [key: string]: unknown }[] = []
  vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
    posted.push(data as { type: string })
  })
  const api = mockApi({
    'GET /auth/me': ok({ ...catalogManager(), app_designs: { 'customers.list': 7 } }),
    'GET /customers': ok([CUSTOMER], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    'GET /customer-groups': ok([]),
    'GET /sales/customer-balances': ok({}),
  })
  render(<AppCanvas routes={of} page={PAGE} />)
  const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
  const draw = async (drawn: RenderPageSection[], more: Partial<Extract<ParentMessage, { type: 'render' }>> = {}) => {
    await waitFor(() => expect(posted.some((m) => m.type === 'ready')).toBe(true))
    send({ type: 'init', bootstrap: { store: {}, theme: {} } as never, locale: 'en' })
    send({ type: 'render', sections: drawn, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [], ...more })
  }
  return { posted, send, draw, requests: () => api.mock.calls.map(([input]) => String(input)) }
}

describe('canvas of an application page (U1)', () => {
  it('draws the real page and its data by the draft, never the published design', async () => {
    const { draw, requests } = mount()
    await draw(DRAFT)
    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument()
    expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
    expect(screen.getByText('Ask for a phone number.')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Phone', 'Member', 'Actions'])
    // A part the draft leaves out is not drawn.
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(requests().some((url) => url.includes('/app-designs/'))).toBe(false)

    // The next draft redraws at once, over the same data.
    await draw(sections([el('e_table', 'app_part', { part: 'customers.list:table', fields: [field('customer'), field('phone', { hidden: true }), ...HIDDEN, field('actions')] })]))
    await waitFor(() => expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Customer', 'Actions']))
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
    const { draw } = mount([{ path: PAGE.route, element: <Broken /> }])
    await draw(DRAFT)
    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be shown here.')
  })
})
