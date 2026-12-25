import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageHeader } from '@/components/common/page-header'
import { authKeys } from '@/features/auth/api'
import { RequireAuth } from '@/features/auth/components/route-guards'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import type { CurrentUser } from '@/features/auth/types'
import { catalogManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { DesignFrame } from './design-frame'
import { FRAME_PAGES } from './frames'

/* U2: a page designed as a whole: the page itself, with the design's words, and what the design adds around it. */

const field = (id: string, more: object = {}) => ({ id, label: '', hidden: false, width: null, ...more })
const text = (html: string) => ({ id: 'e_note', type: 'text', props: { html }, style: {}, translations: {} })
const itself = (page: string, ...fields: object[]) => ({ id: 'e_page', type: 'app_part', props: { part: `${page}:page`, fields }, style: {}, translations: {} })
const design = (page: string, ...elements: object[]) => ({
  document: { id: 'd', key: `app:${page}`, title: '', version: 1, source: 'published' },
  sections: [{ id: 's_1', type: 'section', props: { layout: 'full-bleed' }, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements }] }],
  media: {},
  data: {},
})

let queryClient: ReturnType<typeof useQueryClient>
let opened = 0
type Answer = ReturnType<typeof ok>

function Suppliers() {
  queryClient = useQueryClient()
  return (
    <div>
      <PageHeader title="Suppliers" description="Who you buy from" actions={<button type="button">New supplier</button>} />
      <input aria-label="Name" />
      <Link to="/suppliers/s-1">Rahim Traders</Link>
    </div>
  )
}

function Supplier() {
  const { supplierId } = useParams()
  return (
    <div>
      <h1>{`Supplier ${supplierId}`}</h1>
      <Link to="/suppliers">All suppliers</Link>
    </div>
  )
}

const page = (id: string, path: string, element: React.ReactNode) => ({ element: <DesignFrame page={id} />, children: [{ path, element }] })

function open(path: string, app_designs: Record<string, number> | null, designs: Record<string, Answer | ((url: URL) => Answer)> = {}) {
  opened = 0
  const api = mockApi({
    'GET /auth/me': ok({ ...catalogManager(), app_designs }),
    ...Object.fromEntries(Object.entries(designs).map(([id, answer]) => [`GET /app-designs/${id}`, (_init: RequestInit, url: URL) => {
      opened++
      return typeof answer === 'function' ? answer(url) : answer
    }])),
  })
  renderRoutes([{ element: <RequireAuth />, children: [page('suppliers', '/suppliers', <Suppliers />), page('suppliers.supplier', '/suppliers/:supplierId', <Supplier />)] }], path)
  return api
}

/** The signed-in user as the next look at the server has it: another design went live, or left. */
const nowPublished = (app_designs: Record<string, number>) => act(() => queryClient.setQueryData<CurrentUser>(authKeys.me, (me) => ({ ...me!, app_designs })))

afterEach(() => vi.restoreAllMocks())

