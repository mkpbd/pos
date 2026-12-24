import { describe, expect, it } from 'vitest'
import { elementMeta } from '@/storefront/builder/registry'
import { CHECKOUT_BOX_PLACES, CHECKOUT_PART_ENUMS, CHECKOUT_REQUIRED_PARTS } from '@/storefront/builder/templates/checkout-parts'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { boxOf, canStepOwnField, clickedBoxTarget, elementOfType, fieldsInBox, insertOwnField, layerBoxTarget, moveOwnField, moveOwnFieldOut, openCheckoutForm, setFieldHidden, stepOwnField, stepsPast } from './checkout-fields-edit'
import { computeDropTarget } from './drop-targets'
import { moveBy } from './tree'

/* CB4: own inputs inside the checkout parts' boxes — adding, moving, dropping — and opening the whole form at a field. */

const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const node = (type: string, props: Record<string, unknown> = {}, id = `e_${type}`) => ({ id, type, ...common, props: { ...structuredClone(elementMeta(type)!.props), ...props } }) as unknown as Element
const own = (id: string, place = '', props: Record<string, unknown> = {}) => node('checkout_field', { label: id, place, ...props }, id)
const page = (...elements: Element[]): BuilderContent => ({
  schema_version: 1,
  sections: [{ id: 's_a', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: 'c_a', type: 'column', width: { base: 100 }, style: {}, elements } as unknown as Column] } as unknown as Section],
})
const order = (content: BuilderContent) => (content.sections[0] as Section).columns[0]!.elements.map((element) => element.id)
const places = (content: BuilderContent, part: 'checkout_contact' | 'checkout_address') => fieldsInBox(content, part).map((field) => `${field.id}:${(field.props as unknown as { place: string }).place}`)
const [contact, address] = [node('checkout_contact'), node('checkout_address')]

it('knows every place the server does', () => {
  expect(['', ...Object.values(CHECKOUT_BOX_PLACES).flat()]).toEqual([...CHECKOUT_PART_ENUMS.fieldPlace])
  for (const part of Object.keys(CHECKOUT_BOX_PLACES)) expect(CHECKOUT_REQUIRED_PARTS as readonly string[]).toContain(part)
})

