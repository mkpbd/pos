import { describe, expect, it } from 'vitest'
import type { BuilderContent } from '@/storefront/builder/types'
import { runPageCheck, type PageCheckIssue } from './page-check'
import { applyPageCheckFix } from './page-check-fix'
import { findNode } from './tree'

/* B23a: the page's main heading (level 1) is counted per device — a heading hidden on phones is no main heading there. */

const ALL = { desktop: true, tablet: true, mobile: true }
const SEO = { title: 'Sweets', description: 'Fresh handmade sweets delivered across Dhaka.', image: null, noindex: false, translations: {} }

let n = 0
function el(type: string, props: Record<string, unknown>, visibility: Record<string, boolean> = ALL) {
  n += 1
  return { id: `e${n}h`, type, props, style: {}, visibility: { ...visibility }, hidden: false, schedule: null, translations: {} }
}
const heading = (level: number, visibility?: Record<string, boolean>) => el('heading', { text: `Level ${level}`, level, link: null }, visibility)

function section(elements: unknown[], visibility: Record<string, boolean> = ALL) {
  n += 1
  return { id: `s${n}h`, type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, visibility: { ...visibility }, hidden: false, schedule: null, translations: {}, columns: [{ id: `c${n}h`, type: 'column', width: { base: 100 }, style: {}, elements }] }
}

function content(sections: unknown[]): BuilderContent {
  return { schema_version: 1, seo: SEO, sections } as unknown as BuilderContent
}

function check(sections: unknown[], key = 'home'): PageCheckIssue[] {
  const kind = key.startsWith('product_layout') ? 'product_layout' : 'page'
  return runPageCheck({ content: content(sections), document: { kind, key }, theme: null, media: {} }).filter((i) => i.code === 'no_h1' || i.code === 'extra_h1')
}

describe('page check: one main heading per device (B23a)', () => {
  it('a main heading hidden on phones: no main heading on phones, fixed by showing it everywhere', () => {
    const title = heading(1, { desktop: true, tablet: true, mobile: false })
    const sections = [section([title, heading(2)])]
    const issues = check(sections)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'no_h1', node_id: title.id, details: { devices: ['mobile'] }, fix: { kind: 'apply', action: { type: 'show-on-all-devices' } } })
    expect(issues[0]!.message).toMatch(/^On phones the page shows no main heading/)
    const fixed = applyPageCheckFix(content(sections), issues[0]!.fix!)
    expect((findNode(fixed, title.id)!.node as { visibility: unknown }).visibility).toEqual(ALL)
    expect(check(fixed.sections as unknown[])).toEqual([])
  })

  it('hidden by its section on tablets and phones: the fix selects it', () => {
    const title = heading(1)
    const issues = check([section([title], { desktop: true, tablet: false, mobile: false }), section([heading(2)])])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'no_h1', details: { devices: ['tablet', 'mobile'] }, fix: { kind: 'focus', node_id: title.id } })
    expect(issues[0]!.message).toMatch(/^On tablets and phones/)
  })

  it('one main heading for computers and another for phones is fine; two on phones is not', () => {
    const big = heading(1, { desktop: true, tablet: true, mobile: false })
    const small = heading(1, { desktop: false, tablet: false, mobile: true })
    expect(check([section([big, small])])).toEqual([])

    const both = heading(1)
    const issues = check([section([both, small])])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ code: 'extra_h1', node_id: small.id, fix: { kind: 'apply', action: { type: 'set-heading-level', level: 2 } } })
    // Extra wherever it shows: the plain message.
    expect(issues[0]!.message).toMatch(/^The page has more than one main heading/)

    const phonesToo = heading(1, { desktop: false, tablet: true, mobile: true })
    const partial = check([section([big, phonesToo])])
    expect(partial).toEqual([expect.objectContaining({ code: 'extra_h1', node_id: phonesToo.id, details: { devices: ['tablet'] } })])
    expect(partial[0]!.message).toMatch(/^On tablets the page shows more than one main heading/)
  })

  it('no main heading anywhere: unchanged (make the first heading the main one)', () => {
    const first = heading(2)
    expect(check([section([first])])).toEqual([expect.objectContaining({ code: 'no_h1', node_id: first.id, fix: expect.objectContaining({ action: { type: 'set-heading-level', level: 1 } }) })])
  })

  it('product page layouts: the product name is the main heading, per device too', () => {
    const name = el('product_title', { tag: 'h1' }, { desktop: true, tablet: true, mobile: false })
    const issues = check([section([name, el('product_buy', {})])], 'product_layout')
    expect(issues).toEqual([expect.objectContaining({ code: 'no_h1', node_id: name.id, details: { devices: ['mobile'] } })])
    // Shown everywhere: fine; a level 1 heading beside it is a second main heading.
    const shown = el('product_title', { tag: 'h1' })
    expect(check([section([shown])], 'product_layout')).toEqual([])
    const extra = heading(1)
    expect(check([section([shown, extra])], 'product_layout')).toEqual([expect.objectContaining({ code: 'extra_h1', node_id: extra.id })])
    // Without the name the product check warns (product_title_missing), not this one.
    expect(check([section([heading(2)])], 'product_layout')).toEqual([])
  })
})
