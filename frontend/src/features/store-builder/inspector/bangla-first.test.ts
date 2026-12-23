import { describe, expect, it } from 'vitest'
import type { Element } from '@/storefront/builder/types'
import { swapErrors, swapTexts, unswapTexts } from './bangla-first'

const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null }
const heading = (text: string, bn?: string) =>
  ({ id: 'e_head01', type: 'heading', props: { text, level: 2, link: null }, ...common, translations: bn === undefined ? {} : { bn: { text: bn } } }) as unknown as Element
const accordion = (items: { id: string; title: string; html: string }[], bn: Record<string, string> = {}) =>
  ({ id: 'e_acc001', type: 'accordion', props: { items, open_first: true, allow_multiple: false, style: 'boxed' }, ...common, translations: Object.keys(bn).length ? { bn } : {} }) as unknown as Element
const faq = (title: string | null, bn?: string) =>
  ({ id: 'e_faq001', type: 'faq_list', props: { title, style: 'accordion' }, ...common, translations: bn === undefined ? {} : { bn: { title: bn } } }) as unknown as Element

const props = (node: Element) => node.props as Record<string, unknown>
const bnOf = (node: Element) => (node.translations as { bn?: Record<string, string> }).bn

describe('PB2: Bangla first — swapping texts', () => {
  it('puts Bangla in the main field and English in the box; swapping back gives the same node', () => {
    const real = heading('Eid offer', 'ঈদ অফার')
    const view = swapTexts(real)
    expect(props(view).text).toBe('ঈদ অফার')
    expect(bnOf(view)).toEqual({ text: 'Eid offer' })
    expect(swapTexts(view)).toEqual(real)
    expect(unswapTexts(view, real)).toEqual(real)
  })

  it('a text without Bangla shows an empty main field; typing there writes Bangla and keeps English', () => {
    const real = heading('Eid offer')
    const view = swapTexts(real)
    expect(props(view).text).toBe('')
    expect(bnOf(view)).toEqual({ text: 'Eid offer' })

    const typed = unswapTexts({ ...view, props: { ...props(view), text: 'ঈদ অফার' } } as unknown as Element, real)
    expect(props(typed).text).toBe('Eid offer')
    expect(bnOf(typed)).toEqual({ text: 'ঈদ অফার' })
  })

  it('editing the English box changes the base text only', () => {
    const real = heading('Eid offer', 'ঈদ অফার')
    const view = swapTexts(real)
    const next = unswapTexts({ ...view, translations: { bn: { text: 'Eid sale' } } } as unknown as Element, real)
    expect(props(next).text).toBe('Eid sale')
    expect(bnOf(next)).toEqual({ text: 'ঈদ অফার' })
  })

  it('other changes keep every text exactly as it was, Bangla-less and null texts included', () => {
    const real = faq(null)
    const view = swapTexts(real)
    expect(props(view).title).toBeNull()
    const next = unswapTexts({ ...view, props: { ...props(view), style: 'list' } } as unknown as Element, real)
    expect(next).toEqual({ ...real, props: { title: null, style: 'list' } })

    const optional = faq('', 'প্রশ্ন')
    const restyled = unswapTexts({ ...swapTexts(optional), props: { ...props(swapTexts(optional)), style: 'list' } } as unknown as Element, optional)
    expect(props(restyled).title).toBe('')
    expect(bnOf(restyled)).toEqual({ title: 'প্রশ্ন' })
  })

  it('list items: new items get their text in both languages; removed items lose their Bangla', () => {
    const real = accordion(
      [{ id: 'a', title: 'Delivery?', html: '<p>2 days</p>' }, { id: 'b', title: 'Returns?', html: '<p>7 days</p>' }],
      { 'items.a.title': 'ডেলিভারি?', 'items.b.title': 'ফেরত?' },
    )
    const view = swapTexts(real)
    const items = (props(view).items as { id: string; title: string; html: string }[])
    expect(items.map((i) => i.title)).toEqual(['ডেলিভারি?', 'ফেরত?'])
    expect(items[0]!.html).toBe('')

    // Remove b, add c (typed in Bangla in the main field).
    const changed = { ...view, props: { ...props(view), items: [items[0], { id: 'c', title: 'পেমেন্ট?', html: '' }] } } as unknown as Element
    const next = unswapTexts(changed, real)
    expect(props(next).items).toEqual([{ id: 'a', title: 'Delivery?', html: '<p>2 days</p>' }, { id: 'c', title: 'পেমেন্ট?', html: '' }])
    expect(bnOf(next)).toEqual({ 'items.a.title': 'ডেলিভারি?', 'items.c.title': 'পেমেন্ট?' })
  })

  it('clearing the English box leaves English blank (its problem then shows on the box), never refilled from Bangla', () => {
    const real = heading('Eid offer', 'ঈদ অফার')
    const view = swapTexts(real)
    const next = unswapTexts({ ...view, translations: {} } as unknown as Element, real)
    expect(props(next).text).toBe('')
    expect(bnOf(next)).toEqual({ text: 'ঈদ অফার' })
    expect(bnOf(swapTexts(next))).toBeUndefined()
  })

  it('clearing a Bangla text removes it and leaves English', () => {
    const real = heading('Eid offer', 'ঈদ অফার')
    const view = swapTexts(real)
    const next = unswapTexts({ ...view, props: { ...props(view), text: '' } } as unknown as Element, real)
    expect(props(next).text).toBe('Eid offer')
    expect(bnOf(next)).toBeUndefined()
  })

  it('elements without texts pass through', () => {
    const spacer = { id: 'e_sp0001', type: 'spacer', props: { height: { base: 24 } }, ...common, translations: {} } as unknown as Element
    expect(swapTexts(spacer)).toBe(spacer)
  })

  it('swaps the problems: base problems show on the English box, Bangla problems on the main field', () => {
    const real = heading('', 'ঈদ')
    expect(swapErrors({ text: 'Enter 1 to 200 characters.', level: 'Pick a level.' }, real)).toEqual({ 'translations.bn.text': 'Enter 1 to 200 characters.', level: 'Pick a level.' })
    expect(swapErrors({ 'translations.bn.text': 'Too long.' }, real)).toEqual({ text: 'Too long.', 'config.text': 'Too long.' })
  })
})
