import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Element } from '@/storefront/builder/types'
import { PRODUCT_ELEMENT_TYPES } from '@/storefront/builder/registry'
import { PRODUCT_TYPES, ProductForm } from './product-forms'

/* B22b: the Content tab of the product page blocks. */

const node = (type: string, props: Record<string, unknown> = {}, translations: Record<string, Record<string, string>> = {}) =>
  ({ id: 'e_1', type, props, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations }) as unknown as Element

function setup(element: Element, bangla = false) {
  const onChange = vi.fn()
  const view = render(<ProductForm node={element} onChange={onChange} errors={{}} bangla={bangla} context="product" />)
  const last = () => onChange.mock.lastCall?.[0] as Element & { props: Record<string, unknown> }
  return { onChange, last, view }
}

describe('product block forms (B22b)', () => {
  it('covers every product block type', () => {
    expect([...PRODUCT_TYPES].sort()).toEqual([...PRODUCT_ELEMENT_TYPES].sort())
  })

  it('photos: where the small photos sit, zoom and badges', async () => {
    const user = userEvent.setup()
    const { last } = setup(node('product_gallery', { thumbnails: 'bottom', zoom: true, badges: true }))
    await user.click(screen.getByRole('combobox', { name: 'Small photos' }))
    await user.click(await screen.findByRole('option', { name: 'Left of the photo' }))
    expect(last().props).toMatchObject({ thumbnails: 'left', zoom: true })
    await user.click(screen.getByRole('switch', { name: 'Zoom on the photo' }))
    expect(last().props.zoom).toBe(false)
  })

  it('name: the heading level (H1 by default)', async () => {
    const user = userEvent.setup()
    const { last } = setup(node('product_title', {}))
    expect(screen.getByRole('combobox', { name: 'Heading level' })).toHaveTextContent('Main heading (H1)')
    await user.click(screen.getByRole('combobox', { name: 'Heading level' }))
    await user.click(await screen.findByRole('option', { name: 'Heading 2' }))
    expect(last().props.tag).toBe('h2')
  })

  it('buy: quantity, WhatsApp and a full-width button', async () => {
    const user = userEvent.setup()
    const { last } = setup(node('product_buy', { show_quantity: true, show_whatsapp: true, full_width_button: false }))
    await user.click(screen.getByRole('switch', { name: 'Full-width Add to cart' }))
    expect(last().props).toEqual({ show_quantity: true, show_whatsapp: true, full_width_button: true })
  })

  it('rating and price switches', async () => {
    const user = userEvent.setup()
    const first = setup(node('product_rating', {}))
    await user.click(screen.getByRole('switch', { name: 'Number of reviews' }))
    expect(first.last().props.show_count).toBe(false)
    first.view.unmount()
    const second = setup(node('product_price', {}))
    await user.click(screen.getByRole('switch', { name: 'The saving on a sale' }))
    expect(second.last().props.show_savings).toBe(false)
  })

  it('info: the fields in a fixed order; the last one can’t be unticked', async () => {
    const user = userEvent.setup()
    const { last, view } = setup(node('product_meta', { fields: ['category'] }))
    const box = screen.getByTestId('product-meta-fields')
    expect(within(box).getByRole('checkbox', { name: 'Category' })).toBeDisabled()
    await user.click(within(box).getByRole('checkbox', { name: 'SKU' }))
    expect(last().props.fields).toEqual(['sku', 'category'])
    view.unmount()
    const next = setup(node('product_meta', { fields: ['sku', 'category'] }))
    await user.click(within(screen.getByTestId('product-meta-fields')).getByRole('checkbox', { name: 'Brand' }))
    expect(next.last().props.fields).toEqual(['sku', 'category', 'brand'])
  })

  it('details: tabs, accordion or stacked, and which parts', async () => {
    const user = userEvent.setup()
    const { last } = setup(node('product_details', {}))
    await user.click(screen.getByRole('combobox', { name: 'Layout' }))
    await user.click(await screen.findByRole('option', { name: 'Open and close (accordion)' }))
    expect(last().props.layout).toBe('accordion')
    await user.click(within(screen.getByTestId('product-details-sections')).getByRole('checkbox', { name: 'Questions' }))
    expect(last().props.sections).toEqual(['description', 'specifications', 'reviews'])
  })

  it('related products: an optional title (empty = the standard words) with its Bangla', async () => {
    const user = userEvent.setup()
    const { last } = setup(node('product_related', { title: null }), true)
    const title = screen.getByRole('textbox', { name: 'Title' })
    await user.type(title, 'A')
    expect(last().props.title).toBe('A')
    expect(screen.getByText(/Leave empty to show “You may also like”/)).toBeInTheDocument()
    // The Bangla section (closed until opened) for the title.
    expect(screen.getByRole('region')).toBeInTheDocument()
  })

  it('blocks without options say what they show', () => {
    setup(node('product_breadcrumbs'))
    expect(screen.getByText(/Home › its category › the product/)).toBeInTheDocument()
    expect(screen.getByText(/nothing to set here/)).toBeInTheDocument()
  })
})
