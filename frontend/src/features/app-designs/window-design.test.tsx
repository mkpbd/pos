import { useState, type ReactNode } from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FormField } from '@/components/common/form-field'
import { PagePart } from '@/components/common/page-part'
import { PagePlacesCtx, PartViewCtx, type PagePlaces, type PartView } from '@/components/common/page-part-context'
import { setWindowDesigns } from '@/components/common/page-window-designs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { RequireAuth } from '@/features/auth/components/route-guards'
import { CatalogRecordDialog } from '@/features/catalog/components/catalog-record-dialog'
import { CustomerDialog } from '@/features/customers/components/customer-dialog'
import type { BuilderPage } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { adminWindows } from './admin-windows'
import { needsOf } from './define-page'
import { appPage } from './registry'

/*
 * U5b: a window opened from a page (a dialog) with a design of its own: what its marks do without
 * one, with one, on the page builder's canvas, and inside a page that has a design itself.
 */

const CUSTOMER = 'window.customers.customer'
const GROUP = 'window.customers.group'

const stored = (...list: Record<string, unknown>[]) => list.map((field) => ({ label: '', hidden: false, width: null, ...field }))
const el = (window: string, id: string, ...list: Record<string, unknown>[]) => ({ id: `e_${id}`, type: 'app_part', props: { part: `${window}:${id}`, fields: stored(...list) }, style: {}, translations: {} })
const design = (window: string, ...elements: unknown[]) =>
  ({ document: { id: 'd', key: `app:${window}`, title: '', version: 1, source: 'published' }, sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements }] }], media: {}, data: {} }) as unknown as BuilderPage
/** The window in its parts, as a new design has it. */
const parts = (window: string, form: Record<string, unknown>[] = [], footer: Record<string, unknown>[] = []) => design(window, el(window, 'header'), el(window, 'form', ...form), el(window, 'footer', ...footer))

function CustomerWindow({ shut = false }: { shut?: boolean }) {
  const [open, setOpen] = useState(!shut)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <CustomerDialog open={open} onOpenChange={setOpen} customer={null} groups={[]} canSetTerms currency="BDT" />
    </>
  )
}

type Sent = Record<string, unknown>

type Shown = { designed?: boolean; at?: string; refuse?: Record<string, string[]>; shut?: boolean }

/** `shut`: the window is on the page, and not open yet. */
function show(window: string, payload: BuilderPage | null, { designed = true, at = '/customers', refuse, shut }: Shown = {}) {
  const sent: Sent[] = []
  const fetchMock = mockApi({
    'GET /auth/me': ok({ ...catalogManager(), app_designs: designed ? { [window]: 1 } : {} }),
    [`GET /app-designs/${window}`]: () => (payload ? ok(payload) : fail(500, 'SERVER_ERROR')),
    'POST /customers': (init) => {
      sent.push(JSON.parse(String(init.body)) as Sent)
      return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok({ id: 'c-1', code: 'CUS-00001', name: 'Salma', group: null })
    },
  })
  // `?original=1` is the page's address, as the browser has it.
  globalThis.window.history.replaceState(null, '', at)
  const { queryClient } = renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <CustomerWindow shut={shut} /> }] }], at)
  const asked = () => fetchMock.mock.calls.filter(([input]) => String(input).includes('/app-designs/')).length
  /** How far the fetching of the window's design is. */
  const fetched = () => queryClient.getQueryCache().findAll({ queryKey: ['app-designs', 'page', window] })[0]?.state.status
  return { sent, asked, fetched }
}

const dialog = () => screen.findByRole('dialog')
const labels = (box: HTMLElement) => [...box.querySelectorAll('label')].map((label) => label.textContent)

beforeEach(() => setWindowDesigns(adminWindows))
afterEach(() => {
  // The tests of the pages run with the designs of windows switched on (test/designed.ts), or not at all.
  setWindowDesigns(process.env.DESIGNED ? adminWindows : null)
  globalThis.window.history.replaceState(null, '', '/')
})

