/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { BuilderContent } from '@/storefront/builder/types'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { runPageCheck, type PageCheckInput, type PageCheckIssue } from './page-check'
import { applyPageCheckFix } from './page-check-fix'
import { countUntranslated } from './page-check-content'
import { TEMPLATE_SAMPLE_QUOTES } from './page-check-quotes'
import { findNode } from './tree'

const VIS = { desktop: true, tablet: true, mobile: true }
let n = 0
function el(type: string, props: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  n += 1
  return { id: `e${n}x`, type, props, style: {}, visibility: { ...VIS }, hidden: false, schedule: null, translations: {}, ...extra }
}
function section(elements: unknown[], extra: Record<string, unknown> = {}) {
  n += 1
  return { id: `s${n}x`, type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, visibility: { ...VIS }, hidden: false, schedule: null, translations: {}, columns: [{ id: `c${n}x`, type: 'column', width: { base: 100 }, style: {}, elements }], ...extra }
}
const content = (sections: unknown[]) => ({ schema_version: 1, sections }) as unknown as BuilderContent
const SEO = { title: 'Sweets', description: 'Fresh sweets.', image: null, noindex: false, translations: {} }
const h1 = () => el('heading', { text: 'Fresh sweets', level: 1, link: null })

function check(sections: unknown[], options: Partial<PageCheckInput> = {}): PageCheckIssue[] {
  return runPageCheck({ content: { ...content(sections), seo: SEO } as BuilderContent, document: { kind: 'page', key: 'home' }, theme: null, media: {}, ...options })
}
const byCode = (issues: PageCheckIssue[], code: string) => issues.filter((i) => i.code === code)

const testimonials = (quote: string) =>
  el('testimonials', { title: 'What our customers say', subtitle: null, config: { items: [{ quote, name: 'Farhana R.', role: 'Dhaka', rating: 5 }], background: null }, items: [] })

afterEach(() => resetAdminLocale())

describe('B24b page check: sample text left', () => {
  it('flags a heading, text, quote or notice still saying its starting text (English or Bangla) with Edit and Hide', () => {
    const heading = el('heading', { text: 'Your heading', level: 2, link: null })
    const text = el('text', { html: '<p>Write something here.</p>' })
    const bangla = el('heading', { text: 'Offers', level: 2, link: null }, { translations: { bn: { text: 'আপনার শিরোনাম' } } })
    const quote = el('quote', { text: 'Write the quote here.', author: '', role: '', style: 'card' })
    const notice = el('notice', { tone: 'info', title: '', text: 'এখানে নোটিশটি লিখুন।', show_icon: true })
    const mine = el('text', { html: '<p>Our own words.</p>' })
    const button = el('button', { label: 'Shop now', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false })
    const issues = byCode(check([section([h1(), heading, text, bangla, quote, notice, mine, button])]), 'sample_text')
    expect(issues.map((i) => i.node_id)).toEqual([heading.id, text.id, bangla.id, quote.id, notice.id])
    expect(issues[0]).toMatchObject({
      severity: 'warning',
      publish: true,
      field: 'text',
      message: 'This heading still shows the sample text “Your heading”. Write your own, or hide it.',
      fix: { kind: 'focus', label: 'Edit', node_id: heading.id, field: 'text' },
      more: [{ kind: 'apply', label: 'Hide', node_id: heading.id, action: { type: 'hide' } }],
    })
    expect(issues[2]!.message).toContain('“আপনার শিরোনাম”')

    // Hide: the eye, one change.
    const page = content([section([h1(), heading])])
    const hidden = applyPageCheckFix(page, issues[0]!.more![0]!)
    expect((findNode(hidden, heading.id)!.node as { hidden: boolean }).hidden).toBe(true)
  })

  it('says it in Bangla', async () => {
    await setAdminLocale('bn')
    const issue = byCode(check([section([h1(), el('heading', { text: 'Your heading', level: 2, link: null })])]), 'sample_text')[0]!
    expect(issue.message).toContain('নমুনা লেখা')
    expect([issue.fix!.label, issue.more![0]!.label]).toEqual(['এডিট করুন', 'লুকান'])
  })

  it('made-up template reviews: a stronger warning with Edit and Delete; real ones pass', () => {
    const fake = testimonials(TEMPLATE_SAMPLE_QUOTES[0]!)
    const real = testimonials('The best mishti in Mirpur, and on time.')
    const issues = byCode(check([section([h1(), fake, real])]), 'sample_reviews')
    expect(issues.map((i) => i.node_id)).toEqual([fake.id])
    expect(issues[0]).toMatchObject({ severity: 'warning', publish: true, fix: { kind: 'focus', label: 'Edit' }, more: [{ kind: 'apply', label: 'Delete', action: { type: 'delete' } }] })
    expect(issues[0]!.message).toMatch(/^Don’t publish fake reviews/)
    const page = content([section([h1(), fake])])
    expect(findNode(applyPageCheckFix(page, issues[0]!.more![0]!), fake.id)).toBeNull()
  })

  it('the sample quotes are those of the built-in templates (kept in step with the template files)', () => {
    const dir = join(process.cwd(), '../backend/resources/builder-templates')
    const found = new Set<string>()
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node || typeof node !== 'object') return
      const obj = node as Record<string, unknown>
      if (obj.type === 'testimonials') {
        const props = (obj.props ?? {}) as { config?: { items?: { quote?: string }[] }; items?: { quote?: string }[] }
        for (const item of [...(props.config?.items ?? []), ...(props.items ?? [])]) if (item.quote) found.add(item.quote)
        const bn = ((obj.translations as { bn?: Record<string, string> } | undefined)?.bn ?? {})
        for (const [key, text] of Object.entries(bn)) if (key.endsWith('quote')) found.add(text)
      }
      Object.values(obj).forEach(walk)
    }
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) walk(JSON.parse(readFileSync(join(dir, file), 'utf8')))
    expect([...found].sort()).toEqual([...TEMPLATE_SAMPLE_QUOTES].sort())
  })

  it('inside a global section: reported on the reference, without the extra fixes', () => {
    const heading = el('heading', { text: 'Heading', level: 2, link: null })
    const global = section([heading], { id: 'g_ref', global: { id: 'g1', title: 'Promo' } })
    const issue = byCode(check([section([h1()]), global]), 'sample_text')[0]!
    expect(issue.node_id).toBe('g_ref')
    expect(issue.more).toBeUndefined()
  })
})

