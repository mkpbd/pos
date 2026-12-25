import { useState, type FormEvent, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageFieldset, PageForm, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { Card, CardContent } from '@/components/ui/card'
import { RequireAuth } from '@/features/auth/components/route-guards'
import type { BuilderPage } from '@/storefront/builder/types'
import { catalogManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { AppPage } from './app-page'
import type { AppPageDefinition } from './define-page'
import { shareIn, WHOLE } from './field-grid'
import { designedFields } from './part-view'
import { card, fields, header, needed, part, wordless } from './parts'

/* U5: a page with a form over several parts: what its marks do without a design, and with one. */

const testPage: AppPageDefinition = {
  id: 'test.form',
  title: 'customers.title',
  route: '/test',
  group: 'nav.customers',
  parts: {
    header: header({ save: needed('appDesigns.field.create') }),
    details: card('appDesigns.part.list', fields({ name: needed('appDesigns.field.title'), price: 'appDesigns.field.total', cost: 'appDesigns.field.dates', note: 'appDesigns.field.description', sku: 'appDesigns.field.search' }), { required: true }),
    seo: card('appDesigns.part.summary', fields({ seo_title: 'appDesigns.field.title', counter: wordless('appDesigns.field.total', { help: undefined }) })),
    extra: part('appDesigns.part.note'),
    page: { label: 'appDesigns.part.page', class: 'functional', whole: true },
  },
}
const stored = (...list: Record<string, unknown>[]) => list.map((field) => ({ label: '', hidden: false, width: null, ...field }))
const el = (id: string, ...list: Record<string, unknown>[]) => ({ id: `e_${id}`, type: 'app_part', props: { part: `test.form:${id}`, fields: stored(...list) }, style: {}, translations: {} })
const design = (...elements: unknown[]) =>
  ({ document: { id: 'd', key: 'app:test.form', title: '', version: 1, source: 'published' }, sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements }] }], media: {}, data: {} }) as unknown as BuilderPage

type Values = Record<string, string>
const start: Values = { name: 'Rice', sku: 'R-1', price: '80', cost: '70', note: '', seo_title: 'Best rice', counter: 'x' }

/** As the product editor is built: a form around everything, two columns, rows of inputs in a card. */
function TestForm({ onSave, errors = {}, off }: { onSave: (values: Values) => void; errors?: Values; off?: boolean }) {
  const [values, setValues] = useState(start)
  const input = (name: string) => <input value={values[name]} onChange={(e) => setValues((now) => ({ ...now, [name]: e.target.value }))} />
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSave(values)
  }
  const cards = (
    <PageLayout className="columns">
      <PagePart id="details">
        <Card>
          <CardHead title="Details" description="What it is" />
          <PageFields as={CardContent} className="flex flex-col gap-4">
            <FormField name="name" label="Name" required error={errors.name}>{input('name')}</FormField>
            <PageFields className="grid gap-4 sm:grid-cols-2">
              <FormField name="price" label="Price" hint="With VAT">{input('price')}</FormField>
              <FormField name="cost" label="Cost">{input('cost')}</FormField>
            </PageFields>
            <PageItem id="note">
              {(words, help) => (
                <label className="sm:col-span-2">
                  {words('Note')} {input('note')} {help('Shown to staff')}
                </label>
              )}
            </PageItem>
            <FormField name="sku" label="SKU">{(label) => <input aria-label={label} value={values.sku} onChange={(e) => setValues((now) => ({ ...now, sku: e.target.value }))} />}</FormField>
          </PageFields>
        </Card>
      </PagePart>
      <div className="side">
        <PagePart id="seo">
          <Card>
            <CardHead title="Search engines" />
            <PageFields as={CardContent} className="grid gap-4">
              <FormField name="seo_title" label="Page title" error={errors.seo_title}>{input('seo_title')}</FormField>
              <FormField name="counter" label="Counter" hint="1/300">{input('counter')}</FormField>
            </PageFields>
          </Card>
        </PagePart>
      </div>
    </PageLayout>
  )
  return (
    <PageForm errors={errors} noValidate className="page" onSubmit={submit}>
      <PageHeader title="Product" actions={<PageItem id="save"><button type="submit">Save</button></PageItem>} />
      {off === undefined ? cards : <PageFieldset disabled={off} className="set">{cards}</PageFieldset>}
      <PagePart id="extra">
        <form aria-label="Search" onSubmit={(e) => e.preventDefault()}>
          <input aria-label="Find" />
        </form>
      </PagePart>
    </PageForm>
  )
}

