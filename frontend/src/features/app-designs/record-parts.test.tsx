import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageFieldset, PageForm, PageItem, PageLayout, PagePanel, PagePart } from '@/components/common/page-part'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RequireAuth } from '@/features/auth/components/route-guards'
import type { BuilderPage } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { AppPage } from './app-page'
import type { AppPageDefinition } from './define-page'
import { designedView } from './part-view'
import { card, fields, inPlace, list, needed, part, tabs, values } from './parts'

/* U5: a page of one record (an order, a promotion): its values, its lines with a total, its tabs. */

const testPage: AppPageDefinition = {
  id: 'test.record',
  title: 'customers.title',
  route: '/test',
  group: 'nav.customers',
  parts: {
    tabs: tabs({ details: 'appDesigns.part.list', codes: 'appDesigns.part.note' }, { required: true }),
    details: card('appDesigns.part.summary', values({ supplier: 'appDesigns.field.title', date: 'appDesigns.field.dates', note: 'appDesigns.field.description' })),
    totals: part('appDesigns.part.note', { subtotal: 'appDesigns.field.total', tax: 'appDesigns.field.dates', total: needed('appDesigns.field.title') }),
    terms: part('appDesigns.part.filters', fields({ terms: 'appDesigns.field.title' })),
    lines: list({ heading: inPlace('appDesigns.field.heading'), product: needed('appDesigns.field.title'), quantity: 'appDesigns.field.dates', price: 'appDesigns.field.search', amount: 'appDesigns.field.total' }, { required: undefined }),
    codes: part('appDesigns.part.tabs'),
    page: { label: 'appDesigns.part.page', class: 'functional', whole: true },
  },
}
const el = (id: string, ...fields: Record<string, unknown>[]) => ({ id: `e_${id}`, type: 'app_part', props: { part: `test.record:${id}`, fields: fields.map((field) => ({ label: '', hidden: false, width: null, ...field })) }, style: {}, translations: {} })
const design = (...elements: unknown[]) =>
  ({ document: { id: 'd', key: 'app:test.record', title: '', version: 1, source: 'published' }, sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements }] }], media: {}, data: {} }) as unknown as BuilderPage

function Record({ onSave = () => {} }: { onSave?: (terms: string) => void }) {
  const [tab, setTab] = useState('details')
  const [terms, setTerms] = useState('30 days')
  return (
    <div>
      <PagePart id="tabs">
        <div role="tablist">
          <InDesignOrder>
            {['details', 'codes'].map((id) => <PageItem key={id} id={id}>{(words) => <button role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{words(id)}</button>}</PageItem>)}
          </InDesignOrder>
        </div>
      </PagePart>
      <div role="tabpanel" tabIndex={0} hidden={tab !== 'details'}>
        <PagePanel hidden={tab !== 'details'}>
          <PageForm errors={{}} onSubmit={(e) => { e.preventDefault(); onSave(terms) }}>
            <PageFieldset disabled={false}>
              <legend className="sr-only">Record</legend>
              <PagePart id="details">
                <Card>
                  <CardHead title="Details" />
                  <CardContent>
                    <PageFields as="dl" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <PageItem id="supplier">{(words) => <div><dt>{words('Supplier')}</dt><dd>Rahim Traders</dd></div>}</PageItem>
                      <PageItem id="date">{(words) => <div><dt>{words('Date')}</dt><dd>1 Dec</dd></div>}</PageItem>
                      <PageItem id="note">{(words) => <div className="col-span-2 sm:col-span-3"><dt>{words('Note')}</dt><dd>Careful</dd></div>}</PageItem>
                    </PageFields>
                  </CardContent>
                </Card>
              </PagePart>
              <PagePart id="totals">
                <dl className="grid grid-cols-[1fr_auto]">
                  <InDesignOrder>
                    <PageItem id="subtotal">{(words) => <><dt>{words('Subtotal')}</dt><dd>100</dd></>}</PageItem>
                    <PageItem id="tax">{(words) => <><dt>{words('VAT')}</dt><dd>15</dd></>}</PageItem>
                    <PageItem id="total">{(words) => <><dt>{words('Total')}</dt><dd>115</dd></>}</PageItem>
                  </InDesignOrder>
                </dl>
              </PagePart>
              <PagePart id="terms">
                <PageFields>
                  <FormField name="terms" label="Terms"><input value={terms} onChange={(e) => setTerms(e.target.value)} /></FormField>
                </PageFields>
                <button type="submit">Save</button>
              </PagePart>
              <PagePart id="lines">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="product">Product</TableHead>
                      <TableHead column="quantity">Quantity</TableHead>
                      <TableHead column="price">Price</TableHead>
                      <TableHead column="amount">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell column="product">Rice</TableCell>
                      <TableCell column="quantity">2</TableCell>
                      <TableCell column="price">50</TableCell>
                      <TableCell column="amount">100</TableCell>
                    </TableRow>
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={3} columns={['product', 'quantity', 'price']}>In all</TableCell>
                      <TableCell column="amount">100</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </PagePart>
            </PageFieldset>
          </PageForm>
        </PagePanel>
      </div>
      {tab === 'codes' && <PagePart id="codes"><p>EID10</p></PagePart>}
    </div>
  )
}

