import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { authKeys } from '@/features/auth/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { Element, PopupSettings, Section } from '@/storefront/builder/types'
import { POPUP_DEFAULTS } from '@/storefront/builder/validate'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient, fail, mockApi } from '@/test/utils'
import { Inspector, validateNode, type BuilderContent, type BuilderNode, type ElementsMetadata, type InspectorDocument } from './index'
import { preloadInspectorForms } from './lazy-forms'

// B23a: the element forms load on demand; fetch them first so they render straight away.
beforeAll(() => preloadInspectorForms())

/*
 * BN3c (FB3): the page builder's inspector in Bangla — page settings, an element's Content /
 * Style / Advanced tabs, popup settings, several items at once, the client checks and the AI
 * writer's error. Canvas texts in the fixtures are data and kept free of English UI words.
 */

vi.mock('@/features/content/components/rich-text-editor', () => ({
  RichTextEditor: ({ id, label, value, onChange }: { id?: string; label: string; value: string; onChange: (html: string) => void }) => (
    <textarea id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const heading = { id: 'e_head01', type: 'heading', props: { text: 'Eid Mubarak', level: 2, link: null }, ...common } as unknown as Element
const button = { id: 'e_btn001', type: 'button', props: { label: 'Kinun', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }, ...common } as unknown as Element
const section = { id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: 'c_col001', type: 'column', width: { base: 100 }, style: {}, elements: [heading, button] }] } as unknown as Section
const content: BuilderContent = { schema_version: 1, sections: [section] }
const page: InspectorDocument = { id: 'd-1', kind: 'page', key: 'landing:eid', title: 'Eid offer', path: '/p/eid', published: { number: 3, published_at: '2026-11-10T08:00:00+00:00' } }

function renderInspector(ui: React.ReactNode) {
  const client = createTestQueryClient()
  client.setQueryData(authKeys.me, makeCurrentUser({ ai_enabled: true }))
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

function Single({ initial, document = page, locales = ['en', 'bn'] }: { initial: BuilderNode | null; document?: InspectorDocument; locales?: string[] }) {
  const [node, setNode] = useState<BuilderNode | null>(initial)
  return <Inspector content={content} node={node} document={document} registry={registry} locales={locales} errors={[]} onChange={setNode} onCommand={() => undefined} />
}

afterEach(() => resetAdminLocale())

describe('Page builder inspector in Bangla (BN3c)', () => {
  it('shows the page settings, search & sharing in Bangla', async () => {
    await setAdminLocale('bn')
    renderInspector(<Single initial={null} />)

    const panel = screen.getByRole('complementary', { name: 'ইন্সপেক্টর' })
    expect(within(panel).getByText('শেষ পাবলিশ')).toBeInTheDocument()
    expect(within(panel).getByText(/^সংস্করণ 3 · /)).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'ঠিকানা বদলান…' })).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: 'সার্চ ও শেয়ারিং' })).toBeInTheDocument()
    expect(within(panel).getByLabelText('এই পেজটি সার্চ ইঞ্জিন থেকে লুকান')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByTestId('seo-panel')))).toEqual([])
    expect(englishLeftovers(screenText(panel))).toEqual([])
  })

  it('shows an element’s Content, Style and Advanced tabs in Bangla', async () => {
    await setAdminLocale('bn')
    const user = renderInspector(<Single initial={button} />)

    expect(screen.getByRole('tab', { name: 'কনটেন্ট' })).toBeInTheDocument()
    expect(screen.getByLabelText('বাটনের লেখা')).toHaveValue('Kinun')
    expect(screen.getByRole('button', { name: 'AI দিয়ে লিখুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('tabpanel')))).toEqual([])

    await user.click(screen.getByRole('tab', { name: 'স্টাইল' }))
    const style = screen.getByTestId('style-tab')
    expect(within(style).getByText('ডেস্কটপ-এর জন্য স্টাইল করছেন')).toBeInTheDocument()
    expect(within(style).getByRole('button', { name: 'রং' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(style))).toEqual([])

    await user.click(screen.getByRole('tab', { name: 'অ্যাডভান্সড' }))
    const advanced = screen.getByRole('tabpanel')
    expect(within(advanced).getByText('সব ডিভাইসে দেখাচ্ছে।')).toBeInTheDocument()
    expect(within(advanced).getByText('কে দেখবে')).toBeInTheDocument()
    expect(within(advanced).getByText('সবাই এই এলিমেন্ট দেখবেন।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(advanced))).toEqual([])
  })

  it('shows the popup settings in Bangla', async () => {
    await setAdminLocale('bn')
    const popup: PopupSettings = structuredClone(POPUP_DEFAULTS)
    const doc: InspectorDocument = { id: 'd-pop', kind: 'popup', key: 'popup:0b6f2e3c-1a2b-4c3d-8e9f-0123456789ab', title: 'Eid', path: null, published: null, active: false, canPublish: true }
    renderInspector(<Inspector content={{ schema_version: 1, sections: [], popup }} node={null} document={doc} registry={registry} locales={['en']} errors={[]} onChange={() => undefined} onCommand={() => undefined} />)

    const panel = screen.getByTestId('popup-settings')
    expect(within(panel).getByRole('heading', { name: 'পপআপ সেটিংস' })).toBeInTheDocument()
    expect(within(panel).getByTestId('popup-panel-status')).toHaveTextContent('পাবলিশ হয়নি')
    expect(within(panel).getByText('আগে পাবলিশ করুন, তারপর চালু করুন।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(panel))).toEqual([])
  })

  it('shows several selected items and the client checks in Bangla', async () => {
    await setAdminLocale('bn')
    renderInspector(
      <Inspector content={content} node={button} nodes={[heading, button]} onChangeMany={() => undefined} document={page} registry={registry} locales={['en']} errors={[]} onChange={() => undefined} onCommand={() => undefined} />,
    )
    const multi = screen.getByTestId('multi-inspector')
    expect(within(multi).getByRole('heading', { name: '2টি সিলেক্ট করা' })).toBeInTheDocument()
    expect(within(multi).getByText('সবার একই স্টাইল')).toBeInTheDocument()

    expect(validateNode({ ...heading, props: { text: '', level: 2, link: null } } as unknown as BuilderNode)).toEqual([{ path: 'props.text', message: 'হেডিংয়ের লেখা দিন।' }])
  })

  it('shows an AI writer error code in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'POST /storefront/builder/ai/write': fail(422, 'NO_TEXT_FIELDS', 'There is no text to write here.') })
    const user = renderInspector(<Single initial={heading} locales={['en']} />)

    await user.click(screen.getByRole('button', { name: 'AI দিয়ে লিখুন' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'লিখুন' }))
    const alert = await within(dialog).findByTestId('ai-writer-error')
    expect(alert).toHaveTextContent('লেখার কিছু নেই')
    expect(alert).toHaveTextContent('এখানে AI-এর লেখার মতো কোনো লেখা নেই।')
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })
})
