import { useState } from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ORDER_LINES_MAX, ORDER_PART_TYPES } from '@/storefront/builder/templates/order-parts'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { allowedIn } from './document-kind'
import { Inspector, type BuilderNode, type ElementsMetadata } from './inspector'
import { buildElement } from './inspector/create-element'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { validateNode } from './inspector/validate'
import { firstInlineField } from './inline-edit'
import { openOrderSummary, orderEntry, removeOrderLine, setOrderEntryHidden, splitOrderSummary, stepOrderEntry } from './order-parts-edit'
import { runPageCheck } from './page-check'
import { coreInsertRefusal, elementsOfType } from './store-page-core'
import { findNode } from './tree'

beforeAll(() => preloadInspectorForms())

/* OP1 editor: the order page's summary taken apart into its parts, their lines, what a design may hold and the parts' forms. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
type Loose = { id: string; type: string; hidden: boolean; props: Record<string, unknown>; translations: Record<string, Record<string, string>>; columns?: Column[] }

const node = (type: string, props: Record<string, unknown> = {}, id = `e_${type}`, over: Record<string, unknown> = {}) => {
  const base = buildElement(type, registry, new Set(), 'template')!
  return { ...base, id, props: { ...base.props, ...props }, ...over } as unknown as Element
}
const section = (elements: Element[]): Section =>
  ({ id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: 'c_sec001', type: 'column', width: { base: 100 }, style: {}, elements } as Column] }) as Section
const content = (...elements: Element[]): BuilderContent => ({ schema_version: 1, sections: [section(elements)] })
const topOf = (page: BuilderContent) => (page.sections[0] as Section).columns[0]!.elements as unknown as Loose[]
const shape = (page: BuilderContent) => topOf(page).map((element) => (element.columns ? element.columns.map((column) => column.elements.map((inner) => inner.type as string)) : element.type))
const get = (page: BuilderContent, type: string) => findNode(page, elementsOfType(page, type)[0]!)!.node as unknown as Loose
const ids = (page: BuilderContent, type: string) => (get(page, type).props.fields as { id: string; hidden: boolean }[]).filter((field) => !field.hidden).map((field) => field.id)
const codes = (page: BuilderContent) =>
  runPageCheck({ content: page, document: { kind: 'page', key: 'template:order' }, theme: null, media: {} })
    .filter((issue) => /^(TEMPLATE_CORE|ORDER)/.test(issue.code))
    .map((issue) => `${issue.code}:${issue.node_id ?? ''}`)

describe('taking the order page apart', () => {
  it('turns the one summary into its parts, placed as they were', () => {
    const before = content(node('order_summary', {}, 'e_sum'))
    const { content: after, id } = splitOrderSummary(before, 'e_sum')
    expect(shape(after)).toEqual(['order_heading', 'order_payment', [['order_items'], ['order_totals']], [['order_address'], ['order_delivery'], ['order_timeline', 'button']]])
    expect(id).toBe(get(after, 'order_heading').id)
    expect(get(after, 'button').translations.bn!.label).toBeTruthy()
    const all = topOf(after).flatMap((element) => [element, ...(element.columns ?? []).flatMap((column) => column.elements as unknown as Loose[])])
    for (const element of all) expect(validateNode(element as unknown as Element), element.type).toEqual([])
    expect(new Set(all.map((element) => element.id)).size).toBe(all.length)
    expect(codes(after)).toEqual([])
    // The page it came from is untouched (undo).
    expect(shape(before)).toEqual(['order_summary'])
  })

  it('keeps what the summary left out, was hidden with, and what stands beside it', () => {
    const summary = node('order_summary', { show_timeline: false, show_address: false, show_items: false }, 'e_sum', { hidden: true })
    const { content: after } = splitOrderSummary(content(node('heading', {}, 'e_top'), summary), 'e_sum')
    expect(shape(after)).toEqual(['heading', 'order_heading', 'order_payment', 'order_totals', [['order_delivery'], ['button']]])
    expect(topOf(after).map((element) => element.hidden)).toEqual([false, true, true, true, true])
  })

  it('goes one under another in a row, as rows do not nest', () => {
    const row = node('inner_row', {}, 'e_row', { columns: [{ id: 'c_in', type: 'column', width: { base: 100 }, style: {}, elements: [node('order_summary', {}, 'e_sum')] }] })
    const { content: after } = splitOrderSummary(content(row), 'e_sum')
    expect(shape(after)).toEqual([[['order_heading', 'order_payment', 'order_items', 'order_totals', 'order_address', 'order_delivery', 'order_timeline', 'button']]])
  })

  it('opens at the clicked card, also one the summary leaves out', () => {
    const opened = openOrderSummary(content(node('order_summary', { show_timeline: false }, 'e_sum')), 'order_timeline')!
    expect(findNode(opened.content, opened.id)?.node.type).toBe('order_timeline')
    expect(openOrderSummary(content(node('heading')), 'order_timeline')).toBeNull()
  })
})

describe('the lines inside a card', () => {
  const own = { id: 'f_own', label: 'Call us', hidden: false }
  const withLine = () => {
    const page = content(node('order_address'))
    const part = get(page, 'order_address')
    return content({ ...part, props: { ...part.props, fields: [...(part.props.fields as object[]), own] }, translations: { bn: { 'fields.f_own.label': 'কল করুন', title: 'ঠিকানা' } } } as unknown as Element)
  }

  it('leaves a standard line out and puts it back; takes an own line away with its Bangla', () => {
    const page = withLine()
    const hidden = setOrderEntryHidden(page, 'e_order_address', 'phone', true)
    expect(ids(hidden, 'order_address')).not.toContain('phone')
    expect(ids(setOrderEntryHidden(hidden, 'e_order_address', 'phone', false), 'order_address')).toContain('phone')
    const removed = removeOrderLine(page, 'e_order_address', 'f_own')
    expect(ids(removed, 'order_address')).not.toContain('f_own')
    expect(get(removed, 'order_address').translations).toEqual({ bn: { title: 'ঠিকানা' } })
    // Neither way round.
    expect(removeOrderLine(page, 'e_order_address', 'phone')).toBe(page)
    expect(setOrderEntryHidden(page, 'e_order_address', 'f_own', true)).toBe(page)
  })

  it('offers editing on the page only for words of the store’s own', () => {
    expect(firstInlineField(content(node('order_address')), 'e_order_address')).toBeNull()
    expect(firstInlineField(content(node('order_address', { title: 'Send to' })), 'e_order_address')).toBe('title')
    expect(firstInlineField(content(node('order_address', {}, 'e_order_address', { translations: { bn: { title: 'ঠিকানা' } } })), 'e_order_address')).toBe('title')
    expect(firstInlineField(content(node('order_address', { fields: [own] })), 'e_order_address')).toBe('fields.f_own.label')
  })

  it('never leaves out what a card is for', () => {
    const page = content(node('order_payment'))
    expect(orderEntry(get(page, 'order_payment'), 'pay')).toMatchObject({ fixed: true })
    expect(setOrderEntryHidden(page, 'e_order_payment', 'pay', true)).toBe(page)
  })

  it('moves a line past the ones left out', () => {
    const page = setOrderEntryHidden(withLine(), 'e_order_address', 'phone', true)
    expect(ids(stepOrderEntry(page, 'e_order_address', 'f_own', -1), 'order_address')).toEqual(['name', 'address_line', 'area', 'f_own', 'division'])
    expect(stepOrderEntry(page, 'e_order_address', 'f_own', 1)).toBe(page)
  })
})

describe('what an order page design may hold', () => {
  it('offers the parts only in the order page design', () => {
    for (const type of ORDER_PART_TYPES) {
      const meta = registry.types.find((t) => t.type === type)!
      expect(allowedIn(meta, 'template', 'order'), type).toBe(true)
      expect(allowedIn(meta, 'template', 'checkout'), type).toBe(false)
      expect(allowedIn(meta, 'page'), type).toBe(false)
    }
  })

  it('holds the summary or its parts, each once, and always how to pay', () => {
    const made = content(node('order_payment'), node('order_items'))
    expect(coreInsertRefusal(content(node('order_summary')), 'order_items', 'order')).toBeNull()
    expect(coreInsertRefusal(made, 'order_summary', 'order')).toMatch(/made of parts already/)
    expect(coreInsertRefusal(made, 'order_items', 'order')).toMatch(/already has “Ordered products”/)
    expect(coreInsertRefusal(made, 'order_totals', 'order')).toBeNull()
    expect(codes(made)).toEqual([])
    expect(codes(content(node('order_items')))).toEqual(['TEMPLATE_CORE_MISSING:'])
    expect(codes(content(node('order_payment'), node('order_summary', {}, 'e_sum')))).toEqual(['ORDER_PARTS_MIXED:e_sum'])
    expect(codes(content(node('order_payment'), node('order_items'), node('order_items', {}, 'e_twice')))).toEqual(['TEMPLATE_CORE_DUPLICATE:e_twice'])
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
        document={{ id: 'd-1', kind: 'page', key: 'template:order', title: 'Order', path: null, published: null }}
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
  it('offers to take the whole summary apart', async () => {
    const { onCommand } = setup(node('order_summary', {}, 'e_sum'))
    await userEvent.click(await screen.findByTestId('split-parts'))
    expect(onCommand).toHaveBeenCalledWith({ type: 'split-parts', nodeId: 'e_sum' })
  })

  it('removes a line, puts it back, and adds lines of its own', async () => {
    const user = userEvent.setup()
    const { props } = setup(node('order_delivery'))
    const list = await screen.findByTestId('item-list-fields')
    const field = (id: string) => (props().fields as { id: string; label: string; hidden: boolean }[]).find((entry) => entry.id === id)
    await user.click(within(list).getByRole('button', { name: 'Remove Courier and tracking' }))
    expect(field('courier')).toMatchObject({ hidden: true })
    await user.click(within(list).getByRole('button', { name: 'Put Courier and tracking back' }))
    expect(field('courier')).toMatchObject({ hidden: false })
    // The new line opens by itself, ready to type.
    await user.click(screen.getByRole('button', { name: 'Add a line of text' }))
    const input = await screen.findByLabelText('Your own text')
    await user.clear(input)
    await user.type(input, 'Questions? Call us.')
    const line = (props().fields as { id: string; label: string }[]).at(-1)!
    expect(line.label).toBe('Questions? Call us.')
    await user.click(within(list).getByRole('button', { name: 'Remove Questions? Call us.' }))
    expect(field(line.id)).toBeUndefined()
  })

  it('has no bin on what the card is for, and stops at the most lines', async () => {
    const fields = [{ id: 'totals', label: '', hidden: false }, ...Array.from({ length: ORDER_LINES_MAX }, (_, i) => ({ id: `f_line${i}`, label: `Line ${i}`, hidden: false }))]
    const { props } = setup(node('order_totals', { fields }))
    const user = userEvent.setup()
    expect(await screen.findByRole('button', { name: 'Remove Line 0' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Amounts' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a line of text' })).toBeDisabled()
    await user.type(screen.getByLabelText('Words for the total'), 'To pay')
    expect(props().total_label).toBe('To pay')
  })

  it('says what is wrong with an own line', () => {
    const fields = [{ id: 'steps', label: '', hidden: false }, { id: 'f_empty', label: '', hidden: false }]
    expect(validateNode(node('order_timeline', { fields }))).toEqual([expect.objectContaining({ message: 'Enter the text, or remove the line.' })])
  })
})
