import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { createTestQueryClient, mockApi, ok } from '@/test/utils'
import { builderAdminKeys } from '../api'
import { LinkField } from './fields'

/* R21 (G29): the Link field's list has a search box; any word of it matches the name or the group, in any order. */

const targets = {
  pages: [
    { id: 'pg1', title: 'About us', slug: 'about', status: 'published' },
    { id: 'pg2', title: 'Eid offers', slug: 'eid', status: 'published' },
  ],
  categories: Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `${['Sweets', 'Cakes', 'Drinks'][i % 3]} ${i + 1}`, slug: `c${i}`, depth: 0, url: `/category/c${i}` })),
  brands: Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, name: `Brand ${i + 1}`, slug: `b${i}`, url: `/brand/b${i}` })),
  blog_categories: [],
  blog_posts: Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, slug: `p${i}`, title: i === 7 ? 'Best Eid offers this year' : `Recipe ${i + 1}`, status: 'published', state: 'published', is_visible: true })),
}

function setup(initial: string | null = '/shop') {
  mockApi({ 'GET /storefront/link-targets': ok(targets) })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(builderAdminKeys.canvasContext, { bootstrap: bootstrapFixture(), store_url: null, locales: ['en'] })
  const changes: (string | null)[] = []
  function Harness() {
    const [url, setUrl] = useState<string | null>(initial)
    return (
      <LinkField
        label="Opens"
        value={url}
        onChange={(next) => {
          changes.push(next)
          setUrl(next)
        }}
      />
    )
  }
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  )
  const open = async () => {
    await user.click(screen.getByRole('combobox', { name: 'Opens' }))
    const list = await screen.findByRole('listbox')
    // The link targets arrive after the first render.
    await within(list).findByRole('option', { name: 'Eid offers' })
    return list
  }
  return { user, changes, open }
}

const searchBox = () => screen.getByRole('combobox', { name: 'Search pages, categories, posts…' })
const optionNames = (list: HTMLElement) => within(list).queryAllByRole('option').map((o) => o.textContent)
const headings = (list: HTMLElement) => [...list.querySelectorAll('[cmdk-group-heading]')].map((h) => h.textContent)

describe('Link field search (R21)', () => {
  it('finds a page or a post by any word of its name, keeps the groups, and links the one picked', async () => {
    const { user, changes, open } = setup()
    const list = await open()
    expect(searchBox().closest('[cmdk-root]')).not.toBeNull()
    // The current link is marked.
    expect(within(list).getByRole('option', { name: 'All products' })).toHaveAttribute('data-checked', 'true')

    await user.keyboard('eid')
    await waitFor(() => expect(optionNames(list)).toEqual(['Eid offers', 'Best Eid offers this year']))
    expect(headings(list)).toEqual(['Pages', 'Blog posts'])

    await user.click(within(list).getByRole('option', { name: 'Best Eid offers this year' }))
    expect(changes.at(-1)).toBe('/blog/p7')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Opens' })).toHaveTextContent('Best Eid offers this year')

    // Opened again, the search starts empty.
    const again = await open()
    expect(within(again).getByRole('option', { name: 'Cart' })).toBeInTheDocument()
  })

  it('matches the words in any order, the group name too', async () => {
    const { user, open } = setup()
    const list = await open()
    await user.keyboard('sweets categories')
    await waitFor(() => expect(optionNames(list)).toEqual(['Sweets 1', 'Sweets 4', 'Sweets 7', 'Sweets 10']))
    await user.clear(searchBox())
    await user.keyboard('3 brand')
    await waitFor(() => expect(optionNames(list)).toEqual(['Brand 3']))
  })

  it('works from the keyboard: Enter picks the first match, Esc closes without a change', async () => {
    const { user, changes, open } = setup()
    await open()
    await user.keyboard('cart')
    await user.keyboard('{Enter}')
    expect(changes.at(-1)).toBe('/cart')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    await open()
    await user.keyboard('about')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(changes).toEqual(['/cart'])
  })

  it('says so when nothing matches, and keeps No link and Custom link… findable', async () => {
    const { user, changes, open } = setup()
    const list = await open()
    await user.keyboard('zzzz')
    expect(await within(list).findByText('Nothing matches. Pick Custom link… to type an address.')).toBeInTheDocument()
    expect(optionNames(list)).toEqual([])
    await user.clear(searchBox())
    await user.keyboard('custom')
    await user.click(await within(list).findByRole('option', { name: 'Custom link…' }))
    expect(screen.getByRole('textbox', { name: 'Opens address' })).toHaveValue('/shop')
    await user.click(screen.getByRole('combobox', { name: 'Opens' }))
    await user.keyboard('no link')
    await user.click(await screen.findByRole('option', { name: 'No link' }))
    expect(changes.at(-1)).toBeNull()
  })
})
