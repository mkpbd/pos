import { useState, type ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { Element } from '@/storefront/builder/types'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { B4Form } from './b4-forms'
import { B6Form } from './b6-forms'
import { SectionShapeControl } from './b6-style'
import { B8aForm } from './b8a-forms'
import { B8bForm } from './b8b-forms'
import { MotionControl } from './b9-motion-control'
import { B14Form } from './b14-forms'
import { b17Message } from './b17-model'
import { ScrollControl } from './b19-scroll-control'
import { MovingBackgroundControl } from './b20-background-fx'
import { B20Form } from './b20-forms'
import { chartDataProblems, importTable } from './chart-data'
import { buildElement } from './create-element'
import type { ElementsMetadata } from './index'

/**
 * BN3c (FB4): the element forms of the page builder in Bangla — call to action with its text
 * effect, accordion, chart with its data grid, pricing table, form builder, product listing,
 * animated icon, and the Animation / Scroll / Moving background / shape groups. Element texts are
 * shopper data: the fixtures are Bangla, so any English UI word left on screen is a label.
 */

vi.mock('@/features/content/components/rich-text-editor', () => ({
  RichTextEditor: ({ id, label, value, onChange }: { id?: string; label: string; value: string; onChange: (html: string) => void }) => (
    <textarea id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }

const node = (type: string, props: Record<string, unknown> = {}) => {
  const base = buildElement(type, registry, new Set())!
  return { ...base, id: 'e_test01', props: { ...base.props, ...props } } as unknown as Element
}

type FormComponent = (props: { node: Element; onChange: (next: Element) => void; errors: Record<string, string>; bangla: boolean; template?: null; context?: 'page' }) => ReactNode

function renderForm(Form: FormComponent, initial: Element) {
  function Harness() {
    const [current, setCurrent] = useState(initial)
    return (
      <div data-testid="form">
        <Form node={current} onChange={setCurrent} errors={{}} bangla={false} template={null} context="page" />
      </div>
    )
  }
  renderWithQuery(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
  return screen.getByTestId('form')
}

const leftovers = (root: HTMLElement) => englishLeftovers(screenText(root))

beforeEach(async () => {
  mockApi({
    'GET /auth/me': ok(makeCurrentUser()),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/theme': ok({ settings: { colors: { primary: '#0f766e', accent: '#b45309' } }, custom_css: null, has_custom_css: false, updated_at: null }),
    'GET /promotions': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
  })
  await setAdminLocale('bn')
})

afterEach(() => resetAdminLocale())

describe('page builder element forms in Bangla (BN3c FB4)', () => {
  it('call to action with its text effect', async () => {
    const root = renderForm(B4Form as FormComponent, node('cta', { title: 'ঈদের অফার', text: 'সব পণ্যে ছাড়', primary: { label: 'কিনুন', link: { url: '/shop' } }, secondary: null }))
    expect(await screen.findByText('মূল বাটন')).toBeInTheDocument()
    expect(screen.getByText('লেখার ইফেক্ট')).toBeInTheDocument()
    expect(screen.getByText('দ্বিতীয় বাটন')).toBeInTheDocument()
    expect(leftovers(root)).toEqual([])
  })

  it('accordion, chart with its data grid', async () => {
    const accordion = renderForm(B6Form as FormComponent, node('accordion', { items: [{ id: 'i_aaaaaa', title: 'ডেলিভারি কত দিনে?', html: '<p>দুই দিনে।</p>' }] }))
    expect(await screen.findByText('প্রথম প্যানেল খোলা রাখুন')).toBeInTheDocument()
    expect(leftovers(accordion)).toEqual([])
  })

  it('chart: kinds, data grid and problems', async () => {
    const root = renderForm(B6Form as FormComponent, node('chart', { title: 'মাসিক বিক্রি', description: '', labels: ['জানু', 'ফেব্রু'], series: [{ id: 's_aaaaaa', name: 'অর্ডার', values: [12, 18] }] }))
    expect(await screen.findByText('চার্টের ধরন')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /একটি টেবিল পেস্ট করুন/ })).toBeInTheDocument()
    expect(screen.getByText('ডেটা টেবিল শুরুতেই খোলা রাখুন')).toBeInTheDocument()
    expect(leftovers(root)).toEqual([])
    // The data checks speak Bangla too (the plural picks the same form).
    expect(chartDataProblems('pie', { labels: ['ক', 'খ'], series: [{ id: 'a', name: 'ক', values: [1, 2] }, { id: 'b', name: 'খ', values: [3, 4] }] }).map((p) => p.message)).toContain(
      'পাই বা ডোনাট চার্ট ঠিক একটি সিরিজ দেখায়। বাকিগুলো সরান অথবা অন্য ধরন বেছে নিন।',
    )
    expect(importTable([['ক', '1'], ['খ', 'x']])!.warnings).toEqual(['1টি ঘর সংখ্যা ছিল না, এখন সেগুলো 0।'])
  })

  it('pricing table and form builder', async () => {
    const pricing = renderForm(
      B8aForm as FormComponent,
      node('pricing_table', { plans: [{ id: 'i_plan01', name: 'মাসিক', price: '500', price_text: '', period: '/মাস', description: '', features: [{ id: 'i_feat01', text: 'ফ্রি ডেলিভারি', included: true }], button: null, highlighted: false, badge: '' }] }),
    )
    expect(await screen.findByText(/দাম আপনার স্টোরের মুদ্রায় দেখায়/)).toBeInTheDocument()
    expect(leftovers(pricing)).toEqual([])
  })

  it('form builder', async () => {
    const root = renderForm(
      B8bForm as FormComponent,
      node('form', { title: 'যোগাযোগ', text: '', submit_label: 'পাঠান', success_message: 'ধন্যবাদ!', fields: [{ id: 'f_name01', kind: 'text', label: 'আপনার নাম', placeholder: '', help: '', required: true, options: [], min: null, max: null, max_length: null, reply_to: false }] }),
    )
    expect(await screen.findByText('প্রতিটি উত্তর ইমেইলেও পাঠান')).toBeInTheDocument()
    expect(screen.getByText('ধন্যবাদের বার্তা')).toBeInTheDocument()
    expect(leftovers(root)).toEqual([])
  })

  it('product listing', async () => {
    const root = renderForm(B14Form as FormComponent, node('product_listing'))
    expect(await screen.findByText('ক্রেতারা যে ফিল্টার ব্যবহার করতে পারবেন')).toBeInTheDocument()
    expect(screen.getByText('এক সারিতে কতটি পণ্য')).toBeInTheDocument()
    expect(leftovers(root)).toEqual([])
  })

  it('animated icon', async () => {
    const root = renderForm(B20Form as FormComponent, node('animated_icon', { label: 'ফ্রি ডেলিভারি' }))
    expect(await screen.findByText('রেখার পুরুত্ব')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'আইকন খুঁজুন' })).toBeInTheDocument()
    expect(leftovers(root)).toEqual([])
  })

  it('the Animation, Scroll, Moving background and shape groups', () => {
    const { container } = render(
      <div>
        <MotionControl nodeType="heading" value={{ entrance: 'fade' }} onChange={() => {}} onPreview={() => {}} onHover={() => {}} hover={{ effect: 'lift' }} parallax={{ value: undefined, available: false, onChange: () => {} }} />
        <ScrollControl value={{ effect: 'rise' }} onChange={() => {}} onPreview={() => {}} background={{ value: 'none', available: true, parallax: false, onChange: () => {} }} />
        <MovingBackgroundControl value={{ type: 'bubbles' }} onChange={() => {}} />
        <SectionShapeControl edge="top" value={{ shape: 'wave', color: 'theme:canvas', height: 48, flip: false }} onChange={() => {}} />
      </div>,
    )
    expect(screen.getByText('আগমন')).toBeInTheDocument()
    expect(screen.getByText('নজর কাড়ার লুপ')).toBeInTheDocument()
    expect(screen.getByText('মাউস রাখলে ইফেক্ট')).toBeInTheDocument()
    expect(screen.getByText('স্ক্রল করার সময় ইফেক্ট')).toBeInTheDocument()
    expect(screen.getByText('চলমান ব্যাকগ্রাউন্ড')).toBeInTheDocument()
    expect(screen.getByText('ওপরের কিনারা')).toBeInTheDocument()
    expect(englishLeftovers(screenText(container as HTMLElement))).toEqual([])
  })

  it('words a client check in Bangla', () => {
    expect(b17Message('ornament', { path: 'repeat', code: 'invalid' })).toBe('শুধু বর্ডার নকশাই পুরো চওড়া জুড়ে বারবার আসে।')
    expect(b17Message('payment_badges', { path: 'title', code: 'too_long' })).toBe('সর্বোচ্চ 80 অক্ষর।')
  })
})
