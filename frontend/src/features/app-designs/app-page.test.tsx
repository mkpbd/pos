import { use, useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PartViewCtx } from '@/components/common/page-part-context'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RequireAuth } from '@/features/auth/components/route-guards'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { AppPartsCtx } from '@/storefront/builder/app/app-parts'
import type { BuilderPage, RenderElement } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { AppCanvasCtx, AppPage, isComplete } from './app-page'
import { needsOf, type AppPageDefinition } from './define-page'
import { lightGrounds } from './light-grounds'
import { designedFields } from './part-view'

const list = {
  label: 'appDesigns.part.filters',
  class: 'functional',
  required: true,
  was: ['old_list'],
  fields: { a: { label: 'customers.title', required: true }, b: { label: 'customers.title', was: ['bee'], width: true }, c: { label: 'customers.title', words: false } },
} as const
const testPage: AppPageDefinition = {
  id: 'test.page',
  title: 'customers.title',
  route: '/test',
  group: 'nav.customers',
  parts: {
    header: { label: 'appDesigns.part.header', class: 'functional', fields: { title: { label: 'appDesigns.field.title', required: true, fixed: true } } },
    list,
    extra: { label: 'appDesigns.part.tabs', class: 'functional' },
    page: { label: 'appDesigns.part.page', class: 'functional', whole: true, fields: { title: { label: 'appDesigns.field.title', required: true, fixed: true } } },
  },
}
const stored = (...fields: Record<string, unknown>[]) => fields.map((field) => ({ label: '', hidden: false, width: null, ...field }))
const el = (part: string, fields: unknown = []) => ({ id: `e_${part.replaceAll(/\W/g, '')}`, type: 'app_part', props: { part, fields }, style: {}, translations: {} })
const design = (...elements: unknown[]) =>
  ({ document: { id: 'd', key: 'app:test.page', title: '', version: 1, source: 'published' }, sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements }] }], media: {}, data: {} }) as unknown as BuilderPage

/** A page as it was built: its marks, a block its definition does not know, and what stands in no block. */
function TestPage({ children }: { children?: ReactNode }) {
  const [note, setNote] = useState('')
  return (
    <div className="page">
      <PageHeader title="Test page" />
      <PagePart id="list">
        <PageItems className="row">
          <PageItem id="a">{(words) => <button type="button">{words('Add')}</button>}</PageItem>
          <>
            <PageItem id="b">
              <input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
            </PageItem>
            <i>or</i>
          </>
          <PageItem id="new">
            <button type="button">New one</button>
          </PageItem>
        </PageItems>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead column="a">Name</TableHead>
              <TableHead column="b" className="wide">
                Phone
              </TableHead>
              <TableHead column="new">Added later</TableHead>
              <TableHead column="c">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell column="a">Rina</TableCell>
              <TableCell column="b">017</TableCell>
              <TableCell column="new">Today</TableCell>
              <TableCell column="c">Edit</TableCell>
            </TableRow>
            <TableRow>
              <TableCell colSpan={4}>More about Rina</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        {children}
      </PagePart>
      <PagePart id="extra">
        <p>Extra</p>
      </PagePart>
      <PagePart id="unlisted">
        <p>Not in the list of parts</p>
      </PagePart>
      <p>A notice</p>
    </div>
  )
}

afterEach(() => {
  resetAdminLocale()
  vi.restoreAllMocks()
})

