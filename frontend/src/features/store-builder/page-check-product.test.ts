import type { BuilderContent } from '@/storefront/builder/types'
import { runPageCheck } from './page-check'

/* B22b: the check panel's warnings of a product page layout. */

const el = (id: string, type: string, hidden = false) => ({ id, type, props: {}, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden, schedule: null, translations: {} })
const doc = (...elements: ReturnType<typeof el>[]): BuilderContent =>
  ({
    schema_version: 1,
    sections: [{ id: 's_1', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {}, columns: [{ id: 'c_1', type: 'column', width: { base: 100 }, style: {}, elements }] }],
  }) as unknown as BuilderContent

const codes = (content: BuilderContent, key = 'product_layout') =>
  runPageCheck({ content, document: { kind: key.startsWith('product_layout') ? 'product_layout' : 'page', key }, theme: null, media: {} }).map((i) => [i.code, i.severity, i.node_id])

describe('page check: product page layouts (B22b)', () => {
  it('warns without a product name or a Buy block, each with an Add fix', () => {
    const issues = runPageCheck({ content: doc(el('e_gal', 'product_gallery')), document: { kind: 'product_layout', key: 'product_layout' }, theme: null, media: {} })
    const title = issues.find((i) => i.code === 'product_title_missing')!
    const buy = issues.find((i) => i.code === 'product_buy_missing')!
    expect(title).toMatchObject({ severity: 'warning', node_id: null, fix: { kind: 'insert', type: 'product_title' } })
    expect(buy).toMatchObject({ severity: 'warning', node_id: null, fix: { kind: 'insert', type: 'product_buy' } })
    expect(buy.message).toContain('no Buy block')
  })

  it('a hidden name or Buy block counts as missing; a version for a category is checked too', () => {
    const found = codes(doc(el('e_t', 'product_title', true), el('e_b', 'product_buy', true)), 'product_layout@category:0a000000-0000-4000-8000-000000000001')
    expect(found).toContainEqual(['product_title_missing', 'warning', null])
    expect(found).toContainEqual(['product_buy_missing', 'warning', null])
  })

  it('is quiet with both, and marks a second Buy block as an error (the server’s code)', () => {
    expect(codes(doc(el('e_t', 'product_title'), el('e_b', 'product_buy'))).filter(([code]) => String(code).startsWith('product_') || code === 'PRODUCT_BUY_DUPLICATE')).toEqual([])
    const found = codes(doc(el('e_t', 'product_title'), el('e_b', 'product_buy'), el('e_b2', 'product_buy')))
    expect(found).toContainEqual(['PRODUCT_BUY_DUPLICATE', 'error', 'e_b2'])
    expect(found).not.toContainEqual(['PRODUCT_BUY_DUPLICATE', 'error', 'e_b'])
  })

  it('other documents get none of these', () => {
    expect(codes(doc(), 'home').map(([code]) => code)).not.toContain('product_title_missing')
  })
})
