import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { AnySectionConfig } from '@/features/storefront/api'
import { CatalogSectionFields } from '@/features/storefront/components/catalog-section-fields'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient, mockApi, ok, renderWithQuery } from '@/test/utils'
import { Inspector, type BuilderContent, type BuilderNode, type ElementsMetadata } from './index'
import { preloadInspectorForms } from './lazy-forms'

// B23a: the element forms load on demand; fetch them first so they render straight away.
beforeAll(() => preloadInspectorForms())

/*
 * B24a: a product grid in one go — one "which products" list (sources, each category,
 * hand-picked); a category fills an empty title and "View all" (never a typed one), "View all"
 * is the link picker, and the settings page's copy of the fields keeps its plain address box.
 */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const FRUIT = '0b6f2e3c-1a2b-4c3d-8e9f-0123456789ab'
const JUICES = '1b6f2e3c-1a2b-4c3d-8e9f-0123456789ab'

const grid = (title: string | null, config: Record<string, unknown> = {}) =>
  ({ id: 'e_grid01', type: 'product_grid', props: { title, subtitle: null, config: { source: 'featured', category_id: null, limit: 8, columns: 4, view_all_url: null, ...config }, items: [] }, ...common }) as unknown as Element

function mockStore() {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser()),
    'GET /categories': ok([
      { id: FRUIT, parent_id: null, name: 'Fruit', description: null, sort_order: 1, is_active: true },
      { id: JUICES, parent_id: null, name: 'Juices', description: null, sort_order: 2, is_active: true },
    ]),
    'GET /storefront/link-targets': ok({
      pages: [],
      categories: [
        { id: FRUIT, name: 'Fruit', url: '/category/fruit' },
        { id: JUICES, name: 'Juices', url: '/category/juices' },
      ],
      brands: [],
      blog_categories: [],
      blog_posts: [],
    }),
  })
}

function setup(initial: Element) {
  const onChange = vi.fn()
  function Harness() {
    const [node, setNode] = useState<BuilderNode>(initial)
    const column: Column = { id: 'c_col001', type: 'column', width: { base: 100 }, style: {}, elements: [node as Element] }
    const content: BuilderContent = { schema_version: 1, sections: [{ id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [column] } as Section] }
    return (
      <Inspector
        content={content}
        node={node}
        document={{ id: 'd-1', title: 'Home', path: '/', published: null }}
        registry={registry}
        locales={['en']}
        errors={[]}
        onChange={(next, opts) => {
          onChange(next, opts)
          setNode(next)
        }}
        onCommand={() => undefined}
      />
    )
  }
  const user = userEvent.setup()
  renderWithQuery(<Harness />)
  return { user, last: () => onChange.mock.calls.at(-1)?.[0] as { props: { title: string | null; config: Record<string, unknown> } } }
}

async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('combobox', { name: 'Products' }))
  await user.click(await screen.findByRole('option', { name }))
}

describe('product grid in one go', () => {
  it('picks a category from the one list and fills the empty title and "View all"', async () => {
    mockStore()
    const { user, last } = setup(grid(null))
    await user.click(screen.getByRole('combobox', { name: 'Products' }))
    await screen.findByRole('option', { name: 'Juices' })
    const names = screen.getAllByRole('option').map((o) => o.textContent)
    expect(names).toEqual(['Best sellers (last 30 days)', 'New arrivals', 'On sale', 'Featured products', 'Fruit', 'Juices', 'Hand-picked products'])
    await user.click(screen.getByRole('option', { name: 'Juices' }))
    expect(last().props).toMatchObject({ title: 'Juices', config: { source: 'category', category_id: JUICES, view_all_url: '/category/juices' } })
    // There is no second "Category" list any more; "View all" is the link picker.
    expect(screen.queryByRole('combobox', { name: 'Category' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '“View all” link' })).toHaveTextContent('Juices')

    // Another category replaces what the first one filled in.
    await pick(user, 'Fruit')
    expect(last().props).toMatchObject({ title: 'Fruit', config: { category_id: FRUIT, view_all_url: '/category/fruit' } })
    await pick(user, 'New arrivals')
    expect(last().props).toMatchObject({ title: 'Fruit', config: { source: 'new_arrivals' } })
  })

  it('never overwrites a typed title or "View all" link', async () => {
    mockStore()
    const { user, last } = setup(grid('Fresh picks', { view_all_url: '/shop' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: '“View all” link' })).toHaveTextContent('All products'))
    await pick(user, 'Juices')
    expect(last().props).toMatchObject({ title: 'Fresh picks', config: { source: 'category', category_id: JUICES, view_all_url: '/shop' } })
  })

  it('keeps the plain "View all" box and its own title on the homepage settings page', async () => {
    mockStore()
    const onChange = vi.fn()
    const config = { source: 'featured', category_id: null, limit: 8, columns: 4, view_all_url: null } as AnySectionConfig
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <CatalogSectionFields type="product_grid" config={config} onChange={onChange} items={[]} onItemsChange={() => undefined} errors={{}} />
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    expect(screen.getByRole('textbox', { name: '“View all” link' })).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Products' }))
    await user.click(await screen.findByRole('option', { name: 'Juices' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...config, source: 'category', category_id: JUICES }, undefined)
  })
})