function open(payload: BuilderPage, page: ReactNode) {
  mockApi({ 'GET /auth/me': ok({ ...catalogManager(), app_designs: { 'test.form': 1 } }), 'GET /app-designs/test.form': () => ok(payload) })
  renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <AppPage page={testPage}>{page}</AppPage> }] }], '/test')
  return screen.findByRole('button', { name: 'Save' })
}
const labels = () => screen.getAllByRole('textbox').map((node) => (node as HTMLInputElement).labels?.[0]?.textContent?.trim() || node.getAttribute('aria-label'))
const cell = (name: string) => screen.getByRole('textbox', { name }).closest<HTMLElement>('.b-app-cell')
/** The twelfths of the row it takes, from a phone up. */
const takes = (name: string) => cell(name)!.style.cssText

describe('a page with a form, without a design', () => {
  it('is the page as it was built: the marks add no element, id or attribute', () => {
    const { container } = render(<TestForm onSave={() => {}} off={false} />)
    const page = container.querySelector('form.page')!
    expect(page).not.toHaveAttribute('id')
    expect(page.querySelector(':scope > fieldset.set > .columns > .side')).not.toBeNull()
    expect(container.innerHTML).not.toMatch(/ form=|b-app|class="contents"/)
    expect(container.innerHTML).toContain('<div data-slot="card-header"')
    expect(within(container).getByText('Search engines').parentElement!.children).toHaveLength(1)
    expect(labels()).toEqual(['Name', 'Price', 'Cost', 'Note  Shown to staff', 'SKU', 'Page title', 'Counter', 'Find'])
  })
})

