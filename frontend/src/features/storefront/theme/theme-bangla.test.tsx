import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { ThemeDocument, ThemeDraft, ThemePreset } from '@/features/storefront/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { checkFontUpload, fontDeleteError, usageText } from './typography-model'
import { ApiError } from '@/lib/api/client'

/**
 * BN3b: Online store → Theme in Bangla — presets by key (the server's English names stay in
 * English), the status bar, global styles (palettes, colour roles, fonts, text sizes, buttons),
 * branding, layout choices, "Add to cart", the product page, announcement, footer, custom CSS and
 * a refused custom CSS shown in Bangla. Staff-typed values (announcement text, footer) are data.
 */

afterEach(() => resetAdminLocale())

/**
 * The screen's text without what stays English on purpose: the store builder's colour control
 * (out of scope, its button reads "…. Change colour") and the example path "/sale".
 */
const themeText = (root: HTMLElement) => screenText(root).replaceAll('. Change colour', '').replaceAll('/sale', '')

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'storefront.custom_css', 'media.manage'] })

const settings: ThemeDocument = {
  colors: { primary: '#f59e0b', primary_foreground: '#3b2500', accent: '#6f55c2', accent_foreground: '#ffffff', highlight: '#2fb79a', sale: '#c2410c', heading: '#3d3d3d', text: '#5f6368', canvas: '#f3f7fa', surface: '#ffffff', border: '#e1e1e1' },
  typography: { heading_font: 'baloo', body_font: 'poppins' },
  shape: { button_style: 'pill', card_radius: 12 },
  // P1b: `layout.product` is sent by the API (the document type doesn't list it).
  layout: { container_width: 1170, sticky_header: true, header_style: 'standard', footer_style: 'columns', card_style: 'standard', hero_style: 'full', heading_case: 'normal', top_bar: 'none', ...{ product: { gallery: 'left', thumbnails: 'bottom', sticky_summary: false, details: 'tabs' } } },
  preset: 'default',
  logo_media_id: null,
  favicon_media_id: null,
  announcement: { enabled: true, text: 'ঈদে ফ্রি ডেলিভারি', link: null, background: '#6f55c2', foreground: '#ffffff', starts_at: null, ends_at: null },
  footer: { about: 'Since 2020', copyright: null, contact: { email: null, phone: null, address: null }, social: { facebook: null, instagram: null, youtube: null, tiktok: null, x: null, linkedin: null }, payment_logo_media_ids: [] },
}

const theme: ThemeDraft = { settings, draft_revision: 2, has_unpublished_changes: true, published: { version_id: 'v-1', number: 1, published_at: null }, custom_css: null, has_custom_css: false }

const look = { colors: settings.colors, typography: settings.typography, shape: settings.shape, layout: settings.layout }
const presets: ThemePreset[] = [
  { key: 'default', name: 'Default', description: 'The original look.', theme: { preset: 'default', ...look } },
  { key: 'handmade', name: 'Handmade', description: 'Premium and artisan.', theme: { preset: 'handmade', ...look } },
]

const base = () => ({
  'GET /auth/me': ok(manager()),
  'GET /storefront/theme/draft': ok(theme),
  'GET /storefront/theme/presets': ok(presets),
  'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
  'GET /media': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
})