describe('a window without a design', () => {
  it('is the window as it was built: no request, nothing of a design', async () => {
    const { asked } = show(CUSTOMER, null, { designed: false })
    const box = await dialog()
    expect(await within(box).findByRole('textbox', { name: 'Name' })).toHaveFocus()
    expect(box.querySelector('[data-b], .app-design, .app-design-rest, [data-builder-item]')).toBeNull()
    // Its blocks stand in the window itself, as ever.
    expect([...box.children].map((child) => child.getAttribute('data-slot') ?? child.tagName.toLowerCase())).toEqual(['dialog-header', 'p', 'form', 'dialog-footer', 'dialog-close'])
    expect(labels(box)).toEqual(['Name', 'Phone', 'E-mail', 'BIN', 'Date of birth', 'Address', 'Customer group', 'Credit limit (BDT)', 'Opening balance (owed to you)', 'Active', 'Notes'])
    expect(asked()).toBe(0)
  })

  it('is so everywhere the designs of windows are not switched on', async () => {
    setWindowDesigns(null)
    const { asked } = show(CUSTOMER, parts(CUSTOMER))
    const box = await dialog()
    await within(box).findByRole('textbox', { name: 'Name' })
    expect(box.querySelector('[data-b], .app-design')).toBeNull()
    expect(asked()).toBe(0)
  })
})

describe('a window with a design', () => {
  it('has the design’s words, help texts and order, and does without what the design leaves out', async () => {
    show(
      CUSTOMER,
      parts(
        CUSTOMER,
        [{ id: 'phone', label: 'Mobile number', help: 'With the country code', span: 'full' }, { id: 'name', hidden: true }, { id: 'tax_number', hidden: true }],
        [{ id: 'submit', hidden: true }, { id: 'cancel', label: 'Close' }],
      ),
    )
    const box = await dialog()
    await within(box).findByRole('textbox', { name: 'Mobile number' })
    // The name is needed, whatever a design says; the BIN is left out; an input the design does not name
    // stays after the one that is before it in the window (the e-mail after the phone).
    expect(labels(box)).toEqual(['Mobile number', 'E-mail', 'Name', 'Date of birth', 'Address', 'Customer group', 'Credit limit (BDT)', 'Opening balance (owed to you)', 'Active', 'Notes'])
    expect(within(box).getByText('With the country code')).toBeInTheDocument()
    // The phone takes the whole row, the e-mail half of it as in the window; on a phone each all of it.
    const takes = (name: string) => within(box).getByRole('textbox', { name }).closest<HTMLElement>('.b-app-cell')!.style.cssText
    expect(takes('Mobile number')).toBe('--b-share: 12;')
    expect(takes('E-mail')).toBe('--b-share: 12; --b-share-sm: 6;')
    expect(within(box).getByRole('button', { name: 'Create customer' })).toBeInTheDocument()
    expect(within(box).getAllByRole('button', { name: 'Close' })).toHaveLength(2)
    // A title that can say a customer's name keeps its own words.
    expect(within(box).getByRole('heading', { name: 'New customer' })).toBeInTheDocument()
    expect(box.querySelectorAll('.b-app-part')).toHaveLength(3)
  })

  it('sends what the window sends without one', async () => {
    const user = userEvent.setup()
    const { sent } = show(CUSTOMER, parts(CUSTOMER, [{ id: 'notes' }, { id: 'tax_number', hidden: true }, { id: 'credit_limit', hidden: true }]))
    const box = await dialog()
    await user.type(await within(box).findByRole('textbox', { name: 'Name' }), 'Salma')
    await user.click(within(box).getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ name: 'Salma', phone: null, email: null, address: null, tax_number: null, date_of_birth: null, notes: null, customer_group_id: null, credit_limit: null, opening_balance: '0', is_active: true })
  })

  it('shows an input the design leaves out once the server refuses it', async () => {
    const user = userEvent.setup()
    show(CUSTOMER, parts(CUSTOMER, [{ id: 'tax_number', hidden: true }]), { refuse: { tax_number: ['The BIN is not valid.'] } })
    const box = await dialog()
    await user.type(await within(box).findByRole('textbox', { name: 'Name' }), 'Salma')
    expect(within(box).queryByRole('textbox', { name: 'BIN' })).toBeNull()
    await user.click(within(box).getByRole('button', { name: 'Create customer' }))
    expect(await within(box).findByRole('textbox', { name: 'BIN' })).toHaveAttribute('aria-invalid', 'true')
    expect(within(box).getByText('The BIN is not valid.')).toBeInTheDocument()
  })

  it('gives the focus to its first input when that comes after the design', async () => {
    mockApi({ 'GET /auth/me': ok({ ...catalogManager(), app_designs: { [GROUP]: 1 } }), [`GET /app-designs/${GROUP}`]: () => ok(parts(GROUP)) })
    const fields = [{ name: 'name' as const, label: 'Name', type: 'text' as const }, { name: 'description' as const, label: 'Description', type: 'text' as const }]
    const window = <CatalogRecordDialog window={GROUP} open onOpenChange={() => {}} title="New customer group" fields={fields} defaultValues={{ name: '', description: '' }} submitLabel="Create group" isPending={false} onSubmit={async () => {}} />
    renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: window }] }], '/customers')
    const box = await dialog()
    const name = await within(box).findByRole('textbox', { name: 'Name' })
    expect(name.closest('.b-app-part')).not.toBeNull()
    await waitFor(() => expect(name).toHaveFocus())
  })

  it('is the window as it was built when the design cannot be loaded, lacks a part it needs, or `?original=1` asks for it', async () => {
    const first = show(CUSTOMER, null)
    expect(await within(await dialog()).findByRole('textbox', { name: 'BIN' })).toBeInTheDocument()
    expect((await dialog()).querySelector('[data-b]')).toBeNull()
    expect(first.asked()).toBeGreaterThan(0)
  })

  it('… lacks a part it needs', async () => {
    show(CUSTOMER, design(CUSTOMER, el(CUSTOMER, 'header'), el(CUSTOMER, 'form', { id: 'tax_number', hidden: true })))
    expect(await within(await dialog()).findByRole('textbox', { name: 'BIN' })).toBeInTheDocument()
    expect((await dialog()).querySelector('[data-b]')).toBeNull()
  })

  it('… or `?original=1` asks for it', async () => {
    const { asked } = show(CUSTOMER, parts(CUSTOMER, [{ id: 'tax_number', hidden: true }]), { at: '/customers?original=1' })
    expect(await within(await dialog()).findByRole('textbox', { name: 'BIN' })).toBeInTheDocument()
    expect(asked()).toBe(0)
  })

  it('keeps the design it was opened with, and takes the next one when it is opened again', async () => {
    const user = userEvent.setup()
    const { asked } = show(CUSTOMER, parts(CUSTOMER, [{ id: 'phone', label: 'Mobile number' }]))
    await within(await dialog()).findByRole('textbox', { name: 'Mobile number' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await within(await dialog()).findByRole('textbox', { name: 'Mobile number' })
    // A published version never changes: asked for once.
    expect(asked()).toBe(1)
  })
})

