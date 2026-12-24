import { useState } from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { CHECKOUT_FIELDS_MAX, CHECKOUT_PART_TYPES, CHECKOUT_REQUIRED_PARTS } from '@/storefront/builder/templates/checkout-parts'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { splitCheckoutBody } from './checkout-parts-edit'
import { allowedIn } from './document-kind'
import { Inspector, type BuilderNode, type ElementsMetadata } from './inspector'
import { withFieldKind } from './inspector/checkout-model'
import { buildElement } from './inspector/create-element'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { validateNode } from './inspector/validate'
import { runPageCheck } from './page-check'
import { coreInsertRefusal, elementsOfType } from './store-page-core'

beforeAll(() => preloadInspectorForms())

/* CB1–CB3 editor: the checkout taken apart into its parts, what a design may hold, the page check and the parts' forms. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
type AnyElement = Omit<Element, 'props'> & { props: Record<string, unknown> }

const node = (type: string, props: Record<string, unknown> = {}, id = `e_${type}`, over: Record<string, unknown> = {}) => {
  const base = buildElement(type, registry, new Set(), 'template')!
  return { ...base, id, props: { ...base.props, ...props }, ...over } as unknown as Element
}
const section = (elements: Element[], id = 's_sec001'): Section =>
  ({ id, type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: `c_${id.slice(2)}`, type: 'column', width: { base: 100 }, style: {}, elements } as Column] }) as Section
const content = (...elements: Element[]): BuilderContent => ({ schema_version: 1, sections: [section(elements)] })
const parts = (...without: string[]) => CHECKOUT_REQUIRED_PARTS.filter((type) => !without.includes(type)).map((type) => node(type))
const check = (page: BuilderContent) => runPageCheck({ content: page, document: { kind: 'page', key: 'template:checkout' }, theme: null, media: {} })
const codes = (page: BuilderContent) => check(page).filter((issue) => /^(TEMPLATE_CORE|CHECKOUT)/.test(issue.code)).map((issue) => `${issue.code}:${issue.node_id ?? ''}`)

describe('taking the checkout apart (CB1)', () => {
  it('turns the one form into its parts, side by side, keeping its look', () => {
    const body = node('checkout_body', { section_style: 'outlined', delivery_style: 'grid', accent_color: '#ff0000', card_radius: 'large', card_color: '#fff7ed', input_style: 'underline', trust_text: 'Safe', mobile_bar: false }, 'e_body', { translations: { bn: { trust_text: 'নিরাপদ' } } })
    const before = content(body)
    const { content: after, id } = splitCheckoutBody(before, 'e_body')
    expect(elementsOfType(before, 'checkout_body')).toEqual(['e_body'])
    expect(elementsOfType(after, 'checkout_body')).toEqual([])
    const columns = (after.sections[0] as Section).columns
    expect(columns.map((column) => column.elements.map((element) => element.type as string))).toEqual([
      ['checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment', 'checkout_extra', 'checkout_notes', 'checkout_submit'],
      ['checkout_summary'],
    ])
    expect(columns[0]!.width).toMatchObject({ mobile: 100 })
    const get = (type: string) => columns.flatMap((column) => column.elements).find((element) => (element.type as string) === type) as unknown as AnyElement & { translations: Record<string, Record<string, string>> }
    expect(id).toBe(get('checkout_contact').id)
    expect(get('checkout_contact').props).toMatchObject({ box: 'outlined', input_style: 'underline' })
    expect(get('checkout_contact').style).toMatchObject({ base: { background: { color: '#fff7ed' }, border: { radius: { tl: '24px' } } } })
    expect(get('checkout_delivery').props).toMatchObject({ option_style: 'grid', accent_color: '#ff0000' })
    expect(get('checkout_payment').props).toMatchObject({ option_style: 'cards' })
    expect(get('checkout_submit')).toMatchObject({ props: { trust_text: 'Safe', mobile_bar: false }, translations: { bn: { trust_text: 'নিরাপদ' } } })
    // Ready to publish: valid nodes, nothing missing.
    for (const column of columns) for (const element of column.elements) expect(validateNode(element), element.type).toEqual([])
    expect(codes(after)).toEqual([])
  })

  it('leaves the rest of the section alone: the parts take the form’s place in a row', () => {
    const { content: after } = splitCheckoutBody(content(node('heading', {}, 'e_top'), node('checkout_body', { summary_position: 'left' }, 'e_body')), 'e_body')
    const elements = (after.sections[0] as Section).columns[0]!.elements as unknown as (AnyElement & { columns?: Column[] })[]
    expect(elements.map((element) => element.type)).toEqual(['heading', 'inner_row'])
    expect(elements[1]!.columns!.map((column) => column.elements.length)).toEqual([1, 7])
    expect(codes(after)).toEqual([])
  })

  it('does nothing for another element', () => {
    const page = content(node('heading', {}, 'e_top'))
    expect(splitCheckoutBody(page, 'e_top')).toEqual({ content: page, id: null })
  })
})

describe('what a checkout design may hold (CB1)', () => {
  it('offers the parts only in the checkout design', () => {
    for (const type of CHECKOUT_PART_TYPES) {
      const meta = registry.types.find((t) => t.type === type)!
      expect(allowedIn(meta, 'template', 'checkout'), type).toBe(true)
      expect(allowedIn(meta, 'template', 'cart'), type).toBe(false)
      expect(allowedIn(meta, 'page'), type).toBe(false)
    }
  })

  it('holds the whole form or its parts, each once, and a few own inputs', () => {
    const whole = content(node('checkout_body'))
    // CB4: adding a part or an own input opens the form into its parts (commands.ts).
    expect(coreInsertRefusal(whole, 'checkout_contact', 'checkout')).toBeNull()
    expect(coreInsertRefusal(whole, 'checkout_field', 'checkout')).toBeNull()
    const made = content(...parts())
    expect(coreInsertRefusal(made, 'checkout_body', 'checkout')).toMatch(/made of parts already/)
    expect(coreInsertRefusal(made, 'checkout_contact', 'checkout')).toMatch(/already has “Contact details”/)
    expect(coreInsertRefusal(made, 'checkout_notes', 'checkout')).toBeNull()
    expect(coreInsertRefusal(made, 'checkout_field', 'checkout')).toBeNull()
    const full = content(...parts(), ...Array.from({ length: CHECKOUT_FIELDS_MAX }, (_, i) => node('checkout_field', {}, `e_f${i}`)))
    expect(coreInsertRefusal(full, 'checkout_field', 'checkout')).toMatch(/at most 20/)
  })

  it('checks that everyone can order before it goes live', () => {
    expect(codes(content(...parts()))).toEqual([])
    const missing = check(content(...parts('checkout_payment'))).find((issue) => issue.code === 'TEMPLATE_CORE_MISSING')!
    expect(missing).toMatchObject({ severity: 'error', fix: { type: 'checkout_payment' } })
    expect(codes(content(...parts(), node('checkout_body', {}, 'e_body')))).toContain('CHECKOUT_PARTS_MIXED:e_body')
    expect(codes(content(...parts(), node('checkout_contact', {}, 'e_twice')))).toEqual(['TEMPLATE_CORE_DUPLICATE:e_twice'])
    const phonesOff = { visibility: { desktop: true, tablet: true, mobile: false } }
    expect(codes(content(...parts('checkout_submit'), node('checkout_submit', {}, 'e_go', phonesOff)))).toEqual(['TEMPLATE_CORE_CONDITIONAL:e_go'])
    // An own input: only a required one must show to everyone.
    expect(codes(content(...parts(), node('checkout_field', { label: 'Gift' }, 'e_gift', phonesOff)))).toEqual([])
    expect(codes(content(...parts(), node('checkout_field', { label: 'Gift', required: true }, 'e_gift', phonesOff)))).toEqual(['TEMPLATE_CORE_CONDITIONAL:e_gift'])
  })
})

function setup(initial: Element) {
  const onChange = vi.fn()
  const onCommand = vi.fn()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(initial)
    return (
      <Inspector
        content={{ schema_version: 1, sections: [section([current as Element])] }}
        node={current}
        document={{ id: 'd-1', kind: 'page', key: 'template:checkout', title: 'Checkout', path: null, published: null }}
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
  const user = userEvent.setup()
  const choose = async (field: string, option: string) => {
    await user.click(screen.getByRole('combobox', { name: field }))
    await user.click(await screen.findByRole('option', { name: option }))
  }
  return { user, choose, onCommand, last: () => (onChange.mock.calls.at(-1)![0] as unknown as AnyElement).props }
}

describe('the parts’ forms', () => {
  it('offers to take the whole form apart', async () => {
    const { user, onCommand } = setup(node('checkout_body', {}, 'e_body'))
    await user.click(screen.getByRole('button', { name: 'Edit each part separately' }))
    expect(onCommand).toHaveBeenCalledWith({ type: 'split-parts', nodeId: 'e_body' })
  })

  it('changes a standard field’s words, width and place; its list stays the same fields', async () => {
    const { user, choose, last } = setup(node('checkout_contact'))
    await user.type(screen.getByRole('textbox', { name: 'Heading' }), 'You')
    expect(last().title).toBe('You')
    const list = screen.getByText('E-mail').closest('li') as HTMLElement
    expect(within(screen.getByTestId('item-list-fields')).queryByRole('button', { name: /^Add/ })).toBeNull()
    expect(within(list).queryByRole('button', { name: /Duplicate/ })).toBeNull()
    await user.click(within(list).getByRole('button', { name: /E-mail/, expanded: false }))
    await user.click(screen.getByRole('switch', { name: 'Leave this field out' }))
    await choose('Width', 'Whole row')
    expect((last().fields as { id: string }[]).find((field) => field.id === 'email')).toMatchObject({ hidden: true, width: 'full' })
    expect((last().fields as { id: string }[]).map((field) => field.id)).toEqual(['name', 'email', 'phone'])
  })

  it('styles the order button', async () => {
    const { user, choose, last } = setup(node('checkout_submit'))
    await user.type(screen.getByRole('textbox', { name: 'Button text' }), 'Buy now')
    await choose('Button size', 'Large')
    await choose('Button width and place', 'Right')
    await user.click(screen.getByRole('switch', { name: 'Own button colour' }))
    expect(last()).toMatchObject({ label: 'Buy now', button_size: 'lg', button_align: 'right' })
    expect(last().button_color).not.toBeNull()
  })

  it('makes an own input of any kind; a changed kind keeps what applies', async () => {
    const { user, last } = setup(node('checkout_field', { label: 'Gift', max_length: 40 }))
    await user.click(screen.getByRole('radio', { name: 'Hidden value' }))
    expect(last()).toMatchObject({ kind: 'hidden', label: 'Gift', max_length: null, required: false })
    expect(screen.queryByRole('switch', { name: /must/i })).toBeNull()
    await user.type(screen.getByRole('textbox', { name: 'Value' }), 'winter')
    expect(last().default_value).toBe('winter')
  })

  it('removes a field, puts it back and says which ones every order needs (CB4)', async () => {
    const { user, onCommand } = setup(node('checkout_contact'))
    await user.click(await screen.findByRole('button', { name: 'Remove E-mail' }))
    expect(onCommand).toHaveBeenLastCalledWith({ type: 'set-checkout-field', nodeId: 'e_checkout_contact', field: 'email', hidden: true })
    expect(screen.getByRole('button', { name: /Full name can’t be removed/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Full name' })).toBeNull()
  })

  it('adds a field of a kind to a part’s box (CB4)', async () => {
    const { user, onCommand } = setup(node('checkout_payment'))
    await user.click(within(await screen.findByTestId('box-fields')).getByRole('button', { name: 'Add a field' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Drop-down list' }))
    expect(onCommand).toHaveBeenLastCalledWith({ type: 'add-checkout-field', place: 'payment', fieldKind: 'select' })
  })

  it('a label is only words: no question settings (CB4)', async () => {
    setup(node('checkout_field', withFieldKind({ ...node('checkout_field').props, required: true } as never, 'label') as never))
    expect(await screen.findByLabelText('Text')).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Must be filled in' })).toBeNull()
    expect(withFieldKind({ ...node('checkout_field').props, required: true } as never, 'label')).toMatchObject({ kind: 'label', required: false })
  })

  it('says what is wrong with an own input', () => {
    const messages = (props: Record<string, unknown>) => validateNode(node('checkout_field', props)).map((error) => error.message)
    expect(messages({ label: 'Gift' })).toEqual([])
    expect(messages({ label: 'Gift', place: 'email', width: 'half' })).toEqual([])
    expect(messages({ label: 'Gift', place: 'summary' })).toEqual(['Choose one of the options.'])
    expect(messages({ label: '' })).toEqual(['Enter the question.'])
    expect(messages({ label: 'A', kind: 'number', min: 5, max: 2 })).toEqual(['The largest number must not be below the smallest.'])
    expect(messages({ label: 'A', min_length: 9, max_length: 3 })).toEqual(['The fewest characters must not be above the most.'])
    expect(messages({ label: 'A', kind: 'select', options: [] })).toEqual(['Give 2 to 20 choices.'])
    expect(messages({ label: 'A', read_only: true })).toEqual(['Enter a value: shoppers can’t type one.'])
    const base = node('checkout_field', { label: 'A', default_value: 'hello', read_only: true }) as unknown as { props: Parameters<typeof withFieldKind>[0] }
    expect(withFieldKind(base.props, 'number')).toMatchObject({ kind: 'number', default_value: '', read_only: false })
    expect(withFieldKind(base.props, 'select').options).toHaveLength(2)
  })
})