describe('a page designed as a whole (U2)', () => {
  it('is only the page without a design: no request, no wrapper', async () => {
    const api = open('/suppliers', {})
    expect(await screen.findByRole('heading', { name: 'Suppliers' })).toBeInTheDocument()
    expect(screen.getByText('Who you buy from')).toBeInTheDocument()
    expect(screen.queryByTestId('app-design')).not.toBeInTheDocument()
    expect(api.mock.calls.some(([input]) => String(input).includes('app-designs'))).toBe(false)
  })

  it('has the words of its design, and what the design puts around it', async () => {
    open('/suppliers', { suppliers: 1 }, { suppliers: ok(design('suppliers', text('<p>Pay on Thursdays.</p>'), itself('suppliers', field('title', { label: 'Vendors' }), field('description', { hidden: true })))) })
    expect(await screen.findByRole('heading', { name: 'Vendors' })).toBeInTheDocument()
    expect(screen.queryByText('Who you buy from')).not.toBeInTheDocument()
    expect(screen.getByText('Pay on Thursdays.').compareDocumentPosition(screen.getByRole('heading', { name: 'Vendors' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(screen.getByRole('button', { name: 'New supplier' })).toBeInTheDocument()
  })

  it('keeps a title made of live data', async () => {
    open('/suppliers/s-1', { 'suppliers.supplier': 2 }, { 'suppliers.supplier': ok(design('suppliers.supplier', text('<p>Call first.</p>'), itself('suppliers.supplier', field('title', { label: 'Vendor' })))) })
    expect(await screen.findByText('Call first.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Supplier s-1' })).toBeInTheDocument()
  })

  it('keeps what is typed when a design goes live meanwhile', async () => {
    open('/suppliers', {}, { suppliers: ok(design('suppliers', text('<p>Pay on Thursdays.</p>'), itself('suppliers'))) })
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Karim & Sons' } })
    nowPublished({ suppliers: 1 })
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Karim & Sons')
    expect(screen.queryByText('Pay on Thursdays.')).not.toBeInTheDocument()

    // Opened again, it shows.
    fireEvent.click(screen.getByRole('link', { name: 'Rahim Traders' }))
    fireEvent.click(await screen.findByRole('link', { name: 'All suppliers' }))
    expect(await screen.findByText('Pay on Thursdays.')).toBeInTheDocument()
  })

  it('holds the design it was opened with', async () => {
    open('/suppliers', { suppliers: 1 }, { suppliers: ok(design('suppliers', text('<p>Pay on Thursdays.</p>'), itself('suppliers'))) })
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Karim & Sons' } })
    nowPublished({ suppliers: 2 })
    nowPublished({})
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Karim & Sons')
    expect(screen.getByText('Pay on Thursdays.')).toBeInTheDocument()
    expect(opened).toBe(1)
  })

  it('keeps what is typed when the language changes', async () => {
    const say = (words: string) => ok(design('suppliers', text(words), itself('suppliers', field('title', { label: words }))))
    open('/suppliers', { suppliers: 1 }, { suppliers: (url: URL) => say(url.searchParams.get('lang') === 'bn' ? 'বৃহস্পতিবার' : 'Thursday') })
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Karim & Sons' } })
    await act(() => setAdminLocale('bn', { remember: false }))
    expect(await screen.findByRole('heading', { name: 'বৃহস্পতিবার' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Karim & Sons')
    act(() => resetAdminLocale())
  })

  it('shows the page as it was built on request', async () => {
    open('/suppliers?original=1', { suppliers: 1 }, { suppliers: ok(design('suppliers', text('<p>Pay on Thursdays.</p>'), itself('suppliers'))) })
    expect(await screen.findByRole('heading', { name: 'Suppliers' })).toBeInTheDocument()
    expect(opened).toBe(0)
  })

  it.each([
    ['cannot be loaded', fail(500, 'SERVER_ERROR')],
    ['lacks the page itself', ok(design('suppliers', text('<p>Pay on Thursdays.</p>')))],
  ])('shows the page as it was built when its design %s', async (_when, answer) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    open('/suppliers', { suppliers: 1 }, { suppliers: answer })
    await waitFor(() => expect(screen.getByText('Who you buy from')).toBeInTheDocument(), { timeout: 3000 })
    expect(screen.queryByText('Pay on Thursdays.')).not.toBeInTheDocument()
  })
})

describe('the pages designed as a whole', () => {
  it('are named in both languages, once in their group', () => {
    const names = FRAME_PAGES.map((entry) => `${entry.group} ${typeof entry.title === 'string' ? entry.title : entry.title.en}`)
    expect(new Set(names).size).toBe(names.length)
    for (const { title } of FRAME_PAGES) {
      if (typeof title === 'string') continue
      expect(title.en).not.toBe('')
      expect(title.bn).toMatch(/[ঀ-৿]/)
    }
  })
})
