import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Banner, HomepageSection, SectionTypeInfo } from '@/features/storefront/api'
import type { StoreRedirect } from '@/features/storefront/redirects'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * BN3b (FA1): the online store admin in Bangla — settings & domains, homepage sections, banners,
 * menus, size guides and redirects. Store data (names, banner and menu texts, addresses) stays as typed.
 */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), message: vi.fn() }) }
})

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'online_catalog.view', 'online_catalog.manage', 'web_orders.view', 'payment_gateways.manage'] })
const emptyPage = ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } })
const leftovers = () => englishLeftovers(screenText(screen.getByRole('main')))

beforeEach(async () => {
  document.cookie = 'XSRF-TOKEN=t'
  toastError.mockReset()
  await setAdminLocale('bn')
})
afterEach(() => resetAdminLocale())

describe('Online store settings in Bangla (BN3b)', () => {
  it('shows the settings and domains in Bangla, and a refused change in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/settings': ok({
        is_enabled: false, site_name: 'Berry Kids', meta_description: null, fulfilment_store_id: null, updated_at: null,
        guest_checkout_enabled: true, checkout_email: 'optional', checkout_phone_verification: 'off', otp_ready: false, return_window_days: 7,
        cart_reminders: true, cart_reminder_after_hours: 3, email_shipped: true, email_delivered: false,
        cod_review: 'risky', cod_review_min_success_rate: 70, cod_review_new_numbers: false,
        cod_advance: 'risky', cod_advance_amount: 'fixed', cod_advance_fixed: '100.00', cod_advance_hold_hours: 24, cod_advance_ready: false,
        whatsapp_number: '8801712345678', share_buttons: true, whatsapp_order_button: true, whatsapp_chat_button: false,
      }),
      'GET /storefront/domains': ok([
        { id: 'd-1', host: 'berrykids.com.bd', is_primary: true, entry_path: null, created_at: null },
        { id: 'd-2', host: 'eid.berrykids.com.bd', is_primary: false, entry_path: null, created_at: null },
      ]),
      'GET /storefront/cart-reminders/summary': ok({ sent_30d: 12, ordered_30d: 3 }),
      'GET /branches': emptyPage,
      'PATCH /storefront/settings': fail(422, 'STOREFRONT_DOMAIN_REQUIRED', 'Add a domain before opening the storefront.'),
    })
    renderRoutes(routes, '/storefront')

    expect(await screen.findByRole('heading', { name: 'অনলাইন স্টোর' })).toBeInTheDocument()
    expect(await screen.findByText('দোকানের তথ্য')).toBeInTheDocument()
    expect(screen.getByText('বন্ধ', { selector: '[data-slot="badge"]' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: bn['storeAdmin.domains.title'] })).getByText('berrykids.com.bd')).toBeInTheDocument()
    expect(screen.getByText('প্রধান')).toBeInTheDocument()
    expect(await screen.findByText('পাঠানো 12 · অর্ডার হয়েছে 3 (30 দিন)')).toBeInTheDocument()
    expect(screen.getByLabelText(/নির্দিষ্ট অগ্রিম/)).toHaveValue('100.00')
    expect(screen.getByRole('link', { name: 'পেমেন্ট মেথড' })).toBeInTheDocument()
    expect(leftovers()).toEqual([])

    await user.click(screen.getByRole('switch', { name: 'কাস্টমারদের জন্য দোকান খোলা' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.STOREFRONT_DOMAIN_REQUIRED']))
  })
})