describe('own inputs in a box (CB4)', () => {
  it('adds one after a standard field, as wide as that and with the box’s look', () => {
    const outlined = node('checkout_contact', { input_style: 'underline' })
    const after = insertOwnField(page(outlined, address), own('f_new'), { kind: 'checkout-box', place: 'email', before: null })
    expect(order(after)).toEqual(['e_checkout_contact', 'f_new', 'e_checkout_address'])
    expect(elementOfType(after, 'checkout_field')!.props).toMatchObject({ place: 'email', width: 'half', input_style: 'underline' })
    // A long text starts on a row of its own.
    const long = insertOwnField(page(contact), own('f_long', '', { kind: 'textarea' }), { kind: 'checkout-box', place: 'email', before: null })
    expect(elementOfType(long, 'checkout_field')!.props).toMatchObject({ width: 'full' })
  })

  it('goes with its part wherever that is, and stands by itself without it', () => {
    const content = page(own('f_a', 'phone'), address, contact)
    expect(boxOf(content, 'f_a')).toBe('checkout_contact')
    expect(boxOf(page(own('f_a', 'phone'), address), 'f_a')).toBeNull()
    expect(boxOf(page(own('f_a'), contact), 'f_a')).toBeNull()
  })

  it('moves up and down past own inputs and standard fields, up to the box’s ends', () => {
    let content = page(contact, own('f_a', 'name'), own('f_b', 'name'))
    content = stepOwnField(content, 'f_a', 1)
    expect(places(content, 'checkout_contact')).toEqual(['f_b:name', 'f_a:name'])
    content = stepOwnField(content, 'f_a', 1)
    expect(places(content, 'checkout_contact')).toEqual(['f_b:name', 'f_a:email'])
    content = stepOwnField(stepOwnField(content, 'f_b', -1), 'f_a', -1)
    expect(places(content, 'checkout_contact')).toEqual(['f_b:contact_start', 'f_a:name'])
    expect(canStepOwnField(content, 'f_b', -1)).toBe(false)
    expect(canStepOwnField(content, 'f_b', 1)).toBe(true)
    expect(canStepOwnField(content, 'e_checkout_contact', 1)).toBeNull()
    // A field left out is passed over: standing next to it would show no move.
    const without = setFieldHidden(page(contact, own('f_a', 'name')), 'e_checkout_contact', 'email', true)
    expect(places(stepOwnField(without, 'f_a', 1), 'checkout_contact')).toEqual(['f_a:phone'])
  })

  it('moves to another box, and out of it to stand by itself', () => {
    const content = page(contact, own('f_a', 'name'), address, own('f_b', 'district'))
    const moved = moveOwnField(content, 'f_a', { kind: 'checkout-box', place: 'district', before: 'f_b' })
    expect(places(moved, 'checkout_address')).toEqual(['f_a:district', 'f_b:district'])
    expect(fieldsInBox(moved, 'checkout_contact')).toEqual([])
    const out = moveOwnFieldOut(content, 'f_a', { kind: 'column', columnId: 'c_a', index: 4 })
    expect(order(out)).toEqual(['e_checkout_contact', 'e_checkout_address', 'f_b', 'f_a'])
    expect(boxOf(out, 'f_a')).toBeNull()
  })

  it('lets other items pass the inputs drawn in boxes in one step', () => {
    const content = page(contact, own('f_a', 'name'), own('f_b', 'phone'), address)
    expect(stepsPast(content, 'e_checkout_contact', 1)).toBe(3)
    expect(stepsPast(page(contact, own('f_a', 'name')), 'e_checkout_contact', 1)).toBe(0)
    expect(stepsPast(page(contact, own('f_a'), address), 'e_checkout_contact', 1)).toBe(1)
    const moved = [1, 2, 3].reduce((c) => moveBy(c, 'e_checkout_contact', 1), content)
    expect(order(moved)).toEqual(['f_a', 'f_b', 'e_checkout_address', 'e_checkout_contact'])
    expect(places(moved, 'checkout_contact')).toEqual(['f_a:name', 'f_b:phone'])
  })

  it('joins a box in Layers only next to one of its inputs', () => {
    const content = page(contact, own('f_a', 'name'), address, own('f_b'))
    const at = (index: number) => layerBoxTarget(content, 'f_b', { kind: 'column', columnId: 'c_a', index })
    expect(at(2)).toEqual({ kind: 'checkout-box', place: 'name', before: null })
    expect(at(1)).toEqual({ kind: 'checkout-box', place: 'name', before: 'f_a' })
    expect(at(0)).toBeNull()
    expect(at(4)).toBe('same')
  })
})

describe('where a click in Add puts an own input (CB4)', () => {
  const content = page(contact, own('f_a', 'name'), address, node('heading', {}, 'e_h'))
  it.each([
    ['the clicked field', 'e_checkout_contact', 'email', { place: 'email', before: null }],
    ['the selected part', 'e_checkout_address', null, { place: 'address_end', before: null }],
    ['the selected own input', 'f_a', null, { place: 'name', before: null }],
    ['nothing selected', null, null, { place: 'contact_end', before: null }],
  ])('%s', (_, selection, item, target) => {
    expect(clickedBoxTarget(content, selection, item)).toEqual({ kind: 'checkout-box', ...target })
  })
  it('beside any other element: by itself', () => expect(clickedBoxTarget(content, 'e_h', null)).toBeNull())
  it('on the whole form: the clicked field or part, else the contact details', () => {
    const whole = page(node('checkout_body'))
    expect(clickedBoxTarget(whole, 'e_checkout_body', 'district')).toMatchObject({ place: 'district' })
    expect(clickedBoxTarget(whole, 'e_checkout_body', 'checkout_payment')).toMatchObject({ place: 'payment' })
    expect(clickedBoxTarget(whole, 'e_checkout_body', 'checkout_summary')).toMatchObject({ place: 'contact_end' })
  })
})

