import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { appPage } from '@/features/app-designs/registry'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Element } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import type { DocumentDetail } from './api'
import { appPartOf, newPartProps, partEntries } from './app-parts-edit'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { seedFullMode } from './test-helpers'

/*
 * U1: the editor on an admin page (pilot: Customers). The person signed in may design admin pages
 * and has no right to the online store: the fake server refuses, and remembers, every request
 * that is not listed here.
 */

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, ...toasts }) }
})

const customersPage = appPage('customers.list')!
const DOC = '/storefront/builder/documents/doc-1'
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const part = (id: string, page = customersPage) => ({ id: `p_${id}`, type: 'app_part', props: newPartProps(page, id), ...common })
const designOf = (page: typeof customersPage, ...without: string[]): BuilderContent =>
  ({
    schema_version: 1,
    sections: [{ id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, ...common, columns: [{ id: 'c_page', type: 'column', width: { base: 100 }, style: {}, elements: Object.keys(page.parts).filter((id) => id !== 'page' && !without.includes(id)).map((id) => part(id, page)) }] }],
  }) as unknown as BuilderContent
const design = (...without: string[]) => designOf(customersPage, ...without)
const detail = (content: BuilderContent, revision = 1, page = customersPage): DocumentDetail =>
  ({ id: 'doc-1', kind: 'app', key: `app:${page.id}`, title: 'Customers', schema_version: 1, draft_revision: revision, has_unpublished_changes: true, draft_updated_at: null, published: null, path: '/customers', preview_url: null, content }) as DocumentDetail