describe('a page with a form, by its design (U5)', () => {
  it('sends the same from wherever its parts stand', async () => {
    const onSave = vi.fn()
    const save = await open(design(el('details', { id: 'note', hidden: true }), el('extra'), el('header')), <TestForm onSave={onSave} />)
    const drawn = screen.getByTestId('app-design')
    expect(drawn).toContainElement(save)
    // The form itself stays where it was; what stands in the design belongs to it, a search form of its own does not.
    const form = document.querySelector<HTMLFormElement>('form.page')!
    expect(drawn).not.toContainElement(form)
    expect((save as HTMLButtonElement).form).toBe(form)
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).form).toBe(form)
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Find' }).form).toBe(screen.getByRole('form', { name: 'Search' }))

    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Brown rice' } })
    fireEvent.click(save)
    // What the design leaves out keeps its value: a whole part (SEO) and one input (the note).
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ ...start, name: 'Brown rice' })
  })

  it('takes in what a part shows later', async () => {
    const Later = () => {
      const [more, setMore] = useState(false)
      return (
        <PageForm errors={{}} className="page">
          <PagePart id="details">
            <button type="button" onClick={() => setMore(true)}>Save</button>
            {more && <input aria-label="Added" />}
          </PagePart>
        </PageForm>
      )
    }
    fireEvent.click(await open(design(el('header'), el('details')), <Later />))
    const added = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Added' })
    await waitFor(() => expect(added.form).toBe(document.querySelector('form.page')))
  })

  it('has the words and help texts of the design', async () => {
    await open(
      design(el('header'), el('details', { id: 'heading', label: 'The product' }, { id: 'intro', hidden: true }, { id: 'name', label: 'Product name', help: 'As on the pack' }, { id: 'price', help: 'What the customer pays' }, { id: 'cost' }, { id: 'note', label: 'Remark', help: 'Never printed' }, { id: 'sku', label: 'Code' }), el('seo', { id: 'intro', label: 'What Google shows' }, { id: 'counter', label: 'No', help: 'No' })),
      <TestForm onSave={() => {}} />,
    )
    expect(screen.getByText('The product')).toHaveAttribute('data-slot', 'card-title')
    expect(screen.queryByText('What it is')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Product name' })).toHaveAccessibleDescription('As on the pack')
    expect(screen.getByRole('textbox', { name: 'Price' })).toHaveAccessibleDescription('What the customer pays')
    expect(screen.getByRole('textbox', { name: /Remark/ }).closest('label')).toHaveTextContent('Remark Never printed')
    // One that names itself says the same as its label.
    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveAttribute('aria-label', 'Code')
    // A text where the page has none, and none in place of a live one.
    expect(screen.getByText('What Google shows')).toHaveAttribute('data-slot', 'card-description')
    expect(screen.getByRole('textbox', { name: 'Counter' })).toHaveAccessibleDescription('1/300')
  })

  it('keeps the rows of the page until an input leaves its row or gets a width', async () => {
    await open(design(el('header'), el('details', { id: 'name' }, { id: 'cost' }, { id: 'price' }, { id: 'note', hidden: true }, { id: 'sku' })), <TestForm onSave={() => {}} />)
    // Cost and price changed places, so the first input of the row is another: a grid.
    expect(labels().slice(0, 4)).toEqual(['Name', 'Cost', 'Price', 'SKU'])
    expect(takes('Cost')).toBe('--b-share: 12; --b-share-sm: 6;')
    expect(takes('Name')).toBe('--b-share: 12;')
    expect(cell('Cost')!.parentElement).toHaveClass('b-app-cells', 'px-(--card-spacing)')
    expect(document.querySelector('.b-app-cells')!.children).toHaveLength(4)
  })

  it('draws the page\'s own rows when only something is left out', async () => {
    await open(design(el('header'), el('details', { id: 'price', hidden: true }, { id: 'cost', hidden: true })), <TestForm onSave={() => {}} />)
    expect(labels()).toEqual(['Name', 'Note  Shown to staff', 'SKU'])
    expect(document.querySelector('.b-app-cells')).toBeNull()
    // The row that is empty now leaves no gap (app-design.css).
    expect(document.querySelectorAll('.b-app-row:empty')).toHaveLength(1)
  })

  it('gives an input the part of the row the design says, on a phone all of it', async () => {
    await open(design(el('header'), el('details', { id: 'sku', span: 'third' }, { id: 'name', span: 'two_thirds' })), <TestForm onSave={() => {}} />)
    expect(labels().slice(0, 3)).toEqual(['SKU', 'Name', 'Price'])
    expect(takes('SKU')).toBe('--b-share: 12; --b-share-sm: 4;')
    expect(takes('Name')).toBe('--b-share: 12; --b-share-sm: 8;')
    expect(takes('Price')).toBe('--b-share: 12; --b-share-sm: 6;')
  })

  it('builds nothing anew when an input comes or goes', async () => {
    // The price is moved and the shelf has a width, but they show only for some kinds.
    const Kinds = () => {
      const [more, setMore] = useState(false)
      return (
        <PagePart id="details">
          <PageFields className="grid gap-4">
            <FormField name="name" label="Name"><input /></FormField>
            <PageFields className="grid gap-4 sm:grid-cols-2">
              {more && <FormField name="price" label="Price"><input /></FormField>}
              <FormField name="cost" label="Cost"><input /></FormField>
            </PageFields>
          </PageFields>
          <button type="button" onClick={() => setMore((now) => !now)}>Save</button>
        </PagePart>
      )
    }
    const save = await open(design(el('header'), el('details', { id: 'name' }, { id: 'cost' }, { id: 'price', span: 'full' })), <Kinds />)
    const typed = screen.getByRole('textbox', { name: 'Cost' })
    fireEvent.click(save)
    expect(labels()).toEqual(['Name', 'Cost', 'Price'])
    expect(screen.getByRole('textbox', { name: 'Cost' })).toBe(typed)
    fireEvent.click(save)
    expect(screen.getByRole('textbox', { name: 'Cost' })).toBe(typed)
  })

  it('shows an input with an error, whatever the design leaves out', async () => {
    await open(design(el('header'), el('details', { id: 'sku', hidden: true })), <TestForm onSave={() => {}} errors={{ 'seo_title.0': 'Too long', seo_title: 'Too long', form: 'Check the form' }} />)
    // Its card is not in the design: it stands below it, in the form.
    const title = screen.getByRole<HTMLInputElement>('textbox', { name: 'Page title' })
    expect(title).toHaveAccessibleDescription('Too long')
    expect(screen.getByTestId('app-design')).not.toContainElement(title)
    expect(title.closest('form')).toHaveClass('page')
    expect(title.closest('.b-app-back')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: 'SKU' })).not.toBeInTheDocument()
  })

  it('shows one input of a card with an error, and never hides what the page needs', async () => {
    await open(design(el('header'), el('details'), el('seo', { id: 'seo_title', hidden: true }, { id: 'counter', hidden: true })), <TestForm onSave={() => {}} errors={{ seo_title: 'Too long' }} />)
    expect(screen.getByRole('textbox', { name: 'Page title' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Counter' })).not.toBeInTheDocument()
    expect(designedFields(testPage.parts.details!, stored({ id: 'name', hidden: true })).find((field) => field.id === 'name')!.hidden).toBe(false)
  })

  /** As react-hook-form does it: a message goes as soon as its input changes. */
  function Corrected({ first = { seo_title: 'Too long' } }: { first?: Values }) {
    const [errors, setErrors] = useState(first)
    return (
      <div onChange={() => setErrors({})}>
        <TestForm onSave={() => {}} errors={errors} />
      </div>
    )
  }

  it('says which parts had an error: one hidden on a device shows there then, and stays (compile-styles.ts)', async () => {
    // The second is a list that is a part of its own.
    await open(design(el('header'), el('details'), el('seo'), el('extra')), <Corrected first={{ seo_title: 'Too long', 'extra.1': 'Too many' }} />)
    const failed = () => [...document.querySelectorAll('[data-failed]')].map((place) => place.closest('[data-b]')!.getAttribute('data-b'))
    expect(failed()).toEqual(['e_seo', 'e_extra'])
    const title = screen.getByRole('textbox', { name: 'Page title' })
    fireEvent.change(title, { target: { value: 'Best r' } })
    expect(title).not.toHaveAccessibleDescription()
    expect(failed()).toEqual(['e_seo', 'e_extra'])
  })

  it.each([
    ['the input', [el('seo', { id: 'seo_title', hidden: true })]],
    ['its card', []],
  ])('keeps an input that came back while it is corrected: the design leaves out %s', async (_, seo) => {
    await open(design(el('header'), el('details'), ...seo), <Corrected />)
    const title = screen.getByRole('textbox', { name: 'Page title' })
    fireEvent.change(title, { target: { value: 'Best r' } })
    expect(title).not.toHaveAccessibleDescription()
    expect(screen.getByRole('textbox', { name: 'Page title' })).toBe(title)
  })

  it('a row of inputs can be the form itself', async () => {
    const onFind = vi.fn((e: FormEvent) => e.preventDefault())
    const Find = () => (
      <>
        <PagePart id="details">
          <PageFields as="form" aria-label="Find" noValidate className="grid sm:grid-cols-2" onSubmit={onFind}>
            <FormField name="name" label="Name"><input /></FormField>
            <FormField name="price" label="Price"><input /></FormField>
            <button type="submit">Save</button>
          </PageFields>
        </PagePart>
      </>
    )
    const { container, unmount } = render(<Find />)
    expect(container.querySelector('form')!.outerHTML).toMatch(/^<form aria-label="Find" novalidate="" class="grid sm:grid-cols-2">/)
    unmount()

    fireEvent.click(await open(design(el('header'), el('details', { id: 'price', span: 'two_thirds' }, { id: 'name' })), <Find />))
    expect(onFind).toHaveBeenCalledOnce()
    const form = screen.getByRole<HTMLFormElement>('form', { name: 'Find' })
    expect(form).toHaveClass('b-app-cells')
    expect(form.noValidate).toBe(true)
    expect(labels()).toEqual(['Price', 'Name'])
  })

  it('switches off what stands in a fieldset, in every part of it', async () => {
    const onSave = vi.fn()
    const save = await open(design(el('header'), el('seo'), el('details')), <TestForm onSave={onSave} off />)
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: 'Page title' })).toBeDisabled()
    // Not what stands outside of it.
    expect(save).toBeEnabled()
  })
})

