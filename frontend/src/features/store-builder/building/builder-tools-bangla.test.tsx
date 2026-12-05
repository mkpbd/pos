import { createRef, type ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CloseLabelContext } from '@/components/ui/close-label'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { Audience } from '@/storefront/builder/audience/types'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient, mockApi, ok } from '@/test/utils'
import { QueryClientProvider } from '@tanstack/react-query'
import type { CanvasHandle } from '../canvas-frame'
import { EditorUiContext, type EditorUi } from '../commands'
import { BackgroundControl, BorderControl, buildLength, ColorControl, GradientControl, HoverControl, ShadowControl, SpacingBox, TypographyControl } from '../controls'
import { EaseContext, easeLang, type EaseUi } from '../easy/ease-context'
import { EasyDeviceNote, EasyModeSwitch, MoreOptionsLink, SpacingPresets } from '../easy/easy-controls'
import { GuidedTour } from '../easy/guided-tour'
import { FirstPublishTip } from '../easy/tips'
import { PreviewAsMenu } from '../audience/preview-as-menu'
import { audienceProblems, describeAudience } from '../audience/words'
import { createEditorStore, EditorStoreContext } from '../store'
import { detail } from '../test-helpers'
import { findNode } from '../tree'
import { MotionThemesDialog } from '../timeline/motion-themes-dialog'
import { MotionTimelinePanel } from '../timeline/motion-timeline'
import { rowDescription } from '../timeline/timeline-model'
import { LayoutVariantsPanel } from './layout-panel'
import { NextStrip } from './next-strip'
import { suggestNextSections } from './next-sections'

/*
 * BN3c (FB5): the page builder's design controls, "What next?" / "Try another layout", Easy mode,
 * the Motion dialog and timeline, and "Who sees this" / "Preview as" in Bangla. Page content,
 * element names from the catalogue and theme names are other areas' words; none is an English UI
 * word the leftover check looks for.
 */

afterEach(() => resetAdminLocale())

const noLeftovers = (root: HTMLElement) => expect(englishLeftovers(screenText(root))).toEqual([])

function editor(children: ReactNode) {
  const content = cloneSample()
  // The sample's own words are page content (data); this one happens to contain "no".
  ;(findNode(content, 'e_text')!.node as unknown as { props: { html: string } }).props.html = '<p>Fresh food.</p>'
  const store = createEditorStore(detail(content))
  const canvas = createRef<CanvasHandle | null>() as { current: CanvasHandle | null }
  canvas.current = { scrollTo: vi.fn(), playMotion: vi.fn() } as unknown as CanvasHandle
  const ui = { registry: { types: ELEMENT_REGISTRY, limits: {}, enums: {} }, canvas, requestDelete: vi.fn() } as unknown as EditorUi
  return (
    <CloseLabelContext.Provider value={bn['common.close']}>
      <EditorStoreContext value={store}>
        <EditorUiContext value={ui}>{children}</EditorUiContext>
      </EditorStoreContext>
    </CloseLabelContext.Provider>
  )
}