const types: SectionTypeInfo[] = [
  { type: 'hero_slider', label: 'Hero slider', description: 'Full-width slides.', banner_placement: 'hero_slider', items: { min: 1, max: 10 }, defaults: { autoplay_seconds: 6, height: 'large' } },
  { type: 'features_strip', label: 'Features strip', description: 'Icons with text.', banner_placement: null, items: null, defaults: { items: [], background: null } },
  { type: 'newsletter', label: 'Newsletter sign-up', description: 'E-mail form.', banner_placement: null, items: null, defaults: { text: null, button_label: 'Subscribe', image_media_id: null, background: '#c2410c', foreground: '#ffffff' } },
]
const section = (id: string, overrides: Partial<HomepageSection>): HomepageSection => ({
  id, type: 'newsletter', type_label: 'Newsletter sign-up', title: null, subtitle: null, config: types[2]!.defaults, banner_ids: [],
  is_enabled: true, starts_at: null, ends_at: null, state: 'live', sort_order: 0, updated_at: null, ...overrides,
})
const banner = (id: string, overrides: Partial<Banner>): Banner => ({
  id, placement: 'hero_slider', name: `Slide ${id}`, kicker: null, title: null, subtitle: null, link_url: null, button_label: null, secondary_link_url: null,
  secondary_button_label: null, desktop_media_id: `media-${id}`, mobile_media_id: null, text_color: '#ffffff', text_position: 'left', starts_at: null, ends_at: null,
  is_active: true, is_live: true, state: 'live', sort_order: 0, updated_at: null, ...overrides,
})

describe('Homepage and banners in Bangla (BN3b)', () => {
  it('lists the homepage sections and the built-in section types in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/homepage-sections/types': ok(types),
      'GET /storefront/homepage-sections': ok([
        section('a', { type: 'hero_slider', type_label: 'Hero slider', banner_ids: ['b-1', 'b-2'] }),
        section('b', { title: 'Join our club', state: 'scheduled' }),
      ]),
    })
    renderRoutes(routes, '/storefront/homepage')

    const list = await screen.findByRole('list', { name: 'হোমপেজের সেকশন' })
    expect(within(list).getAllByText('হিরো স্লাইডার').length).toBeGreaterThan(0)
    expect(within(list).getByText(/2টি ব্যানার/)).toBeInTheDocument()
    expect(within(list).getByText('Join our club')).toBeInTheDocument()
    expect(within(list).getByText('নির্ধারিত')).toBeInTheDocument()
    expect(leftovers()).toEqual([])

    await user.click(screen.getByRole('button', { name: 'সেকশন যোগ করুন' }))
    const picker = await screen.findByRole('dialog')
    expect(within(picker).getByText('সুবিধার সারি')).toBeInTheDocument()
    expect(englishLeftovers(screenText(picker))).toEqual([])
    await user.click(within(picker).getByText('সুবিধার সারি'))
    const editor = await screen.findByRole('dialog', { name: 'নতুন সুবিধার সারি' })
    await user.click(within(editor).getByRole('button', { name: 'সুবিধা যোগ করুন' }))
    await user.click(within(editor).getByRole('button', { name: 'সেকশন যোগ করুন' }))
    expect(await within(editor).findByText('একটি শিরোনাম লিখুন।')).toBeInTheDocument()
  })

  it('shows the banner placements in Bangla, and a refused delete in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/banners': ok([
        banner('1', { title: 'Eid sale' }),
        banner('2', { placement: 'popup', popup_delay_seconds: 5, popup_frequency: 'once_per_day', state: 'scheduled', is_live: false }),
      ]),
      'GET /media': emptyPage,
      'DELETE /storefront/banners/1': fail(409, 'IN_USE', 'This banner is shown by a homepage section. Remove it there first.'),
    })
    renderRoutes(routes, '/storefront/banners')

    expect(await screen.findByRole('list', { name: 'হিরো স্লাইডার ব্যানার' })).toBeInTheDocument()
    expect(screen.getByText('5 সেকেন্ড পরে · দিনে একবার')).toBeInTheDocument()
    expect(screen.getAllByText('এখনো কোনো ব্যানার নেই')).toHaveLength(1)
    expect(leftovers()).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Slide 1 মুছুন' }))
    await user.click(await screen.findByRole('button', { name: 'ব্যানার মুছুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.IN_USE']))
  })
})