describe('a window that is on its page before it opens', () => {
  it('has its design fetched while the page is open, and opens with its inputs at once', async () => {
    const { asked, fetched } = show(CUSTOMER, parts(CUSTOMER, [{ id: 'phone', label: 'Mobile number' }]), { shut: true })
    const open = await screen.findByRole('button', { name: 'Open' })
    await waitFor(() => expect(fetched()).toBe('success'))
    await vi.dynamicImportSettled()
    fireEvent.click(open)
    // Nothing is waited for: no grey lines first.
    const box = screen.getByRole('dialog')
    expect(within(box).getByRole('textbox', { name: 'Mobile number' })).toBeInTheDocument()
    expect(within(box).getByRole('heading', { name: 'New customer' })).toBeInTheDocument()
    expect(box.querySelectorAll('.b-app-part')).toHaveLength(3)
    expect(asked()).toBe(1)
  })

  it('asks for nothing when the window has no published design, or `?original=1` wants it as it was built', async () => {
    const none = show(CUSTOMER, null, { designed: false, shut: true })
    await screen.findByRole('button', { name: 'Open' })
    await vi.dynamicImportSettled()
    expect(none.fetched()).toBeUndefined()
    expect(none.asked()).toBe(0)
  })

  it('… or `?original=1` wants it as it was built', async () => {
    const { asked, fetched } = show(CUSTOMER, parts(CUSTOMER, [{ id: 'tax_number', hidden: true }]), { at: '/customers?original=1', shut: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }))
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: 'BIN' })).toBeInTheDocument()
    expect(fetched()).toBeUndefined()
    expect(asked()).toBe(0)
  })

  it('opens as it was built when the design could not be fetched meanwhile', async () => {
    const { fetched } = show(CUSTOMER, null, { shut: true })
    const open = await screen.findByRole('button', { name: 'Open' })
    await waitFor(() => expect(fetched()).toBe('error'))
    fireEvent.click(open)
    const box = await dialog()
    expect(await within(box).findByRole('textbox', { name: 'BIN' })).toBeInTheDocument()
    expect(box.querySelector('[data-b]')).toBeNull()
  })
})