async function open(payload: BuilderPage, onSave?: (terms: string) => void, page = <Record onSave={onSave} />) {
  mockApi({ 'GET /auth/me': ok({ ...catalogManager(), app_designs: { 'test.record': 1 } }), 'GET /app-designs/test.record': () => ok(payload) })
  renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <AppPage page={testPage}>{page}</AppPage> }] }], '/test')
  await screen.findByRole('tablist')
  return screen.getByTestId('app-design')
}
/** Each row as it reads, a cell across several columns with their number. */
const rows = () => Array.from(document.querySelectorAll('tr'), (row) => Array.from(row.cells, (cell) => cell.textContent + (cell.colSpan > 1 ? ` ×${cell.colSpan}` : '')).join(' | '))

describe('the page of a record, without a design', () => {
  it('is the page as it was built', () => {
    const { container } = render(<Record />)
    expect(rows().at(-1)).toBe('In all ×3 | 100')
    expect(container.innerHTML).not.toMatch(/columns=|b-app|class="contents"/)
    expect(container.querySelectorAll('fieldset')).toHaveLength(1)
  })
})

describe('the page of a record, by its design (U5)', () => {
  it('a total stands under its column, its words under the others', async () => {
    await open(design(el('tabs'), el('lines')))
    expect(rows()).toEqual(['Product | Quantity | Price | Amount', 'Rice | 2 | 50 | 100', 'In all ×3 | 100'])
  })

  it('also when columns are left out or stand in another order', async () => {
    await open(design(el('tabs'), el('lines', { id: 'product' }, { id: 'amount' }, { id: 'price' }, { id: 'quantity' })))
    expect(rows()).toEqual(['Product | Amount | Price | Quantity', 'Rice | 100 | 50 | 2', ' | 100 | In all ×2'])
  })

  it('and with only one of the others left', async () => {
    await open(design(el('tabs'), el('lines', { id: 'quantity', hidden: true }, { id: 'price', hidden: true }, { id: 'amount' }, { id: 'product' })))
    expect(rows()).toEqual(['Amount | Product', '100 | Rice', '100 | In all'])
  })

  it('a table whose columns are all left out has none', () => {
    const cells = <>{['quantity', 'price'].map((id) => <TableHead key={id} column={id}>{id}</TableHead>)}</>
    const without = (...ids: string[]) => designedView(testPage.parts.lines!, ids.map((id) => ({ id, label: '', hidden: true, width: null })), false).cells(cells)
    const { container, rerender } = render(<table><thead><tr>{without('price')}</tr></thead></table>)
    expect(container.querySelector('tr')).toHaveTextContent(/^quantity$/)
    rerender(<table><thead><tr>{without('price', 'quantity')}</tr></thead></table>)
    expect(container.querySelector('tr')).toBeEmptyDOMElement()
  })

  it('a value takes the part of the row the design says, in a list that stays one', async () => {
    await open(design(el('tabs'), el('details', { id: 'date', label: 'Ordered on', span: 'half' }, { id: 'supplier' }, { id: 'note' })))
    const drawn = [...document.querySelectorAll('dl > div')]
    expect(drawn.map((value) => value.textContent)).toEqual(['Ordered on1 Dec', 'SupplierRahim Traders', 'NoteCareful'])
    // No element of ours between the list and its values, so it reads as one.
    expect(document.querySelectorAll('dl dt')).toHaveLength(3)
    expect(document.querySelectorAll('dl > div > dt')).toHaveLength(3)
    expect(drawn.map((value) => (value as HTMLElement).style.cssText)).toEqual(['--b-share: 12; --b-share-sm: 6;', '--b-share: 6; --b-share-sm: 4;', '--b-share: 12;'])
    expect(drawn[2]).toHaveClass('b-app-cell', 'col-span-2')
  })

  it('a label and its value move and go together', async () => {
    await open(design(el('tabs'), el('totals', { id: 'total', label: 'To pay' }, { id: 'tax', hidden: true }, { id: 'subtotal' })))
    expect(Array.from(document.querySelectorAll('dl > *'), (cell) => cell.textContent)).toEqual(['To pay', '115', 'Subtotal', '100'])
  })

  it('what belongs to a tab goes out of sight with it, and keeps what was typed', async () => {
    const onSave = vi.fn()
    const drawn = await open(design(el('tabs', { id: 'codes', label: 'Coupons' }), el('details'), el('terms'), el('codes')), onSave)
    expect(drawn).not.toHaveTextContent('EID10')
    fireEvent.change(screen.getByRole('textbox', { name: 'Terms' }), { target: { value: 'Cash' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Coupons' }))
    expect(drawn).toHaveTextContent('EID10')
    expect(screen.getByText('Rahim Traders')).not.toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Terms' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'details' }))
    expect(screen.getByText('Rahim Traders')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledExactlyOnceWith('Cash')
  })

  it('what warns shows, also when the design leaves it out', async () => {
    const Warned = () => {
      const [dirty, setDirty] = useState(false)
      return (
        <>
          <PagePart id="tabs"><div role="tablist" /></PagePart>
          <PagePart id="details">
            <PageItem id="note" stays={dirty}><p>{dirty ? 'Save it first' : 'Goes to 12 people'}</p></PageItem>
            <button onClick={() => setDirty(true)}>Type</button>
          </PagePart>
        </>
      )
    }
    await open(design(el('tabs'), el('details', { id: 'note', hidden: true })), undefined, <Warned />)
    expect(screen.queryByText('Goes to 12 people')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Type' }))
    expect(screen.getByText('Save it first')).toBeInTheDocument()
  })

  it('the parts of a layout are dimmed while the next figures load', async () => {
    const Figures = () => {
      const [busy, setBusy] = useState(false)
      return (
        <>
          <PagePart id="tabs"><div role="tablist"><button onClick={() => setBusy((now) => !now)}>Refresh</button></div></PagePart>
          <PageLayout aria-busy={busy} className="figures">
            <PagePart id="details"><p>Values</p></PagePart>
          </PageLayout>
          <PagePart id="terms"><p>Terms</p></PagePart>
        </>
      )
    }
    const { container, unmount } = render(<Figures />)
    expect(container.querySelector('.figures')).toHaveAttribute('aria-busy', 'false')
    unmount()
    await open(design(el('terms'), el('details'), el('tabs')), undefined, <Figures />)
    const place = (words: string) => screen.getByText(words).closest('.b-app-place')
    expect(place('Values')).not.toHaveAttribute('aria-busy')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(place('Values')).toHaveAttribute('aria-busy', 'true')
    expect(place('Values')).toHaveClass('opacity-60')
    // Only what stands in the layout.
    expect(place('Terms')).not.toHaveClass('opacity-60')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(place('Values')).not.toHaveAttribute('aria-busy')
    expect(place('Values')).not.toHaveClass('opacity-60')
  })

  it('a part of a tab keeps the smaller text of a tab, wherever the design puts it', async () => {
    const Tabbed = () => (
      <Tabs defaultValue="details">
        <PagePart id="tabs">
          <TabsList><TabsTrigger value="details">Details</TabsTrigger><TabsTrigger value="codes">Codes</TabsTrigger></TabsList>
        </PagePart>
        <PagePart id="terms"><p>Terms</p></PagePart>
        <TabsContent value="details"><PagePart id="details"><p>Values</p></PagePart></TabsContent>
        <TabsContent value="codes"><PagePart id="codes"><p>EID10</p></PagePart></TabsContent>
      </Tabs>
    )
    await open(design(el('tabs'), el('details'), el('terms'), el('codes')), undefined, <Tabbed />)
    const place = (words: string) => screen.getByText(words).closest('.b-app-place')
    expect(place('Values')).toHaveClass('text-sm')
    expect(place('Terms')).not.toHaveClass('text-sm')
    // The other tab stays shut; on the page itself nothing opens it.
    expect(screen.queryByText('EID10')).not.toBeInTheDocument()
  })
})