describe('Menus in Bangla (BN3b)', () => {
  it('edits menu items in Bangla, and shows a refused save in Bangla', async () => {
    const user = userEvent.setup()
    const menu = { id: 'm-1', name: 'Main', location: 'main', location_label: 'Main navigation', is_active: true, updated_at: null }
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/menus': ok([menu]),
      'GET /storefront/menus/m-1': ok({ ...menu, items: [
        { id: 'i-1', type: 'custom', label: 'Offers', url: '/offers', target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children: [] },
      ] }),
      'GET /storefront/link-targets': ok({ pages: [], categories: [{ id: 'c-1', name: 'Juices', url: null }], brands: [] }),
      'PUT /storefront/menus/m-1/items': fail(422, 'MEGA_MENU_NOT_ALLOWED', 'Only top-level items of the main navigation can open a mega menu.'),
    })
    renderRoutes(routes, '/storefront/menus')

    expect(await screen.findByRole('textbox', { name: 'আইটেম 1-এর লেবেল' })).toHaveValue('Offers')
    expect(screen.getByRole('navigation', { name: 'মেনুর জায়গা' })).toHaveTextContent('ফুটার কলাম 1')
    expect(screen.getByText('মূল নেভিগেশন', { selector: '[data-slot="badge"]' })).toBeInTheDocument()
    expect(screen.getByText('1টি আইটেম')).toBeInTheDocument()
    expect(leftovers()).toEqual([])

    await user.click(screen.getByRole('combobox', { name: 'আইটেম 1-এর লিংকের ধরন' }))
    await user.click(await screen.findByRole('option', { name: 'ক্যাটাগরি: Juices (দোকানে নেই)' }))
    await user.click(screen.getByRole('button', { name: 'আইটেম সেভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.MEGA_MENU_NOT_ALLOWED']))
  })
})

const redirect = (overrides: Partial<StoreRedirect>): StoreRedirect => ({
  id: 'r-1', from_path: '/product/old-saree', to_path: '/product/red-saree', type: 301, source: 'auto', hits: 3, last_hit_at: '2026-11-18T10:00:00Z', created_at: '2026-11-01T10:00:00Z', updated_at: null, ...overrides,
})

describe('Size guides and redirects in Bangla (BN3b)', () => {
  it('lists size guides and starts a new one in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /online-catalog/size-guides': ok([{ id: 'g-1', name: 'Kids tops', title: 'Size guide', category_ids: ['c-3'], products_count: 4, updated_at: '2026-11-10T10:00:00Z' }]),
      'GET /online-catalog/categories': ok([{ id: 'c-3', name: 'Tops', parent_id: null, depth: 0, is_active: true, listing: null }]),
    })
    renderRoutes(routes, '/storefront/size-guides')

    expect(await screen.findByRole('cell', { name: 'Kids tops' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'হালনাগাদ' })).toBeInTheDocument()
    expect(leftovers()).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন সাইজ গাইড' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন সাইজ গাইড' })
    expect(within(dialog).getByText('বয়স অনুযায়ী শিশুদের')).toBeInTheDocument()
  })

  it('lists redirects in Bangla, tests an address, and shows a refused list in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/redirects': ok([redirect({}), redirect({ id: 'r-2', from_path: '/p/eid-2025', to_path: '/p/eid-2026', type: 302, source: 'manual', hits: 0, last_hit_at: null })], { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }),
      'GET /storefront/redirects/test': ok({ path: '/p/eid-2024', redirect: null, live: false, final_path: null }),
    })
    const { unmount } = renderRoutes(routes, '/storefront/redirects')

    const table = await screen.findByRole('table', { name: 'রিডাইরেক্ট' })
    expect(within(table).getByText('স্থায়ীভাবে সরানো (301)')).toBeInTheDocument()
    expect(within(table).getAllByText('আপনার যোগ করা').length).toBeGreaterThan(0)
    expect(within(table).getByText('এখনো ব্যবহার হয়নি')).toBeInTheDocument()
    expect(leftovers()).toEqual([])

    await user.type(screen.getByLabelText('যাচাইয়ের ঠিকানা'), '/p/eid 2024')
    await user.click(screen.getByRole('button', { name: 'যাচাই করুন' }))
    expect(await screen.findByText('ঠিকানায় ফাঁকা জায়গা থাকতে পারে না।')).toBeInTheDocument()
    unmount()

    mockApi({ 'GET /auth/me': ok(manager()), 'GET /storefront/redirects': fail(403, 'FORBIDDEN', 'This action is unauthorized.') })
    renderRoutes(routes, '/storefront/redirects')
    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
  })
})
