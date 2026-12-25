import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { NOT_FOUND_PART_TYPES, PAGE_PART_TYPES, POST_PART_TYPES } from '@/storefront/builder/templates/page-parts'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { ELEMENT_HINTS, ELEMENT_ICONS, GROUP_LABELS } from './catalogue'
import { allowedIn } from './document-kind'
import { Inspector, type BuilderNode, type ElementsMetadata } from './inspector'
import { buildElement } from './inspector/create-element'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { validateNode } from './inspector/validate'
import { naturalPartTarget, openPageParts, splitPageWhole } from './page-parts-edit'
import { runPageCheck } from './page-check'
import { coreInsertRefusal, elementsOfType, hiddenMainNodes } from './store-page-core'
import { findNode } from './tree'

beforeAll(() => preloadInspectorForms())

/* PP1 editor: the blog post page's one post and the "page not found" page's one message taken apart into their parts, what a design may hold and the parts' forms. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
type Loose = { id: string; type: string; hidden: boolean; style: unknown; visibility: unknown; translations: unknown; props: Record<string, unknown> }

const node = (type: string, props: Record<string, unknown> = {}, id = `e_${type}`, over: Record<string, unknown> = {}) => {
  const base = buildElement(type, registry, new Set(), 'template')!
  return { ...base, id, props: { ...base.props, ...props }, ...over } as unknown as Element
}
const section = (elements: Element[]): Section =>
  ({ id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: 'c_sec001', type: 'column', width: { base: 100 }, style: {}, elements } as Column] }) as Section
const content = (...elements: Element[]): BuilderContent => ({ schema_version: 1, sections: [section(elements)] })
const typesOf = (page: BuilderContent) => (page.sections[0] as Section).columns[0]!.elements.map((element) => element.type as string)
const get = (page: BuilderContent, type: string) => findNode(page, elementsOfType(page, type)[0]!)!.node as unknown as Loose
const codes = (page: BuilderContent, key: string) =>
  runPageCheck({ content: page, document: { kind: 'page', key }, theme: null, media: {} })
    .filter((issue) => /^(TEMPLATE_CORE|POST|NOT_FOUND)/.test(issue.code))
    .map((issue) => `${issue.code}:${issue.node_id ?? ''}`)

describe('taking the blog post apart', () => {
  it('turns the one post into its parts, one under another', () => {
    const { content: after, id } = splitPageWhole(content(node('heading', {}, 'e_head'), node('blog_post_body', {}, 'e_post')), 'e_post')
    expect(typesOf(after)).toEqual(['heading', 'post_header', 'post_cover', 'post_content', 'post_share', 'post_navigation', 'post_related'])
    expect(id).toBe(get(after, 'post_content').id)
    expect(get(after, 'post_header').props).toEqual({ show_breadcrumbs: true, show_category: true, show_title: true, show_meta: true })
    expect(codes(after, 'template:blog_post')).toEqual([])
  })

  it('leaves out what the post left out, and keeps its look and who sees it', () => {
    const body = node('blog_post_body', { show_cover: false, show_meta: false, show_share: false, show_related: false }, 'e_post', { style: { base: { padding: { top: 24 } } }, visibility: { desktop: true, tablet: true, mobile: false } })
    const { content: after } = splitPageWhole(content(body), 'e_post')
    expect(typesOf(after)).toEqual(['post_header', 'post_content', 'post_navigation'])
    expect(get(after, 'post_header').props).toMatchObject({ show_category: false, show_meta: false, show_title: true, show_breadcrumbs: true })
    // The post's own look stays on its text, with the room the post kept above it.
    expect(get(after, 'post_content').style).toEqual({ base: { padding: { top: 24 }, spacing: { padding: { top: '16px' } } } })
    // The room the whole post kept around its blocks is now each part's own spacing.
    expect(get(after, 'post_header').style).toEqual({ base: { spacing: { padding: { top: '40px' } } } })
    expect(get(after, 'post_navigation').style).toEqual({ base: { spacing: { padding: { top: '24px', bottom: '48px' } } } })
    for (const type of typesOf(after)) expect(get(after, type).visibility, type).toEqual({ desktop: true, tablet: true, mobile: false })
  })

  it('opens at the wanted part, adding one the post left out; nothing without the whole post, or on another page', () => {
    const whole = content(node('blog_post_body', { show_share: false }, 'e_post'))
    const opened = openPageParts(whole, 'blog_post', 'post_share')!
    expect(typesOf(opened.content)).toContain('post_share')
    expect(opened.id).toBe(get(opened.content, 'post_share').id)
    const plain = openPageParts(whole, 'blog_post', null)!
    expect(plain.id).toBe(get(plain.content, 'post_content').id)
    // A part of the other page is no part of this one: the post opens at its text.
    expect(typesOf(openPageParts(whole, 'blog_post', 'not_found_search')!.content)).not.toContain('not_found_search')
    expect(openPageParts(content(node('post_content')), 'blog_post', null)).toBeNull()
    expect(openPageParts(whole, 'not_found', null)).toBeNull()
    expect(openPageParts(whole, null, null)).toBeNull()
  })
})

describe('a look that sets its own padding', () => {
  it('keeps it: the room the whole kept is not put over it', () => {
    const own = { base: { spacing: { padding: { top: '8px' } } }, mobile: { spacing: { padding: { top: '4px' } } } }
    const { content: after } = splitPageWhole(content(node('blog_post_body', {}, 'e_post', { style: own })), 'e_post')
    expect(get(after, 'post_content').style).toEqual(own)
  })
})

describe('where a missing part goes back', () => {
  it('after the nearest part before it on the standard page, else before the nearest one after it', () => {
    const page = content(node('heading', {}, 'e_head'), node('post_header'), node('post_share'), node('post_related'))
    expect(naturalPartTarget(page, 'post_content')).toEqual({ kind: 'column', columnId: 'c_sec001', index: 2 })
    expect(naturalPartTarget(page, 'post_navigation')).toEqual({ kind: 'column', columnId: 'c_sec001', index: 3 })
    expect(naturalPartTarget(content(node('heading', {}, 'e_head'), node('post_share')), 'post_content')).toEqual({ kind: 'column', columnId: 'c_sec001', index: 1 })
    expect(naturalPartTarget(content(node('not_found_links')), 'not_found_text')).toEqual({ kind: 'column', columnId: 'c_sec001', index: 0 })
    // No part to go by, or no part of these pages: the usual place.
    expect(naturalPartTarget(content(node('heading', {}, 'e_head')), 'post_content')).toBeNull()
    expect(naturalPartTarget(page, 'heading')).toBeNull()
    expect(naturalPartTarget(page, 'not_found_text')).toBeNull()
  })
})

describe('taking the “page not found” message apart', () => {
  it('keeps its own words, in Bangla too, and what it was set to show', () => {
    const body = node('not_found_message', { heading: 'Lost?', text: 'Try a search.', show_links: false }, 'e_nf', { translations: { bn: { heading: 'হারিয়ে গেছেন?', text: 'সার্চ করে দেখুন।' } } })
    const { content: after, id } = splitPageWhole(content(body), 'e_nf')
    expect(typesOf(after)).toEqual(['not_found_text', 'not_found_search'])
    const text = get(after, 'not_found_text')
    expect(id).toBe(text.id)
    expect(text.props).toEqual({ show_code: true, heading: 'Lost?', text: 'Try a search.' })
    expect(text.translations).toEqual({ bn: { heading: 'হারিয়ে গেছেন?', text: 'সার্চ করে দেখুন।' } })
    expect(text.style).toEqual({ base: { spacing: { padding: { top: '48px' } } } })
    expect(get(after, 'not_found_search').style).toEqual({ base: { spacing: { padding: { top: '8px', bottom: '48px' } } } })
    expect(codes(after, 'template:not_found')).toEqual([])
    expect(validateNode(text as unknown as BuilderNode)).toEqual([])
  })

  it('opens at the buttons the message left out', () => {
    const opened = openPageParts(content(node('not_found_message', { show_links: false, show_search: false }, 'e_nf')), 'not_found', 'not_found_links')!
    expect(typesOf(opened.content)).toEqual(['not_found_text', 'not_found_links'])
    expect(opened.id).toBe(get(opened.content, 'not_found_links').id)
  })
})

describe('what these pages’ designs may hold', () => {
  it('offers each part on its own page only, once, never beside the whole', () => {
    for (const type of PAGE_PART_TYPES) {
      const meta = registry.types.find((entry) => entry.type === type)!
      const post = (POST_PART_TYPES as readonly string[]).includes(type)
      expect([allowedIn(meta, 'template', 'blog_post'), allowedIn(meta, 'template', 'not_found')], type).toEqual([post, !post])
      expect([allowedIn(meta, 'template', 'shop'), allowedIn(meta, 'template', 'cart'), allowedIn(meta, 'page', null)], type).toEqual([false, false, false])
      expect(ELEMENT_ICONS[type], type).toBeDefined()
      expect(ELEMENT_HINTS[type], type).toBeTruthy()
    }
    expect(GROUP_LABELS.post).toBe('Blog post parts')
    expect(GROUP_LABELS.not_found).toBe('“Page not found” parts')
    const post = content(node('post_header'), node('post_content'))
    expect(coreInsertRefusal(post, 'post_content', 'blog_post')).toMatch(/already has “Post text”/)
    expect(coreInsertRefusal(post, 'post_share', 'blog_post')).toBeNull()
    expect(coreInsertRefusal(post, 'blog_post_body', 'blog_post')).toMatch(/one blog post/)
    const lost = content(node('not_found_text'))
    expect(coreInsertRefusal(lost, 'not_found_text', 'not_found')).toMatch(/already has/)
    expect(coreInsertRefusal(lost, 'not_found_links', 'not_found')).toBeNull()
    expect(coreInsertRefusal(lost, 'not_found_message', 'not_found')).toMatch(/one message/)
  })

  it('needs the post’s text and the message’s heading', () => {
    const lacking = (page: BuilderContent, key: string) => runPageCheck({ content: page, document: { kind: 'page', key }, theme: null, media: {} }).filter((issue) => issue.code === 'TEMPLATE_CORE_MISSING').map((issue) => issue.fix)
    expect(lacking(content(node('post_header'), node('post_share')), 'template:blog_post')).toEqual([expect.objectContaining({ kind: 'insert', type: 'post_content' })])
    expect(lacking(content(node('not_found_links')), 'template:not_found')).toEqual([expect.objectContaining({ kind: 'insert', type: 'not_found_text' })])
    expect(codes(content(node('post_content')), 'template:blog_post')).toEqual([])
    expect(codes(content(node('not_found_text')), 'template:not_found')).toEqual([])

    expect(codes(content(node('blog_post_body', {}, 'e_post'), node('post_content')), 'template:blog_post')).toEqual(['POST_PARTS_MIXED:e_post'])
    expect(codes(content(node('not_found_message', {}, 'e_nf'), node('not_found_text')), 'template:not_found')).toEqual(['NOT_FOUND_PARTS_MIXED:e_nf'])
    expect(codes(content(node('post_content'), node('post_share'), node('post_share', {}, 'e_two')), 'template:blog_post')).toEqual(['TEMPLATE_CORE_DUPLICATE:e_two'])
    const hidden = content(node('post_header'), node('post_content', {}, 'e_text', { hidden: true }))
    expect(codes(hidden, 'template:blog_post')).toEqual(['TEMPLATE_CORE_MISSING:e_text'])
    expect(hiddenMainNodes(hidden, 'blog_post')).toEqual(['e_text'])
  })

  it('checks the parts’ words and switches', () => {
    expect(validateNode(node('post_related', { title: 'x'.repeat(81) }) as unknown as BuilderNode)).toEqual([expect.objectContaining({ path: 'props.title', message: expect.stringContaining('80') })])
    expect(validateNode(node('not_found_links', { shop_label: 'x'.repeat(41), show_home: 'no' }) as unknown as BuilderNode).map((error) => error.path).sort()).toEqual(['props.shop_label', 'props.show_home'])
    expect(validateNode(node('not_found_text', {}, 'e_text', { translations: { bn: { heading: 'ক'.repeat(121) } } }) as unknown as BuilderNode).map((error) => error.path)).toEqual(['translations.bn.heading'])
    for (const type of PAGE_PART_TYPES) expect(validateNode(node(type) as unknown as BuilderNode), type).toEqual([])
    expect(NOT_FOUND_PART_TYPES).toHaveLength(3)
  })
})

function setup(initial: Element, key: string) {
  const onCommand = vi.fn()
  const onChange = vi.fn()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(initial)
    return (
      <Inspector
        content={{ schema_version: 1, sections: [section([current as Element])] }}
        node={current}
        document={{ id: 'd-1', kind: 'page', key, title: 'Page', path: null, published: null }}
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
  it('offers to take the whole post apart', async () => {
    const { onCommand } = setup(node('blog_post_body', {}, 'e_post'), 'template:blog_post')
    await userEvent.click(await screen.findByTestId('split-parts'))
    expect(onCommand).toHaveBeenLastCalledWith({ type: 'split-parts', nodeId: 'e_post' })
  })

  it('offers to take the whole message apart', async () => {
    const { onCommand } = setup(node('not_found_message', {}, 'e_nf'), 'template:not_found')
    await userEvent.click(await screen.findByTestId('split-parts'))
    expect(onCommand).toHaveBeenLastCalledWith({ type: 'split-parts', nodeId: 'e_nf' })
  })

  it('leaves the writer and date out of the post’s header', async () => {
    const { props } = setup(node('post_header'), 'template:blog_post')
    await userEvent.click(await screen.findByRole('switch', { name: 'Show the writer, date and reading time' }))
    expect(props()).toMatchObject({ show_meta: false, show_title: true })
  })

  it('gives related posts a heading of the store’s own', async () => {
    const { props } = setup(node('post_related'), 'template:blog_post')
    await userEvent.type(await screen.findByLabelText('Heading'), 'More')
    expect(props()).toMatchObject({ title: 'More' })
  })

  it('rewords the shop button, and hides its words with the button', async () => {
    const { props } = setup(node('not_found_links'), 'template:not_found')
    await userEvent.type(await screen.findByLabelText('Words on the shop button'), 'Go')
    expect(props()).toMatchObject({ shop_label: 'Go' })
    await userEvent.click(screen.getByRole('switch', { name: 'Show the button to the shop' }))
    expect(props()).toMatchObject({ show_shop: false, shop_label: 'Go' })
    expect(screen.queryByLabelText('Words on the shop button')).toBeNull()
    expect(screen.getByLabelText('Words on the home button')).toBeInTheDocument()
  })

  it('has nothing to set on the post’s text but says where it comes from', async () => {
    setup(node('post_content'), 'template:blog_post')
    expect(await screen.findByText(/A page made of parts needs this one/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