describe('the definitions of the windows', () => {
  it('each has a header and buttons it cannot do without, and can be designed as a whole', () => {
    for (const id of [CUSTOMER, GROUP]) {
      const window = appPage(id)!
      expect(window.window?.page, id).toBe('customers.list')
      expect(window.route, id).toBe('/customers')
      expect(needsOf(window, () => false), id).toEqual(['header', 'form', 'footer'])
      expect(needsOf(window, (part) => part === 'page'), id).toEqual(['page'])
    }
  })
})

describe('a window and the page it is opened from', () => {
  /** A part of a page with a design that leaves out `name` and has other words for everything. */
  const view: PartView = {
    head: { title: () => 'Design', description: () => null },
    items: (row) => row,
    fields: (row, look) => ({ row, look }),
    words: () => 'Design',
    item: (id, draw) => (id === 'name' || id === 'title' ? null : draw(() => 'Design', () => 'Design')),
    cells: (row) => row,
  }
  const places: PagePlaces = { canvas: false, knows: () => true, at: () => undefined, hidden: new Set(), shows: () => false }

  const inPart = (window: ReactNode) =>
    renderRoutes([{ path: '*', element: <PagePlacesCtx value={places}><PartViewCtx value={view}>{window}</PartViewCtx></PagePlacesCtx> }], '/')

  it('a window without an id is no piece of the page’s part it is drawn in', async () => {
    inPart(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Plain</DialogTitle>
            <DialogDescription>About it</DialogDescription>
          </DialogHeader>
          <PagePart id="form">
            <FormField name="name" label="Name"><input /></FormField>
          </PagePart>
          <DialogFooter><button>Save</button></DialogFooter>
        </DialogContent>
      </Dialog>,
    )
    expect(await screen.findByRole('heading', { name: 'Plain' })).toBeInTheDocument()
    expect(screen.getByText('About it')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    expect(screen.queryByText('Design')).toBeNull()
  })

  it('nor is a side sheet', async () => {
    inPart(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Side</SheetTitle>
          <SheetDescription>More</SheetDescription>
          <PagePart id="form">
            <FormField name="name" label="Other name"><input /></FormField>
          </PagePart>
        </SheetContent>
      </Sheet>,
    )
    expect(await screen.findByRole('heading', { name: 'Side' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Other name' })).toBeInTheDocument()
    expect(screen.queryByText('Design')).toBeNull()
  })
})

describe('a window on the page builder’s canvas', () => {
  it('stands open, shuts nothing off behind it, and its buttons do not close it', async () => {
    setWindowDesigns({ open: (id) => id === CUSTOMER, draw: (_id, content) => content })
    mockApi({ 'GET /auth/me': ok(catalogManager()) })
    renderRoutes(
      [
        {
          element: <RequireAuth />,
          children: [
            {
              path: '*',
              element: (
                <>
                  <button>Behind</button>
                  <CustomerDialog open={false} onOpenChange={() => {}} customer={null} groups={[]} canSetTerms={false} />
                  <Dialog window={GROUP} open={false}>
                    <DialogContent>
                      <DialogTitle>Another window</DialogTitle>
                    </DialogContent>
                  </Dialog>
                </>
              ),
            },
          ],
        },
      ],
      '/customers',
    )
    const box = await dialog()
    expect(within(box).getByRole('heading', { name: 'New customer' })).toBeInTheDocument()
    // Not modal: what is behind it is still there for the editor to click on.
    expect(screen.getByRole('button', { name: 'Behind' })).toBeInTheDocument()
    expect(screen.queryByText('Another window')).toBeNull()
    fireEvent.click(within(box).getByRole('button', { name: 'Cancel' }))
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBe(box)
  })
})
