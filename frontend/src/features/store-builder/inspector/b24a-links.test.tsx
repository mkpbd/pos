import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MenuLink } from '@/storefront/components/menu-link'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import type { BuilderContent, Element, Section } from '@/storefront/builder/types'
import { safeLink, safeUrl } from '@/storefront/builder/validate'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import type { StorefrontBootstrap } from '@/storefront/types'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { createTestQueryClient, mockApi, ok } from '@/test/utils'
import { builderAdminKeys } from '../api'
import { createEditorStore, EditorStoreContext, type EditorStore } from '../store'
import { detail } from '../test-helpers'
import { findNode, setProps } from '../tree'
import { LinkField, SiteLinkField } from './fields'
import { messengerLink, newAnchor, phoneLink } from './link-choices'

/*
 * B24a: the link picker's f-commerce choices — WhatsApp / Messenger chat and a call from the
 * store's own data (shown disabled with a hint when the data is missing), cart and checkout, the
 * order form and any section of this page (`#anchor`, an anchor given in the same undo step) —
 * and the storefront accepting `tel:` / `#anchor` links while still refusing bad ones.
 */

afterEach(() => resetAdminLocale())

const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const el = (id: string, type: string, props: Record<string, unknown>) => ({ id, type, props, ...common }) as unknown as Element
const sec = (id: string, elements: Element[], anchor: string | null = null) =>
  ({ id, type: 'section', props: { layout: 'boxed', anchor }, ...common, columns: [{ id: `c_${id}`, type: 'column', width: { base: 100 }, style: {}, elements }] }) as unknown as Section

const BUTTON = 'e_btn'

function page(extra: Section[] = []): BuilderContent {
  return { schema_version: 1, sections: [sec('s_top', [el(BUTTON, 'button', { label: 'Order', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false })]), ...extra] }
}