async function open(content = design(), permissions = ['app_design.manage', 'app_design.publish', 'customers.view'], more: Parameters<typeof mockApi>[0] = {}, page = customersPage) {
  const user = userEvent.setup()
  let saved = content
  const allowed: Parameters<typeof mockApi>[0] = {
    'GET /auth/me': ok({ ...makeCurrentUser({ permissions }), app_designs: {} }),
    [`GET ${DOC}`]: ok(detail(content, 1, page)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    [`POST ${DOC}/presence`]: ok({ viewers: [], lock: null, mine: true, draft_revision: 1, comments: { open: 0, updated_at: null } }),
    [`DELETE ${DOC}/presence`]: { status: 204 },
    [`GET ${DOC}/comments`]: ok([], { counts: { open: 0, resolved: 0 } }),
    [`PUT ${DOC}/draft`]: (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: BuilderContent }
      saved = body.content
      return ok(detail(body.content, body.revision + 1, page))
    },
    'GET /notifications/unread-count': ok({ count: 0 }),
    ...more,
  }
  const refused: string[] = []
  const api = mockApi(allowed)
  const answer = api.getMockImplementation()!
  api.mockImplementation((input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname.replace('/api/v1', '')
    const name = `${init?.method ?? 'GET'} ${path}`
    if (path.startsWith('/sanctum') || Object.hasOwn(allowed, name)) return answer(input, init)
    refused.push(name)
    const { status, body } = fail(403, 'FORBIDDEN')
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
  })
  const { router } = renderRoutes(routes, '/storefront/builder/doc-1')
  const frame = (await screen.findByTestId('builder-canvas')) as HTMLIFrameElement
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
  const fromCanvas = (data: CanvasMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
  fromCanvas({ type: 'ready' })
  fromCanvas({ type: 'rects', nodes: Object.fromEntries(Object.keys(page.parts).map((id, i) => [`p_${id}`, { x: 0, y: i * 100, w: 1366, h: 80 }])), scrollY: 0, height: 900, viewport: { w: 1366, h: 900 } })
  const click = (id: string, item?: string) => fromCanvas({ type: 'click', id, ctrl: false, shift: false, meta: false, ...(item ? { item } : {}) } as CanvasMessage)
  const elements = () => (saved.sections[0] as { columns: { elements: Element[] }[] }).columns[0]!.elements
  const order = () => elements().map((element) => element.id.replace('p_', ''))
  const fields = (id: string) => partEntries(elements().find((element) => element.id === `p_${id}`))
  const placed = () => elements().map((element) => appPartOf(element)?.id)
  const asked = (name: string) => api.mock.calls.filter(([input, init]) => `${init?.method ?? 'GET'} ${new URL(String(input), 'http://localhost').pathname.replace('/api/v1', '')}` === name)
  return { user, frame, click, refused, order, fields, placed, saved: () => saved, asked, address: () => router.state.location.pathname }
}

beforeAll(() => preloadInspectorForms())
beforeEach(() => {
  Object.values(toasts).forEach((fn) => fn.mockReset())
  window.localStorage.clear()
  seedFullMode()
})

describe('the editor on an admin page (U1)', () => {
  it('shows the admin page itself and asks the server for nothing of the store', async () => {
    const { frame, refused, click, user } = await open()
    expect(frame.getAttribute('src')).toMatch(/^\/admin\/.*customers\.list/)
    expect(await screen.findByRole('link', { name: 'Back to page designs' })).toHaveAttribute('href', '/page-designs')
    expect(screen.getByRole('link', { name: /Open the page/ })).toHaveAttribute('href', '/admin/customers')
    // Nothing that belongs to the store: its styles, templates, code, own colours.
    expect(screen.queryByTestId('styles-button')).not.toBeInTheDocument()
    expect(screen.queryByTestId('add-embed')).not.toBeInTheDocument()
    click('p_table')
    for (const tab of ['Style', 'Advanced', 'Content']) await user.click(await screen.findByRole('tab', { name: tab }))
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    expect(refused).toEqual([])
  })

  it('lists the parts of the page: one that is there is found, one that is not is put back', async () => {
    const { user, order } = await open(design('tabs'))
    const parts = await screen.findByRole('region', { name: 'Parts of this page' })
    expect(within(parts).getAllByRole('button').map((button) => button.textContent)).toEqual(['Page title and buttons', 'Tabs', 'Search and filters', 'Customer list', 'Page numbers', 'Customer groups'])
    await user.click(within(parts).getByRole('button', { name: 'Show Customer list on the page' }))
    expect(await screen.findByText('What it shows')).toBeInTheDocument()
    await user.click(within(parts).getByRole('button', { name: 'Add Tabs' }))
    await waitFor(() => expect(order()).toEqual(['header', 'filters', 'table', expect.stringMatching(/^e_/), 'pagination', 'groups']), { timeout: 4000 })
    expect(within(parts).getByRole('button', { name: 'Show Tabs on the page' })).toBeInTheDocument()
  })

  it('takes a part off after asking by its name, and keeps one the page needs', async () => {
    const { user, click, order } = await open()
    click('p_table')
    await user.keyboard('{Delete}')
    expect(toasts.error).toHaveBeenCalledWith('The page needs Customer list, so it cannot be deleted. It can be moved and styled.')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    click('p_tabs')
    await user.keyboard('{Delete}')
    const ask = await screen.findByRole('alertdialog', { name: 'Take “Tabs” off the page?' })
    await user.click(within(ask).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(order()).toEqual(['header', 'filters', 'table', 'pagination', 'groups']), { timeout: 4000 })
  })

  it('opens the column that was clicked: words, width, place, and off the page', async () => {
    const { user, click, fields } = await open()
    click('p_table', 'phone')
    const words = await screen.findByRole('textbox', { name: 'Words' })
    await user.type(words, 'Mobile')
    const width = screen.getByRole('spinbutton', { name: 'Column width' })
    await user.type(width, '2')
    expect(screen.getByText('Enter 40 to 1200, or leave it empty.')).toBeInTheDocument()
    await user.type(width, '20')
    await waitFor(() => expect(fields('table').find((entry) => entry.field.id === 'phone')!.field).toEqual({ id: 'phone', label: 'Mobile', hidden: false, width: 220 }), { timeout: 4000 })

    click('p_table', 'status')
    await user.keyboard('{Delete}')
    await waitFor(() => expect(fields('table').find((entry) => entry.field.id === 'status')!.field.hidden).toBe(true), { timeout: 4000 })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    click('p_table', 'customer')
    await user.keyboard('{Delete}')
    expect(toasts.info).toHaveBeenLastCalledWith('The page needs Customer, so it stays.')
    expect(fields('table').find((entry) => entry.field.id === 'customer')!.field.hidden).toBe(false)
  })

  it('gives an input a help text and another part of its row (U5)', async () => {
    const form = appPage('content.pages.page')!
    const { user, click, fields } = await open(designOf(form), undefined, {}, form)
    const field = (id: string) => fields('text').find((entry) => entry.field.id === id)!.field
    click('p_text', 'title')
    expect(await screen.findByText('The page needs Title, so it stays.')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Help text' }), 'Short and clear')
    await user.click(screen.getByRole('combobox', { name: 'Width' }))
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['As on the page', 'Whole row', 'Half', 'One third', 'Two thirds'])
    await user.click(screen.getByRole('option', { name: 'Half' }))
    await waitFor(() => expect(field('title')).toEqual({ id: 'title', label: '', hidden: false, width: null, help: 'Short and clear', span: 'half' }), { timeout: 4000 })
    // Back to how the page has it: nothing of it stays in the design.
    await user.clear(screen.getByRole('textbox', { name: 'Help text' }))
    await user.click(screen.getByRole('combobox', { name: 'Width' }))
    await user.click(screen.getByRole('option', { name: 'As on the page' }))
    await waitFor(() => expect(field('title').span).toBeUndefined(), { timeout: 4000 })
    expect(field('title').help ?? '').toBe('')
    // The help text of the address is live, so there is none to write (the title's settings are still open).
    click('p_text', 'slug')
    expect(await screen.findByText('The page needs Address, so it stays.')).toBeInTheDocument()
    expect(screen.getAllByRole('textbox', { name: 'Words' })).toHaveLength(2)
    expect(screen.getAllByRole('textbox', { name: 'Help text' })).toHaveLength(1)
    // A button has no width in a row.
    click('p_header', 'save')
    expect(await screen.findByText('The page needs Save page, so it stays.')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Width' })).not.toBeInTheDocument()
  })

  it('says where a part has its data from and which rules apply, to read only (U5)', async () => {
    const form = appPage('content.pages.page')!
    const { user, click } = await open(designOf(form), undefined, {}, form)
    click('p_text')
    const rules = await screen.findByTestId('form-group-rules')
    // Shut until it is asked for.
    expect(within(rules).queryByText(/comes from the page/)).not.toBeInTheDocument()
    await user.click(within(rules).getByRole('button', { name: 'Data and rules' }))
    expect(rules).toHaveTextContent('/content/pages/:pageId')
    expect(rules).toHaveTextContent('The page needs this part, so it always shows.')
    expect(rules).toHaveTextContent('The page needs here: Title, Address, Bangla texts.')
    expect(rules).toHaveTextContent('An input that is left out keeps its value when the form is saved.')
    expect(within(rules).queryAllByRole('textbox')).toEqual([])
    // One it can do without.
    click('p_seo')
    await waitFor(() => expect(screen.getByTestId('form-group-rules')).toHaveTextContent('The page can do without this part.'))
  })

  describe('on a page designed as a whole (U4)', () => {
    const whole = () => {
      const content = design()
      const [section] = content.sections as unknown as { columns: { elements: unknown[] }[] }[]
      section!.columns[0]!.elements = [part('page')]
      return content
    }
    const parts = ['header', 'tabs', 'filters', 'table', 'pagination', 'groups']

    it('takes it apart with one button, and puts it back with Undo', async () => {
      const { user, click, placed } = await open(whole())
      click('p_page')
      await user.click(await screen.findByRole('button', { name: 'Edit each part separately' }))
      expect(toasts.info).toHaveBeenCalledWith(expect.stringContaining('The page is now in parts'))
      await waitFor(() => expect(placed()).toEqual(parts), { timeout: 4000 })
      // Its first part is open, with a list of what it shows.
      expect(await screen.findByText('What it shows')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /^Undo/ }))
      await waitFor(() => expect(placed()).toEqual(['page']), { timeout: 4000 })
    })

    it('takes it apart at the part chosen in the Add panel', async () => {
      const { user, placed } = await open(whole())
      const panel = await screen.findByRole('region', { name: 'Parts of this page' })
      await user.click(within(panel).getByRole('button', { name: 'Take the page apart at Customer list' }))
      await waitFor(() => expect(placed()).toEqual(parts), { timeout: 4000 })
      expect(await screen.findByText('What it shows')).toBeInTheDocument()
      expect(within(panel).getByRole('button', { name: 'Show Customer list on the page' })).toBeInTheDocument()
      expect(within(panel).queryByRole('button', { name: /The page itself/ })).not.toBeInTheDocument()
    })
  })

  it('offers no control that does nothing on an admin page: section width, edge shapes, font', async () => {
    const { user, click } = await open()
    click('s_page')
    expect(await screen.findByText('Columns')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Width' })).not.toBeInTheDocument()
    expect(screen.queryByText(/shape/i)).not.toBeInTheDocument()
    click('p_table')
    await user.click(screen.getByRole('tab', { name: 'Style' }))
    await user.click(await screen.findByRole('button', { name: /^Text style|^Typography|^Text$/ }))
    expect(await screen.findByLabelText('Weight')).toBeInTheDocument()
    expect(screen.queryByLabelText('Font')).not.toBeInTheDocument()
  })

  it('offers no second copy of a part', async () => {
    const { click } = await open()
    click('p_tabs')
    const bar = await screen.findByTestId('mini-toolbar')
    expect(within(bar).getByText('Tabs')).toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: /duplicate/i })).not.toBeInTheDocument()
  })

  describe('another page from here (U4)', () => {
    const { content: _content, ...customers } = detail(design())
    const other = { ...customers, id: 'doc-2', key: 'app:suppliers', title: 'Suppliers' }
    const listed = [
      { page: 'customers.list', title: 'Customers', route: '/customers', document: customers },
      { page: 'suppliers', title: 'Suppliers', route: '/suppliers', document: null },
      { page: 'suppliers.supplier', title: 'One supplier', route: '/suppliers/:supplierId', document: null },
      { page: 'purchasing.orders', title: 'Purchase orders', route: '/purchasing', document: { ...other, id: 'doc-3', published: { version_id: 'v-1', number: 1, published_at: null } } },
    ]
    const more = {
      'GET /app-designs': ok(listed),
      'POST /storefront/builder/documents': ok({ ...other, content: design() }),
      'GET /storefront/builder/documents/doc-2': ok({ ...other, content: design() }),
      'GET /storefront/builder/documents/doc-3': ok({ ...other, id: 'doc-3', content: design() }),
    }

    it('lists the pages by the part of the admin they are in, asked for only when opened', async () => {
      const { user, asked, address } = await open(design(), undefined, more)
      expect(asked('GET /app-designs')).toHaveLength(0)
      await user.click(screen.getByRole('button', { name: 'Go to another page' }))
      const list = await screen.findByRole('listbox', { name: 'Pages that can be designed' })
      const option = (name: RegExp) => within(list).getByRole('option', { name })
      expect(option(/^Customers/)).toHaveAttribute('aria-current', 'page')
      expect(option(/^Purchase orders/)).toHaveTextContent('Published')
      expect(option(/^One supplier/)).toHaveAttribute('aria-disabled', 'true')
      expect(option(/^One supplier/)).toHaveTextContent('Shows one record: open one in the admin first')
      // Found by the part of the admin too, each word anywhere.
      await user.type(screen.getByRole('combobox', { name: 'Pages that can be designed' }), 'purch ord')
      expect(within(list).getAllByRole('option')).toHaveLength(1)
      await user.clear(screen.getByRole('combobox', { name: 'Pages that can be designed' }))
      await user.type(screen.getByRole('combobox', { name: 'Pages that can be designed' }), 'zzz')
      expect(await screen.findByText('No page found')).toBeInTheDocument()
      // The one that is open: nothing to go to.
      await user.clear(screen.getByRole('combobox', { name: 'Pages that can be designed' }))
      await user.click(option(/^Customers/))
      await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Pages that can be designed' })).not.toBeInTheDocument())
      expect(address()).toBe('/storefront/builder/doc-1')
    })

    it('starts the first design of a page, and saves what was changed here first', async () => {
      const { user, click, asked, address, order } = await open(design(), undefined, more)
      click('p_tabs')
      await user.keyboard('{Delete}')
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
      await user.click(screen.getByRole('button', { name: 'Go to another page' }))
      await user.click(await screen.findByRole('option', { name: /^Suppliers/ }))
      await waitFor(() => expect(address()).toBe('/storefront/builder/doc-2'))
      expect(JSON.parse(String(asked('POST /storefront/builder/documents')[0]![1]!.body))).toEqual({ kind: 'app', key: 'app:suppliers', title: 'Suppliers', from: 'starter' })
      expect(asked(`PUT ${DOC}/draft`)).toHaveLength(1)
      expect(order()).toEqual(['header', 'filters', 'table', 'pagination', 'groups'])
    })

    it('finds the admin pages in the command box too', async () => {
      const { user, asked, address, refused } = await open(design(), undefined, more)
      await user.keyboard('{Control>}k{/Control}')
      const box = await screen.findByTestId('command-box')
      await user.type(within(box).getByRole('combobox'), 'purchase orders')
      await user.click(await within(box).findByTestId('command-page:purchasing.orders'))
      await waitFor(() => expect(address()).toBe('/storefront/builder/doc-3'))
      // It has a design: opened, not made again. Nothing of the store was asked for.
      expect(asked('POST /storefront/builder/documents')).toHaveLength(0)
      expect(refused.filter((name) => !name.includes('/doc-3/'))).toEqual([])
    })
  })

  it('lets only someone with the right to publish do so', async () => {
    await open(design(), ['app_design.manage', 'customers.view'])
    expect(screen.queryByRole('button', { name: 'Send for approval' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish' })).toHaveAttribute('aria-disabled', 'true')
  })
})
