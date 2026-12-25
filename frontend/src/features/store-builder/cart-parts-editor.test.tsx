import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { CART_PART_TYPES } from '@/storefront/builder/templates/cart-parts'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { openCartBody, splitCartBody } from './cart-parts-edit'
import { allowedIn } from './document-kind'
import { Inspector, type BuilderNode, type ElementsMetadata } from './inspector'
import { buildElement } from './inspector/create-element'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { validateNode } from './inspector/validate'
import { mergeCheckIssues, runPageCheck, type ServerCheckIssue } from './page-check'
import { coreInsertRefusal, elementsOfType, hiddenMainNodes } from './store-page-core'
import { collectIds, findNode } from './tree'
import { keptServerIssues } from './use-page-check'

beforeAll(() => preloadInspectorForms())

/* CP1 editor: the cart page's one cart taken apart into its parts, what a design may hold and the parts' forms. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
type Loose = { id: string; type: string; hidden: boolean; props: Record<string, unknown>; columns?: Column[] }

const node = (type: string, props: Record<string, unknown> = {}, id = `e_${type}`, over: Record<string, unknown> = {}) => {
  const base = buildElement(type, registry, new Set(), 'template')!
  return { ...base, id, props: { ...base.props, ...props }, ...over } as unknown as Element
}
const section = (elements: Element[]): Section =>
  ({ id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: 'c_sec001', type: 'column', width: { base: 100 }, style: {}, elements } as Column] }) as Section
const content = (...elements: Element[]): BuilderContent => ({ schema_version: 1, sections: [section(elements)] })
const columnsOf = (page: BuilderContent) => (page.sections[0] as Section).columns.map((column) => column.elements.map((element) => element.type as string))
const get = (page: BuilderContent, type: string) => findNode(page, elementsOfType(page, type)[0]!)!.node as unknown as Loose
const codes = (page: BuilderContent) =>
  runPageCheck({ content: page, document: { kind: 'page', key: 'template:cart' }, theme: null, media: {} })
    .filter((issue) => /^(TEMPLATE_CORE|CART)/.test(issue.code))
    .map((issue) => `${issue.code}:${issue.node_id ?? ''}`)

describe('taking the cart apart', () => {
  it('turns the one cart into its parts: the products beside the rest', () => {
    const { content: after, id } = splitCartBody(content(node('cart_body', {}, 'e_cart')), 'e_cart')
    expect(columnsOf(after)).toEqual([['cart_items'], ['cart_progress', 'cart_coupon', 'cart_totals', 'cart_checkout']])
    expect(id).toBe(get(after, 'cart_items').id)
    expect((after.sections[0] as Section).columns.map((column) => column.width)).toEqual([{ base: 66, tablet: 60, mobile: 100 }, { base: 34, tablet: 40, mobile: 100 }])
    expect(codes(after)).toEqual([])
  })

  it('keeps what the cart was set to: the summary on the left, no coupon box, no “Continue shopping”', () => {
    const { content: after } = splitCartBody(content(node('cart_body', { summary_position: 'left', show_coupon: false, show_continue: false }, 'e_cart')), 'e_cart')
    expect(columnsOf(after)).toEqual([['cart_progress', 'cart_totals', 'cart_checkout'], ['cart_items']])
    expect(get(after, 'cart_checkout').props.show_continue).toBe(false)
  })

  it('puts a row in the cart’s place when something stands beside it, and keeps a hidden cart hidden', () => {
    const { content: after } = splitCartBody(content(node('heading', {}, 'e_head'), node('cart_body', {}, 'e_cart', { hidden: true })), 'e_cart')
    const top = (after.sections[0] as Section).columns[0]!.elements as unknown as Loose[]
    expect(top.map((element) => element.type)).toEqual(['heading', 'inner_row'])
    expect(top[1]!.hidden).toBe(true)
    expect(top[1]!.columns!.map((column) => column.elements.map((element) => element.type as string))).toEqual([['cart_items'], ['cart_progress', 'cart_coupon', 'cart_totals', 'cart_checkout']])
  })

  it('opens at the clicked part, adding one the cart left out; nothing without the whole cart', () => {
    const whole = content(node('cart_body', { show_coupon: false }, 'e_cart'))
    const opened = openCartBody(whole, 'cart_coupon')!
    expect(opened.id).toBe(get(opened.content, 'cart_coupon').id)
    const plain = openCartBody(whole, null)!
    expect(plain.id).toBe(get(plain.content, 'cart_items').id)
    expect(elementsOfType(plain.content, 'cart_coupon')).toEqual([])
    expect(openCartBody(opened.content, 'cart_totals')).toBeNull()
  })
})

describe('what a cart design may hold', () => {
  it('offers the parts on the cart page only, each once, never beside the whole cart', () => {
    for (const type of CART_PART_TYPES) {
      const meta = registry.types.find((entry) => entry.type === type)!
      expect([allowedIn(meta, 'template', 'cart'), allowedIn(meta, 'template', 'checkout'), allowedIn(meta, 'page', null)], type).toEqual([true, false, false])
    }
    const parts = content(node('cart_items'), node('cart_checkout'))
    expect(coreInsertRefusal(parts, 'cart_items', 'cart')).toMatch(/already has/)
    expect(coreInsertRefusal(parts, 'cart_totals', 'cart')).toBeNull()
    expect(coreInsertRefusal(parts, 'cart_body', 'cart')).toMatch(/made of parts/)
  })

  it('needs the products and the checkout button, shown to everyone', () => {
    // Both missing: both listed, each with its own "Add it".
    const lacking = runPageCheck({ content: content(node('cart_totals')), document: { kind: 'page', key: 'template:cart' }, theme: null, media: {} }).filter((issue) => issue.code === 'TEMPLATE_CORE_MISSING')
    expect(lacking.map((issue) => issue.fix)).toEqual([expect.objectContaining({ kind: 'insert', type: 'cart_items' }), expect.objectContaining({ kind: 'insert', type: 'cart_checkout' })])
    expect(new Set(lacking.map((issue) => issue.key)).size).toBe(2)
    // The server says the same two: still two, not four and not one.
    const server: ServerCheckIssue[] = ['cart_items', 'cart_checkout'].map((element) => ({ code: 'TEMPLATE_CORE_MISSING', severity: 'error', node_id: null, message: 'needs ' + element, details: { element } }))
    expect(mergeCheckIssues(lacking, server).map((issue) => issue.source)).toEqual(['client', 'client'])
    expect(mergeCheckIssues([], server).map((issue) => issue.details?.element)).toEqual(['cart_items', 'cart_checkout'])
    expect(codes(content(node('cart_items')))).toEqual(['TEMPLATE_CORE_MISSING:'])
    // After "Add it" the server's earlier "missing" lines don't stay behind; its other lines do, while their node is there.
    const back = content(node('cart_items'), node('cart_checkout'))
    const other: ServerCheckIssue[] = [
      { code: 'LINK_BROKEN', severity: 'warning', node_id: 'e_cart_items', message: 'x' },
      { code: 'LINK_BROKEN', severity: 'warning', node_id: 'e_gone', message: 'x' },
      { code: 'SEO_TITLE', severity: 'tip', node_id: null, message: 'x' },
    ]
    expect(keptServerIssues([...server, ...other], collectIds(back)).map((issue) => `${issue.code}:${issue.node_id ?? ''}`)).toEqual(['LINK_BROKEN:e_cart_items', 'SEO_TITLE:'])
    expect(codes(content(node('cart_items'), node('cart_checkout')))).toEqual([])
    expect(codes(content(node('cart_body', {}, 'e_cart'), node('cart_items'), node('cart_checkout')))).toEqual(['CART_PARTS_MIXED:e_cart'])
    const phones = content(node('cart_items'), node('cart_checkout', {}, 'e_go', { visibility: { desktop: false, tablet: true, mobile: true } }))
    expect(codes(phones)).toEqual(['TEMPLATE_CORE_CONDITIONAL:e_go'])
    const hidden = content(node('cart_items'), node('cart_checkout', {}, 'e_go', { hidden: true }))
    expect(codes(hidden)).toEqual(['TEMPLATE_CORE_MISSING:e_go'])
    // A hidden part the page needs stays drawn on the canvas.
    expect(hiddenMainNodes(hidden, 'cart')).toEqual(['e_go'])
  })

  it('checks the parts’ own words', () => {
    expect(validateNode(node('cart_checkout', { label: 'x'.repeat(61) })).map((error) => error.path)).toEqual(['props.label'])
    expect(validateNode(node('cart_totals', { box: 'glass' })).map((error) => error.path)).toEqual(['props.box'])
    for (const type of CART_PART_TYPES) expect(validateNode(node(type)), type).toEqual([])
  })
})

function setup(initial: Element) {
  const onCommand = vi.fn()
  const onChange = vi.fn()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(initial)
    return (
      <Inspector
        content={{ schema_version: 1, sections: [section([current as Element])] }}
        node={current}
        document={{ id: 'd-1', kind: 'page', key: 'template:cart', title: 'Cart', path: null, published: null }}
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
  it('offers to take the whole cart apart', async () => {
    const { onCommand } = setup(node('cart_body', {}, 'e_cart'))
    await userEvent.click(await screen.findByTestId('split-parts'))
    expect(onCommand).toHaveBeenLastCalledWith({ type: 'split-parts', nodeId: 'e_cart' })
  })

  it('sets the checkout button’s words and leaves “Continue shopping” out', async () => {
    const { props } = setup(node('cart_checkout'))
    await userEvent.type(await screen.findByLabelText('Words on the checkout button'), 'Order now')
    expect(props().label).toBe('Order now')
    await userEvent.click(screen.getByLabelText('Show “Continue shopping”'))
    expect(props().show_continue).toBe(false)
    expect(screen.queryByLabelText('Words on “Continue shopping”')).toBeNull()
  })

  it('sets the total’s heading and box', async () => {
    const { props } = setup(node('cart_totals'))
    await userEvent.type(await screen.findByLabelText('Heading'), 'Your total')
    expect(props().title).toBe('Your total')
    expect(screen.getByText(/always come from the shopper’s own cart/)).toBeInTheDocument()
  })
})