describe('Page builder tools in Bangla (BN3c)', () => {
  it('shows the design controls in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const { container } = render(
      <div>
        <ColorControl label="লেখার রং" value="theme:primary" onChange={() => undefined} allowTokens allowAlpha contrastWith="#ffffff" themeColors={{ primary: '#1d4ed8' }} />
        <TypographyControl value={{}} onChange={() => undefined} />
        <BorderControl value={{ style: 'solid' }} onChange={() => undefined} />
        <ShadowControl label="ছায়া" value={[{ x: 1, y: 2, blur: 3, spread: 0, color: '#000000', inset: false }]} onChange={() => undefined} />
        <BackgroundControl value={{ type: 'gradient', gradient: { type: 'linear', angle: 90, stops: [{ color: '#ffffff', position: 0 }, { color: '#000000', position: 100 }] } }} onChange={() => undefined} />
        <GradientControl label="গ্রেডিয়েন্ট" value={undefined} onChange={() => undefined} />
        <SpacingBox value={{ margin: { top: '4px', bottom: '8px' } }} onChange={() => undefined} />
        <HoverControl value={{}} onChange={() => undefined} />
      </div>,
    )
    expect(screen.getByRole('button', { name: 'লেখার রং: প্রধান রং (থিম)। রং বদলান' })).toBeInTheDocument()
    expect(screen.getByTestId('contrast-hint')).toHaveTextContent('কনট্রাস্ট')
    expect(screen.getByText('লেখার আকার')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'ভার' })).toHaveTextContent('খুব মোটা (900)')
    expect(screen.getByRole('radio', { name: 'সব বড় হাতের' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'টানা' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('লেয়ার 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'লেয়ার যোগ করুন' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'বাইরের ফাঁকা জায়গা (মার্জিন)' })).toBeInTheDocument()
    // B23b: the box model places the sides; each side's box names it (no visible side words).
    expect(screen.getByLabelText('মার্জিন উপরে')).toHaveValue('4')
    expect(screen.getByText('মার্জিন')).toBeInTheDocument()
    expect(screen.getAllByText('রং (5টির মধ্যে 2টি)')).toHaveLength(2)
    expect(screen.getByText('পয়েন্টার রাখলে নড়াচড়া')).toBeInTheDocument()
    noLeftovers(container)

    // The colour editor (theme colours, curated colours, errors) and the length rules.
    await user.click(screen.getByRole('button', { name: /^লেখার রং:/ }))
    const editorPanel = await screen.findByTestId('color-editor')
    expect(within(editorPanel).getByRole('group', { name: 'থিমের রং' })).toBeInTheDocument()
    expect(within(editorPanel).getByRole('button', { name: 'রং: সাদা' })).toBeInTheDocument()
    noLeftovers(editorPanel)
    expect(buildLength('5000', 'px')).toEqual({ error: '0 থেকে 2000 px দিন।' })
  })

  it('shows "What next?" and "Try another layout" in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const suggestions = suggestNextSections({ document: { key: 'home', title: 'Home' }, sections: [] })
    const strip = render(<NextStrip place={{ rect: null, scale: 1, width: 800, height: 600 }} suggestions={suggestions} pendingId={null} onInsert={() => undefined} onMore={() => undefined} onBuild={() => undefined} />)
    const start = screen.getByRole('region', { name: 'পেজ শুরু করুন' })
    expect(within(start).getByRole('button', { name: 'আমার জন্য বানিয়ে দিন' })).toBeInTheDocument()
    expect(within(start).getByRole('button', { name: 'যোগ করুন: শিরোনামসহ বড় ছবি' })).toHaveAttribute('title', 'ক্রেতা প্রথমে যা দেখেন: একটি ছবি, শিরোনাম আর একটি বাটন।')
    expect(within(start).getByRole('button', { name: 'আরও…' })).toBeInTheDocument()
    noLeftovers(start)
    strip.unmount()

    render(editor(<LayoutVariantsPanel sectionId="s_story" onClose={() => undefined} />))
    const panel = screen.getByTestId('layout-variants')
    expect(within(panel).getByRole('heading', { name: /অন্য লেআউট দেখুন/ })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'এলোমেলো' })).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: /লেখা মাঝখানে/ }))
    expect(within(panel).getByRole('status')).toHaveTextContent('লেখা মাঝখানে। আনডু করলে আগের লেআউট ফিরে আসবে।')
    noLeftovers(panel)
  })

  it('shows Easy mode, the tour and the tips in the admin language', async () => {
    await setAdminLocale('bn')
    // The tour and tips follow the admin's language (the canvas in Bangla also wins).
    expect(easeLang('en', false, 'bn')).toBe('bn')
    expect(easeLang('bn', true, 'en')).toBe('bn')
    expect(easeLang('en', true, 'en')).toBe('en')
    const ui: EaseUi = { easy: true, setEasy: vi.fn(), available: true, tipSeen: () => false, seeTip: vi.fn(), lang: 'bn', bangla: false }
    const { container } = render(
      <EaseContext value={ui}>
        <EasyModeSwitch />
        <MoreOptionsLink />
        <EasyDeviceNote style={{ mobile: { spacing: { padding: { top: '4px' } } } }} device="mobile" />
        <SpacingPresets nodeType="heading" value={{ margin: {}, padding: {} }} onChange={() => undefined} />
        <FirstPublishTip onShowCheck={() => undefined} />
        <GuidedTour open onClose={() => undefined} />
      </EaseContext>,
    )
    expect(screen.getByRole('switch', { name: 'সহজ মোড' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'আরও অপশন' })).toBeInTheDocument()
    expect(screen.getByTestId('easy-device-note')).toHaveTextContent('ফোনে এই অংশের নিজস্ব সেটিংসও আছে।')
    expect(screen.getByRole('radiogroup', { name: 'নিচের ফাঁকা জায়গা' })).toBeInTheDocument()
    const tip = screen.getByTestId('tip-publish')
    expect(within(tip).getByRole('button', { name: 'পেজ চেক করুন' })).toBeInTheDocument()
    expect(within(tip).getByRole('button', { name: 'টিপ লুকান' })).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'এডিটর পরিচিতি' })).toBeInTheDocument()
    noLeftovers(container)
  })

  it('shows the Motion dialog in Bangla', async () => {
    await setAdminLocale('bn')
    render(editor(<MotionThemesDialog open onOpenChange={() => undefined} />))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'এই পেজের অ্যানিমেশন' })).toBeInTheDocument()
    expect(within(dialog).getByRole('switch', { name: 'আমার নিজের অ্যানিমেশন রাখুন' })).toBeChecked()
    expect(within(dialog).getByRole('button', { name: 'বাতিল' })).toBeInTheDocument()
    expect(within(dialog).getByText('নড়াচড়া নেই')).toBeInTheDocument()
    // The themes' own names and descriptions are the motion-themes catalogue's words (not this area's); <style> is CSS.
    const own = dialog.cloneNode(true) as HTMLElement
    for (const node of own.querySelectorAll('[data-testid^="motion-theme-"], style')) node.remove()
    noLeftovers(own)
  })

  it('shows the Motion timeline in Bangla', async () => {
    await setAdminLocale('bn')
    render(editor(<MotionTimelinePanel nodeId="s_story" onClose={() => undefined} />))
    const panel = screen.getByTestId('motion-timeline')
    expect(within(panel).getByRole('heading', { name: /অ্যানিমেশন টাইমলাইন/ })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'সেকশন চালান' })).toBeInTheDocument()
    expect(within(panel).getByText('গতির ধরন')).toBeInTheDocument()
    expect(within(panel).getByTestId('timeline-ruler')).toHaveTextContent('0 সে')
    noLeftovers(panel)
    const row = { id: 'e', type: 'heading', depth: 1, label: 'শিরোনাম', entrance: 'none', delay: 0, duration: 600, easing: 'smooth' as const, offset: 0 }
    expect(rowDescription(row)).toBe('শিরোনাম: প্রবেশ অ্যানিমেশন নেই')
  })

  it('says "Who sees this" and shows "Preview as" in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const audience: Audience = { match: 'all', otherwise: 'hide', rules: [{ kind: 'device', in: ['mobile'] }, { kind: 'cart', min: '150000.00', max: null }, { kind: 'time', days: ['fri', 'sat'], from: '18:00', to: '23:00' }] }
    expect(describeAudience(audience)).toBe('শুধু ফোন ডিভাইসে, কার্টে ৳1,50,000 বা বেশি থাকলে এবং শুক্র, শনি 6 PM–11 PM')
    expect(audienceProblems({ match: 'all', otherwise: 'hide', rules: [{ kind: 'device', in: [] }] })[0]?.message).toBe('অন্তত একটি ডিভাইস বাছুন।')

    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })),
      'GET /geography/districts': ok([]),
    })
    render(<QueryClientProvider client={createTestQueryClient()}>{editor(<PreviewAsMenu />)}</QueryClientProvider>)
    const button = screen.getByTestId('preview-as-button')
    expect(button).toHaveAccessibleName('প্রিভিউ: সব দেখান')
    await user.click(button)
    const panel = await screen.findByTestId('preview-as-panel')
    await user.click(within(panel).getByTestId('preview-as-shopper'))
    expect(within(panel).getByRole('radiogroup', { name: 'ভিজিটর' })).toBeInTheDocument()
    expect(within(panel).getByRole('combobox', { name: 'জেলা' })).toHaveTextContent('জানা নেই')
    expect(within(panel).getByTestId('preview-as-result')).toHaveTextContent('দোকানের সময়। যাচাই করার মতো নিয়ম নেই।')
    expect(screen.getByTestId('preview-as-button')).toHaveTextContent('নতুন ভিজিটর · গেস্ট')
    noLeftovers(panel)
  })
})