describe('a part\'s fields by a design', () => {
  it('reads earlier ids, drops unknown ones, puts missing ones in their usual place and keeps needed ones shown', () => {
    expect(designedFields(list, stored({ id: 'bee', label: 'Bee', width: 90 }, { id: 'gone' }, { id: 'a', hidden: true })).map((field) => [field.id, field.label, field.hidden, field.width])).toEqual([
      ['b', 'Bee', false, 90],
      ['c', '', false, null],
      ['a', '', false, null],
    ])
  })

  it('takes no words for a field without words, no width for one without width, and no broken values', () => {
    expect(designedFields(list, stored({ id: 'a', width: 90 }, { id: 'b', width: 5 }, { id: 'c', label: 'Sea' }, { id: 'b' }, { id: 4 }))).toEqual([
      { id: 'a', label: '', hidden: false, width: null },
      { id: 'b', label: '', hidden: false, width: null },
      { id: 'c', label: '', hidden: false, width: null },
    ])
    for (const broken of [null, 'x', {}, [null, 3]]) expect(designedFields(list, broken).map((field) => field.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('a page and its marks (U4)', () => {
  const me = (app_designs: Record<string, number>) => ok({ ...catalogManager(), app_designs })
  const at = (element: ReactNode) => [{ element: <RequireAuth />, children: [{ path: '*', element }] }]
  function open(payload: BuilderPage | ((url: URL) => BuilderPage), page: ReactNode = <TestPage />) {
    mockApi({ 'GET /auth/me': me({ 'test.page': 1 }), 'GET /app-designs/test.page': (_init: RequestInit, url: URL) => ok(typeof payload === 'function' ? payload(url) : payload) })
    return renderRoutes(at(<AppPage page={testPage}>{page}</AppPage>), '/test')
  }
  const texts = (role: string, within_: HTMLElement = document.body) => within(within_).getAllByRole(role).map((node) => node.textContent)
  const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  it('a mark adds nothing to a page without a design', () => {
    const { container } = render(<TestPage />)
    expect(container.innerHTML).toContain('<div class="row"><button type="button">Add</button><input aria-label="Note" value=""><i>or</i><button type="button">New one</button></div>')
    expect(container.innerHTML).not.toMatch(/column=|data-builder|app-/)
    // Header, row, table, the two other blocks and the notice: nothing around them.
    expect(container.querySelector('.page')!.children).toHaveLength(6)
  })

  it('puts the parts where the design has them; what is in none of them stays below', async () => {
    open(design(el('test.page:extra'), { id: 'e_note', type: 'text', props: { html: '<p>Call first.</p>' }, style: {}, translations: {} }, el('test.page:list')))
    const extra = await screen.findByText('Extra')
    expect(before(extra, screen.getByText('Call first.'))).toBe(true)
    expect(before(screen.getByText('Call first.'), screen.getByRole('table'))).toBe(true)
    const drawn = screen.getByTestId('app-design')
    expect(drawn).toContainElement(extra)
    for (const text of ['Not in the list of parts', 'A notice']) {
      expect(drawn).not.toContainElement(screen.getByText(text))
      expect(before(drawn, screen.getByText(text))).toBe(true)
    }
    // A part the design leaves out is not drawn.
    expect(screen.queryByRole('heading', { name: 'Test page' })).not.toBeInTheDocument()
    expect(document.querySelector('.b-app-nothing')).toBeNull()
  })

  it('has the columns, buttons and inputs as the design says; what it does not know keeps its place', async () => {
    open(design(el('test.page:list', stored({ id: 'c' }, { id: 'b', label: 'Mobile', width: 180 }, { id: 'a', label: 'Add a friend' }))))
    await screen.findByRole('table')
    expect(texts('columnheader')).toEqual(['Actions', 'Mobile', 'Added later', 'Add a friend'])
    expect(texts('cell')).toEqual(['Edit', '017', 'Today', 'Rina', 'More about Rina'])
    expect(screen.getByRole('columnheader', { name: 'Mobile' })).toHaveStyle({ width: '180px' })
    expect(screen.getByRole('columnheader', { name: 'Mobile' })).toHaveClass('wide')
    expect(screen.getByRole('cell', { name: 'More about Rina' })).toHaveAttribute('colspan', '4')
    // The row of buttons: an input inside a fragment too, and a text that is no item.
    expect(Array.from(document.querySelector('.row')!.children, (node) => node.textContent || node.getAttribute('aria-label'))).toEqual(['Note', 'or', 'New one', 'Add a friend'])
  })

  it('leaves out what the design hides, never what the page needs', async () => {
    open(design(el('test.page:list', stored({ id: 'a', hidden: true }, { id: 'b', hidden: true }, { id: 'c', hidden: true }))))
    await screen.findByRole('table')
    expect(texts('columnheader')).toEqual(['Name', 'Added later'])
    expect(texts('cell')).toEqual(['Rina', 'Today', 'More about Rina'])
    expect(screen.queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument()
    expect(texts('button')).toEqual(['Add', 'New one'])
  })

  it('designed as a whole, the page is as it was built, with the words of its head', async () => {
    open(design(el('test.page:page', stored({ id: 'title', label: 'My page' }))))
    expect(await screen.findByRole('heading', { name: 'My page' })).toBeInTheDocument()
    expect(texts('columnheader')).toEqual(['Name', 'Phone', 'Added later', 'Actions'])
    expect(screen.getByText('A notice').parentElement).toHaveClass('page')
    expect(document.querySelector('.page')!.children).toHaveLength(6)
  })

  it('keeps what is typed when the language changes', async () => {
    open((url) => design(el('test.page:header', stored({ id: 'title', label: url.searchParams.get('lang') === 'bn' ? 'আমার পেজ' : 'My page' })), el('test.page:list')))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note' }), { target: { value: 'Rice' } })
    const input = screen.getByRole('textbox', { name: 'Note' })
    await act(() => setAdminLocale('bn', { remember: false }))
    expect(await screen.findByRole('heading', { name: 'আমার পেজ' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Note' })).toBe(input)
    expect(input).toHaveValue('Rice')
  })

  it('draws the original page when a part of the design cannot be drawn', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => {
      if (use(PartViewCtx)) throw new Error('broken')
      return <p>The last line</p>
    }
    open(design(el('test.page:list')), <TestPage><Broken /></TestPage>)
    expect(await screen.findByText('The last line')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Test page' })).toBeInTheDocument()
    expect(screen.queryByTestId('app-design')).not.toBeInTheDocument()
    expect(log.mock.calls.flat().join(' ')).toContain('test.page')
  })

  it('finds a part by its earlier id, and ignores one of another page or that is gone', async () => {
    open(design(el('other.page:list'), el('test.page:old_list'), el('test.page:nowhere')))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('Extra')).not.toBeInTheDocument()
  })

  it('knows whether a design holds what the page needs, inner rows included', () => {
    expect(isComplete(testPage, design(el('test.page:extra')))).toBe(false)
    expect(isComplete(testPage, design({ id: 'r_1', type: 'inner_row', columns: [{ id: 'c_2', elements: [el('test.page:old_list')] }] }))).toBe(true)
    expect(isComplete(testPage, design(el('test.page:page')))).toBe(true)
    // A page that marks no parts has only itself.
    const only: AppPageDefinition = { ...testPage, parts: { page: testPage.parts.page! } }
    expect(needsOf(only, () => false)).toEqual(['page'])
  })

  it('on the canvas every item can be clicked, every tab is open, and a part with nothing to show says so', async () => {
    mockApi({ 'GET /auth/me': me({}) })
    const Drawn = ({ element }: { element: unknown }) => use(AppPartsCtx)!(element as RenderElement)
    const part = (id: string, fields: unknown = []) => <Drawn element={el(`test.page:${id}`, fields)} />
    const page = (
      <Tabs defaultValue="one">
        <PagePart id="header">
          <TabsList>
            <InDesignOrder>
              <PageItem id="title">{(words) => <TabsTrigger value="one">{words('One')}</TabsTrigger>}</PageItem>
              <TabsTrigger value="two">Two</TabsTrigger>
            </InDesignOrder>
          </TabsList>
        </PagePart>
        <TabsContent value="one">
          <TestPage />
        </TabsContent>
        <TabsContent value="two">
          <PagePart id="extra">{null}</PagePart>
          <p>The other tab</p>
        </TabsContent>
      </Tabs>
    )
    const content = (
      <>
        <p>The draft</p>
        {part('list', stored({ id: 'a', label: 'Add a friend' }))}
        {part('extra')}
      </>
    )
    renderRoutes(at(<AppCanvasCtx value={{ page: 'test.page', content }}><AppPage page={testPage}>{page}</AppPage></AppCanvasCtx>), '/test')
    expect(await screen.findByText('The draft')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a friend' })).toHaveAttribute('data-builder-item', 'a'))
    expect(screen.getByRole('columnheader', { name: 'Phone' })).toHaveAttribute('data-builder-item', 'b')
    // Not one the page's definition does not know.
    expect(screen.getByRole('button', { name: 'New one' })).not.toHaveAttribute('data-builder-item')
    expect(screen.getByText('The other tab')).toBeInTheDocument()
    expect(screen.getByText('Tabs: nothing to show right now.')).toHaveClass('b-app-nothing')
  })
})

describe('light grounds in the dark admin', () => {
  it('lists the nodes painted in a light colour of their own', () => {
    const painted = (id: string, color: string) => ({ id, style: { base: { background: { type: 'color', color } } } })
    expect(lightGrounds([{ ...painted('s_1', '#ffffff'), columns: [{ ...painted('c_1', '#101010'), elements: [painted('e_1', '#ffeeaa'), painted('e_2', 'theme:surface'), { id: 'e_3', style: {} }] }] }])).toEqual(['s_1', 'e_1'])
  })
})