describe('B24b page check: countdown has ended', () => {
  const NOW = Date.parse('2026-12-06T10:00:00Z')

  it('a fixed end in the past: Edit and Hide section; a future end is fine', () => {
    const ended = el('countdown', { source: 'date', ends_at: '2026-04-01T00:00:00Z', promotion_id: null, title: 'Eid sale', expired_text: '', style: 'boxes' })
    const later = el('countdown', { source: 'date', ends_at: '2027-04-01T00:00:00Z', promotion_id: null, title: 'Soon', expired_text: '', style: 'boxes' })
    const box = section([h1(), ended, later])
    const issues = byCode(check([box], { now: NOW }), 'countdown_ended')
    expect(issues.map((i) => i.node_id)).toEqual([ended.id])
    expect(issues[0]).toMatchObject({
      severity: 'warning',
      publish: true,
      message: 'This countdown has ended. Set a new end time, or hide the section.',
      fix: { kind: 'focus', label: 'Edit', field: 'ends_at' },
      more: [{ kind: 'apply', label: 'Hide section', node_id: box.id, action: { type: 'hide' } }],
    })
    expect((findNode(applyPageCheckFix(content([box]), issues[0]!.more![0]!), box.id)!.node as { hidden: boolean }).hidden).toBe(true)
  })

  it('a promotion countdown whose promotion ended (the canvas data says so)', () => {
    const promo = el('countdown', { source: 'promotion', ends_at: null, promotion_id: 'p1', title: '', expired_text: '', style: 'boxes' })
    expect(byCode(check([section([h1(), promo])], { now: NOW }), 'countdown_ended')).toEqual([])
    expect(byCode(check([section([h1(), promo])], { now: NOW, data: { [promo.id]: { ends_at: '2027-01-01T00:00:00Z', promotion: null } } }), 'countdown_ended')).toEqual([])
    const issue = byCode(check([section([h1(), promo])], { now: NOW, data: { [promo.id]: { ends_at: null, promotion: null, state: 'expired' } } }), 'countdown_ended')[0]!
    expect(issue).toMatchObject({ field: 'promotion_id', message: 'This countdown’s promotion has ended. Choose another one, or hide the section.' })
  })
})

describe('B24b page check: Bangla gaps', () => {
  const page = () => [
    section([
      el('heading', { text: 'Fresh sweets', level: 1, link: null }, { translations: { bn: { text: 'তাজা মিষ্টি' } } }),
      el('text', { html: '<p>Made today.</p>' }),
      el('button', { label: 'Order', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }),
      el('text', { html: '<p>Hidden.</p>' }, { hidden: true }),
    ]),
    section([el('text', { html: '<p>Off.</p>' })], { hidden: true }),
    section([el('text', { html: '<p>In a global.</p>' })], { global: { id: 'g1', title: 'Promo' } }),
  ]

  it('counts shown texts with base text and no Bangla (hidden ones and globals aside)', () => {
    expect(countUntranslated(content(page()))).toBe(2)
  })

  it('only for a store with Bangla; a warning when Bangla is the main language; the AI fix only when AI is available', () => {
    expect(byCode(check(page()), 'bangla_missing')).toEqual([])
    const extra = byCode(check(page(), { bangla: 'extra' }), 'bangla_missing')[0]!
    expect(extra).toMatchObject({ severity: 'tip', fix: null, details: { count: 2 }, message: '2 texts on this page have no Bangla yet. Visitors reading Bangla see them in English.' })
    expect(extra.publish).toBeUndefined()
    const main = byCode(check(page(), { bangla: 'main', ai: true }), 'bangla_missing')[0]!
    expect(main).toMatchObject({ severity: 'warning', fix: { kind: 'translate-page', label: 'Translate with AI' } })
    expect(byCode(check([page()[0]!.columns[0]!.elements[0]].map((h) => section([h])), { bangla: 'main', ai: true }), 'bangla_missing')).toEqual([])
  })
})