describe('Theme in Bangla (BN3b)', () => {
  it('shows the theme editor in Bangla: presets by key, styles, layout, cards and actions', async () => {
    await setAdminLocale('bn')
    mockApi(base())
    renderRoutes(routes, '/storefront/theme')

    const group = await screen.findByRole('radiogroup', { name: 'থিম প্রিসেট' })
    expect(within(group).getByRole('radio', { name: 'হাতে তৈরি' })).toHaveAccessibleDescription(bn['storeTheme.preset.handmade.description'])
    expect(within(screen.getByTestId('preset-default')).getByText('বর্তমান')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'প্রিসেট বসান' })).toBeInTheDocument()
    expect(screen.getByTestId('theme-status')).toHaveTextContent('খসড়া — এখনো চালু হয়নি')
    expect(screen.getByTestId('theme-status')).toHaveTextContent('চালু: সংস্করণ 1।')
    expect(screen.getByRole('group', { name: 'রঙের প্যালেট' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ফ্রেশ মিন্ট প্যালেট ব্যবহার করুন' })).toBeInTheDocument()
    expect(screen.getByText('পড়ার সুবিধা (WCAG AA, 4.5:1)')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'কনট্রাস্ট যাচাই' })).toHaveTextContent('সারফেসের ওপর মূল লেখা')
    expect(screen.getByRole('combobox', { name: 'শিরোনামের ফন্ট' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'হেডার' })).toHaveTextContent('সাধারণ — লোগোর পাশে সার্চ')
    expect(screen.getByRole('radiogroup', { name: 'বাটনের আকৃতি' })).toHaveTextContent('পিল')
    expect(screen.getByTestId('cart-effects-card')).toHaveTextContent('কার্টে যোগের অ্যানিমেশন')
    expect(screen.getByRole('region', { name: 'পণ্যের পেজ' })).toHaveTextContent('ছবি বাঁ দিকে')
    expect(screen.getByRole('img', { name: /^পণ্যের পেজ: ছবি বাঁ দিকে/ })).toBeInTheDocument()
    expect(screen.getByLabelText('ঘোষণা দেখান')).toBeChecked()
    expect(screen.getByRole('button', { name: 'খসড়া সেভ করুন' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /পাবলিশ করুন/ })).toBeEnabled()
    // Staff-typed values stay as typed.
    expect(screen.getByDisplayValue('Since 2020')).toBeInTheDocument()
    expect(englishLeftovers(themeText(screen.getByRole('main')))).toEqual([])
  })

  it('opens the publish dialog and the history in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ ...base(), 'GET /storefront/theme/versions': ok([{ id: 'v-1', number: 1, note: 'ঈদের রং', created_at: '2026-11-20T10:00:00Z', published_at: '2026-11-20T10:00:00Z', created_by: { id: 'u-1', name: 'Rahim' } }]) })
    renderRoutes(routes, '/storefront/theme')

    await user.click(await screen.findByRole('button', { name: /পাবলিশ করুন/ }))
    const publish = await screen.findByRole('dialog', { name: 'থিম পাবলিশ করবেন?' })
    expect(within(publish).getByLabelText('নোট (ঐচ্ছিক)')).toBeInTheDocument()
    expect(within(publish).getByRole('button', { name: 'বাতিল' })).toBeInTheDocument()
    await user.click(within(publish).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('button', { name: 'ইতিহাস' }))
    const history = await screen.findByRole('dialog', { name: 'থিমের ইতিহাস' })
    expect(await within(history).findByText('সংস্করণ 1')).toBeInTheDocument()
    expect(within(history).getByRole('button', { name: 'সংস্করণ 1 খসড়ায় ফিরিয়ে আনুন' })).toBeInTheDocument()
    expect(within(history).getByText('ঈদের রং')).toBeInTheDocument()
    expect(englishLeftovers(screenText(history))).toEqual([])
  })

  it('shows a refused custom CSS in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ ...base(), 'PUT /storefront/theme/custom-css': fail(422, 'CUSTOM_CSS_REJECTED', 'Custom CSS may not contain "@import".', { token: '@import' }) })
    renderRoutes(routes, '/storefront/theme')

    const css = await screen.findByLabelText('CSS')
    await user.type(css, 'a{{color:red}}')
    await user.click(screen.getByRole('button', { name: 'CSS সেভ করুন' }))
    expect(await screen.findByText(bn['errors.CUSTOM_CSS_REJECTED'])).toBeInTheDocument()
  })

  it('words font checks and usage in Bangla (English stays as before)', async () => {
    expect(usageText({ used_by: ['live_theme'], roles: ['heading', 'body'] })).toBe('Used for headings and body text (live store)')
    await setAdminLocale('bn')
    expect(usageText({ used_by: ['live_theme', 'theme_draft'], roles: ['heading', 'bangla_body'] })).toBe('ব্যবহার হচ্ছে: শিরোনাম ও বাংলা লেখা (চালু স্টোর ও খসড়া)')
    expect(checkFontUpload({ name: ' ', file: null, weight_min: 400, weight_max: 400 }, { count: 0, limit: 4, maxBytes: 512000 })).toEqual({
      name: bn['storeTheme.fontCheck.name'],
      file: bn['storeTheme.fontCheck.file'],
    })
    expect(fontDeleteError(new ApiError(409, 'FONT_IN_USE', 'x', { used_by: ['theme_draft'], roles: ['body'] }))).toBe('ব্যবহার হচ্ছে: মূল লেখা (খসড়া)। আগে সেখানে অন্য ফন্ট বেছে নিন, তারপর এটি মুছুন।')
  })
})
