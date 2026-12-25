import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { LISTING_PART_TYPES } from '@/storefront/builder/templates/listing-parts'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { ELEMENT_HINTS, ELEMENT_ICONS } from './catalogue'
import { allowedIn } from './document-kind'
import { Inspector, type BuilderNode, type ElementsMetadata } from './inspector'
import { buildElement } from './inspector/create-element'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { validateNode } from './inspector/validate'
import { openProductListing, splitProductListing } from './listing-parts-edit'
import { runPageCheck } from './page-check'
import { coreInsertRefusal, elementsOfType, hiddenMainNodes } from './store-page-core'
import { findNode } from './tree'

beforeAll(() => preloadInspectorForms())

/* LP1 editor: a listing page's one product listing taken apart into its parts, what a design may hold and the parts' forms. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
type Loose = { id: string; type: string; hidden: boolean; style: unknown; props: Record<string, unknown>; columns?: Column[] }

const node = (type: string, props: Record<string, unknown> = {}, id = `e_${type}`, over: Record<string, unknown> = {}) => {
  const base = buildElement(type, registry, new Set(), 'template')!
  return { ...base, id, props: { ...base.props, ...props }, ...over } as unknown as Element
}
const HEADER = { show_breadcrumbs: true, show_banner: true, show_heading: true, description: 'short', subcategories: 'chips' }
const listing = (props: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => node('product_listing', { scope: 'current', ...props }, 'e_list', over)
const section = (elements: Element[]): Section =>
  ({ id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: 'c_sec001', type: 'column', width: { base: 100 }, style: {}, elements } as Column] }) as Section
const content = (...elements: Element[]): BuilderContent => ({ schema_version: 1, sections: [section(elements)] })
const top = (page: BuilderContent) => (page.sections[0] as Section).columns[0]!.elements as unknown as Loose[]
const shape = (page: BuilderContent) => top(page).map((element) => (element.type === 'inner_row' ? element.columns!.map((column) => column.elements.map((inner) => inner.type as string)) : element.type))
const get = (page: BuilderContent, type: string) => findNode(page, elementsOfType(page, type)[0]!)!.node as unknown as Loose
const codes = (page: BuilderContent, key = 'template:category') =>
  runPageCheck({ content: page, document: { kind: 'page', key }, theme: null, media: {} })
    .filter((issue) => /^(TEMPLATE_CORE|LISTING)/.test(issue.code))
    .map((issue) => `${issue.code}:${issue.node_id ?? ''}`)

describe('taking the product listing apart', () => {
  it('turns the one listing into its parts: the header on top, the filters beside the bar and the products', () => {
    const { content: after, id } = splitProductListing(content(listing(HEADER)), 'e_list')
    expect(shape(after)).toEqual(['listing_header', [['listing_filters'], ['listing_toolbar', 'listing_products']]])
    expect(id).toBe(get(after, 'listing_products').id)
    expect(top(after)[1]!.columns!.map((column) => column.width)).toEqual([{ base: 25, tablet: 100, mobile: 100 }, { base: 75, tablet: 100, mobile: 100 }])
    expect(get(after, 'listing_header').props).toEqual(HEADER)
    expect(codes(after)).toEqual([])
    for (const type of LISTING_PART_TYPES) expect(validateNode(get(after, type) as unknown as BuilderNode), type).toEqual([])
  })

  it('keeps what the listing was set to: its filters, order, page size, columns, pages and card effect', () => {
    const whole = listing({
      filters: { price: true, brand: false, category: false, attributes: false, availability: true, on_sale: false },
      filter_layout: 'top',
      sort_default: 'price_asc',
      per_page: 36,
      columns: { desktop: 5, tablet: 4, mobile: 1 },
      pagination: 'load_more',
      show_count: false,
      show_view: false,
      card_hover: 'second_image',
    })
    const { content: after } = splitProductListing(content(whole), 'e_list')
    // No header switched on: none added. Filters on top: one under another.
    expect(shape(after)).toEqual(['listing_filters', 'listing_toolbar', 'listing_products'])
    expect(get(after, 'listing_filters').props).toMatchObject({ filters: { price: true, brand: false, category: false, attributes: false, availability: true, on_sale: false }, layout: 'top' })
    expect(get(after, 'listing_toolbar').props).toMatchObject({ show_count: false, show_sort: true, show_per_page: true, show_view: false })
    expect(get(after, 'listing_products').props).toEqual({ sort_default: 'price_asc', per_page: 36, columns: { desktop: 5, tablet: 4, mobile: 1 }, pagination: 'load_more', card_hover: 'second_image' })
  })

  it('leaves out what the listing left out, and keeps its look and who sees it', () => {
    const none = { price: false, brand: false, category: false, attributes: false, availability: false, on_sale: false }
    const bare = listing({ filters: none, show_count: false, show_sort: false, show_per_page: false, show_view: false }, { hidden: true, style: { base: { padding: { top: 8 } } } })
    const { content: after } = splitProductListing(content(node('heading', {}, 'e_head'), bare), 'e_list')
    expect(shape(after)).toEqual(['heading', 'listing_products'])
    expect(get(after, 'listing_products')).toMatchObject({ hidden: true, style: { base: { padding: { top: 8 } } } })
    // Beside the filters the look goes to the row that takes the listing's place.
    const styled = splitProductListing(content(listing({}, { style: { base: { padding: { top: 8 } } } })), 'e_list').content
    expect(top(styled)[0]).toMatchObject({ type: 'inner_row', style: { base: { padding: { top: 8 } } } })
    expect(get(styled, 'listing_products').style).toEqual({})
  })

  it('opens at the wanted part, adding one the listing left out; nothing without the whole listing', () => {
    const whole = content(listing())
    const opened = openProductListing(whole, 'listing_header')!
    expect(opened.id).toBe(get(opened.content, 'listing_header').id)
    expect(get(opened.content, 'listing_header').props).toEqual(HEADER)
    const plain = openProductListing(whole, null)!
    expect(plain.id).toBe(get(plain.content, 'listing_products').id)
    expect(elementsOfType(plain.content, 'listing_header')).toEqual([])
    expect(openProductListing(opened.content, 'listing_toolbar')).toBeNull()
  })
})

describe('what a listing page design may hold', () => {
  it('offers the parts on the pages that list products only, each once, never beside the whole listing', () => {
    for (const type of LISTING_PART_TYPES) {
      const meta = registry.types.find((entry) => entry.type === type)!
      expect([allowedIn(meta, 'template', 'shop'), allowedIn(meta, 'template', 'category'), allowedIn(meta, 'template', 'brand'), allowedIn(meta, 'template', 'search')], type).toEqual([true, true, true, true])
      expect([allowedIn(meta, 'template', 'cart'), allowedIn(meta, 'template', 'blog_post'), allowedIn(meta, 'page', null)], type).toEqual([false, false, false])
      expect(ELEMENT_ICONS[type], type).toBeDefined()
      expect(ELEMENT_HINTS[type], type).toBeTruthy()
    }
    const parts = content(node('listing_toolbar'), node('listing_products'))
    expect(coreInsertRefusal(parts, 'listing_products', 'brand')).toMatch(/already has/)
    expect(coreInsertRefusal(parts, 'listing_filters', 'brand')).toBeNull()
    expect(coreInsertRefusal(parts, 'product_listing', 'brand')).toMatch(/made of parts/)
    // On a normal page the listing is no main part: nothing to refuse.
    expect(coreInsertRefusal(parts, 'product_listing', null)).toBeNull()
  })

  it('needs the products, shown to everyone', () => {
    for (const key of ['template:shop', 'template:category', 'template:brand', 'template:search']) {
      const lacking = runPageCheck({ content: content(node('listing_header'), node('listing_toolbar')), document: { kind: 'page', key }, theme: null, media: {} }).filter((issue) => issue.code === 'TEMPLATE_CORE_MISSING')
      expect(lacking.map((issue) => issue.fix), key).toEqual([expect.objectContaining({ kind: 'insert', type: 'listing_products' })])
      expect(codes(content(node('listing_products')), key), key).toEqual([])
    }
    expect(codes(content(listing(), node('listing_products')))).toEqual(['LISTING_PARTS_MIXED:e_list'])
    expect(codes(content(node('listing_products'), node('listing_products', {}, 'e_two')))).toEqual(['TEMPLATE_CORE_DUPLICATE:e_two'])
    expect(codes(content(node('listing_filters'), node('listing_filters', {}, 'e_two'), node('listing_products')))).toEqual(['TEMPLATE_CORE_DUPLICATE:e_two'])
    // Unlike the cart and the checkout, a listing may differ by device (its design can hold one per device).
    expect(codes(content(node('listing_products', {}, 'e_grid', { visibility: { desktop: false, tablet: true, mobile: true } })))).toEqual([])
    const hidden = content(node('listing_header'), node('listing_products', {}, 'e_grid', { hidden: true }))
    expect(codes(hidden)).toEqual(['TEMPLATE_CORE_MISSING:e_grid'])
    expect(hiddenMainNodes(hidden, 'category')).toEqual(['e_grid'])
  })

  it('checks the parts’ choices', () => {
    expect(validateNode(node('listing_products', { per_page: 20 }) as unknown as BuilderNode).map((error) => error.path)).toEqual(['props.per_page'])
    expect(validateNode(node('listing_filters', { layout: 'left', box: 'glass' }) as unknown as BuilderNode).map((error) => error.path).sort()).toEqual(['props.box', 'props.layout'])
    for (const type of LISTING_PART_TYPES) expect(validateNode(node(type) as unknown as BuilderNode), type).toEqual([])
  })
})

function setup(initial: Element, key = 'template:category') {
  const onCommand = vi.fn()
  const onChange = vi.fn()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(initial)
    return (
      <Inspector
        content={{ schema_version: 1, sections: [section([current as Element])] }}
        node={current}
        document={{ id: 'd-1', kind: 'page', key, title: 'Category', path: null, published: null }}
        registry={registry}
        locales={['en']}
        errors={[]}
        onChange={(next) => {
          onChange(next)
          setCurrent(next)
        }}
        onCommand={onCommand}
      />
    )
  }
  mockApi({ 'GET /auth/me': ok(makeCurrentUser()) })
  renderWithQuery(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
  return { onCommand, props: () => (onChange.mock.lastCall![0] as Loose).props }
}

describe('the parts’ forms', () => {
  it('offers to take the whole listing apart on a listing page, not on a normal page', async () => {
    const { onCommand } = setup(listing())
    await userEvent.click(await screen.findByTestId('split-parts'))
    expect(onCommand).toHaveBeenLastCalledWith({ type: 'split-parts', nodeId: 'e_list' })
  })

  it('does not offer it on a normal page', async () => {
    setup(node('product_listing', { scope: 'all' }, 'e_list'), 'home')
    await screen.findByTestId('listing-filters')
    expect(screen.queryByTestId('split-parts')).toBeNull()
  })

  it('switches a filter off and moves the filters on top', async () => {
    const { props } = setup(node('listing_filters'))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Brand' }))
    expect(props().filters).toMatchObject({ brand: false, price: true })
  })

  it('leaves the page’s name out of the header', async () => {
    const { props } = setup(node('listing_header'))
    await userEvent.click(await screen.findByRole('switch', { name: 'Page name as the main heading' }))
    expect(props()).toMatchObject({ show_heading: false, show_breadcrumbs: true })
  })

  it('hides the order choice in the bar', async () => {
    const { props } = setup(node('listing_toolbar'))
    await userEvent.click(await screen.findByRole('switch', { name: 'Let shoppers change the order' }))
    expect(props()).toMatchObject({ show_sort: false, show_count: true })
  })
})