describe('opening the whole form at a field (CB4)', () => {
  it('selects the part that holds it', () => {
    const whole = page(node('checkout_body'))
    const field = openCheckoutForm(whole, 'district')!
    expect(field).toMatchObject({ id: elementOfType(field.content, 'checkout_address')!.id, field: 'district' })
    const part = openCheckoutForm(whole, 'checkout_payment')!
    expect(part).toMatchObject({ id: elementOfType(part.content, 'checkout_payment')!.id, field: null })
    expect(openCheckoutForm(page(contact), 'name')).toBeNull()
  })

  it('leaves out only the fields an order can do without', () => {
    const content = page(contact)
    const without = setFieldHidden(content, 'e_checkout_contact', 'email', true)
    expect((elementOfType(without, 'checkout_contact')!.props as unknown as { fields: { id: string; hidden: boolean }[] }).fields.find((field) => field.id === 'email')).toMatchObject({ hidden: true })
    expect(setFieldHidden(content, 'e_checkout_contact', 'phone', true)).toBe(content)
  })
})

describe('dropping an own input over a box (CB4)', () => {
  // Contact: name over the whole row, e-mail and number side by side; payment without standard fields.
  const rects = { s_a: { x: 0, y: 0, w: 600, h: 500 }, c_a: { x: 0, y: 0, w: 600, h: 500 }, e_checkout_contact: { x: 0, y: 20, w: 600, h: 200 }, e_checkout_payment: { x: 0, y: 250, w: 600, h: 100 } }
  const items = { e_checkout_contact: { name: { x: 20, y: 60, w: 560, h: 50 }, email: { x: 20, y: 130, w: 270, h: 50 }, phone: { x: 310, y: 130, w: 270, h: 50 } } }
  const content = page(contact, node('checkout_payment'))
  const drop = (x: number, y: number, type = 'checkout_field') => computeDropTarget(content, rects, { x, y }, { kind: 'new', type }, 600, items)!
  it.each([
    ['above the first field', 100, 65, { place: 'contact_start' }, 'line'],
    ['between the rows', 100, 118, { place: 'name' }, 'line'],
    ['between two fields side by side', 320, 150, { place: 'email' }, 'vline'],
    ['below the last field', 400, 205, { place: 'contact_end' }, 'line'],
    ['a box without standard fields', 300, 300, { place: 'payment' }, 'line'],
  ])('%s', (_, x, y, target, kind) => {
    expect(drop(x, y)).toMatchObject({ target: { kind: 'checkout-box', before: null, ...target }, indicator: { kind } })
  })
  it('goes by itself between the boxes; other elements never go in', () => {
    expect(drop(300, 235).target).toEqual({ kind: 'column', columnId: 'c_a', index: 1 })
    expect(drop(100, 118, 'heading').target.kind).toBe('column')
  })
  it('goes before an own input that is there', () => {
    const there = page(contact, own('f_a', 'name'))
    const result = computeDropTarget(there, { ...rects, f_a: { x: 20, y: 115, w: 560, h: 10 } }, { x: 100, y: 113 }, { kind: 'new', type: 'checkout_field' }, 600, items)
    expect(result!.target).toEqual({ kind: 'checkout-box', place: 'name', before: 'f_a' })
  })
  it('works over the one checkout form too', () => {
    const whole = page(node('checkout_body'))
    const result = computeDropTarget(whole, { s_a: rects.s_a, c_a: rects.c_a, e_checkout_body: rects.s_a }, { x: 100, y: 118 }, { kind: 'new', type: 'checkout_field' }, 600, { e_checkout_body: { checkout_contact: rects.e_checkout_contact, ...items.e_checkout_contact } })
    expect(result!.target).toMatchObject({ kind: 'checkout-box', place: 'name' })
  })
})