function setup(content: BuilderContent, store: Partial<StorefrontBootstrap['store']> = {}, footer: { phone?: string | null; facebook?: string } = {}, siteOnly = false) {
  mockApi({ 'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }) })
  const base = bootstrapFixture()
  const bootstrap = bootstrapFixture({
    store: { ...base.store, ...store },
    theme: { ...base.theme, footer: { ...base.theme.footer, contact: { email: null, phone: footer.phone ?? null, address: null }, social: footer.facebook ? { facebook: footer.facebook } : {} } },
  })
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(builderAdminKeys.canvasContext, { bootstrap, store_url: null, locales: ['en'] })
  const editor = createEditorStore(detail(content))
  const Field = siteOnly ? SiteLinkField : LinkField
  function Harness({ store: s }: { store: EditorStore }) {
    const url = useStore(s, (state) => ((findNode(state.content, BUTTON)?.node as Element | undefined)?.props as { link?: { url: string } } | undefined)?.link?.url ?? null)
    return <Field label="Opens" required value={url} onChange={(next) => s.getState().apply((c) => setProps(c, BUTTON, { link: { url: next ?? '' } }), { coalesceKey: `${BUTTON}:link` })} />
  }
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={queryClient}>
      <EditorStoreContext.Provider value={editor}>
        <Harness store={editor} />
      </EditorStoreContext.Provider>
    </QueryClientProvider>,
  )
  const link = () => ((findNode(editor.getState().content, BUTTON)!.node as Element).props as { link: { url: string } }).link.url
  const anchorOf = (id: string) => (editor.getState().content.sections.find((s) => s.id === id)?.props.anchor ?? null)
  const open = async (name: RegExp | string = 'Opens') => user.click(screen.getByRole('combobox', { name }))
  return { user, editor, link, anchorOf, open }
}

describe('link picker: chat, call, cart', () => {
  it('links WhatsApp chat from the store number, with an optional message', async () => {
    const { user, link, open } = setup(page(), { whatsapp_number: '8801712345678' })
    await open()
    await user.click(await screen.findByRole('option', { name: 'WhatsApp chat' }))
    expect(link()).toBe('https://wa.me/8801712345678')
    await user.type(screen.getByLabelText('Message (optional)'), 'Hi')
    expect(link()).toBe('https://wa.me/8801712345678?text=Hi')
    expect(safeUrl(link())).toBe(link())
  })

  it('shows chat and call disabled with where to add the data when the store has none', async () => {
    const { open } = setup(page())
    await open()
    const whatsapp = await screen.findByRole('option', { name: /WhatsApp chat/ })
    expect(whatsapp).toHaveAttribute('aria-disabled', 'true')
    expect(whatsapp).toHaveTextContent('Add a WhatsApp number in Online store → Settings & domains.')
    expect(screen.getByRole('option', { name: /Messenger chat/ })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('option', { name: /Call us/ })).toHaveTextContent('Add a contact phone in Online store → Theme → Footer.')
  })

  it('calls the store phone (editable), and links Messenger, cart and checkout', async () => {
    const { user, link, open } = setup(page(), {}, { phone: '01712-345678', facebook: 'https://www.facebook.com/berrykids' })
    await open()
    await user.click(await screen.findByRole('option', { name: 'Call us' }))
    expect(link()).toBe('tel:+8801712345678')
    const phone = screen.getByRole('textbox', { name: 'Phone number' })
    await user.clear(phone)
    await user.type(phone, '01811 111111')
    expect(link()).toBe('tel:01811111111')

    await open()
    await user.click(await screen.findByRole('option', { name: 'Messenger chat' }))
    expect(link()).toBe('https://m.me/berrykids')
    await open()
    await user.click(await screen.findByRole('option', { name: 'Cart' }))
    expect(link()).toBe('/cart')
    await open()
    await user.click(await screen.findByRole('option', { name: 'Checkout' }))
    expect(link()).toBe('/checkout')
  })

  it('offers site links only where the server takes nothing else (banners, section config)', async () => {
    const { open } = setup(page(), { whatsapp_number: '8801712345678' }, {}, true)
    await open()
    expect(await screen.findByRole('option', { name: 'Cart' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /WhatsApp/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /section on this page/ })).not.toBeInTheDocument()
  })
})

describe('link picker: this page', () => {
  it('jumps to a section, giving it an anchor in the same undo step', async () => {
    const { user, editor, link, anchorOf, open } = setup(page([sec('s_offer', [el('e_h', 'heading', { text: 'Eid offer!', level: 2 })])]))
    await open()
    await user.click(await screen.findByRole('option', { name: 'A section on this page' }))
    expect(link()).toBe('/shop')
    await user.click(screen.getByRole('combobox', { name: 'Which section' }))
    await user.click(await screen.findByRole('option', { name: 'Section 2 · Eid offer!' }))
    expect(link()).toBe('#eid-offer')
    expect(anchorOf('s_offer')).toBe('eid-offer')

    act(() => editor.getState().undo())
    expect(link()).toBe('/shop')
    expect(anchorOf('s_offer')).toBeNull()
  })

  it('uses an existing anchor as it is', async () => {
    const { user, link, open } = setup(page([sec('s_faq', [el('e_h', 'heading', { text: 'FAQ', level: 2 })], 'questions')]))
    await open()
    await user.click(await screen.findByRole('option', { name: 'A section on this page' }))
    await user.click(screen.getByRole('combobox', { name: 'Which section' }))
    await user.click(await screen.findByRole('option', { name: 'Section 2 · FAQ' }))
    expect(link()).toBe('#questions')
  })

  it('links the order form, anchoring its section as "order"', async () => {
    const { user, link, anchorOf, open } = setup(page([sec('s_form', [el('e_form', 'order_form', {})])]))
    await open()
    await user.click(await screen.findByRole('option', { name: 'Order form on this page' }))
    expect(link()).toBe('#order')
    expect(anchorOf('s_form')).toBe('order')
    // Shown as the order form when the editor opens it again.
    expect(screen.getByRole('combobox', { name: 'Opens' })).toHaveTextContent('Order form on this page')
  })

  it('shows "order form" disabled on a page without one', async () => {
    const { open } = setup(page())
    await open()
    const option = await screen.findByRole('option', { name: /Order form on this page/ })
    expect(option).toHaveAttribute('aria-disabled', 'true')
    expect(option).toHaveTextContent('Add an order form to this page first.')
  })

  it('reads in Bangla without English words left', async () => {
    await setAdminLocale('bn')
    const { open } = setup(page([sec('s_form', [el('e_form', 'order_form', {})])]), { whatsapp_number: '8801712345678' })
    await open()
    const list = await screen.findByRole('listbox')
    expect(within(list).getByRole('option', { name: 'WhatsApp চ্যাট' })).toBeInTheDocument()
    expect(within(list).getByRole('option', { name: 'এই পেজের অর্ডার ফর্ম' })).toBeInTheDocument()
    expect(within(list).getByRole('option', { name: /আমাদের কল করুন/ })).toHaveTextContent('অনলাইন স্টোর → থিম → ফুটার-এ যোগাযোগের ফোন যোগ করুন।')
    // (The list's own inline <style> is not text people read.)
    const words = [...list.querySelectorAll<HTMLElement>('[role="option"], [data-slot="select-label"]')].map((node) => screenText(node)).join(' | ')
    expect(words).toContain('এই পেজে')
    expect(englishLeftovers(words)).toEqual([])
  })
})

describe('link helpers and the storefront', () => {
  it('builds chat and call links from the store data', () => {
    expect(messengerLink('https://www.facebook.com/berrykids/')).toBe('https://m.me/berrykids')
    expect(messengerLink('https://facebook.com/profile.php?id=1000123')).toBe('https://m.me/1000123')
    expect(messengerLink('https://www.facebook.com/groups/abc')).toBeNull()
    expect(messengerLink('https://evil.test/berrykids')).toBeNull()
    expect(phoneLink('01712-345678')).toBe('tel:+8801712345678')
    expect(phoneLink('+44 20 7946 0958')).toBe('tel:+442079460958')
    expect(phoneLink('call us')).toBeNull()
  })

  it('makes anchors unique, from the section text or its number', () => {
    const a = sec('s_a', [el('e1', 'heading', { text: 'Order', level: 2 })], 'order')
    const b = sec('s_b', [el('e2', 'heading', { text: 'ঈদের অফার', level: 2 })])
    const c = sec('s_c', [el('e3', 'heading', { text: 'Order', level: 2 })])
    expect(newAnchor([a, b, c], b)).toBe('section-2')
    expect(newAnchor([a, b, c], c)).toBe('order-2')
    expect(newAnchor([a, b, c], c, 'order')).toBe('order-2')
  })

  it('scrolls smoothly to a section of the page on a #anchor link', async () => {
    const scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
    render(
      <>
        <MenuLink url="#order">Order now</MenuLink>
        <MenuLink url="tel:+8801712345678">Call</MenuLink>
        <section id="order" />
      </>,
    )
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:+8801712345678')
    await userEvent.setup().click(screen.getByRole('link', { name: 'Order now' }))
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))
    expect(window.location.hash).toBe('#order')
    vi.unstubAllGlobals()
  })

  it('follows tel: and #anchor links and still refuses bad ones', () => {
    for (const url of ['tel:+8801712345678', 'tel:01712-345678', 'tel:+880 1712 345678', '#order', '#order-form-2', '/shop', 'https://wa.me/8801712345678?text=Hi']) {
      expect(safeLink({ url })).toBe(url)
    }
    for (const url of ['tel:call-me', 'tel:12', 'TEL:+8801712345678', 'tel:+880;alert(1)', '#Order', '#order now', '#1st', '#', 'javascript:alert(1)', '//evil.test', 'mailto:a@b.c']) {
      expect(safeUrl(url)).toBeNull()
    }
  })
})