describe('what a design stores of an input', () => {
  const details = testPage.parts.details!
  it('keeps a help text and a width only where they are set and can be', () => {
    const [name, sku, price] = designedFields(details, stored({ id: 'name', help: 'As on the pack', span: 'half' }, { id: 'sku', help: '', span: 'quarter' }, { id: 'price', help: 7 })).filter((field) => !['heading', 'intro'].includes(field.id))
    expect(name).toEqual({ id: 'name', label: '', hidden: false, width: null, help: 'As on the pack', span: 'half' })
    expect(sku).toEqual({ id: 'sku', label: '', hidden: false, width: null })
    expect(price).toEqual({ id: 'price', label: '', hidden: false, width: null })
    expect(designedFields(testPage.parts.seo!, stored({ id: 'counter', help: 'No', label: 'No' }, { id: 'heading', span: 'half' })).filter((field) => field.id !== 'seo_title')).toEqual([
      { id: 'counter', label: '', hidden: false, width: null },
      { id: 'heading', label: '', hidden: false, width: null },
      { id: 'intro', label: '', hidden: false, width: null },
    ])
  })

  it('reads from the page how much of its row an input takes', () => {
    const at = (row: string, own?: string, count = 2) => shareIn(WHOLE, row, count, own).join(' ')
    expect(at('flex flex-col gap-4')).toBe('12 12 12 12 12')
    expect(at('grid gap-4 sm:grid-cols-2')).toBe('12 6 6 6 6')
    expect(at('grid gap-4 sm:grid-cols-2 lg:grid-cols-3', 'sm:col-span-2')).toBe('12 12 12 8 8')
    expect(at('grid grid-cols-2 gap-3 sm:grid-cols-4')).toBe('6 3 3 3 3')
    expect(at('grid gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,10rem)]')).toBe('12 6 6 6 6')
    expect(at('grid gap-2 sm:grid-cols-3', 'sm:col-span-full')).toBe('12 12 12 12 12')
    expect(at('flex flex-wrap items-end gap-3', undefined, 3)).toBe('4 4 4 4 4')
    expect(at('flex flex-col gap-3 sm:flex-row')).toBe('12 6 6 6 6')
    expect(at('grid gap-6 xl:grid-cols-3')).toBe('12 12 12 12 4')
    // A row in a half of another.
    expect(shareIn([12, 6, 6, 6, 6], 'grid gap-2 sm:grid-cols-2', 2, undefined).join(' ')).toBe('12 3 3 3 3')
  })
})
